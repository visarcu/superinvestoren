// src/lib/wealth/valuation.ts
//
// Wert eines Eintrags an einem beliebigen Tag und daraus der Vermögensverlauf.
//
// Grundlage sind feste Stände (Valuation) und Buchungen. Für einen Tag gilt der
// letzte feste Stand davor plus die Buchungen seitdem, dieselbe Regel wie in der
// Datenbank (recalc_manual_asset). Liegt der Tag VOR dem ersten festen Stand,
// wird rückwärts gerechnet: Stand minus die Buchungen dazwischen. So ergibt ein
// einziger Umsatz-Import samt heutigem Kontostand den ganzen Verlauf. Einträge ganz
// ohne Buchungen (Haus, Auto, Gold) verlaufen zwischen zwei Ständen gerade.

import { addDays, daysBetween, toTime } from './dates'
import { classOf, type Booking, type Valuation, type WealthAsset, type WealthClass } from './types'

/** Restschuld nach n vollen Monaten: Zinsen dazu, Rate ab, nie unter null */
export function amortize(balance: number, yearlyRatePct: number, payment: number, months: number): number {
  let rest = balance
  const monthlyRate = yearlyRatePct / 100 / 12
  for (let i = 0; i < months && rest > 0; i++) rest = Math.max(0, rest * (1 + monthlyRate) - payment)
  return rest
}

/** Volle Monate zwischen zwei Tagen */
function fullMonths(from: string, to: string): number {
  const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7))
  return Math.max(0, Number(to.slice(8, 10)) < Number(from.slice(8, 10)) ? months - 1 : months)
}

/** Monate bis zur Null, oder null, wenn die Rate nicht einmal die Zinsen deckt */
export function monthsToPayoff(balance: number, yearlyRatePct: number, payment: number): number | null {
  if (balance <= 0) return 0
  if (payment <= 0 || payment <= (balance * yearlyRatePct) / 100 / 12) return null
  let rest = balance
  const monthlyRate = yearlyRatePct / 100 / 12
  for (let month = 1; month <= 1200; month++) {
    rest = rest * (1 + monthlyRate) - payment
    if (rest <= 0.005) return month
  }
  return null
}

/** Zeitpunkte vergleichen. Postgres liefert Mikrosekunden, Date.parse nur Millisekunden. */
function beforeStamp(a: string, b: string): boolean {
  const diff = Date.parse(a) - Date.parse(b)
  if (diff !== 0) return diff < 0
  const micros = (stamp: string) => (stamp.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0')
  return micros(a) < micros(b)
}

export interface AssetTimeline {
  asset: WealthAsset
  /** Ab diesem Tag gibt es echte Angaben; davor gilt der erste bekannte Stand */
  firstKnown: string
  /** Letzter Tag mit einer Angabe (fester Stand oder Buchung) */
  lastKnown: string
  valueAt: (date: string) => number
}

export function buildTimeline(asset: WealthAsset, valuations: Valuation[], bookings: Booking[]): AssetTimeline {
  const marks = [...valuations].sort((a, b) => a.date.localeCompare(b.date))
  const entries = [...bookings].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.created_at === b.created_at ? 0 : beforeStamp(a.created_at, b.created_at) ? -1 : 1),
  )
  const prefix = [0]
  for (const entry of entries) prefix.push(prefix[prefix.length - 1] + entry.amount)

  /** Anzahl Buchungen bis einschließlich dieses Tages */
  const countUntil = (date: string) => {
    let low = 0
    let high = entries.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (entries[mid].date <= date) low = mid + 1
      else high = mid
    }
    return low
  }
  // Buchungen, die ein fester Stand schon enthält: davor, oder am selben Tag früher erfasst
  const offsets = marks.map(mark => {
    let count = countUntil(addDays(mark.date, -1))
    while (count < entries.length && entries[count].date === mark.date && beforeStamp(entries[count].created_at, mark.recorded_at)) count++
    return count
  })

  const created = asset.created_at.slice(0, 10)
  const known = [marks[0]?.date, entries[0]?.date, asset.purchase_date].filter((d): d is string => !!d).sort()
  const last = [marks[marks.length - 1]?.date, entries[entries.length - 1]?.date].filter((d): d is string => !!d).sort()
  const hasPlan = asset.category === 'kredit' && !!asset.monthly_payment && asset.monthly_payment > 0

  const valueAt = (date: string): number => {
    if (asset.closed_on && date >= asset.closed_on) return 0
    if (asset.purchase_date && date < asset.purchase_date) return 0
    const booked = prefix[countUntil(date)]
    if (marks.length === 0) return booked
    let index = marks.length - 1
    while (index > 0 && marks[index].date > date) index--
    const mark = marks[index]
    const next = marks[index + 1]
    // Ohne Buchungen ist zwischen zwei Ständen nichts bekannt: gerade verbinden,
    // sonst stiege ein Hauswert an dem Tag, an dem er neu eingetragen wurde
    if (next && date > mark.date && entries.length === 0) {
      const share = daysBetween(mark.date, date) / daysBetween(mark.date, next.date)
      return mark.value + (next.value - mark.value) * share
    }
    const value = mark.value + booked - prefix[offsets[index]]
    // Kredit mit Rate: seit dem letzten Stand läuft der Tilgungsplan weiter,
    // außer der Nutzer bucht die Tilgung selbst
    if (hasPlan && date > mark.date && booked === prefix[offsets[index]]) {
      return amortize(value, asset.interest_rate ?? 0, asset.monthly_payment!, fullMonths(mark.date, date))
    }
    return value
  }

  return { asset, firstKnown: known[0] ?? created, lastKnown: last[last.length - 1] ?? created, valueAt }
}

