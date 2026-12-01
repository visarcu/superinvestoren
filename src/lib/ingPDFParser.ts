// src/lib/ingPDFParser.ts — Parser für ING-Depot PDF-Dokumente (Direkt-Depot).
// Unterstützt:
//  • Wertpapierabrechnung Kauf / Kauf aus Sparplan / Kauf aus Wiederanlage / Verkauf
//  • Ertragsgutschrift (Dividende / Ausschüttung)
//  • Übertrag Ausgang / Eingang (Depotübertrag)
// Erkennt und überspringt: Depotauszug, Kostenaufstellung, Erträgnisaufstellung,
// Steuerbescheinigung, Kontoauszug, Vorabpauschale.
//
// ING liefert zwei Layouts. Bis Sommer 2026 klebt pdf-parse Feldname und Wert
// zusammen ("WertpapierbezeichnungVanguard …", "BruttoUSD65,65"), seit Oktober
// 2026 steht der Wert oft in der nächsten Zeile ("Wertpapierbezeichnung\nVanguard …",
// "BruttoUSD\n80,73"). Die Muster unten lesen beide.
//
// Das Ergebnis nutzt die Felder von FlatexParsedTransaction, damit das bestehende
// Broker-PDF-Handling (Batch-Import, Duplikaterkennung, Holdings-Rekonstruktion)
// ohne Änderungen funktioniert.

import type { SkippedDocumentKind } from '@/lib/importUpload'

// ING-Transaktionen haben zusätzliche Typen (transfer_in/transfer_out für
// Depotüberträge), die in FlatexParsedTransaction nicht vorgesehen sind.
// Wir duplizieren das Interface mit erweitertem Type-Union.
export interface IngParsedTransaction {
  type: 'buy' | 'sell' | 'dividend' | 'transfer_in' | 'transfer_out'
  name: string
  isin: string
  wkn: string
  quantity: number
  price: number
  totalValue: number
  fees: number
  endAmount: number
  date: string
  currency: string
  exchange: string
  notes: string
  // Flags für Holdings-Rekonstruktion + nachträgliche Preis-Auflösung
  isFromTransfer?: boolean // transfer_in/out aus Depotübertrag (ING liefert keinen Kurs)
  /**
   * Kennung des Belegs (Ordernummer, Auftragsnummer oder die Eckdaten der
   * Ausschüttung). Wer denselben Beleg zweimal aus der Postbox lädt, bekommt
   * zwei Dateien mit unterschiedlichen Bytes, aber derselben Kennung.
   */
  externalId?: string
  /** Datei, aus der die Buchung stammt */
  sourceFile?: string
}

export interface IngParseResult {
  transactions: IngParsedTransaction[]
  errors: string[]
  fileName: string
  /** Dokument ohne Buchung (Depotauszug, Kostenaufstellung, …) */
  skipped?: SkippedDocumentKind
}

// === Helpers ===

function parseGermanNumber(value: string): number {
  if (!value) return 0
  const cleaned = value.trim().replace(/\./g, '').replace(',', '.')
  const num = parseFloat(cleaned)
  return isNaN(num) ? 0 : num
}

function parseGermanDate(d: string): string | null {
  const m = d.match(/(\d{2})\.(\d{2})\.(\d{4})/)
  if (!m) return null
  return `${m[3]}-${m[2]}-${m[1]}`
}

const round2 = (value: number) => Math.round(value * 100) / 100

/** Betrag einer Kostenzeile, z.B. "ProvisionEUR4,90" oder "Kapitalertragsteuer 25,00 %EUR12,34" */
function statementAmount(body: string, label: RegExp): number {
  const match = body.match(new RegExp(`${label.source}[^\\n]*?EUR\\s*-?\\s*([\\d.]+,\\d+|[\\d.]+)`, 'i'))
  return match ? parseGermanNumber(match[1]) : 0
}

const FEE_LABELS = [/Provision/, /Handelsplatz(?:gebühr|entgelt)/, /Handelsentgelt/, /Fremde Spesen/, /(?:Makler)?courtage/, /Transaktionsentgelt/]
const TAX_LABELS = [/Kapitalertrag(?:s)?steuer/, /Solidaritätszuschlag/, /Kirchensteuer/]

/** Einbehaltene Steuern eines Belegs: Kapitalertragsteuer, Soli, Kirchensteuer */
function withheldTaxes(body: string): number {
  return round2(TAX_LABELS.reduce((sum, label) => sum + statementAmount(body, label), 0))
}

