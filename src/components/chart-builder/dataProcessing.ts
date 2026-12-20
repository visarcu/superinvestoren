// src/components/chart-builder/dataProcessing.ts
// Aus den Abschlüssen werden Perioden mit festem Schlüssel: "2025" oder
// "2025-Q3". Der Schlüssel kommt aus dem Stichtag, nicht aus dem Namen des
// Geschäftsjahres. So stehen Quartale in zeitlicher Reihenfolge, und Firmen mit
// verschobenem Geschäftsjahr (Apple endet im September, Microsoft im Juni)
// landen im selben Kalenderquartal. Maßgeblich ist das Quartal, in das die
// Mitte der Periode fällt (Stichtag minus 45 Tage).

import { big, dateDE, money, num, pct } from '@/components/stock/format'
import { currencySymbol } from '@/lib/displayFormat'
import { detectTickerCurrency } from '@/lib/fmp'
import { getMetricDefinition } from './metricRegistry'
import type {
  ActiveMetric,
  Balance,
  ChartBuilderState,
  FinancialSet,
  Flows,
  Granularity,
  MetricDefinition,
  MetricUnit,
  PricePoint,
  TimeRange,
  ViewMode,
} from './types'

const DAY_MS = 86_400_000

// ── Perioden ────────────────────────────────────────────────────────────────

export interface PeriodRow {
  key: string
  end: string
  flow: Flows | null
  year: Flows | null
  balance: Balance
}

const FLOW_FIELDS: Array<[keyof Flows, 'income' | 'cash', string[]]> = [
  ['revenue', 'income', ['revenue']],
  ['grossProfit', 'income', ['grossProfit']],
  ['operatingIncome', 'income', ['operatingIncome']],
  ['netIncome', 'income', ['netIncome']],
  ['ebitda', 'income', ['ebitda']],
  ['eps', 'income', ['epsdiluted', 'epsDiluted', 'eps']],
  ['incomeTax', 'income', ['incomeTaxExpense']],
  ['pretaxIncome', 'income', ['incomeBeforeTax']],
  ['operatingCashFlow', 'cash', ['operatingCashFlow', 'netCashProvidedByOperatingActivities']],
  ['freeCashFlow', 'cash', ['freeCashFlow']],
  ['capex', 'cash', ['capitalExpenditure', 'investmentsInPropertyPlantAndEquipment']],
]

/** Erster vorhandener Wert. Eine glatte Null steht bei FMP für "nicht gemeldet". */
function pick(row: Record<string, any> | undefined, fields: string[]): number | null {
  if (!row) return null
  for (const field of fields) {
    const value = row[field]
    if (typeof value === 'number' && Number.isFinite(value) && value !== 0) return value
  }
  return null
}

const isoOf = (row: Record<string, any>): string => String(row?.date ?? '').slice(0, 10)
const dayOf = (iso: string): number => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS)

/** Zeile mit gleichem Stichtag, sonst die nächste innerhalb von 20 Tagen */
function matchRow(rows: Record<string, any>[], iso: string): Record<string, any> | undefined {
  let best: Record<string, any> | undefined
  let bestGap = 21
  const day = dayOf(iso)
  for (const row of rows) {
    const gap = Math.abs(dayOf(isoOf(row)) - day)
    if (gap < bestGap) {
      best = row
      bestGap = gap
      if (gap === 0) break
    }
  }
  return best
}

export function periodKey(end: string, annual: boolean): string {
  const mid = new Date(Date.parse(`${end}T00:00:00Z`) - 45 * DAY_MS)
  const year = mid.getUTCFullYear()
  return annual ? String(year) : `${year}-Q${Math.floor(mid.getUTCMonth() / 3) + 1}`
}

