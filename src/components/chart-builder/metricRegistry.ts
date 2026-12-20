// src/components/chart-builder/metricRegistry.ts
// Alle Kennzahlen des Vergleichs, aus den Abschlüssen selbst gerechnet. Die
// Quartalsverhältnisse von FMP passen nicht zusammen (KGV hochgerechnet, KUV
// und P/OCF nicht), deshalb gilt für Bewertung und Renditen in jeder Ansicht
// dieselbe Grundlage: zwölf Monate (Geschäftsjahr oder letzte vier Quartale)
// gegen Marktwert und Bilanz zum Stichtag.

import { MetricDefinition, MetricInput } from './types'

/** Quotient nur bei positivem Nenner; ein KGV aus Verlust ist keine Bewertung */
function ratio(numerator: number | null | undefined, denominator: number | null | undefined): number | null {
  if (numerator == null || denominator == null || !(denominator > 0)) return null
  const value = numerator / denominator
  return Number.isFinite(value) ? value : null
}

/** Anteil in Prozent; der Nenner (Umsatz, Kapital) muss positiv sein */
function share(numerator: number | null | undefined, denominator: number | null | undefined): number | null {
  const value = ratio(numerator, denominator)
  return value == null ? null : value * 100
}

/** Steuerquote aus Steueraufwand und Vorsteuerergebnis, begrenzt auf 0 bis 50 % */
function taxRate({ year }: MetricInput): number {
  const rate = ratio(year?.incomeTax, year?.pretaxIncome)
  return rate == null ? 0.21 : Math.max(0, Math.min(0.5, rate))
}

