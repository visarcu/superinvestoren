// src/components/chart-builder/presets.ts

import { ChartBuilderPreset } from './types'

export const BUILT_IN_PRESETS: ChartBuilderPreset[] = [
  // Bewertung
  {
    id: 'valuation-overview',
    name: 'Bewertung',
    category: 'valuation',
    description: 'KGV, KUV und KFCV auf Basis der letzten zwölf Monate',
    metrics: ['peRatio', 'priceToSalesRatio', 'pfcfRatio'],
    granularity: 'quarterly_ttm',
  },
  {
    id: 'ev-multiples',
    name: 'Unternehmenswert',
    category: 'valuation',
    description: 'EV/EBITDA und EV/Umsatz, Schulden eingerechnet',
    metrics: ['evToEbitda', 'evToRevenue'],
    granularity: 'quarterly_ttm',
  },
  {
    id: 'price-vs-earnings',
    name: 'Kurs und Gewinn',
    category: 'valuation',
    description: 'Aktienkurs neben dem Gewinn je Aktie',
    metrics: ['eps', 'stockPrice'],
    granularity: 'quarterly_ttm',
  },

  // Profitabilität
  {
    id: 'margins-stack',
    name: 'Margen',
    category: 'profitability',
    description: 'Brutto-, operative und Nettomarge im Verlauf',
    metrics: ['grossMargin', 'operatingMargin', 'netMargin'],
  },
  {
    id: 'returns',
    name: 'Kapitalrenditen',
    category: 'profitability',
    description: 'Eigenkapitalrendite, Gesamtkapitalrendite und ROIC',
    metrics: ['roe', 'roa', 'roic'],
  },
  {
    id: 'growth-quality',
    name: 'Wachstumsqualität',
    category: 'profitability',
    description: 'Umsatz zusammen mit der operativen Marge',
    metrics: ['revenue', 'operatingMargin'],
  },

  // Finanzen
  {
    id: 'cash-flow-health',
    name: 'Cashflow',
    category: 'financial',
    description: 'Operativer Cashflow, Investitionen und Free Cashflow',
    metrics: ['operatingCashFlow', 'capex', 'freeCashFlow'],
  },
  {
    id: 'earnings-power',
    name: 'Ertragskraft',
    category: 'financial',
    description: 'Umsatz, EBITDA und Nettogewinn',
    metrics: ['revenue', 'ebitda', 'netIncome'],
  },
  {
    id: 'per-share',
    name: 'Je Aktie',
    category: 'financial',
    description: 'Gewinn je Aktie und Zahl der Aktien (Rückkäufe, Verwässerung)',
    metrics: ['eps', 'sharesOutstanding'],
  },
]
