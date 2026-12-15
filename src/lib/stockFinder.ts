// src/lib/stockFinder.ts
// Gemeinsame Regeln des Aktien-Finders: welche Kennzahlen es gibt, in welcher
// Einheit sie stehen, wie Filter geprüft und angewendet werden. Reine Funktionen
// ohne Datei- oder Netzzugriff, damit Seite, Routen und das Datenskript
// (scripts/update-stocks-screener.ts) dieselben Regeln nutzen.
//
// Einheiten, überall gleich (Datei, Routen, Filter, Anzeige):
//   Prozentwerte in Prozentpunkten  (dividendYield 3.2 = 3,2 %)
//   Kurs und Marktkapitalisierung in US-Dollar
//   Vielfache (KGV, KBV, KUV, Verschuldung) als Faktor
//
// Zwei Datenquellen:
//   1. Fundamentaldaten aus public/data/stocks-screener.json. Sie ändern sich
//      nur mit einem neuen Quartals- oder Jahresbericht.
//   2. Kurs und Marktkapitalisierung zur Laufzeit aus dem FMP-Screener.
// Kursabhängige Kennzahlen (KGV, KBV, KUV, Dividendenrendite) stehen in der
// Datei zum Stand `refMarketCap` und werden hier auf den Live-Wert umgerechnet.

import { isLenderIndustry } from './lenderIndustry'

// ── Datei public/data/stocks-screener.json ──────────────────────────────────

export interface ScreenerStock {
  symbol: string
  name: string
  sector: string
  industry: string
  exchange: string
  country: string
  /** Kurs und Marktkapitalisierung beim Erzeugen der Datei. Der Finder zeigt sie nicht, er nimmt die Live-Werte. */
  price: number | null
  marketCap: number | null

  // Ab hier nur bei Aktien mit Fundamentaldaten
  /** Marktkapitalisierung im Moment des Kennzahlen-Abrufs: Bezug für pe, priceToBook, priceToSales, dividendYield */
  refMarketCap?: number | null
  pe?: number | null
  priceToBook?: number | null
  priceToSales?: number | null
  /** Dividende der letzten zwölf Monate zum Kurs, in Prozent; 0 = zahlt keine */
  dividendYield?: number | null
  /** Eigenkapital- und Kapitalrendite der letzten zwölf Monate, in Prozent */
  roe?: number | null
  roic?: number | null
  /** Margen des letzten Geschäftsjahres, in Prozent (wie die Kennzahlen-Leiste der Aktienseite) */
  grossMargin?: number | null
  operatingMargin?: number | null
  netProfitMargin?: number | null
  /** Wachstum über Geschäftsjahre, in Prozent: 1Y zum Vorjahr, 3Y und 5Y als Durchschnitt pro Jahr */
  revenueGrowth1Y?: number | null
  revenueGrowth3Y?: number | null
  revenueGrowth5Y?: number | null
  epsGrowth1Y?: number | null
  epsGrowth3Y?: number | null
  epsGrowth5Y?: number | null
  debtToEquity?: number | null
  /** Letztes berichtetes Geschäftsjahr */
  fiscalYear?: number | null
  /** Tag des Abrufs der Fundamentaldaten (JJJJ-MM-TT) */
  updatedAt?: string
}

export interface ScreenerFile {
  meta: {
    /** Ende des letzten vollständigen Laufs */
    updatedAt: string
    totalStocks: number
    /** Aktien mit Fundamentaldaten, also die Auswahl des Finders */
    withFundamentals?: number
    /** Untergrenze der Marktkapitalisierung für Fundamentaldaten, in US-Dollar */
    minMarketCap?: number
    version: string
  }
  stocks: ScreenerStock[]
}

// ── Kennzahlen ──────────────────────────────────────────────────────────────

export type MetricUnit = 'usd' | 'usdBig' | 'percent' | 'multiple'

