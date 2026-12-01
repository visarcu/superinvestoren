// src/components/stock/format.ts
// Zahlen, Daten und Namen für die Aktienseite, durchgehend im deutschen Format.
// Reine Funktionen ohne React, damit Chart, Spalte und Kennzahlen dieselbe
// Schreibweise nutzen ("27,6 %", "478,8 Mrd. $", echtes Minuszeichen).

const NBSP = ' '
const MINUS = '−'

const formatters: Record<number, Intl.NumberFormat> = {}
function formatter(digits: number): Intl.NumberFormat {
  if (!formatters[digits]) {
    formatters[digits] = new Intl.NumberFormat('de-DE', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
  }
  return formatters[digits]
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Zahl mit festen Nachkommastellen; optional mit Pluszeichen. Fehlende Werte als Halbgeviertstrich. */
export function num(value: number | null | undefined, digits = 2, sign = false): string {
  if (!isNumber(value)) return '–'
  const rounded = Number(Math.abs(value).toFixed(digits))
  const body = formatter(digits).format(rounded)
  if (rounded === 0) return body
  return (value < 0 ? MINUS : sign ? '+' : '') + body
}

export function pct(value: number | null | undefined, digits = 1, sign = false): string {
  return isNumber(value) ? `${num(value, digits, sign)}${NBSP}%` : '–'
}

/** Betrag je Aktie oder Kurs: "354,92 $" */
export function money(value: number | null | undefined, symbol = '$', digits = 2, sign = false): string {
  return isNumber(value) ? `${num(value, digits, sign)}${NBSP}${symbol}` : '–'
}

/** Große Beträge: "5,16 Bio. $", "478,8 Mrd. $", "18,8 Mio. $", "833 Tsd. $" */
export function big(value: number | null | undefined, unit: string | null = '$', sign = false): string {
  if (!isNumber(value)) return '–'
  const abs = Math.abs(value)
  let body: string
  if (abs >= 1e12) body = `${num(value / 1e12, 2, sign)}${NBSP}Bio.`
  else if (abs >= 1e9) body = `${num(value / 1e9, 1, sign)}${NBSP}Mrd.`
  else if (abs >= 1e6) body = `${num(value / 1e6, 1, sign)}${NBSP}Mio.`
  else if (abs >= 1e3) body = `${num(value / 1e3, 0, sign)}${NBSP}Tsd.`
  else body = num(value, 0, sign)
  return unit ? `${body}${NBSP}${unit}` : body
}

export const integer = (value: number): string => formatter(0).format(value)

const CURRENCY_NAMES: Record<string, string> = {
  USD: 'US-Dollar', EUR: 'Euro', GBP: 'Pfund', CHF: 'Franken', JPY: 'Yen', CAD: 'kanadischen Dollar',
  DKK: 'dänischen Kronen', SEK: 'schwedischen Kronen', NOK: 'norwegischen Kronen',
}
/** Währung im Satz "Angaben in …": "US-Dollar", "Euro"; unbekannte Codes bleiben stehen */
export const currencyName = (code: string): string => CURRENCY_NAMES[code] ?? code

// ── Datum ───────────────────────────────────────────────────────────────────
const DAY_MS = 86_400_000
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
export const MONTHS_LONG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
export const WEEKDAYS_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']

/** Tagesnummer seit 1970 (UTC), damit die Zeitachse rechnen kann */
export function isoToDay(iso: string): number {
  return Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY_MS)
}
export function dayToIso(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10)
}
export function dateDE(iso: string | null | undefined): string {
  if (!iso || iso.length < 10) return '–'
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
}
/** "10.11. bis 17.11.2026" oder ein einzelnes Datum */
export function daySpanDE(from: number, to: number): string {
  const a = dayToIso(from)
  const b = dayToIso(to)
  return from === to ? dateDE(a) : `${a.slice(8, 10)}.${a.slice(5, 7)}. bis ${dateDE(b)}`
}

/**
 * Manche Quellen liefern MM/TT/JJJJ statt JJJJ-MM-TT (Kongress-Meldungen).
 * Ohne Umrechnung fallen solche Einträge beim Datumsvergleich weg.
 */
export function toIsoDate(value: string | null | undefined): string | null {
  if (!value) return null
  const us = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value)
  if (us) return `${us[3]}-${us[1]}-${us[2]}`
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null
}

// ── Namen und Spannen ───────────────────────────────────────────────────────
const titleCase = (text: string): string =>
  text.toLowerCase().replace(/(^|[\s'-])([a-zäöü])/g, (_, before: string, letter: string) => before + letter.toUpperCase())

/** SEC schreibt "LEVINSON ARTHUR D": für die Anzeige "Arthur D. Levinson" */
export function insiderDisplayName(raw: string): string {
  const parts = raw.trim().split(/\s+/)
  if (parts.length < 2) return titleCase(raw)
  const [last, ...given] = parts
  const first = given.map(token => (/^[A-Za-z]$/.test(token) ? `${token.toUpperCase()}.` : titleCase(token)))
  return `${first.join(' ')} ${titleCase(last)}`
}

/** "Ken Fisher - Fisher Asset Management Llc" wird "Ken Fisher" */
export function investorPerson(name: string): string {
  const person = name.split(/\s[-–]\s/)[0].trim()
  return /^[a-z]+$/.test(person) ? person[0].toUpperCase() + person.slice(1) : person
}

export function cleanPersonName(name: string): string {
  return name
    .replace(/[,.;]+$/g, '')
    .split(/\s+/)
    .filter((token, index, all) => index === 0 || token !== all[index - 1])
    .join(' ')
}

/** "15K–50K $" aus den Kongress-Meldungen wird "15–50 Tsd. $" */
export function amountRangeDE(range: string | null | undefined): string {
  const match = /^(\d+(?:[.,]\d+)?)([KM])\s*[–-]\s*(\d+(?:[.,]\d+)?)([KM])/.exec(range || '')
  if (!match) return range || '–'
  const unit = (letter: string) => (letter === 'M' ? 'Mio.' : 'Tsd.')
  if (match[2] === match[4]) return `${match[1]}–${match[3]}${NBSP}${unit(match[2])}${NBSP}$`
  return `${match[1]}${NBSP}${unit(match[2])} bis ${match[3]}${NBSP}${unit(match[4])}${NBSP}$`
}

// ── Achsen ──────────────────────────────────────────────────────────────────
export const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

export function niceTicks(lo: number, hi: number, count: number): { ticks: number[]; step: number } {
  const span = hi - lo || Math.abs(hi) || 1
  const raw = span / count
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)))
  const normalized = raw / magnitude
  const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude
  const ticks: number[] = []
  for (let value = Math.ceil(lo / step - 1e-9) * step; value <= hi + step * 1e-9; value += step) {
    ticks.push(Number(value.toPrecision(12)))
  }
  return { ticks, step }
}