/**
 * Gebühren und Steuern einer Abrechnung. Beim Kauf gilt Endbetrag zu Lasten =
 * Kurswert + Gebühren. Beim Verkauf gilt Endbetrag zu Gunsten = Kurswert −
 * Gebühren − Steuern; die Kaufformel ergab dort 0, und Erlös wie realisierter
 * Gewinn standen um Gebühren und Steuern zu hoch. Die einzelnen Zeilen
 * (Provision, Handelsplatzgebühr, Kapitalertragsteuer, Soli, Kirchensteuer)
 * teilen den Betrag in Gebühr und Steuer; fehlen sie, zählt die Differenz
 * als Gebühr.
 */
function orderCosts(body: string, isSell: boolean, totalValue: number, endAmount: number): { fee: number; tax: number; total: number } {
  const difference = endAmount > 0 && totalValue > 0
    ? Math.max(0, round2(isSell ? totalValue - endAmount : endAmount - totalValue))
    : 0
  const feeLines = round2(FEE_LABELS.reduce((sum, label) => sum + statementAmount(body, label), 0))
  const taxLines = withheldTaxes(body)
  const total = difference > 0 ? difference : round2(feeLines + taxLines)
  const tax = Math.min(taxLines, total)
  return { fee: round2(total - tax), tax, total }
}

/**
 * Erkennt, ob ein PDF-Text von ING-DiBa stammt. Die Erträgnisaufstellung nennt
 * die Bank in Großbuchstaben ("ING-DIBA AG").
 */
export function isIngPDF(text: string): boolean {
  return (
    /ING-DiBa AG/i.test(text) ||
    text.includes('Direkt-Depot Nr.') ||
    text.includes('ing.de/wertpapierwissen')
  )
}

/**
 * Entfernt Kopfzeilen (Adressblock, Depot-Metadaten), damit Regex nicht
 * versehentlich Datum aus dem "Datum:"-Feld nimmt statt dem Ausführungstag.
 */
function stripHeader(text: string): string {
  return text
    .replace(/Depotinhaber:[^\n]*\n/g, '')
    .replace(/Direkt-Depot\s*Nr\.?:[^\n]*\n/g, '')
    .replace(/Datum:[^\n]*\n/g, '')
    .replace(/Seite:[^\n]*\n/g, '')
}

// Zeilen, die auf die Wertpapierbezeichnung folgen und nicht mehr zum Namen gehören
const NAME_STOP = /^(?:ISIN|Nominale|Stück|Kurs|Handelsplatz|Ausführung|Endbetrag|Depot|Ertrag|Ex-Tag|Zahltag|Brutto)/

/**
 * Wertpapierbezeichnung, meist zweizeilig ("Vanguard FTSE All-World U.ETF" +
 * "Registered Shares USD Dis.oN"). Altes Layout: Name direkt hinter dem
 * Feldnamen. Neues Layout: Name in der nächsten Zeile.
 */
function securityName(body: string): string {
  const match = body.match(/Wertpapierbezeichnung[ \t]*([^\n]*)(?:\n([^\n]*))?(?:\n([^\n]*))?/)
  if (!match) return ''
  const lines = [match[1], match[2], match[3]].map(line => (line ?? '').trim())
  const start = lines[0] ? 0 : 1
  const first = lines[start] ?? ''
  if (!first || NAME_STOP.test(first)) return ''
  const second = lines[start + 1] ?? ''
  return second && !NAME_STOP.test(second) ? `${first} ${second}` : first
}

const INFO_DOCUMENTS: { pattern: RegExp; kind: SkippedDocumentKind }[] = [
  { pattern: /Depotauszug/i, kind: { kind: 'depotauszug', singular: 'Depotauszug', plural: 'Depotauszüge' } },
  { pattern: /Kostenaufstellung/i, kind: { kind: 'kostenaufstellung', singular: 'Kostenaufstellung', plural: 'Kostenaufstellungen' } },
  // Vor der Steuerbescheinigung prüfen: Die Erträgnisaufstellung nennt sie im Anschreiben
  { pattern: /Erträgnisaufstellung|Ertraegnisaufstellung/i, kind: { kind: 'ertraegnisaufstellung', singular: 'Erträgnisaufstellung', plural: 'Erträgnisaufstellungen' } },
  // ING nutzt im Text den kürzeren Begriff "Steuerbescheinigung"
  { pattern: /(?:Jahres)?Steuerbescheinigung/i, kind: { kind: 'steuerbescheinigung', singular: 'Jahressteuerbescheinigung', plural: 'Jahressteuerbescheinigungen' } },
  { pattern: /Kontoauszug/i, kind: { kind: 'kontoauszug', singular: 'Kontoauszug', plural: 'Kontoauszüge' } },
]