export const FINDER_METRICS = [
  { key: 'marketCap', label: 'Marktkapitalisierung', short: 'Marktkap.', unit: 'usdBig' },
  { key: 'price', label: 'Kurs', short: 'Kurs', unit: 'usd' },
  { key: 'pe', label: 'KGV', short: 'KGV', unit: 'multiple' },
  { key: 'priceToBook', label: 'Kurs-Buchwert-Verhältnis', short: 'KBV', unit: 'multiple' },
  { key: 'priceToSales', label: 'Kurs-Umsatz-Verhältnis', short: 'KUV', unit: 'multiple' },
  { key: 'dividendYield', label: 'Dividendenrendite', short: 'Dividende', unit: 'percent' },
  { key: 'roe', label: 'Eigenkapitalrendite', short: 'EK-Rendite', unit: 'percent' },
  { key: 'roic', label: 'Kapitalrendite (ROIC)', short: 'ROIC', unit: 'percent' },
  { key: 'grossMargin', label: 'Bruttomarge', short: 'Bruttomarge', unit: 'percent' },
  { key: 'operatingMargin', label: 'Operative Marge', short: 'Op. Marge', unit: 'percent' },
  { key: 'netProfitMargin', label: 'Nettomarge', short: 'Nettomarge', unit: 'percent' },
  { key: 'revenueGrowth1Y', label: 'Umsatzwachstum, letztes Geschäftsjahr', short: 'Umsatz 1 J.', unit: 'percent' },
  { key: 'revenueGrowth3Y', label: 'Umsatzwachstum pro Jahr, 3 Jahre', short: 'Umsatz 3 J.', unit: 'percent' },
  { key: 'revenueGrowth5Y', label: 'Umsatzwachstum pro Jahr, 5 Jahre', short: 'Umsatz 5 J.', unit: 'percent' },
  { key: 'epsGrowth1Y', label: 'Gewinnwachstum je Aktie, letztes Geschäftsjahr', short: 'Gewinn 1 J.', unit: 'percent' },
  { key: 'epsGrowth3Y', label: 'Gewinnwachstum je Aktie pro Jahr, 3 Jahre', short: 'Gewinn 3 J.', unit: 'percent' },
  { key: 'epsGrowth5Y', label: 'Gewinnwachstum je Aktie pro Jahr, 5 Jahre', short: 'Gewinn 5 J.', unit: 'percent' },
  { key: 'debtToEquity', label: 'Verschuldung (Schulden zu Eigenkapital)', short: 'Verschuldung', unit: 'multiple' },
  { key: 'beta', label: 'Beta', short: 'Beta', unit: 'multiple' },
] as const satisfies ReadonlyArray<{ key: string; label: string; short: string; unit: MetricUnit }>

export type MetricKey = (typeof FINDER_METRICS)[number]['key']
export type RangeKey = `${MetricKey}Min` | `${MetricKey}Max`

const METRIC_KEYS = FINDER_METRICS.map(m => m.key) as MetricKey[]
export const isMetricKey = (value: unknown): value is MetricKey =>
  typeof value === 'string' && (METRIC_KEYS as string[]).includes(value)
export const metricDef = (key: MetricKey) => FINDER_METRICS.find(m => m.key === key)!

/** Sektoren, wie FMP sie nennt, mit deutscher Bezeichnung */
export const FINDER_SECTORS: Record<string, string> = {
  'Technology': 'Technologie',
  'Healthcare': 'Gesundheit',
  'Financial Services': 'Finanzen',
  'Consumer Cyclical': 'Zyklischer Konsum',
  'Consumer Defensive': 'Basiskonsum',
  'Industrials': 'Industrie',
  'Energy': 'Energie',
  'Utilities': 'Versorger',
  'Real Estate': 'Immobilien',
  'Basic Materials': 'Grundstoffe',
  'Communication Services': 'Kommunikation',
}
export const sectorLabel = (sector: string): string => FINDER_SECTORS[sector] ?? sector

export const FINDER_EXCHANGES = ['NASDAQ', 'NYSE', 'AMEX'] as const

// ── Filter ──────────────────────────────────────────────────────────────────

export type FinderFilters = {
  sector?: string
  /** Branchen in der Schreibweise von FMP; eine Aktie muss in einer davon liegen */
  industries?: string[]
  /** Sitzland als zweistelliger Code */
  country?: string
  exchange?: string
  /** Teil des Namens oder des Kürzels */
  nameContains?: string
} & Partial<Record<RangeKey, number>>

export interface FinderSort {
  key: MetricKey | 'symbol'
  dir: 'asc' | 'desc'
}
export const DEFAULT_SORT: FinderSort = { key: 'marketCap', dir: 'desc' }

const MAX_INDUSTRIES = 12
const MAX_NAME_LENGTH = 40

/**
 * Nur bekannte Filter mit gültigen Werten. Alles andere fällt weg, egal ob es
 * vom Sprachmodell oder aus dem Browser kommt. `knownIndustries` ist die Liste
 * der Branchen aus den Daten; unbekannte Branchen fallen weg.
 */