export const METRIC_REGISTRY: MetricDefinition[] = [
  // === BEWERTUNG ===
  {
    key: 'peRatio',
    label: 'KGV',
    category: 'valuation',
    unit: 'multiple',
    chart: 'line',
    description: 'Marktwert zu Nettogewinn der letzten 12 Monate',
    compute: ({ year, balance }) => ratio(balance.marketCap, year?.netIncome),
  },
  {
    key: 'priceToSalesRatio',
    label: 'KUV',
    category: 'valuation',
    unit: 'multiple',
    chart: 'line',
    description: 'Marktwert zu Umsatz der letzten 12 Monate',
    compute: ({ year, balance }) => ratio(balance.marketCap, year?.revenue),
  },
  {
    key: 'pfcfRatio',
    label: 'KFCV',
    category: 'valuation',
    unit: 'multiple',
    chart: 'line',
    description: 'Marktwert zu Free Cashflow der letzten 12 Monate',
    compute: ({ year, balance }) => ratio(balance.marketCap, year?.freeCashFlow),
  },
  {
    key: 'pocfRatio',
    label: 'KCV',
    category: 'valuation',
    unit: 'multiple',
    chart: 'line',
    description: 'Marktwert zu operativem Cashflow der letzten 12 Monate',
    compute: ({ year, balance }) => ratio(balance.marketCap, year?.operatingCashFlow),
  },
  {
    key: 'pbRatio',
    label: 'KBV',
    category: 'valuation',
    unit: 'multiple',
    chart: 'line',
    description: 'Marktwert zu Eigenkapital zum Stichtag',
    compute: ({ balance }) => ratio(balance.marketCap, balance.equity),
  },
  {
    key: 'evToEbitda',
    label: 'EV/EBITDA',
    category: 'valuation',
    unit: 'multiple',
    chart: 'line',
    description: 'Unternehmenswert zu EBITDA der letzten 12 Monate',
    compute: ({ year, balance }) => ratio(balance.enterpriseValue, year?.ebitda),
  },
  {
    key: 'evToRevenue',
    label: 'EV/Umsatz',
    category: 'valuation',
    unit: 'multiple',
    chart: 'line',
    description: 'Unternehmenswert zu Umsatz der letzten 12 Monate',
    compute: ({ year, balance }) => ratio(balance.enterpriseValue, year?.revenue),
  },
  {
    key: 'marketCap',
    label: 'Marktwert',
    category: 'valuation',
    unit: 'money',
    chart: 'bar',
    description: 'Börsenwert zum Stichtag',
    compute: ({ balance }) => balance.marketCap,
  },

  // === PROFITABILITÄT ===
  {
    key: 'grossMargin',
    label: 'Bruttomarge',
    category: 'profitability',
    unit: 'pct',
    chart: 'line',
    description: 'Bruttogewinn je Umsatz',
    compute: ({ flow }) => share(flow?.grossProfit, flow?.revenue),
  },
  {
    key: 'operatingMargin',
    label: 'Operative Marge',
    category: 'profitability',
    unit: 'pct',
    chart: 'line',
    description: 'Betriebsergebnis je Umsatz',
    compute: ({ flow }) => share(flow?.operatingIncome, flow?.revenue),
  },
  {
    key: 'netMargin',
    label: 'Nettomarge',
    category: 'profitability',
    unit: 'pct',
    chart: 'line',
    description: 'Nettogewinn je Umsatz',
    compute: ({ flow }) => share(flow?.netIncome, flow?.revenue),
  },
  {
    key: 'ebitdaMargin',
    label: 'EBITDA-Marge',
    category: 'profitability',
    unit: 'pct',
    chart: 'line',
    description: 'EBITDA je Umsatz',
    compute: ({ flow }) => share(flow?.ebitda, flow?.revenue),
  },
  {
    key: 'fcfMargin',
    label: 'FCF-Marge',
    category: 'profitability',
    unit: 'pct',
    chart: 'line',
    description: 'Free Cashflow je Umsatz',
    compute: ({ flow }) => share(flow?.freeCashFlow, flow?.revenue),
  },
  {
    key: 'roe',
    label: 'Eigenkapitalrendite',
    category: 'profitability',
    unit: 'pct',
    chart: 'line',
    description: 'Nettogewinn der letzten 12 Monate je Eigenkapital',
    compute: ({ year, balance }) => share(year?.netIncome, balance.equity),
  },
  {
    key: 'roa',
    label: 'Gesamtkapitalrendite',
    category: 'profitability',
    unit: 'pct',
    chart: 'line',
    description: 'Nettogewinn der letzten 12 Monate je Bilanzsumme',
    compute: ({ year, balance }) => share(year?.netIncome, balance.totalAssets),
  },
  {
    key: 'roic',
    label: 'ROIC',
    category: 'profitability',
    unit: 'pct',
    chart: 'line',
    description: 'Betriebsergebnis nach Steuern je investiertem Kapital (Schulden plus Eigenkapital minus Kasse)',
    compute: input => {
      const { year, balance } = input
      if (year?.operatingIncome == null || balance.equity == null) return null
      const invested = (balance.totalDebt ?? 0) + balance.equity - (balance.cash ?? 0)
      return share(year.operatingIncome * (1 - taxRate(input)), invested)
    },
  },

  // === FINANZEN ===
  {
    key: 'revenue',
    label: 'Umsatz',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Umsatzerlöse',
    compute: ({ flow }) => flow?.revenue ?? null,
  },
  {
    key: 'grossProfit',
    label: 'Bruttogewinn',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Umsatz minus Herstellkosten',
    compute: ({ flow }) => flow?.grossProfit ?? null,
  },
  {
    key: 'operatingIncome',
    label: 'Betriebsergebnis',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Operatives Ergebnis (EBIT)',
    compute: ({ flow }) => flow?.operatingIncome ?? null,
  },
  {
    key: 'ebitda',
    label: 'EBITDA',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Ergebnis vor Zinsen, Steuern und Abschreibungen',
    compute: ({ flow }) => flow?.ebitda ?? null,
  },
  {
    key: 'netIncome',
    label: 'Nettogewinn',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Gewinn nach Steuern',
    compute: ({ flow }) => flow?.netIncome ?? null,
  },
  {
    key: 'operatingCashFlow',
    label: 'Operativer Cashflow',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Cashflow aus laufender Geschäftstätigkeit',
    compute: ({ flow }) => flow?.operatingCashFlow ?? null,
  },
  {
    key: 'freeCashFlow',
    label: 'Free Cashflow',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Operativer Cashflow minus Investitionen',
    compute: ({ flow }) => flow?.freeCashFlow ?? null,
  },
  {
    key: 'capex',
    label: 'Investitionen',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Ausgaben für Sachanlagen (CapEx)',
    compute: ({ flow }) => (flow?.capex == null ? null : Math.abs(flow.capex)),
  },
  {
    key: 'eps',
    label: 'Gewinn je Aktie',
    category: 'financial',
    unit: 'perShare',
    chart: 'bar',
    description: 'Verwässertes Ergebnis je Aktie (EPS)',
    compute: ({ flow }) => flow?.eps ?? null,
  },
  {
    key: 'sharesOutstanding',
    label: 'Aktienanzahl',
    category: 'financial',
    unit: 'shares',
    chart: 'line',
    description: 'Verwässerte Aktien im Durchschnitt der Periode',
    compute: ({ balance }) => balance.shares,
  },
  {
    key: 'totalDebt',
    label: 'Schulden',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Finanzschulden zum Stichtag',
    compute: ({ balance }) => balance.totalDebt,
  },
  {
    key: 'cash',
    label: 'Kasse',
    category: 'financial',
    unit: 'money',
    chart: 'bar',
    description: 'Zahlungsmittel zum Stichtag',
    compute: ({ balance }) => balance.cash,
  },

  // === KURS ===
  {
    key: 'stockPrice',
    label: 'Aktienkurs',
    category: 'price',
    unit: 'price',
    chart: 'line',
    description: 'Schlusskurs; neben Kennzahlen am Ende jeder Periode',
  },
]

export const METRIC_CATEGORIES = [
  { key: 'valuation' as const, label: 'Bewertung' },
  { key: 'profitability' as const, label: 'Profitabilität' },
  { key: 'financial' as const, label: 'Finanzen' },
  { key: 'price' as const, label: 'Kurs' },
]

const BY_KEY = new Map(METRIC_REGISTRY.map(m => [m.key, m]))

export function getMetricDefinition(key: string): MetricDefinition | undefined {
  return BY_KEY.get(key)
}

export function getMetricsByCategory(category: string): MetricDefinition[] {
  return METRIC_REGISTRY.filter(m => m.category === category)
}

export function searchMetrics(query: string): MetricDefinition[] {
  const q = query.trim().toLowerCase()
  return METRIC_REGISTRY.filter(
    m => m.label.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || m.key.toLowerCase().includes(q)
  )
}
