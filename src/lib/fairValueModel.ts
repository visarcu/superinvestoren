// src/lib/fairValueModel.ts
// Rechenmodell des Bewertungsrechners. Zwei Oberflächen nutzen es und rechnen
// deshalb gleich: der Rechner unter "DCF" in der Seitenleiste
// (ImprovedDCFCalculator) und der Tab "DCF-Rechner" der Aktienseite
// (components/stock/StockFairValueClient).
//
// Das Modell: Ein Wert je Aktie (Gewinn, Free Cashflow, operativer Cashflow
// oder Owner Earnings) wächst einige Jahre, wird am Ende mit einem Vielfachen
// bewertet und mit der gewünschten Rendite auf heute abgezinst.
//
// Währung: FMP liefert die Je-Aktie-Werte in der Berichtswährung der Firma,
// den Kurs in der Handelswährung. Bei TSM standen so Taiwan-Dollar neben einem
// Dollar-Kurs (Gewinn je Aktie 491 statt 15). Hier wird alles in die
// Handelswährung umgerechnet, mit demselben Devisenkurs wie in den Charts der
// Aktienseite (lib/fmpCurrency). Londoner Kurse kommen in Pence und werden zu
// Pfund.

import { normalizeQuoteCurrency } from '@/lib/fmpCurrency'
import { loadOwnerEarnings } from '@/lib/ownerEarningsData'

export type CalculatorMode = 'earnings' | 'cashflow' | 'opcashflow' | 'ownerearnings'

export interface MultipleMedian {
  value: number
  /** Anzahl der Jahre, die tatsächlich in den Median eingeflossen sind */
  years: number
}

// Vielfache, wenn FMP keine belastbare Historie liefert
export const FALLBACK_OCF_MULTIPLE = 18
export const FALLBACK_FCF_MULTIPLE = 20

/** Unter so vielen verwertbaren Jahren ist ein Median nicht aussagekräftig */
export const MIN_MEDIAN_YEARS = 3

/** Mittleres Wachstum aus jährlichen Raten (geometrisches Mittel), in Prozent */
export const cagr5Y = (values: number[]): number => {
  // Jahre mit Wachstum ≤ −100 % (Gewinn → Verlust) machen das Produkt negativ und
  // das Mittel NaN; sie bleiben außen vor.
  const usable = values.filter(b => Number.isFinite(b) && 1 + b > 0)
  if (usable.length === 0) return 0
  return (Math.pow(usable.reduce((a, b) => a * (1 + b), 1), 1 / usable.length) - 1) * 100
}

/**
 * Median der historischen Bewertungsvielfachen. Negative Vielfache (negativer
 * Cashflow) sind als Maßstab unbrauchbar und bleiben außen vor; bleiben zu
 * wenige Jahre übrig, gibt es keinen Median statt eines irreführenden Werts.
 */
export const multipleMedian = (values: (number | null | undefined)[]): MultipleMedian | null => {
  const valid = values.filter((v): v is number => v != null && !isNaN(v) && isFinite(v) && v > 0)
  if (valid.length < MIN_MEDIAN_YEARS) return null

  const sorted = [...valid].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const value = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]

  return { value, years: valid.length }
}

/** Früher wurde die Ziel-Rendite (in %) eingegeben, heute das Vielfache. Rendite 4 % → Vielfaches 25. */
export const yieldPercentToMultiple = (yieldPercent: number): number | null =>
  !isFinite(yieldPercent) || yieldPercent === 0 ? null : 100 / yieldPercent

// ── Projektion ──────────────────────────────────────────────────────────────
export interface ProjectionInput {
  /** Basiswert je Aktie (Gewinn, Free Cashflow, operativer Cashflow oder Owner Earnings) */
  base: number
  /** Jährliches Wachstum als Dezimalzahl */
  growth: number
  /** Kurs = Basiswert × Vielfaches (KGV bzw. Kurs/Cashflow) */
  multiple: number
  desiredReturn: number
  currentPrice: number
  years: number
  /** Um diesen Anteil flacht das Wachstum je Jahr ab (0 = bleibt gleich) */
  decay: number
  /** Unter diese Rate flacht das Wachstum nicht ab */
  terminalGrowth: number
  /** Sicherheitsmarge in Prozent */
  marginOfSafety: number
}

export interface ProjectionPoint {
  year: string
  /** Basiswert je Aktie in diesem Jahr */
  value: number
  /** Kurs bei diesem Wert und dem gewählten Vielfachen */
  price: number
}