export function sanitizeFilters(input: unknown, knownIndustries?: ReadonlySet<string>): FinderFilters {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const out: FinderFilters = {}

  if (typeof raw.sector === 'string' && raw.sector in FINDER_SECTORS) out.sector = raw.sector
  if (typeof raw.exchange === 'string' && (FINDER_EXCHANGES as readonly string[]).includes(raw.exchange)) out.exchange = raw.exchange
  if (typeof raw.country === 'string' && /^[A-Za-z]{2}$/.test(raw.country.trim())) out.country = raw.country.trim().toUpperCase()

  if (Array.isArray(raw.industries)) {
    const industries = raw.industries
      .filter((item): item is string => typeof item === 'string')
      .filter(item => (knownIndustries ? knownIndustries.has(item) : item.length > 0 && item.length <= 80))
    if (industries.length > 0) out.industries = Array.from(new Set(industries)).slice(0, MAX_INDUSTRIES)
  }

  if (typeof raw.nameContains === 'string') {
    const text = raw.nameContains.trim().slice(0, MAX_NAME_LENGTH)
    if (text.length >= 2) out.nameContains = text
  }

  for (const key of METRIC_KEYS) {
    for (const bound of ['Min', 'Max'] as const) {
      const value = raw[`${key}${bound}`]
      if (typeof value === 'number' && Number.isFinite(value)) out[`${key}${bound}`] = value
    }
  }
  return out
}

export const hasAnyFilter = (filters: FinderFilters): boolean => Object.keys(filters).length > 0

export function sanitizeSort(input: unknown): FinderSort {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const key = raw.key === 'symbol' || isMetricKey(raw.key) ? raw.key : DEFAULT_SORT.key
  const dir = raw.dir === 'asc' || raw.dir === 'desc' ? raw.dir : key === 'symbol' ? 'asc' : 'desc'
  return { key, dir }
}

// ── Filter im Link ──────────────────────────────────────────────────────────
// /analyse/finder?sector=Technology&industry=Semiconductors&peMax=25&sort=dividendYield&dir=desc
// Branchen stehen als wiederholter Parameter, weil manche Namen Kommas enthalten.

/** Suchteil eines Finder-Links (ohne "?"); leer ohne Filter und mit Standard-Sortierung */
export function finderSearchParams(filters: FinderFilters, sort: FinderSort = DEFAULT_SORT): string {
  const params = new URLSearchParams()
  if (filters.sector) params.set('sector', filters.sector)
  for (const industry of filters.industries ?? []) params.append('industry', industry)
  if (filters.country) params.set('country', filters.country)
  if (filters.exchange) params.set('exchange', filters.exchange)
  if (filters.nameContains) params.set('name', filters.nameContains)
  for (const key of METRIC_KEYS) {
    for (const bound of ['Min', 'Max'] as const) {
      const value = filters[`${key}${bound}`]
      if (value != null) params.set(`${key}${bound}`, String(value))
    }
  }
  if (sort.key !== DEFAULT_SORT.key || sort.dir !== DEFAULT_SORT.dir) {
    params.set('sort', sort.key)
    params.set('dir', sort.dir)
  }
  return params.toString()
}

/** Gegenstück zu finderSearchParams. Die Werte laufen durch dieselbe Prüfung wie jede andere Eingabe. */
export function filtersFromSearchParams(params: URLSearchParams): { filters: FinderFilters; sort: FinderSort } {
  const raw: Record<string, unknown> = {
    sector: params.get('sector') ?? undefined,
    industries: params.getAll('industry'),
    country: params.get('country') ?? undefined,
    exchange: params.get('exchange') ?? undefined,
    nameContains: params.get('name') ?? undefined,
  }
  for (const key of METRIC_KEYS) {
    for (const bound of ['Min', 'Max'] as const) {
      const text = params.get(`${key}${bound}`)
      if (text != null && text.trim() !== '') raw[`${key}${bound}`] = Number(text)
    }
  }
  return {
    filters: sanitizeFilters(raw),
    sort: params.has('sort') ? sanitizeSort({ key: params.get('sort'), dir: params.get('dir') }) : DEFAULT_SORT,
  }
}

// ── Zeile der Trefferliste ──────────────────────────────────────────────────

export interface LiveQuote {
  price: number
  marketCap: number
  beta: number | null
}

