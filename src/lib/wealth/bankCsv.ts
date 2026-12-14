// src/lib/wealth/bankCsv.ts
//
// Kontoumsätze aus dem CSV-Export einer Bank lesen. Läuft komplett im Browser:
// Die Datei verlässt das Gerät nicht, gespeichert werden nur die Buchungen, die
// der Nutzer in der Vorschau bestätigt.
//
// Statt je Bank ein Parser: Die Spalten werden am Kopf erkannt (Sparkasse, VR,
// DKB, ING, comdirect, Commerzbank, Postbank, N26, Revolut, bunq …). Passt die
// Erkennung nicht, ordnet der Nutzer die Spalten in der Vorschau selbst zu.

import { isoDate } from './dates'
import { parseAmount, roundCents } from './amounts'

export type BankField =
  | 'date'
  | 'amount'
  | 'debit'
  | 'credit'
  | 'sign'
  | 'fee'
  | 'counterparty'
  | 'payer'
  | 'payee'
  | 'description'
  | 'extra'
  | 'currency'
  | 'balance'
  | 'status'

export type BankMapping = Partial<Record<BankField, number>>

export interface BankTable {
  header: string[]
  rows: string[][]
  /** Zeilen über dem Kopf (Kontostand, Zeitraum, Kontoname) */
  preamble: string[][]
  /** 1-basierte Zeilennummer des Kopfs in der Datei */
  headerLine: number
}

export interface BankRow {
  date: string
  amount: number
  counterparty: string | null
  description: string | null
  externalId: string
}

export interface BankParseResult {
  rows: BankRow[]
  skipped: { reason: string; count: number }[]
  /** Kontostand laut Datei */
  balance: { value: number; date: string } | null
}

// ---------------------------------------------------------------------------
// Datei → Tabelle
// ---------------------------------------------------------------------------

/** Sparkassen und VR-Banken exportieren in Windows-1252, die meisten anderen in UTF-8 */
export function decodeBankFile(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  if (view[0] === 0xff && view[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

export function splitCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += char
    } else if (char === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (char === delimiter) {
      row.push(cell.trim())
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(cell.trim())
      rows.push(row)
      row = []
      cell = ''
    } else cell += char
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell.trim())
    rows.push(row)
  }
  return rows
}

// Reihenfolge = Vorrang. Kopfzeilen werden vorher klein geschrieben und von
// Sternchen und doppelten Leerzeichen befreit.
const HEADER_PATTERNS: Record<BankField, RegExp[]> = {
  date: [/^buchungstag$/, /^buchungsdatum$/, /^buchung$/, /^booking date$/, /^completed date$/, /^date completed/, /^datum$/, /^date$/, /buchungs(tag|datum)/, /^started date$/, /wertstellung|valuta/, /datum|date/],
  amount: [/^betrag$/, /^betrag \(?(eur|€)\)?$/, /^umsatz in eur$/, /^umsatz$/, /^amount \(?eur\)?$/, /^amount$/, /^betrag in eur/, /^betrag\b/, /^amount\b/, /^umsatz\b/],
  debit: [/^soll$/, /^belastung/, /^debit$/, /^ausgang$/, /^lastschrift$/, /^ausgaben?$/],
  credit: [/^haben$/, /^gutschrift$/, /^credit$/, /^eingang$/, /^einnahmen?$/],
  sign: [/^soll\/haben$/, /^s\/h$/, /^soll-\/haben/, /^debit\/credit$/, /^kennzeichen$/],
  fee: [/^fee$/, /^gebühr$/],
  counterparty: [/beg[uü]+e?nstigter\s*\/\s*(zahlungspflichtiger|auftraggeber)/, /auftraggeber\s*\/\s*(empf|beg|zahlungsempf)/, /^name zahlungsbeteiligter$/, /^partner ?name$/, /^zahlungsbeteiligter/, /^payee$/, /^counterparty/, /^empf[aä]+e?nger\s*\/\s*/, /^name$/, /gegenkonto.*(name|inhaber)/, /^beg[uü]+e?nstigter/],
  payer: [/^zahlungspflichtiger?$/, /^auftraggeber$/, /^zahler$/, /^payer$/],
  payee: [/^zahlungsempf[aä]+e?nger(in)?$/, /^empf[aä]+e?nger(in)?$/],
  description: [/^verwendungszweck$/, /verwendungszweck/, /^payment reference$/, /^reference$/, /^description$/, /^beschreibung$/, /^buchungstext$/, /^notiz/, /^text$/, /^details?$/],
  extra: [/^buchungstext$/, /^umsatzart$/, /^umsatztyp$/, /^vorgang$/, /^type$/, /^typ$/],
  currency: [/^w[aä]+e?hrung$/, /^currency$/],
  balance: [/^saldo( nach buchung)?$/, /^kontostand/, /^balance$/],
  status: [/^status$/, /^state$/, /^info$/],
}

const cleanHeader = (cell: string) =>
  cell.replace(/^﻿/, '').toLowerCase().replace(/[*:]/g, '').replace(/\s+/g, ' ').trim()