export interface ProjectionResult {
  projections: ProjectionPoint[]
  futureValue: number
  futurePrice: number
  /** Rendite pro Jahr beim heutigen Kurs, in Prozent */
  cagr: number
  /** Kurs, zu dem die gewünschte Rendite erreicht wird, nach Sicherheitsmarge */
  entryPrice: number
  /** Dasselbe vor der Sicherheitsmarge */
  entryPriceRaw: number
  /** Abstand des Einstiegskurses zum heutigen Kurs, in Prozent */
  upside: number
  fairValue: number
}

export function buildProjection({
  base, growth, multiple, desiredReturn, currentPrice, years, decay, terminalGrowth, marginOfSafety,
}: ProjectionInput): ProjectionResult {
  const projections: ProjectionPoint[] = []
  let projectedValue = base
  let currentGrowth = growth
  const currentYear = new Date().getFullYear()

  for (let year = 0; year <= years; year++) {
    projections.push({
      year: `${currentYear + year}`,
      value: projectedValue,
      price: projectedValue * multiple,
    })

    projectedValue = projectedValue * (1 + currentGrowth)
    // Das Wachstum flacht je Jahr um `decay` ab, aber nicht unter die Untergrenze. Die
    // Untergrenze gilt nur für Raten, die darüber starten: Eine Annahme von 0 % oder −5 %
    // bleibt, wie sie eingegeben wurde. Vorher sprang jede Rate unterhalb der Untergrenze
    // ab dem zweiten Jahr auf die Untergrenze, aus −5 % wurden so +3 % pro Jahr.
    if (decay > 0 && currentGrowth > terminalGrowth) {
      currentGrowth = Math.max(terminalGrowth, currentGrowth * (1 - decay))
    }
  }

  const futureValue = projections[years].value
  const futurePrice = projections[years].price

  // Rendite pro Jahr ausgehend vom heutigen Kurs
  const cagr = Math.pow(futurePrice / currentPrice, 1 / years) - 1

  // Einstiegskurs für die gewünschte Rendite, danach Sicherheitsmarge
  const entryPriceRaw = futurePrice / Math.pow(1 + desiredReturn, years)
  const entryPrice = entryPriceRaw * (1 - marginOfSafety / 100)
  const upside = ((entryPrice - currentPrice) / currentPrice) * 100

  return {
    projections,
    futureValue,
    futurePrice,
    cagr: cagr * 100,
    entryPrice,
    entryPriceRaw,
    upside,
    fairValue: entryPrice,
  }
}

/**
 * Wachstum pro Jahr (als Dezimalzahl), bei dem der Einstiegskurs genau dem heutigen Kurs
 * entspricht: So viel Wachstum steckt bei diesem Vielfachen und dieser Rendite im Kurs.
 * Null, wenn es zwischen −95 % und +200 % pro Jahr keine Lösung gibt.
 */
export function impliedGrowth(input: Omit<ProjectionInput, 'growth'>): number | null {
  if (!(input.base > 0) || !(input.multiple > 0) || !(input.currentPrice > 0) || !(input.years >= 1)) return null
  // Der Einstiegskurs steigt mit dem Wachstum, die Lösung lässt sich deshalb einschachteln
  const gap = (growth: number) => buildProjection({ ...input, growth }).entryPrice - input.currentPrice
  let low = -0.95
  let high = 2
  if (!(gap(low) <= 0) || !(gap(high) >= 0)) return null
  for (let step = 0; step < 60; step++) {
    const middle = (low + high) / 2
    if (gap(middle) > 0) high = middle
    else low = middle
  }
  return (low + high) / 2
}

// ── Ausgangswerte einer Aktie ───────────────────────────────────────────────
/** Owner Earnings nach Buffett (geschätzt, siehe lib/ownerEarnings). Geschäftsjahreswert, kein TTM. */
export interface OwnerEarningsBasis {
  period: string
  perShare: number
  yieldPct: number
  /** Mittleres Wachstum pro Jahr in % */
  growth: number | null
  growthYears: number
  /** Median Kurs/Owner Earnings zum Geschäftsjahresende */
  multipleMedian: MultipleMedian | null
}

