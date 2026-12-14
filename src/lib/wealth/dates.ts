// src/lib/wealth/dates.ts
// Rechnen mit YYYY-MM-DD ohne Zeitzonen-Fallen (alles in UTC-Mitternacht).

const DAY = 86_400_000

export function toTime(iso: string): number {
  return Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)
}

export function fromTime(time: number): string {
  return new Date(time).toISOString().slice(0, 10)
}

export function addDays(iso: string, days: number): string {
  return fromTime(toTime(iso) + days * DAY)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toTime(to) - toTime(from)) / DAY)
}

/** Gleicher Tag in n Monaten, in kürzeren Monaten der letzte Tag */
export function addMonths(iso: string, months: number, anchorDay = Number(iso.slice(8, 10))): string {
  const year = Number(iso.slice(0, 4))
  const month = Number(iso.slice(5, 7)) - 1 + months
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return fromTime(Date.UTC(year, month, Math.min(anchorDay, lastDay)))
}

/** "2026-12" */
export function monthOf(iso: string): string {
  return iso.slice(0, 7)
}

/** "2026-12" plus n Monate */
export function shiftMonth(month: string, offset: number): string {
  return addMonths(`${month}-01`, offset).slice(0, 7)
}

export function monthEnd(month: string): string {
  return addDays(`${shiftMonth(month, 1)}-01`, -1)
}

/** Alle Monate von–bis, beide eingeschlossen */
export function monthRange(from: string, to: string): string[] {
  const months: string[] = []
  for (let month = from; month <= to && months.length < 1200; month = shiftMonth(month, 1)) months.push(month)
  return months
}

const MONTHS_LONG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']

/** "2026-12" → "Dezember 2026" */
export function monthLabel(month: string): string {
  return `${MONTHS_LONG[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
}

/** "2026-12" → "Dez 26" */
export function monthLabelShort(month: string): string {
  return `${MONTHS_SHORT[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`
}

/** "2026-12-11" → "11.12.2026" */
export function formatDay(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
}

/** "11. Dezember", mit Jahr, wenn es nicht das laufende ist */
export function formatDayLong(iso: string, today: string): string {
  const label = `${Number(iso.slice(8, 10))}. ${MONTHS_LONG[Number(iso.slice(5, 7)) - 1]}`
  return iso.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${iso.slice(0, 4)}`
}

export function monthNumberFromName(name: string): number | null {
  const key = name.toLowerCase().replace('ä', 'a').slice(0, 3)
  const index = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'].indexOf(key)
  return index >= 0 ? index + 1 : null
}

export function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1950 || year > 2100) return null
  const time = Date.UTC(year, month - 1, day)
  const date = new Date(time)
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? fromTime(time) : null
}