export function guessMapping(header: string[]): BankMapping {
  const cells = header.map(cleanHeader)
  const mapping: BankMapping = {}
  const taken = new Set<number>()
  for (const field of Object.keys(HEADER_PATTERNS) as BankField[]) {
    for (const pattern of HEADER_PATTERNS[field]) {
      const index = cells.findIndex((cell, i) => !taken.has(i) && cell !== '' && pattern.test(cell))
      if (index >= 0) {
        mapping[field] = index
        taken.add(index)
        break
      }
    }
  }
  return mapping
}

export function mappingComplete(mapping: BankMapping): boolean {
  return mapping.date !== undefined && (mapping.amount !== undefined || mapping.debit !== undefined || mapping.credit !== undefined)
}

const HEADER_SEARCH_ROWS = 40

/** Trennzeichen und Kopfzeile finden. null, wenn die Datei keine Tabelle ist. */
export function readBankTable(text: string): BankTable | null {
  const clean = text.replace(/^﻿/, '')
  let best: { table: BankTable; score: number } | null = null
  for (const delimiter of [';', ',', '\t']) {
    const all = splitCsv(clean, delimiter)
    for (let i = 0; i < Math.min(all.length, HEADER_SEARCH_ROWS); i++) {
      const header = all[i]
      if (header.length < 3) continue
      const mapping = guessMapping(header)
      const score = (mappingComplete(mapping) ? 100 : 0) + Object.keys(mapping).length
      if (Object.keys(mapping).length < 2 || (best && score <= best.score)) continue
      // Unter dem Kopf muss mindestens eine Zeile mit einem Datum stehen
      const rows = all.slice(i + 1).filter(row => row.some(cell => cell !== ''))
      if (!rows.slice(0, 25).some(row => row.some(cell => parseBankDate(cell) !== null))) continue
      best = { table: { header, rows, preamble: all.slice(0, i), headerLine: i + 1 }, score }
    }
  }
  if (best) return best.table
  // Kopf ohne bekannte Wörter: erste Zeile vor Daten mit Datum und Betrag, Zuordnung macht der Nutzer
  for (const delimiter of [';', ',', '\t']) {
    const all = splitCsv(clean, delimiter)
    const first = all.findIndex(row => row.length >= 3 && row.some(cell => parseBankDate(cell) !== null) && row.some(cell => /\d[.,]\d{2}\b/.test(cell)))
    if (first > 0) {
      return { header: all[first - 1].map((cell, i) => cell || `Spalte ${i + 1}`), rows: all.slice(first).filter(row => row.some(Boolean)), preamble: all.slice(0, first - 1), headerLine: first }
    }
  }
  return null
}

/** "05.12.2026", "05.12.26", "2026-12-05", "2026-12-05 08:13:00", "05/12/2026" → ISO */
export function parseBankDate(input: string): string | null {
  const text = input.trim()
  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/)
  if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]))
  match = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})(?:\s.*)?$/)
  if (match) return isoDate(match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]), Number(match[2]), Number(match[1]))
  return null
}

// ---------------------------------------------------------------------------
// Tabelle → Buchungen
// ---------------------------------------------------------------------------

/** Kurzer stabiler Schlüssel (FNV-1a, 2 × 32 Bit), nur gegen doppelte Zeilen */
function hash(text: string): string {
  let a = 0x811c9dc5
  let b = 0x1000193
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ code, 0x85ebca6b) ^ (b >>> 13)
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