export interface ValuationBasis {
  ticker: string
  name: string
  /** Kurs in Handelswährung (Londoner Pence-Kurse in Pfund) */
  price: number
  /** Handelswährung als ISO-Code, z. B. USD; null, wenn unbekannt */
  currency: string | null
  /** Berichtswährung, falls die Je-Aktie-Werte umgerechnet wurden (z. B. TWD bei TSM), sonst null */
  convertedFrom: string | null
  epsTTM: number
  peTTM: number
  /** Gewinnwachstum des letzten Geschäftsjahres in % */
  epsGrowth: number
  epsGrowth5Y: number
  fcfPerShare: number
  fcfYield: number
  fcfGrowth5Y: number
  ocfPerShare: number
  ocfYield: number
  ocfGrowth5Y: number
  /** Median des KGV zum Geschäftsjahresende */
  peMultiple5YMedian: MultipleMedian | null
  /** Median Kurs/Free Cashflow */
  fcfMultiple5YMedian: MultipleMedian | null
  /** Median Kurs/operativer Cashflow (KCV) */
  ocfMultiple5YMedian: MultipleMedian | null
  sbcImpact: number
  ownerEarnings: OwnerEarningsBasis | null
  /** Warum Owner Earnings fehlen (nur gesetzt, wenn ownerEarnings null ist) */
  ownerEarningsNote: string | null
  /** Erwartung der Analysten für den Gewinn je Aktie, aus den Schätzungen der kommenden Geschäftsjahre */
  analystEpsGrowth: { rate: number; fromYear: number; toYear: number } | null
}

