// src/lib/wealth/cashflow.ts
//
// Auswertungen über Buchungen: Monate, Kategorien, Fixkosten, Ausblick.

import { addDays, addMonths, daysBetween, monthOf, monthRange, shiftMonth } from './dates'
import { bookingTitle, categoryOf, merchantKey, type CashflowCategory } from './categories'
import type { Booking, RecurringInterval, RecurringRule } from './types'

export interface MonthFlow {
  month: string
  income: number
  expenses: number
  /** Einnahmen minus Ausgaben */
  net: number
  count: number
}

/** Eine Gutschrift in einer Ausgaben-Kategorie mindert die Ausgaben (Retoure), nicht umgekehrt */
export function monthlyFlows(bookings: Booking[], from: string, to: string): MonthFlow[] {
  const byMonth = new Map<string, MonthFlow>(
    monthRange(from, to).map(month => [month, { month, income: 0, expenses: 0, net: 0, count: 0 }]),
  )
  for (const booking of bookings) {
    const flow = byMonth.get(monthOf(booking.date))
    if (!flow) continue
    const { group } = categoryOf(booking)
    if (group === 'neutral') continue
    if (group === 'income') flow.income += booking.amount
    else flow.expenses -= booking.amount
    flow.net += booking.amount
    flow.count++
  }
  return [...byMonth.values()]
}

export interface CategoryTotal {
  category: CashflowCategory
  /** Positiv: Einnahme bei Einnahmen, Ausgabe bei Ausgaben */
  total: number
  count: number
}

export function categoryTotals(bookings: Booking[], group: 'income' | 'expense'): CategoryTotal[] {
  const totals = new Map<string, CategoryTotal>()
  for (const booking of bookings) {
    const category = categoryOf(booking)
    if (category.group !== group) continue
    const entry = totals.get(category.key) ?? { category, total: 0, count: 0 }
    entry.total += group === 'income' ? booking.amount : -booking.amount
    entry.count++
    totals.set(category.key, entry)
  }
  return [...totals.values()].sort((a, b) => b.total - a.total)
}

/** Anteil der Einnahmen, der übrig bleibt. null ohne Einnahmen. */
export function savingsRate(income: number, expenses: number): number | null {
  return income > 0 ? ((income - expenses) / income) * 100 : null
}

/** Monatsschnitt über volle Monate mit Buchungen vor `month`; höchstens `count` Monate */
export function averageFlow(flows: MonthFlow[], month: string, count = 12): { income: number; expenses: number; months: number } | null {
  const firstWithData = flows.find(flow => flow.count > 0)?.month
  if (!firstWithData) return null
  // Der erste Monat ist meist angeschnitten (Export beginnt mittendrin)
  const usable = flows.filter(flow => flow.month > firstWithData && flow.month < month).slice(-count)
  if (usable.length === 0) return null
  const sum = (pick: (flow: MonthFlow) => number) => usable.reduce((total, flow) => total + pick(flow), 0) / usable.length
  return { income: sum(flow => flow.income), expenses: sum(flow => flow.expenses), months: usable.length }
}

// ---------------------------------------------------------------------------
// Fixkosten: wiederkehrende Buchungen erkennen
// ---------------------------------------------------------------------------