// ---------------------------------------------------------------------------
// Vermögensverlauf
// ---------------------------------------------------------------------------

export interface DepotPoint {
  date: string
  value: number
}

export interface NetWorthPoint {
  date: string
  /** Summe der Klassen minus Schulden */
  net: number
  /** Kredite, positiv */
  debt: number
  depots: number
  konten: number
  sachwerte: number
  alternativ: number
}

/** Tage für das Diagramm: gleichmäßiger Abstand, letzter Punkt ist immer `to` */
export function sampleDates(from: string, to: string, maxPoints = 180): string[] {
  const days = Math.max(0, daysBetween(from, to))
  const step = Math.max(1, Math.ceil(days / maxPoints))
  const dates: string[] = []
  for (let offset = days; offset >= 0; offset -= step) dates.push(addDays(to, -offset))
  if (dates[0] !== from && days > 0) dates.unshift(from)
  if (dates[dates.length - 1] !== to) dates.push(to)
  return dates
}

/**
 * Depotwert an einem Tag aus der Reihe von /api/portfolio-history: letzter Punkt
 * davor, dazwischen gerade verbunden (die Reihe ist ausgedünnt). Vor dem ersten
 * Punkt gab es das Depot nicht.
 */
export function depotValueAt(points: DepotPoint[], date: string): number {
  if (points.length === 0 || date < points[0].date) return 0
  let low = 0
  let high = points.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (points[mid].date <= date) low = mid
    else high = mid - 1
  }
  const current = points[low]
  const next = points[low + 1]
  if (!next || current.date === date) return current.value
  const share = (toTime(date) - toTime(current.date)) / (toTime(next.date) - toTime(current.date))
  return current.value + (next.value - current.value) * share
}

export function netWorthAt(timelines: AssetTimeline[], depotValue: number, date: string): NetWorthPoint {
  const point: NetWorthPoint = { date, net: 0, debt: 0, depots: depotValue, konten: 0, sachwerte: 0, alternativ: 0 }
  for (const timeline of timelines) {
    const value = timeline.valueAt(date)
    const group = classOf(timeline.asset.category)
    if (group === 'schulden') point.debt += value
    else point[group] += value
  }
  point.net = point.depots + point.konten + point.sachwerte + point.alternativ - point.debt
  return point
}

/**
 * Verlauf des Nettovermögens. `depotPoints` kommt aus /api/portfolio-history,
 * der letzte Punkt ist immer der heutige Stand (`depotLive`). Ein Wertpapierkredit
 * hat keinen Verlauf und zählt mit seinem heutigen Betrag, seit es die Depots gibt.
 */
export function netWorthSeries(input: {
  timelines: AssetTimeline[]
  depotPoints: DepotPoint[]
  depotLive: number
  credit: number
  from: string
  to: string
  maxPoints?: number
}): NetWorthPoint[] {
  const { timelines, depotPoints, depotLive, credit, from, to } = input
  const history = depotPoints.filter(point => point.date < to)
  const since = history[0]?.date ?? to
  const points = history.length > 0 ? [...history, { date: to, value: depotLive }] : []
  return sampleDates(from, to, input.maxPoints).map(date => {
    const point = netWorthAt(timelines, date === to ? depotLive : depotValueAt(points, date), date)
    if (credit > 0 && (date === to || date >= since)) {
      point.debt += credit
      point.net -= credit
    }
    return point
  })
}

/** Was hat das Vermögen zwischen zwei Punkten verändert? Summe der Teile = Differenz. */
export function explainChange(from: NetWorthPoint, to: NetWorthPoint): { key: WealthClass | 'schulden'; amount: number }[] {
  return [
    { key: 'depots' as const, amount: to.depots - from.depots },
    { key: 'konten' as const, amount: to.konten - from.konten },
    { key: 'sachwerte' as const, amount: to.sachwerte - from.sachwerte },
    { key: 'alternativ' as const, amount: to.alternativ - from.alternativ },
    { key: 'schulden' as const, amount: from.debt - to.debt },
  ].filter(part => Math.abs(part.amount) >= 0.005)
}