/** Owner Earnings je Aktie für den Rechner, sonst null plus Begründung für den Nutzer. */
async function loadOwnerEarningsBasis(ticker: string): Promise<{ data: OwnerEarningsBasis | null; note: string | null }> {
  const load = await loadOwnerEarnings(ticker)
  if (load.status === 'unavailable') return { data: null, note: load.message }
  if (load.perShare === null || load.marketCap === null) {
    return {
      data: null,
      note: 'Kurs und Abschluss liegen nicht sicher in derselben Währung vor. Ein Wert je Aktie wäre irreführend.',
    }
  }
  return {
    data: {
      period: load.latest.period,
      perShare: load.perShare,
      yieldPct: (load.latest.ownerEarnings / load.marketCap) * 100,
      growth: load.growth ? load.growth.rate * 100 : null,
      growthYears: load.growth?.years ?? 0,
      multipleMedian: multipleMedian(load.multiples),
    },
    note: null,
  }
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const json = (res: Response): Promise<any> => (res.ok ? res.json().catch(() => null) : Promise.resolve(null))

/**
 * Wert je Aktie in Handelswährung. Mit bekanntem Devisenkurs wird der FMP-Wert umgerechnet.
 * Fehlt der Devisenkurs, hilft die Verhältniszahl von FMP (KGV, Rendite, KCV): Sie ist schon
 * währungsrichtig, der Wert je Aktie folgt aus ihr und dem Kurs.
 */
function perShare(direct: unknown, fx: number | null, fromRatio: number | null): number {
  if (finite(direct) && fx != null) return direct * fx
  return fromRatio != null && Number.isFinite(fromRatio) ? fromRatio : 0
}

/** Lädt Kurs, Je-Aktie-Werte, Wachstum und historische Vielfache einer Aktie für den Rechner. */
export async function loadValuationBasis(ticker: string): Promise<ValuationBasis> {
  const symbol = ticker.toUpperCase()
  // Läuft parallel, damit die anderen Grundlagen nicht darauf warten (fängt Fehler selbst ab)
  const ownerEarningsPromise = loadOwnerEarningsBasis(symbol)

  const [quoteData, metricsData, growthData, historyData, profileData, estimatesData] = await Promise.all([
    fetch(`/api/fmp/quote?symbol=${symbol}`).then(json),
    fetch(`/api/fmp/key-metrics-ttm?symbol=${symbol}`).then(json),
    fetch(`/api/fmp/financial-growth?symbol=${symbol}&limit=5`).then(json),
    fetch(`/api/fmp/key-metrics?symbol=${symbol}&period=annual&limit=5`).then(json),
    fetch(`/api/company-profile/${symbol}`).then(json).catch(() => null),
    // Liefert neben den Schätzungen auch Berichts- und Handelswährung samt Devisenkurs
    fetch(`/api/v1/analyst-estimates/${symbol}`).then(json).catch(() => null),
  ])

  const quote = Array.isArray(quoteData) ? quoteData[0] : quoteData
  const metrics = Array.isArray(metricsData) ? metricsData[0] : metricsData
  const profile = Array.isArray(profileData) ? profileData[0] : profileData
  const growthArray: any[] = Array.isArray(growthData) ? growthData : []
  const historyArray: any[] = Array.isArray(historyData) ? historyData : []

  // Handelswährung: Londoner Titel notieren in Pence, gerechnet wird in Pfund
  const quoteCurrency = normalizeQuoteCurrency(profile?.currency)
  const currency: string | null = quoteCurrency.currency ?? estimatesData?.quoteCurrency ?? null
  const rawPrice = finite(quote?.price) ? quote.price : 0
  const price = rawPrice * quoteCurrency.factor

  // Devisenkurs Berichts- → Handelswährung. Ohne Angabe gilt: gleiche Währung nur, wenn beide bekannt und gleich sind.
  const reported: string | null = estimatesData?.currency ?? null
  const fx: number | null = finite(estimatesData?.fxToQuote)
    ? estimatesData.fxToQuote
    : reported && currency && reported === currency ? 1 : null
  const convertedFrom = reported && currency && reported !== currency && fx != null ? reported : null

  const pe = finite(metrics?.peRatioTTM) && metrics.peRatioTTM !== 0 ? metrics.peRatioTTM : null
  const fcfYieldRatio = finite(metrics?.freeCashFlowYieldTTM) ? metrics.freeCashFlowYieldTTM : null
  const pocf = finite(metrics?.pocfratioTTM) && metrics.pocfratioTTM !== 0 ? metrics.pocfratioTTM : null

  // quote.eps kommt von FMP schon in Handelswährung (bei Pence-Kursen in Pfund)
  const epsFallback = pe != null ? price / pe : finite(quote?.eps) ? quote.eps : null
  const epsTTM = perShare(metrics?.netIncomePerShareTTM, fx, epsFallback)
  const fcfPerShare = perShare(metrics?.freeCashFlowPerShareTTM, fx, fcfYieldRatio != null ? price * fcfYieldRatio : null)
  const ocfPerShare = perShare(metrics?.operatingCashFlowPerShareTTM, fx, pocf != null ? price / pocf : null)

  const peTTM = pe ?? (finite(quote?.pe) ? quote.pe : epsTTM ? price / epsTTM : 0)
  const fcfYield = fcfYieldRatio != null ? fcfYieldRatio * 100 : price > 0 ? (fcfPerShare / price) * 100 : 0
  const ocfYield = pocf != null ? 100 / pocf : price > 0 ? (ocfPerShare / price) * 100 : 0

  // Mittleres Wachstum der letzten fünf Geschäftsjahre aus den jährlichen Raten
  const rates = (key: string): number[] => growthArray.map(g => g?.[key]).filter(finite)
  const epsGrowth5Y = cagr5Y(rates('epsgrowth'))
  const fcfGrowth5Y = cagr5Y(rates('freeCashFlowGrowth'))
  const ocfGrowth5Y = cagr5Y(rates('operatingCashFlowGrowth'))

  // Median der historischen Bewertungsvielfachen (höchstens fünf Jahre)
  const peMultiple5YMedian = multipleMedian(historyArray.map(m => m?.peRatio))
  const ocfMultiple5YMedian = multipleMedian(historyArray.map(m => m?.pocfratio))
  const fcfMultiple5YMedian = multipleMedian(historyArray.map(m => m?.pfcfRatio))

  // Aktienbasierte Vergütung als Anteil am Umsatz
  const sbcImpact = finite(metrics?.stockBasedCompensationToRevenueTTM) ? metrics.stockBasedCompensationToRevenueTTM * -100 : 0

  const oe = await ownerEarningsPromise

  return {
    ticker: symbol,
    name: quote?.name || profile?.companyName || symbol,
    price,
    currency,
    convertedFrom,
    epsTTM,
    peTTM,
    epsGrowth: finite(growthArray[0]?.epsgrowth) ? growthArray[0].epsgrowth * 100 : 0,
    epsGrowth5Y,
    fcfPerShare,
    fcfYield,
    fcfGrowth5Y,
    ocfPerShare,
    ocfYield,
    ocfGrowth5Y,
    peMultiple5YMedian,
    fcfMultiple5YMedian,
    ocfMultiple5YMedian,
    sbcImpact,
    ownerEarnings: oe.data,
    ownerEarningsNote: oe.note,
    analystEpsGrowth: analystEpsGrowth(estimatesData?.estimates),
  }
}

/**
 * Erwartetes Gewinnwachstum pro Jahr aus den Schätzungen: vom nächsten noch nicht
 * abgeschlossenen Geschäftsjahr bis zum letzten, für das Schätzungen vorliegen
 * (höchstens drei Jahre weiter). Als Verhältnis zweier Schätzungen ist die Rate
 * unabhängig von der Währung.
 */
function analystEpsGrowth(estimates: unknown): ValuationBasis['analystEpsGrowth'] {
  if (!Array.isArray(estimates)) return null
  const today = new Date().toISOString().slice(0, 10)
  const future = estimates
    .filter(e => typeof e?.date === 'string' && e.date > today && finite(e?.eps?.avg) && e.eps.avg > 0 && finite(e?.year))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4)
  if (future.length < 2) return null
  const first = future[0]
  const last = future[future.length - 1]
  const span = last.year - first.year
  if (span <= 0) return null
  const rate = (Math.pow(last.eps.avg / first.eps.avg, 1 / span) - 1) * 100
  return Number.isFinite(rate) ? { rate, fromYear: first.year, toYear: last.year } : null
}