/** Letzter Kalendertag der Periode */
export function periodCalendarEnd(key: string): string {
  const [year, quarter] = key.split('-Q')
  if (!quarter) return `${year}-12-31`
  const month = Number(quarter) * 3
  const last = new Date(Date.UTC(Number(year), month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(last).padStart(2, '0')}`
}

export function periodLabel(key: string, short = false): string {
  const [year, quarter] = key.split('-Q')
  if (!quarter) return year
  return short ? `Q${quarter} ${year.slice(2)}` : `Q${quarter} ${year}`
}

/** Hinweis, wenn der Stichtag der Firma vom Kalender abweicht ("GJ bis 25.01.2026") */
export function periodNote(key: string, end: string | null | undefined): string | null {
  if (!end) return null
  if (Math.abs(dayOf(end) - dayOf(periodCalendarEnd(key))) <= 10) return null
  return `${key.includes('-Q') ? 'Quartal' : 'GJ'} bis ${dateDE(end)}`
}

/** Vier Quartale, die lückenlos aufeinander folgen (Abstand je 70 bis 110 Tage) */
function consecutive(ends: string[]): boolean {
  for (let i = 1; i < ends.length; i++) {
    const gap = dayOf(ends[i]) - dayOf(ends[i - 1])
    if (gap < 70 || gap > 110) return false
  }
  return true
}

function sumFlows(window: Flows[]): Flows {
  const out = {} as Flows
  for (const [field] of FLOW_FIELDS) {
    let total = 0
    let complete = true
    for (const flows of window) {
      const value = flows[field]
      if (value == null) { complete = false; break }
      total += value
    }
    out[field] = complete ? total : null
  }
  return out
}

/** Perioden einer Aktie, zeitlich aufsteigend */
export function buildPeriodRows(set: FinancialSet, granularity: Granularity): PeriodRow[] {
  const annual = granularity === 'annual'
  const income = [...set.incomeStatements].filter(r => isoOf(r)).sort((a, b) => isoOf(a).localeCompare(isoOf(b)))
  const base = income.map(row => {
    const end = isoOf(row)
    const cash = matchRow(set.cashFlows, end)
    const sheet = matchRow(set.balanceSheets, end)
    const metrics = matchRow(set.keyMetrics, end)
    const flows = {} as Flows
    for (const [field, source, names] of FLOW_FIELDS) flows[field] = pick(source === 'income' ? row : cash, names)
    const balance: Balance = {
      equity: pick(sheet, ['totalStockholdersEquity', 'totalEquity']),
      totalAssets: pick(sheet, ['totalAssets']),
      totalDebt: pick(sheet, ['totalDebt']),
      cash: pick(sheet, ['cashAndCashEquivalents', 'cashAndShortTermInvestments']),
      shares: pick(row, ['weightedAverageShsOutDil', 'weightedAverageShsOut']),
      marketCap: pick(metrics, ['marketCap']),
      enterpriseValue: pick(metrics, ['enterpriseValue']),
    }
    return { end, flows, balance }
  })

  const rows: PeriodRow[] = base.map((entry, index) => {
    let ttm: Flows | null = null
    if (!annual && index >= 3) {
      const window = base.slice(index - 3, index + 1)
      if (consecutive(window.map(w => w.end))) ttm = sumFlows(window.map(w => w.flows))
    }
    const flow = annual || granularity === 'quarterly' ? entry.flows : ttm
    const year = annual ? entry.flows : ttm
    return { key: periodKey(entry.end, annual), end: entry.end, flow, year, balance: entry.balance }
  })

  // Doppelte Schlüssel (Umstellung des Geschäftsjahres): die spätere Periode gilt
  const byKey = new Map<string, PeriodRow>()
  for (const row of rows) byKey.set(row.key, row)
  return Array.from(byKey.values())
}

/** Schlusskurs am Tag oder am letzten Handelstag davor, höchstens zehn Tage zurück */
export function closeOn(points: PricePoint[], iso: string): number | null {
  let lo = 0
  let hi = points.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].date <= iso) { found = mid; lo = mid + 1 } else hi = mid - 1
  }
  if (found < 0) return null
  return dayOf(iso) - dayOf(points[found].date) <= 10 ? points[found].close : null
}

// ── Zeitraum ────────────────────────────────────────────────────────────────

export const RANGE_YEARS: Record<TimeRange, number> = { '1Y': 1, '3Y': 3, '5Y': 5, '10Y': 10, MAX: 20 }

/** Wie viele Jahre Abschlüsse geladen werden; Q-TTM braucht drei Quartale Vorlauf */
export function yearsToLoad(range: TimeRange): number {
  return range === 'MAX' ? 20 : RANGE_YEARS[range] + 1
}

/**
 * Sichtbare Perioden: N Jahre plus der Vergleichswert davor, also bei 1J fünf
 * Quartale (Q3 2025 bis Q3 2026) und bei 5J sechs Geschäftsjahre.
 */
function trimKeys(keys: string[], range: TimeRange, annual: boolean): string[] {
  if (range === 'MAX') return keys
  const years = RANGE_YEARS[range]
  const count = annual ? years + 1 : years * 4 + 1
  return keys.slice(-count)
}

function trimDates(dates: string[], range: TimeRange): string[] {
  if (range === 'MAX' || dates.length === 0) return dates
  const last = new Date(`${dates[dates.length - 1]}T00:00:00Z`)
  last.setUTCFullYear(last.getUTCFullYear() - RANGE_YEARS[range])
  const cutoff = last.toISOString().slice(0, 10)
  return dates.filter(d => d >= cutoff)
}

// ── Ansicht ─────────────────────────────────────────────────────────────────

export type PanelUnit = MetricUnit | 'change'

export interface AxisPoint {
  key: string
  label: string
  short: string
}

export interface SeriesView {
  id: string
  ticker: string
  metricKey: string
  def: MetricDefinition
  colorSlot: number
  /** Kennzeichnung der Kennzahl im Feld: Helligkeit bei Balken, Strichart bei Linien */
  styleIndex: number
  /** Darstellung: Balken oder Linie */
  mark: 'bar' | 'line'
  /** Werte wie berichtet, je Achsenpunkt */
  raw: Array<number | null>
  /** Gezeichnete Werte (bei "Veränderung" in Prozent seit Start) */
  values: Array<number | null>
  /** Stichtag der Firma je Achsenpunkt, für den Hinweis bei abweichendem Geschäftsjahr */
  ends: Array<string | null>
  symbol: string
  /** Grund, warum die Reihe fehlt (keine Daten, Startwert nicht positiv) */
  missing: string | null
}

export interface PanelView {
  unit: PanelUnit
  title: string
  series: SeriesView[]
}

export interface ChartView {
  daily: boolean
  axis: AxisPoint[]
  series: SeriesView[]
  panels: PanelView[]
}

const UNIT_ORDER: MetricUnit[] = ['money', 'perShare', 'price', 'pct', 'multiple', 'shares']

export function finKey(ticker: string, granularity: Granularity): string {
  return `${ticker}:${granularity === 'annual' ? 'annual' : 'quarterly'}`
}

function symbolFor(ticker: string, unit: MetricUnit, set: FinancialSet | undefined, isPrice: boolean): string {
  if (unit !== 'money' && unit !== 'perShare' && unit !== 'price') return ''
  const code = isPrice ? detectTickerCurrency(ticker) : set?.currency || detectTickerCurrency(ticker)
  return currencySymbol(code)
}

/** Reihenfolge der Kennzahlen, wie sie hinzugefügt wurden (bestimmt Strichart und Feldfolge) */
export function metricOrder(active: ActiveMetric[]): string[] {
  return Array.from(new Set(active.map(m => m.metricKey)))
}

/**
 * Kennzeichnung einer Kennzahl in ihrem Feld: die erste voll bzw. durchgezogen, weitere
 * heller bzw. gestrichelt. Gezählt wird nur innerhalb des Feldes (gleiche Einheit), bei
 * "Veränderung" teilen sich alle ein Feld.
 */
export function styleIndexFor(metricKey: string, order: string[], viewMode: ViewMode): number {
  const unit = getMetricDefinition(metricKey)?.unit
  const peers = viewMode === 'change' ? order : order.filter(k => getMetricDefinition(k)?.unit === unit)
  return Math.max(0, peers.indexOf(metricKey)) % 4
}

export function buildChartView(state: ChartBuilderState): ChartView {
  const { granularity, timeRange, viewMode } = state
  const annual = granularity === 'annual'
  const order = metricOrder(state.activeMetrics)
  const candidates = state.activeMetrics
    .filter(m => m.visible && state.stocks.includes(m.stockTicker))
    .map(m => ({ metric: m, def: getMetricDefinition(m.metricKey) }))
    .filter((c): c is { metric: ActiveMetric; def: MetricDefinition } => !!c.def)

  const daily = candidates.length > 0 && candidates.every(c => !c.def.compute)
  const rowsByTicker = new Map<string, PeriodRow[]>()
  const rowsFor = (ticker: string): PeriodRow[] => {
    if (!rowsByTicker.has(ticker)) {
      const set = state.financials[finKey(ticker, granularity)]
      rowsByTicker.set(ticker, set ? buildPeriodRows(set, granularity) : [])
    }
    return rowsByTicker.get(ticker)!
  }

  // Achse
  let keys: string[]
  if (daily) {
    const dates = new Set<string>()
    for (const { metric } of candidates) for (const p of state.prices[metric.stockTicker]?.points ?? []) dates.add(p.date)
    keys = trimDates(Array.from(dates).sort(), timeRange)
  } else {
    const all = new Set<string>()
    for (const { metric, def } of candidates) {
      if (!def.compute) continue
      for (const row of rowsFor(metric.stockTicker)) {
        if (def.compute({ flow: row.flow, year: row.year, balance: row.balance }) != null) all.add(row.key)
      }
    }
    keys = trimKeys(Array.from(all).sort(), timeRange, annual)
  }
  const axis: AxisPoint[] = keys.map(key =>
    daily ? { key, label: dateDE(key), short: key } : { key, label: periodLabel(key), short: periodLabel(key, true) }
  )

  // Reihen
  const series: SeriesView[] = candidates.map(({ metric, def }) => {
    const ticker = metric.stockTicker
    const set = state.financials[finKey(ticker, granularity)]
    const isPrice = !def.compute
    const raw: Array<number | null> = []
    const ends: Array<string | null> = []
    let missing: string | null = null

    if (isPrice) {
      const points = state.prices[ticker]?.points
      if (!points) missing = 'Kurse werden geladen'
      const byKey = new Map(rowsFor(ticker).map(r => [r.key, r.end]))
      const byDate = daily && points ? new Map(points.map(p => [p.date, p.close])) : null
      const today = new Date().toISOString().slice(0, 10)
      for (const key of keys) {
        if (!points) { raw.push(null); ends.push(null); continue }
        if (byDate) {
          raw.push(byDate.get(key) ?? null)
          ends.push(null)
        } else {
          const end = byKey.get(key) ?? periodCalendarEnd(key)
          raw.push(end <= today ? closeOn(points, end) : null)
          ends.push(byKey.get(key) ?? null)
        }
      }
    } else {
      const byKey = new Map(rowsFor(ticker).map(r => [r.key, r]))
      for (const key of keys) {
        const row = byKey.get(key)
        const value = row ? def.compute!({ flow: row.flow, year: row.year, balance: row.balance }) : null
        raw.push(value != null && Number.isFinite(value) ? value : null)
        ends.push(row?.end ?? null)
      }
    }
    if (!missing && raw.every(v => v == null)) missing = 'keine Daten im Zeitraum'

    let values = raw
    if (viewMode === 'change') {
      const base = raw.find(v => v != null)
      if (base != null && base > 0) values = raw.map(v => (v == null ? null : (v / base - 1) * 100))
      else {
        values = raw.map(() => null)
        if (!missing) missing = 'Startwert nicht positiv, Veränderung nicht darstellbar'
      }
    } else if (viewMode === 'log') {
      values = raw.map(v => (v != null && v > 0 ? v : null))
      if (!missing && values.every(v => v == null)) missing = 'nur Werte unter null, logarithmisch nicht darstellbar'
    }

    return {
      id: metric.id,
      ticker,
      metricKey: def.key,
      def,
      colorSlot: state.stockColors[ticker] ?? 0,
      styleIndex: styleIndexFor(def.key, order, viewMode),
      mark: viewMode === 'normal' && !daily ? def.chart : 'line',
      raw,
      values,
      ends,
      symbol: symbolFor(ticker, def.unit, set, isPrice),
      missing,
    }
  })

  // Felder: eine Einheit je Feld, nie zwei Achsen in einem Chart
  let panels: PanelView[]
  if (viewMode === 'change') {
    panels = series.length ? [{ unit: 'change', title: 'Veränderung seit Beginn des Zeitraums', series }] : []
  } else {
    const units = Array.from(new Set(order.map(k => getMetricDefinition(k)?.unit).filter(Boolean))) as MetricUnit[]
    units.sort((a, b) => {
      const first = (u: MetricUnit) => order.findIndex(k => getMetricDefinition(k)?.unit === u)
      return first(a) - first(b) || UNIT_ORDER.indexOf(a) - UNIT_ORDER.indexOf(b)
    })
    panels = units
      .map(unit => {
        const inPanel = series.filter(s => s.def.unit === unit)
        const labels = Array.from(new Set(inPanel.map(s => s.def.label)))
        return { unit, title: labels.join(' · '), series: inPanel }
      })
      .filter(p => p.series.length > 0)
  }

  return { daily, axis, series, panels }
}

// ── Kennzahlen je Reihe ─────────────────────────────────────────────────────

export interface SeriesStats {
  first: number
  last: number
  firstIndex: number
  lastIndex: number
  min: number
  max: number
  avg: number
  /** Prozent, bei Prozent-Kennzahlen Prozentpunkte */
  change: number | null
  /** Jährliche Wachstumsrate in Prozent, nur für Beträge und Stückzahlen */
  cagr: number | null
}

function dateOfPoint(view: ChartView, series: SeriesView, index: number): string {
  if (view.daily) return view.axis[index].key
  return series.ends[index] ?? periodCalendarEnd(view.axis[index].key)
}

export function seriesStats(view: ChartView, series: SeriesView): SeriesStats | null {
  const points = series.raw
    .map((value, index) => ({ value, index }))
    .filter((p): p is { value: number; index: number } => p.value != null)
  if (points.length === 0) return null
  const first = points[0]
  const last = points[points.length - 1]
  const values = points.map(p => p.value)
  const unit = series.def.unit
  let change: number | null = null
  if (points.length > 1) {
    if (unit === 'pct') change = last.value - first.value
    else if (first.value > 0) change = (last.value / first.value - 1) * 100
  }
  let cagr: number | null = null
  if (points.length > 1 && unit !== 'pct' && unit !== 'multiple' && first.value > 0 && last.value > 0) {
    const years = (dayOf(dateOfPoint(view, series, last.index)) - dayOf(dateOfPoint(view, series, first.index))) / 365.25
    if (years >= 0.95) cagr = (Math.pow(last.value / first.value, 1 / years) - 1) * 100
  }
  return {
    first: first.value,
    last: last.value,
    firstIndex: first.index,
    lastIndex: last.index,
    min: Math.min(...values),
    max: Math.max(...values),
    avg: values.reduce((sum, v) => sum + v, 0) / values.length,
    change,
    cagr,
  }
}

// ── Schreibweise ────────────────────────────────────────────────────────────

export function formatValue(value: number | null | undefined, unit: PanelUnit, symbol: string): string {
  if (value == null || !Number.isFinite(value)) return '–'
  switch (unit) {
    case 'money': return big(value, symbol || null)
    case 'perShare':
    case 'price': return symbol ? money(value, symbol) : num(value, 2)
    case 'pct': return pct(value, 1)
    case 'multiple': return `${num(value, 1)}x`
    case 'shares': return Math.abs(value) >= 1e9 ? `${num(value / 1e9, 2)} Mrd.` : `${num(value / 1e6, 1)} Mio.`
    case 'change': return pct(value, 1, true)
  }
}

export function formatChange(value: number | null, unit: MetricUnit): string {
  if (value == null) return '–'
  return unit === 'pct' ? `${num(value, 1, true)} PP` : pct(value, 1, true)
}

export const GRANULARITY_LABEL: Record<Granularity, string> = {
  annual: 'Jährlich',
  quarterly: 'Quartal',
  quarterly_ttm: 'Quartal TTM',
}