export type FinderStock = {
  symbol: string
  name: string
  sector: string
  industry: string
  exchange: string
  country: string
  fiscalYear: number | null
} & Record<MetricKey, number | null>

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const positive = (value: number | null): number | null => (value != null && value > 0 ? value : null)

/**
 * Obergrenze der Dividendenrendite in Prozentpunkten. Darüber steht kein Wert:
 * Solche Renditen entstehen aus einem eingebrochenen Kurs oder aus einmaligen
 * Ausschüttungen (Vistance Networks 392 %, Net Lease Office Properties 247 %,
 * Arbor Realty 102 %) und sagen nichts über die laufende Ausschüttung. Nach
 * Dividendenrendite sortiert standen sie ganz oben. Entscheidung des Nutzers
 * vom 2026-12-15.
 */
export const MAX_DIVIDEND_YIELD = 30
const rounded = (value: number, digits: number): number => Number(value.toFixed(digits))

// Bei Banken, Brokern und Hypothekenfinanzierern zählt FMP die Zinserträge zum
// Umsatz (JPM 2025: 279,7 Mrd. $, laut SEC-Meldung 182,4 Mrd. $). Umsatzwachstum
// und Margen folgen dort dem Zinsniveau statt dem Geschäft und passen nicht zur
// Aktienseite, die US-Banken aus den SEC-Meldungen zeigt. Versicherer sind nicht
// betroffen: Ihr Umsatz stimmt in beiden Quellen überein.
const INTEREST_REVENUE_INDUSTRY = /\bbanks?\b|capital markets|mortgage/i

/**
 * Fundamentaldaten und Live-Kurs zu einer Zeile. Die kursabhängigen Kennzahlen
 * werden mit dem Verhältnis der Marktkapitalisierung umgerechnet: Das stimmt
 * auch nach einem Aktiensplit und bei Firmen, die nicht in US-Dollar berichten.
 * Weicht die Marktkapitalisierung um mehr als das Zehnfache ab, bleiben diese
 * Felder leer, statt eine erfundene Zahl zu zeigen.
 */
export function buildFinderStock(row: ScreenerStock, live: LiveQuote): FinderStock | null {
  const ref = finite(row.refMarketCap)
  if (ref == null || ref <= 0 || !(live.marketCap > 0) || !(live.price > 0)) return null

  const scale = live.marketCap / ref
  const scaled = scale > 0.1 && scale < 10
  const lender = isLenderIndustry(row.industry)
  const interestRevenue = INTEREST_REVENUE_INDUSTRY.test(row.industry ?? '')
  const multiple = (value: unknown): number | null => {
    // Ein negatives KGV, KBV oder KUV sagt nichts: bei Verlust oder negativem Eigenkapital kein Wert
    const base = positive(finite(value))
    return base != null && scaled ? rounded(base * scale, 3) : null
  }
  const rawDividendYield = finite(row.dividendYield)
  const liveDividendYield =
    rawDividendYield == null || rawDividendYield < 0 ? null
      : rawDividendYield === 0 ? 0
        : scaled ? rounded(rawDividendYield / scale, 4) : null
  // Negatives Eigenkapital (hohe Rückkäufe, aufgelaufene Verluste) kehrt die Eigenkapitalrendite um:
  // Aus einem Gewinn wird eine negative Rendite, aus einem Verlust eine positive. Beides führt in die Irre.
  const negativeEquity = (finite(row.priceToBook) ?? 0) < 0 || (finite(row.debtToEquity) ?? 0) < 0

  return {
    symbol: row.symbol,
    name: row.name,
    sector: row.sector,
    industry: row.industry,
    exchange: row.exchange,
    country: row.country,
    fiscalYear: finite(row.fiscalYear),
    marketCap: live.marketCap,
    price: live.price,
    beta: live.beta,
    pe: multiple(row.pe),
    priceToBook: multiple(row.priceToBook),
    priceToSales: lender ? null : multiple(row.priceToSales),
    dividendYield: liveDividendYield != null && liveDividendYield > MAX_DIVIDEND_YIELD ? null : liveDividendYield,
    roe: negativeEquity ? null : finite(row.roe),
    // Bei Banken und Versicherern gehören Schulden und Einlagen zum Geschäft:
    // Bruttomarge, Kapitalrendite und Verschuldung sagen dort nichts (lib/lenderIndustry)
    roic: lender ? null : finite(row.roic),
    grossMargin: lender ? null : finite(row.grossMargin),
    // Umsatz samt Zinserträgen (siehe INTEREST_REVENUE_INDUSTRY): keine Marge, kein Umsatzwachstum
    operatingMargin: interestRevenue ? null : finite(row.operatingMargin),
    netProfitMargin: interestRevenue ? null : finite(row.netProfitMargin),
    revenueGrowth1Y: interestRevenue ? null : finite(row.revenueGrowth1Y),
    revenueGrowth3Y: interestRevenue ? null : finite(row.revenueGrowth3Y),
    revenueGrowth5Y: interestRevenue ? null : finite(row.revenueGrowth5Y),
    epsGrowth1Y: finite(row.epsGrowth1Y),
    epsGrowth3Y: finite(row.epsGrowth3Y),
    epsGrowth5Y: finite(row.epsGrowth5Y),
    debtToEquity: lender || negativeEquity ? null : finite(row.debtToEquity),
  }
}