export interface RecurringItem {
  key: string
  label: string
  category: CashflowCategory
  /** Üblicher Betrag je Buchung, mit Vorzeichen */
  amount: number
  interval: RecurringInterval
  /** Auf den Monat umgelegt, mit Vorzeichen */
  perMonth: number
  lastDate: string
  nextDate: string
  count: number
  assetId: string
  /** Vom Nutzer als Regel angelegt, sonst aus den Buchungen erkannt */
  ruleId: string | null
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const INTERVAL_WINDOWS: { interval: RecurringInterval; min: number; max: number; needed: number }[] = [
  { interval: 1, min: 26, max: 35, needed: 3 },
  { interval: 2, min: 55, max: 67, needed: 3 },
  { interval: 3, min: 84, max: 98, needed: 3 },
  { interval: 6, min: 172, max: 192, needed: 3 },
  { interval: 12, min: 350, max: 380, needed: 2 },
]

/** Kategorien, in denen regelmäßige Besuche keine Verpflichtung sind */
const NOT_FIXED = new Set(['lebensmittel', 'gastro', 'shopping', 'bargeld', 'umbuchung'])

export function detectRecurring(bookings: Booking[], rules: RecurringRule[], today: string): RecurringItem[] {
  const items: RecurringItem[] = rules
    .filter(rule => !rule.end_date || rule.next_date <= rule.end_date)
    .map(rule => {
      const own = bookings.filter(booking => booking.recurring_id === rule.id)
      return {
        key: `rule-${rule.id}`,
        label: rule.description,
        category: categoryOf({ category: rule.category, amount: rule.amount, kind: 'buchung' }),
        amount: rule.amount,
        interval: rule.interval_months,
        perMonth: rule.amount / rule.interval_months,
        lastDate: own.reduce((latest, booking) => (booking.date > latest ? booking.date : latest), ''),
        nextDate: rule.next_date,
        count: own.length,
        assetId: rule.asset_id,
        ruleId: rule.id,
      }
    })

  const groups = new Map<string, Booking[]>()
  for (const booking of bookings) {
    if (booking.recurring_id || booking.kind === 'umbuchung') continue
    const merchant = merchantKey(booking.counterparty, booking.description)
    if (!merchant || NOT_FIXED.has(categoryOf(booking).key)) continue
    const key = `${booking.asset_id}|${merchant}|${booking.amount > 0 ? '+' : '-'}`
    const list = groups.get(key)
    if (list) list.push(booking)
    else groups.set(key, [booking])
  }

  for (const [key, all] of groups) {
    const sorted = [...all].sort((a, b) => a.date.localeCompare(b.date)).slice(-13)
    if (sorted.length < 2) continue
    const gaps = sorted.slice(1).map((booking, i) => daysBetween(sorted[i].date, booking.date))
    const window = INTERVAL_WINDOWS.find(w => {
      const gap = median(gaps)
      return gap >= w.min && gap <= w.max
    })
    if (!window || sorted.length < window.needed) continue
    // Die meisten Abstände müssen passen, sonst ist der Median Zufall
    const regular = gaps.filter(gap => gap >= window.min - 4 && gap <= window.max + 6).length
    if (regular / gaps.length < 0.7) continue
    const recent = sorted.slice(-3).map(booking => booking.amount)
    const amount = median(recent)
    const spread = Math.max(...recent.map(value => Math.abs(value - amount))) / Math.abs(amount)
    if (spread > 0.35) continue
    const last = sorted[sorted.length - 1]
    // Seit mehr als anderthalb Abständen nichts mehr: gekündigt
    if (daysBetween(last.date, today) > window.interval * 30.5 * 1.5 + 5) continue
    let nextDate = addMonths(last.date, window.interval)
    if (nextDate < today) nextDate = today
    items.push({
      key,
      label: bookingTitle(last),
      category: categoryOf(last),
      amount,
      interval: window.interval,
      perMonth: amount / window.interval,
      lastDate: last.date,
      nextDate,
      count: all.length,
      assetId: last.asset_id,
      ruleId: null,
    })
  }
  return items.sort((a, b) => Math.abs(b.perMonth) - Math.abs(a.perMonth))
}

export interface UpcomingEntry {
  date: string
  item: RecurringItem
}

/** Erwartete Buchungen nach heute bis einschließlich `until` */
export function upcomingEntries(items: RecurringItem[], today: string, until: string): UpcomingEntry[] {
  const entries: UpcomingEntry[] = []
  for (const item of items) {
    let date = item.nextDate
    for (let guard = 0; date <= until && guard < 40; guard++) {
      if (date >= today) entries.push({ date, item })
      date = addMonths(date, item.interval)
    }
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date) || Math.abs(b.item.amount) - Math.abs(a.item.amount))
}

