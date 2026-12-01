// src/components/stock/metricData.ts
// Zeitreihen für die Kennzahlen-Felder aus /api/financial-data. Die Zuordnung
// der Felder entspricht der in FinancialAnalysisClient (gleiche Quelle, gleiche
// Regeln), damit Überblick und übrige Tabs dieselben Zahlen zeigen.

export type Period = 'annual' | 'quarterly'

export interface MetricFrame {
  period: Period
  /** "2026" bzw. "Q3 26" */
  labels: string[]
  /** Stichtag der Periode (ISO) */
  dates: string[]
  revenue: Array<number | null>
  grossProfit: Array<number | null>
  ebitda: Array<number | null>
  operatingIncome: Array<number | null>
  netIncome: Array<number | null>
  eps: Array<number | null>
  fcf: Array<number | null>
  capex: Array<number | null>
  rd: Array<number | null>
  shares: Array<number | null>
  cash: Array<number | null>
  debt: Array<number | null>
  roe: Array<number | null>
  roic: Array<number | null>
  pe: Array<number | null>
  ps: Array<number | null>
  pb: Array<number | null>
  dps: Array<number | null>
}

export type FrameKey = Exclude<keyof MetricFrame, 'period' | 'labels' | 'dates'>

const DAY_MS = 86_400_000
const value = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v !== 0 ? v : null)

/**
 * Kalenderquartal eines Stichtags. Gerechnet wird mit der Mitte des Quartals:
 * Endet ein Geschäftsquartal am 1. des Folgemonats (Apple, 01.04.2023), gehört
 * es trotzdem zum Vorquartal. Mit dem Monat des Stichtags entstünde es doppelt.
 */
export function quarterLabel(isoDate: string): string {
  const mid = new Date(Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) - 45 * DAY_MS)
  return `Q${Math.floor(mid.getUTCMonth() / 3) + 1} ${String(mid.getUTCFullYear()).slice(2)}`
}

export function buildFrame(api: any, period: Period, limit: number): MetricFrame {
  const income: any[] = Array.isArray(api?.incomeStatements) ? api.incomeStatements : []
  const balance: any[] = Array.isArray(api?.balanceSheets) ? api.balanceSheets : []
  const cashFlow: any[] = Array.isArray(api?.cashFlows) ? api.cashFlows : []
  const metrics: any[] = Array.isArray(api?.keyMetrics) ? api.keyMetrics : []
  const dividends: any[] = Array.isArray(api?.dividends) ? api.dividends : []

  const thisYear = new Date().getFullYear()
  const yearOf = (row: any): number => Number(row?.calendarYear || String(row?.date ?? '').slice(0, 4)) || 0
  const rows = income
    .filter(row => yearOf(row) >= 2005 && yearOf(row) <= thisYear)
    .slice(0, limit)
    .reverse()

  // Dividenden je Kalenderjahr (splitbereinigt), wie in FinancialAnalysisClient
  const dividendByYear: Record<string, number> = {}
  for (const d of dividends) {
    const year = String(d?.date ?? '').slice(0, 4)
    if (!year) continue
    dividendByYear[year] = (dividendByYear[year] || 0) + (d.adjDividend || d.dividend || 0)
  }
  const dividendInQuarter = (isoDate: string): number => {
    const end = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`)
    let sum = 0
    for (const d of dividends) {
      const t = Date.parse(`${String(d?.date ?? '').slice(0, 10)}T00:00:00Z`)
      if (t <= end && t > end - 92 * DAY_MS) sum += d.adjDividend || d.dividend || 0
    }
    return sum
  }

  const key = period === 'quarterly' ? 'date' : 'calendarYear'
  const frame: MetricFrame = {
    period, labels: [], dates: [],
    revenue: [], grossProfit: [], ebitda: [], operatingIncome: [], netIncome: [], eps: [], fcf: [], capex: [], rd: [],
    shares: [], cash: [], debt: [], roe: [], roic: [], pe: [], ps: [], pb: [], dps: [],
  }
  for (const row of rows) {
    const b = balance.find(x => x[key] === row[key]) || {}
    const c = cashFlow.find(x => x[key] === row[key]) || {}
    const k = metrics.find(x => x[key] === row[key]) || {}
    const year = String(row.calendarYear || String(row.date ?? '').slice(0, 4))
    frame.labels.push(period === 'annual' ? year : quarterLabel(String(row.date)))
    frame.dates.push(String(row.date ?? ''))
    frame.revenue.push(value(row.revenue))
    frame.grossProfit.push(value(row.grossProfit))
    frame.ebitda.push(value(row.ebitda))
    frame.operatingIncome.push(value(row.operatingIncome))
    frame.netIncome.push(value(row.netIncome))
    frame.eps.push(value(row.eps))
    frame.fcf.push(value(c.freeCashFlow))
    frame.capex.push(value(typeof c.capitalExpenditure === 'number' ? Math.abs(c.capitalExpenditure) : null))
    frame.rd.push(value(row.researchAndDevelopmentExpenses))
    frame.shares.push(value(b.commonStockSharesOutstanding || row.weightedAverageShsOut))
    frame.cash.push(value(b.cashAndCashEquivalents || b.cashAndShortTermInvestments))
    frame.debt.push(value(b.totalDebt))
    frame.roe.push(value(typeof k.roe === 'number' ? k.roe * 100 : null))
    frame.roic.push(value(typeof (k.roic ?? k.returnOnInvestedCapital) === 'number' ? (k.roic ?? k.returnOnInvestedCapital) * 100 : null))
    frame.pe.push(value(k.peRatio))
    frame.ps.push(value(k.psRatio ?? k.priceToSalesRatio))
    frame.pb.push(value(k.pbRatio))
    frame.dps.push(value(period === 'annual' ? (dividendByYear[year] ?? k.dividendPerShare) : dividendInQuarter(String(row.date))))
  }
  return frame
}

export function sliceFrame(frame: MetricFrame, count: number): MetricFrame {
  const from = Math.max(0, frame.labels.length - count)
  const out = { ...frame } as MetricFrame
  for (const k of Object.keys(frame) as Array<keyof MetricFrame>) {
    const v = frame[k]
    if (Array.isArray(v)) (out as any)[k] = v.slice(from)
  }
  return out
}

export const ratioPercent = (a: Array<number | null>, b: Array<number | null>): Array<number | null> =>
  a.map((v, i) => (v == null || !b[i] ? null : (v / (b[i] as number)) * 100))

export interface SegmentItem { name: string; value: number; previous: number | null }
export interface SegmentSnapshot { year: string; items: SegmentItem[] }

/** Jüngstes Geschäftsjahr mit Vorjahr aus /api/revenue-segmentation */
export function buildSegments(api: any): SegmentSnapshot | null {
  const data: any[] = Array.isArray(api?.data) ? api.data : []
  if (data.length === 0) return null
  const read = (entry: any) => {
    const date = Object.keys(entry || {})[0]
    return date ? { date, values: (entry[date] || {}) as Record<string, number> } : null
  }
  const current = read(data[0])
  const previous = data.length > 1 ? read(data[1]) : null
  if (!current) return null
  const items = Object.entries(current.values)
    .filter(([, v]) => typeof v === 'number' && v > 0)
    .map(([name, v]) => ({
      name: name.replace(/ Segment$/, ''),
      value: v,
      previous: previous && typeof previous.values[name] === 'number' ? previous.values[name] : null,
    }))
    .sort((a, b) => b.value - a.value)
  return items.length ? { year: current.date.slice(0, 4), items } : null
}