/** Eine Aktie ohne Wert in einer gefilterten Kennzahl fällt heraus: Sie erfüllt die Bedingung nicht nachweislich. */
export function matchesFilters(stock: FinderStock, filters: FinderFilters): boolean {
  if (filters.sector && stock.sector !== filters.sector) return false
  if (filters.exchange && stock.exchange !== filters.exchange) return false
  if (filters.country && stock.country !== filters.country) return false
  if (filters.industries && !filters.industries.includes(stock.industry)) return false
  if (filters.nameContains) {
    const needle = filters.nameContains.toLowerCase()
    if (!stock.name.toLowerCase().includes(needle) && !stock.symbol.toLowerCase().includes(needle)) return false
  }
  for (const key of METRIC_KEYS) {
    const min = filters[`${key}Min`]
    const max = filters[`${key}Max`]
    if (min == null && max == null) continue
    const value = stock[key]
    if (value == null) return false
    if (min != null && value < min) return false
    if (max != null && value > max) return false
  }
  return true
}

/** Sortiert in place; Aktien ohne Wert stehen immer am Ende */
export function sortStocks(stocks: FinderStock[], sort: FinderSort): FinderStock[] {
  const factor = sort.dir === 'asc' ? 1 : -1
  if (sort.key === 'symbol') {
    return stocks.sort((a, b) => factor * a.symbol.localeCompare(b.symbol))
  }
  const key = sort.key
  return stocks.sort((a, b) => {
    const x = a[key]
    const y = b[key]
    if (x == null && y == null) return (b.marketCap ?? 0) - (a.marketCap ?? 0)
    if (x == null) return 1
    if (y == null) return -1
    return x === y ? (b.marketCap ?? 0) - (a.marketCap ?? 0) : factor * (x - y)
  })
}

// ── Welche Papiere sind Aktien? ─────────────────────────────────────────────

const NON_SHARE_NAME = /\bwarrants?\b|\bwts\b|\bunits?\s*$|\brights?\s*$|\bnotes?\b|\bdebentures?\b|\bpreferred\b(?!\s+bank)|\bpfd\b|%/i
// Börsenmäntel führt FMP nicht nur unter "Shell Companies", sondern auch unter
// "Financial - Conglomerates" oder "Asset Management". Verlässlich ist der Name.
const SHELL_NAME = /\bacquisitions?\d*\b/i
// Vorzugsserien (CMS-PB, TRTN-PA), Units (KCAC-UN) und Optionsscheine (MTAL-WT).
// Aktiengattungen wie BRK-B, BF-B oder MOG-A bleiben.
const NON_SHARE_SYMBOL = /-(P[A-Z]?|UN?|WT?|WS|R)$/

/**
 * Stammaktie eines operativen Unternehmens? Fonds und ETFs schließt schon die
 * Abfrage aus; hier fallen Börsenmäntel, Vorzugsserien, Units, Optionsscheine
 * und Anleihen heraus, die FMP ebenfalls als "Aktie" führt.
 */
export function isCommonShare(entry: { symbol: string; name: string; industry?: string | null }): boolean {
  if (!entry.symbol || !entry.name) return false
  if (/shell companies/i.test(entry.industry ?? '') || SHELL_NAME.test(entry.name)) return false
  if (NON_SHARE_SYMBOL.test(entry.symbol)) return false
  if (NON_SHARE_NAME.test(entry.name)) return false
  return true
}