const VORABPAUSCHALE: SkippedDocumentKind = {
  kind: 'vorabpauschale',
  singular: 'Vorabpauschale ohne Steuerabzug',
  plural: 'Vorabpauschalen ohne Steuerabzug',
}

// === Parser für einen einzelnen ING-PDF ===

export function parseIngPDFText(text: string, fileName: string): IngParseResult {
  const errors: string[] = []
  const transactions: IngParsedTransaction[] = []

  try {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    const body = stripHeader(normalized)

    // Dokumenttyp erkennen. Die Art der Abrechnung steht direkt hinter dem Titel
    // ("WertpapierabrechnungKauf aus Sparplan"); gesucht wurde früher im ganzen
    // Text, und "Verkauf" enthält auch "kauf".
    const orderTitle = normalized.match(/Wertpapierabrechnung\s*([^\n]*)/i)
    const isOrder =
      /Wertpapierabrechnung\s*(?:Kauf|Verkauf)/i.test(normalized) ||
      (!!orderTitle && /Endbetrag\s+zu\s+Ihren\s+(?:Lasten|Gunsten)/i.test(normalized))
    const isDividende = /Ertragsgutschrift|Dividendengutschrift/i.test(normalized)
    const isTransferOut = /Übertrag\s+Ausgang/i.test(normalized) || /Wertpapiere\s+haben\s+wir\s+Ihrem\s+Depot\s+entnommen/i.test(normalized)
    const isTransferIn = /Übertrag\s+Eingang/i.test(normalized) || /Wertpapiere\s+haben\s+wir\s+Ihrem\s+Depot\s+gutgeschrieben/i.test(normalized)
    const hasBooking = isOrder || isDividende || isTransferIn || isTransferOut

    // Informationsdokumente — werden NUR anhand des Dokumententitels erkannt
    // (die ersten ~1200 Zeichen, um auch Titelzeilen nach längeren Adressblöcken zu erfassen).
    // Footer-Erwähnungen wie "Jahressteuerbescheinigung folgt" in echten Dividenden-PDFs
    // sind durch hasBooking ausgeschlossen.
    if (!hasBooking) {
      const titleArea = normalized.slice(0, 1200)

      if (/Vorabpauschale/i.test(titleArea)) {
        // "Vorabpauschale gem. § 18 InvStGEUR0,00": meist null, dann fließt nichts.
        const amount = statementAmount(body, /Vorabpauschale\s+gem\./)
        if (amount > 0) {
          errors.push(
            `${fileName}: Vorabpauschale über ${amount.toFixed(2).replace('.', ',')} € (steuerliche Mitteilung ohne Kauf oder Ertrag), nicht übernommen`
          )
          return { transactions, errors, fileName }
        }
        return { transactions, errors, fileName, skipped: VORABPAUSCHALE }
      }

      const info = INFO_DOCUMENTS.find(doc => doc.pattern.test(titleArea))
      if (info) return { transactions, errors, fileName, skipped: info.kind }
    }

    // Stornierte Abrechnung: Der Beleg hebt eine frühere Buchung auf. Als
    // normale Buchung gelesen stünde sie ein zweites Mal im Depot.
    if (hasBooking && /\bStorn(?:o|ierung)\b/i.test(body)) {
      errors.push(`${fileName}: Storno-Beleg, nicht übernommen. Bitte die stornierte Buchung nach dem Import von Hand entfernen.`)
      return { transactions, errors, fileName }
    }

    // ISIN + WKN extrahieren: "ISIN (WKN)IE00B8GKDB10 (A1T8FV)" (pdf-parse klebt Label+Wert zusammen)
    const isinMatch = body.match(/ISIN\s*\(WKN\)[:\s]*([A-Z]{2}[A-Z0-9]{10})\s*\(([A-Z0-9]+)\)/i)
    const isin = isinMatch?.[1] || ''
    const wkn = isinMatch?.[2] || ''
    const name = securityName(body)

    // === Kauf / Verkauf ===
    if (isOrder && !isDividende) {
      // Nominale: "NominaleStück0,78052" (kein Space!)
      const qtyMatch = body.match(/Nominale\s*(?:Stück\s*)?([\d.]+,\d+|[\d.]+)/)
      // Kurs: "KursEUR64,06" oder "Kurs (Festpreisgeschäft)EUR128,16"
      const priceMatch = body.match(/Kurs\s*(?:\([^)]*\))?\s*EUR\s*([\d.]+,\d+|[\d.]+)/)
      // Datum: "Ausführungstag/ -zeit16.06.2025um 09:04:14 Uhr"
      const dateMatch = body.match(/Ausführungstag[\s\S]*?(\d{2}\.\d{2}\.\d{4})/)
      // Kurswert: "KurswertEUR50,00"
      const totalMatch = body.match(/Kurswert\s*EUR\s*([\d.]+,\d+|[\d.]+)/)
      // Endbetrag: "Endbetrag zu Ihren LastenEUR50,00"
      const endAmountMatch = body.match(/Endbetrag\s+zu\s+Ihren\s+(Lasten|Gunsten)\s*EUR\s*([\d.]+,\d+|[\d.]+)/)
      // Handelsplatz: "HandelsplatzXetra" oder "HandelsplatzDirektgeschäft Inl."
      const exchangeMatch = body.match(/Handelsplatz\s*([A-Za-zÄÖÜ][^\n]*)/)
      // Ordernummer: "Ordernummer392492693.001"
      const orderNumber = body.match(/Ordernummer\s*([\d.]+)/)?.[1] || ''

      // Kauf oder Verkauf: laut Titel, sonst laut Richtung des Endbetrags
      const title = (orderTitle?.[1] || '').trim()
      const isVerkauf = /^Verkauf/i.test(title) || (!/^Kauf/i.test(title) && endAmountMatch?.[1] === 'Gunsten')

      const quantity = parseGermanNumber(qtyMatch?.[1] || '')
      const price = parseGermanNumber(priceMatch?.[1] || '')
      const totalValue = parseGermanNumber(totalMatch?.[1] || '')
      const endAmount = parseGermanNumber(endAmountMatch?.[2] || '')
      const date = parseGermanDate(dateMatch?.[1] || '')

      if (!isin || !date || quantity <= 0 || price <= 0) {
        errors.push(`${fileName}: Kauf/Verkauf — unvollständig (ISIN=${isin}, date=${date}, qty=${quantity}, price=${price})`)
      } else {
        // Gebühr und Steuer landen zusammen in fees; die Notiz nennt die Steuer,
        // daran trennt lib/portfolio/cashFlows sie wieder ("Steuern 12.34€")
        const costs = orderCosts(body, isVerkauf, totalValue, endAmount)
        const kind = isVerkauf
          ? 'Verkauf'
          : /Sparplan/i.test(title)
            ? 'Sparplan-Kauf'
            : /Wiederanlage/i.test(title)
              ? 'Kauf aus Wiederanlage der Ausschüttung'
              : 'Kauf'
        transactions.push({
          type: isVerkauf ? 'sell' : 'buy',
          name: name || isin,
          isin,
          wkn,
          quantity,
          price,
          totalValue,
          fees: costs.total,
          endAmount,
          date,
          currency: 'EUR',
          exchange: exchangeMatch?.[1]?.trim() || 'XETRA',
          notes: `ING-Import · ${kind}${
            costs.fee > 0 ? ` · Gebühren ${costs.fee.toFixed(2)}€` : ''
          }${costs.tax > 0 ? ` · Steuern ${costs.tax.toFixed(2)}€` : ''}`,
          externalId: orderNumber ? `ing:order:${orderNumber}` : undefined,
          sourceFile: fileName,
        })
      }
    }

    // === Dividende / Ertragsgutschrift ===
    if (isDividende) {
      // Nominale: "Nominale88,40227 Stück"
      const qtyMatch = body.match(/Nominale\s*([\d.]+,\d+|[\d.]+)\s*Stück/)
      // Ex-Tag oder Zahltag — wir nutzen Zahltag als "Datum" (Buchungstag)
      const dateMatch = body.match(/Zahltag\s*(\d{2}\.\d{2}\.\d{4})/) || body.match(/Ex-Tag\s*(\d{2}\.\d{2}\.\d{4})/)
      // Gutgeschriebener Betrag in EUR, nach Steuern (bei USD-Ausschüttungen umgerechnet)
      const totalEurMatch = body.match(/Gesamtbetrag\s+zu\s+Ihren\s+Gunsten\s*EUR\s*([\d.]+,\d+|[\d.]+)/)
      // Fallback: manchmal nur "Brutto EUR ..."
      const bruttoEurMatch = !totalEurMatch ? body.match(/Brutto\s*EUR\s*([\d.]+,\d+|[\d.]+)/) : null

      const quantity = parseGermanNumber(qtyMatch?.[1] || '')
      const totalEur = parseGermanNumber(totalEurMatch?.[1] || bruttoEurMatch?.[1] || '')
      const date = parseGermanDate(dateMatch?.[1] || '')
      // Einbehaltene Steuern nur, wenn der gebuchte Betrag der Nettobetrag ist.
      // Die Notiz nennt sie, daran rechnet lib/portfolio/taxes auf brutto zurück.
      const tax = totalEurMatch ? withheldTaxes(body) : 0

      if (!isin || !date || totalEur <= 0) {
        errors.push(`${fileName}: Dividende — unvollständig (ISIN=${isin}, date=${date}, total=${totalEur})`)
      } else {
        transactions.push({
          type: 'dividend',
          name: name || isin,
          isin,
          wkn,
          quantity: quantity > 0 ? quantity : 1,
          price: quantity > 0 ? totalEur / quantity : totalEur,
          totalValue: totalEur,
          fees: 0,
          endAmount: totalEur,
          date,
          currency: 'EUR',
          exchange: '',
          notes: `ING-Import · Dividende${
            quantity > 0 ? ` · ${quantity.toLocaleString('de-DE', { maximumFractionDigits: 6 })} Stk.` : ''
          }${tax > 0 ? ` · Steuern ${tax.toFixed(2)}€` : ''}`,
          externalId: `ing:dividend:${isin}:${date}:${totalEur.toFixed(2)}:${quantity}`,
          sourceFile: fileName,
        })
      }
    }

    // === Depotübertrag (Eingang / Ausgang) ===
    // Ein PDF kann MEHRERE Positionen enthalten (z.B. 147 Stk. A + 86 Stk. B).
    // Format pro Position (Stück, Schlusstag, Auftragsnummer und Name kleben zusammen):
    //   "147,00Stück17.10.20240023886680VanguardFTSEAll-WorldU.ETF
    //    Registered Shares USD Dis.oN
    //    ISIN (WKN):IE00B3RBWM25 (A1JX52)
    //    WertpapierrechnungGroßbritannien"
    if (isTransferIn || isTransferOut) {
      const positionRegex = /([\d.]+,\d+|\d+)\s*Stück[\s\S]{0,50}?(\d{2}\.\d{2}\.\d{4})(\d{6,12})?([^\n]*)[\s\S]{0,400}?ISIN\s*\(WKN\)[:\s]*([A-Z]{2}[A-Z0-9]{10})\s*\(([A-Z0-9]+)\)/gi
      const positions: Array<{ qty: number; date: string; order: string; name: string; isin: string; wkn: string }> = []
      let pm: RegExpExecArray | null
      while ((pm = positionRegex.exec(body)) !== null) {
        const qty = parseGermanNumber(pm[1])
        const d = parseGermanDate(pm[2])
        if (qty > 0 && d && pm[5]) {
          positions.push({ qty, date: d, order: pm[3] || '', name: (pm[4] || '').trim(), isin: pm[5], wkn: pm[6] || '' })
        }
      }

      if (positions.length === 0) {
        errors.push(`${fileName}: Depotübertrag — keine Positionen erkannt`)
      } else {
        for (const pos of positions) {
          const direction = isTransferIn ? 'transfer_in' : 'transfer_out'
          transactions.push({
            type: direction,
            name: pos.name || pos.isin,
            isin: pos.isin,
            wkn: pos.wkn,
            quantity: pos.qty,
            price: 0, // ING-Depotüberträge enthalten keinen Kurs — wird im Import-Flow via
            totalValue: 0, // historischem Marktpreis am Transfer-Datum nachgezogen.
            fees: 0,
            endAmount: 0,
            date: pos.date,
            currency: 'EUR',
            exchange: '',
            notes: `ING-Import · ${isTransferIn ? 'Depotübertrag (Eingang)' : 'Depotübertrag (Ausgang)'} · Anschaffungsdaten werden separat übermittelt`,
            isFromTransfer: true,
            externalId: `ing:${direction}:${pos.order || pos.date}:${pos.isin}:${pos.qty}`,
            sourceFile: fileName,
          })
        }
      }
    }

    // Wenn wir nichts erkannt haben: nicht unterstützter Dokumenttyp
    if (transactions.length === 0 && errors.length === 0) {
      errors.push(`${fileName}: Kein unterstützter ING-Dokumenttyp erkannt (ggf. Depotauszug, Kontoauszug oder Kostenaufstellung — nicht importierbar)`)
    }
  } catch (err) {
    errors.push(`${fileName}: Parser-Fehler — ${err instanceof Error ? err.message : String(err)}`)
  }

  return { transactions, errors, fileName }
}