/** comdirect schreibt alles in eine Spalte: "Auftraggeber: X Buchungstext: Y Ref. Z" */
function splitComdirect(text: string): { counterparty: string; description: string } | null {
  const match = text.match(/(?:Auftraggeber|Empfänger)\s*:\s*(.*?)\s*(?:Kto\/IBAN:.*?)?\s*(?:BLZ\/BIC:.*?)?\s*Buchungstext\s*:\s*(.*)$/i)
  if (!match) {
    const only = text.match(/^\s*Buchungstext\s*:\s*(.*)$/i)
    if (!only) return null
    const body = only[1].replace(/\s*Ref\.\s.*$/, '')
    return { counterparty: squash(body.split(/,|\/\//)[0]).slice(0, 60), description: squash(body) }
  }
  return { counterparty: squash(match[1]), description: squash(match[2].replace(/\s*Ref\.\s.*$/, '')) }
}

export function parseBankTable(table: BankTable, mapping: BankMapping, today: string): BankParseResult {
  const skipped = new Map<string, number>()
  const skip = (reason: string) => skipped.set(reason, (skipped.get(reason) ?? 0) + 1)
  const cell = (row: string[], field: BankField) => {
    const index = mapping[field]
    return index === undefined ? '' : (row[index] ?? '').trim()
  }

  const rows: BankRow[] = []
  const balances: { date: string; value: number }[] = []
  const seen = new Map<string, number>()
  for (const row of table.rows) {
    if (row.length < 2) continue
    const date = parseBankDate(cell(row, 'date'))
    if (!date) {
      if (/offen|vorgemerkt|pending/i.test(row.join(' '))) skip('noch nicht gebucht')
      else if (row.filter(Boolean).length > 2 && !row.some(value => BALANCE_LABEL.test(value))) skip('ohne Datum')
      continue
    }
    if (/vorgemerkt|pending|reverted|declined|failed|storniert/i.test(cell(row, 'status'))) {
      skip('noch nicht gebucht')
      continue
    }
    if (date > today) {
      skip('Datum in der Zukunft')
      continue
    }
    const currency = cell(row, 'currency').toUpperCase()
    if (currency && !['EUR', '€', 'EURO'].includes(currency)) {
      skip(`Fremdwährung ${currency}`)
      continue
    }

    let amount: number | null = null
    if (mapping.amount !== undefined) amount = parseAmount(cell(row, 'amount'))
    if (amount === null && (mapping.debit !== undefined || mapping.credit !== undefined)) {
      const debit = parseAmount(cell(row, 'debit'))
      const credit = parseAmount(cell(row, 'credit'))
      if (debit !== null || credit !== null) amount = Math.abs(credit ?? 0) - Math.abs(debit ?? 0)
    }
    if (amount === null) {
      skip('ohne Betrag')
      continue
    }
    const sign = cell(row, 'sign').toLowerCase()
    if (/^(s|soll|debit|d)$/.test(sign)) amount = -Math.abs(amount)
    else if (/^(h|haben|credit|c)$/.test(sign)) amount = Math.abs(amount)
    const fee = parseAmount(cell(row, 'fee'))
    if (fee) amount -= Math.abs(fee)
    amount = roundCents(amount)
    if (amount === 0) {
      skip('Betrag 0')
      continue
    }

    let counterparty = cell(row, 'counterparty') || (amount < 0 ? cell(row, 'payee') || cell(row, 'payer') : cell(row, 'payer') || cell(row, 'payee'))
    let description = cell(row, 'description')
    const combined = splitComdirect(description)
    if (combined) {
      counterparty = counterparty || combined.counterparty
      description = combined.description
    }
    if (!description) description = cell(row, 'extra')
    counterparty = squash(counterparty).slice(0, 140)
    description = squash(description).slice(0, 300)

    // Zwei gleiche Buchungen am selben Tag (zwei Kaffees) bekommen eine laufende Nummer
    const base = `${date}|${amount.toFixed(2)}|${counterparty.toLowerCase()}|${description.toLowerCase()}`
    const index = seen.get(base) ?? 0
    seen.set(base, index + 1)
    rows.push({ date, amount, counterparty: counterparty || null, description: description || null, externalId: `csv:${hash(`${base}|${index}`)}` })

    const balance = parseAmount(cell(row, 'balance'))
    if (balance !== null) balances.push({ date, value: balance })
  }

  return {
    rows,
    skipped: [...skipped.entries()].map(([reason, count]) => ({ reason, count })),
    balance: closingBalance(table, balances, rows, today),
  }
}

const BALANCE_LABEL = /kontostand|^saldo\b|^neuer saldo/i

/** Kontostand aus den Zeilen über dem Kopf ("Kontostand vom …", "Saldo"), sonst aus der Saldo-Spalte */
function closingBalance(
  table: BankTable,
  perRow: { date: string; value: number }[],
  rows: BankRow[],
  today: string,
): { value: number; date: string } | null {
  const newest = rows.reduce((max, row) => (row.date > max ? row.date : max), '')
  // Manche Banken (Postbank) schreiben den Kontostand unter die Buchungen. Ein Stand
  // mit Datum ist eindeutig und gewinnt; der Anfangsstand des Zeitraums zählt nie.
  const stated: { value: number; date: string | null }[] = []
  for (const line of [...table.preamble, ...table.rows.slice(-3)]) {
    const label = line.findIndex(value => BALANCE_LABEL.test(value) && !/alter|anfang|vorheriger/i.test(value))
    if (label < 0) continue
    const value = line.slice(label + 1).map(parseAmount).find((amount): amount is number => amount !== null)
    if (value === undefined) continue
    const named = line[label].match(/\d{1,2}\.\d{1,2}\.\d{2,4}/)?.[0]
    stated.push({ value, date: (named && parseBankDate(named)) || line.slice(label + 1).map(parseBankDate).find(Boolean) || null })
  }
  const best = stated.find(entry => entry.date) ?? stated[0]
  if (best) {
    const date = best.date ?? (newest || today)
    return { value: roundCents(best.value), date: date > today ? today : date }
  }
  if (perRow.length === 0) return null
  // Neueste zuerst oder zuletzt, je nach Bank
  const newestFirst = perRow[0].date >= perRow[perRow.length - 1].date && perRow[0].date !== perRow[perRow.length - 1].date
  const last = newestFirst ? perRow[0] : perRow[perRow.length - 1]
  return { value: roundCents(last.value), date: last.date }
}