// ---------------------------------------------------------------------------
// Umbuchungen zwischen eigenen Konten
// ---------------------------------------------------------------------------

type TransferCandidate = Pick<Booking, 'id' | 'asset_id' | 'amount' | 'date' | 'category' | 'kind'>

/**
 * Paare "−500 hier, +500 dort" auf zwei eigenen Konten, höchstens drei Tage
 * auseinander. Nur Buchungen ohne erkannte Kategorie oder schon als Umbuchung
 * bzw. Sparen markiert: Eine Miete über 500 € bleibt eine Miete, auch wenn am
 * selben Tag 500 € aufs Tagesgeld gehen.
 */
export function findTransferPairs(bookings: TransferCandidate[]): [TransferCandidate, TransferCandidate][] {
  const open = bookings.filter(
    booking => booking.kind !== 'umbuchung' && (!booking.category || booking.category === 'umbuchung' || booking.category === 'sparen'),
  )
  const incoming = new Map<string, TransferCandidate[]>()
  for (const booking of open) {
    if (booking.amount <= 0) continue
    const key = booking.amount.toFixed(2)
    const list = incoming.get(key)
    if (list) list.push(booking)
    else incoming.set(key, [booking])
  }
  const used = new Set<string>()
  const pairs: [TransferCandidate, TransferCandidate][] = []
  for (const out of open) {
    if (out.amount >= 0) continue
    const match = (incoming.get((-out.amount).toFixed(2)) ?? [])
      .filter(entry => !used.has(entry.id) && entry.asset_id !== out.asset_id && Math.abs(daysBetween(out.date, entry.date)) <= 3)
      .sort((a, b) => Math.abs(daysBetween(out.date, a.date)) - Math.abs(daysBetween(out.date, b.date)))[0]
    if (!match) continue
    used.add(match.id)
    pairs.push([out, match])
  }
  return pairs
}

// ---------------------------------------------------------------------------
// Geldfluss (Sankey)
// ---------------------------------------------------------------------------

export interface FlowNode {
  key: string
  label: string
  amount: number
  kind: 'income' | 'expense' | 'rest' | 'reserve'
}

/**
 * Links, woher das Geld kam, rechts, wohin es ging. Beide Seiten sind gleich
 * groß: Bleibt etwas übrig, steht rechts "Übrig"; reichen die Einnahmen nicht,
 * steht links "Aus Rücklagen".
 */
export function moneyFlow(bookings: Booking[], maxPerSide = 8): { left: FlowNode[]; right: FlowNode[]; total: number } {
  const fold = (totals: CategoryTotal[], kind: 'income' | 'expense', rest: string): FlowNode[] => {
    const positive = totals.filter(entry => entry.total > 0.005)
    const shown = positive.length > maxPerSide ? positive.slice(0, maxPerSide - 1) : positive
    const nodes: FlowNode[] = shown.map(entry => ({ key: entry.category.key, label: entry.category.label, amount: entry.total, kind }))
    const folded = positive.slice(shown.length)
    if (folded.length > 0) nodes.push({ key: `${kind}-rest`, label: rest, amount: folded.reduce((sum, entry) => sum + entry.total, 0), kind })
    return nodes
  }
  const left = fold(categoryTotals(bookings, 'income'), 'income', 'Weitere Einnahmen')
  const right = fold(categoryTotals(bookings, 'expense'), 'expense', 'Weitere Ausgaben')
  const income = left.reduce((sum, node) => sum + node.amount, 0)
  const expenses = right.reduce((sum, node) => sum + node.amount, 0)
  if (income - expenses > 0.005) right.push({ key: 'uebrig', label: 'Übrig', amount: income - expenses, kind: 'rest' })
  if (expenses - income > 0.005) left.push({ key: 'ruecklagen', label: 'Aus Rücklagen', amount: expenses - income, kind: 'reserve' })
  return { left, right, total: Math.max(income, expenses) }
}
