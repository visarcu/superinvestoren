// src/components/chart-builder/types.ts

export type MetricCategory = 'valuation' | 'profitability' | 'financial' | 'price'
/**
 * money: große Beträge (Umsatz, Cashflow), perShare: Beträge je Aktie (EPS), price: Aktienkurs
 * (eigenes Feld, sonst schrumpft der Gewinn je Aktie neben dem Kurs zur Linie am Boden),
 * pct: Prozent (Margen, Renditen), multiple: Vielfaches (KGV), shares: Stückzahl.
 * Kennzahlen gleicher Einheit teilen sich ein Chartfeld; jede Einheit bekommt ihr eigenes.
 */
export type MetricUnit = 'money' | 'perShare' | 'price' | 'pct' | 'multiple' | 'shares'
/** quarterly_ttm: je Quartal die Summe der letzten vier Quartale */
export type Granularity = 'annual' | 'quarterly' | 'quarterly_ttm'
export type TimeRange = '1Y' | '3Y' | '5Y' | '10Y' | 'MAX'
/** change: Veränderung seit dem ersten Wert im Zeitraum in Prozent */
export type ViewMode = 'normal' | 'change' | 'log'

/** Ströme über einen Zeitraum (Quartal, Geschäftsjahr oder vier Quartale) */
export interface Flows {
  revenue: number | null
  grossProfit: number | null
  operatingIncome: number | null
  netIncome: number | null
  ebitda: number | null
  eps: number | null
  incomeTax: number | null
  pretaxIncome: number | null
  operatingCashFlow: number | null
  freeCashFlow: number | null
  capex: number | null
}

/** Bestände zum Stichtag */
export interface Balance {
  equity: number | null
  totalAssets: number | null
  totalDebt: number | null
  cash: number | null
  shares: number | null
  marketCap: number | null
  enterpriseValue: number | null
}

/** Was eine Kennzahl zum Rechnen bekommt */
export interface MetricInput {
  /** Ströme der gewählten Periode (Jahr, Quartal oder vier Quartale) */
  flow: Flows | null
  /** Ströme über zwölf Monate (Jahr oder vier Quartale), Grundlage für Bewertung und Renditen */
  year: Flows | null
  balance: Balance
}

export interface MetricDefinition {
  key: string
  label: string
  category: MetricCategory
  unit: MetricUnit
  description: string
  chart: 'bar' | 'line'
  /** Leer für den Aktienkurs, der aus dem Kursverlauf kommt */
  compute?: (input: MetricInput) => number | null
}

export interface ActiveMetric {
  id: string
  metricKey: string
  stockTicker: string
  visible: boolean
}

export interface PricePoint {
  date: string
  close: number
}

/** Abschlüsse einer Aktie für annual oder quarterly (Q-TTM rechnet aus den Quartalen) */
export interface FinancialSet {
  incomeStatements: Record<string, any>[]
  cashFlows: Record<string, any>[]
  balanceSheets: Record<string, any>[]
  keyMetrics: Record<string, any>[]
  currency: string | null
  years: number
  fetchedAt: number
}

export interface PriceSet {
  points: PricePoint[]
  years: number
  fetchedAt: number
}

export interface ChartBuilderPreset {
  id: string
  name: string
  category: 'valuation' | 'profitability' | 'financial'
  description: string
  metrics: string[]
  granularity?: Granularity
}

export interface ChartBuilderState {
  stocks: string[]
  stockNames: Record<string, string>
  /** Farbplatz je Aktie, fest ab dem Hinzufügen (die Farbe folgt der Aktie, nicht der Reihenfolge) */
  stockColors: Record<string, number>
  activeMetrics: ActiveMetric[]
  granularity: Granularity
  timeRange: TimeRange
  viewMode: ViewMode
  /** Schlüssel `${ticker}:annual` bzw. `${ticker}:quarterly` */
  financials: Record<string, FinancialSet>
  prices: Record<string, PriceSet>
  /** Laufende Abrufe, für die Ladeanzeige */
  pending: string[]
  errors: Record<string, string>
}

export type ChartBuilderAction =
  | { type: 'ADD_STOCK'; ticker: string; name: string }
  | { type: 'REMOVE_STOCK'; ticker: string }
  | { type: 'ADD_METRIC'; metricKey: string }
  | { type: 'REMOVE_METRIC'; metricKey: string }
  | { type: 'REMOVE_SERIES'; id: string }
  | { type: 'TOGGLE_SERIES'; id: string }
  | { type: 'SET_GRANULARITY'; granularity: Granularity }
  | { type: 'SET_TIME_RANGE'; timeRange: TimeRange }
  | { type: 'SET_VIEW_MODE'; viewMode: ViewMode }
  | { type: 'LOAD_PRESET'; preset: ChartBuilderPreset }
  | { type: 'LOAD_STATE'; stocks: Array<{ ticker: string; name: string }>; metrics: string[]; granularity?: Granularity; timeRange?: TimeRange; viewMode?: ViewMode }
  | { type: 'FETCH_START'; key: string }
  | { type: 'FETCH_END'; key: string }
  | { type: 'CACHE_FINANCIALS'; key: string; data: FinancialSet }
  | { type: 'CACHE_PRICES'; ticker: string; data: PriceSet }
  | { type: 'SET_ERROR'; ticker: string; message: string | null }
