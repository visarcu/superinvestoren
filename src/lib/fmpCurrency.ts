// Währungsumrechnung für FMP-Finanzdaten.
//
// FMP liefert Bilanzen, Schätzungen und Segmente in der Berichtswährung der
// Firma, Kurs und Marktkapitalisierung aber in der Handelswährung. Bei ADRs wie
// TSM (TWD), BABA (CNY), ASML (EUR) oder NVO (DKK) stehen sonst TWD-Beträge mit
// "$" in den Charts, und Kurs / EPS ergibt Unsinn wie ein Forward-KGV von 0,5.
//
// Umgerechnet wird zum aktuellen Devisenkurs. Das hält die Wachstumsraten in
// Heimatwährung unverändert (konstante Währung) und macht die Zahlen mit dem
// Kurs vergleichbar.

const FMP = 'https://financialmodelingprep.com/api/v3'

export interface ReportingCurrencyInfo {
  /** Berichtswährung, z. B. TWD (null = unbekannt) */
  reportedCurrency: string | null
  /** Handelswährung des Kurses als ISO-Code, z. B. USD oder GBP (null = unbekannt) */
  tradingCurrency: string | null
  /** Faktor Berichts- → Handelswährung; 1 bei gleicher Währung, null wenn kein FX-Kurs */
  fxToTrading: number | null
  /**
   * Faktor FMP-Kurs → Handelswährung. Londoner Aktien notieren bei FMP in
   * Pence ("GBp"): Kurs 5040 sind 50,40 GBP, also 0.01. Sonst 1. Optional,
   * damit Aufrufer mit eigenem Fallback-Objekt (fehlende Daten) unverändert
   * bleiben; fehlt das Feld, gilt 1.
   */
  quoteToTradingFactor?: number
}

/**
 * FMP kennzeichnet Pence-Notierungen mit "GBp" (teils "GBX"). Devisenkurse
 * gibt es nur für GBP; ohne diese Normalisierung scheiterte jede Umrechnung
 * für .L-Titel an einem Paar "EURGBp" und die Route lieferte 502.
 */
export function normalizeQuoteCurrency(code: string | null | undefined): { currency: string | null; factor: number } {
  if (!code) return { currency: null, factor: 1 }
  const trimmed = code.trim()
  if (trimmed === 'GBp' || trimmed.toUpperCase() === 'GBX') return { currency: 'GBP', factor: 0.01 }
  return { currency: trimmed.toUpperCase(), factor: 1 }
}

async function fmpJson(path: string, apiKey: string): Promise<any> {
  const sep = path.includes('?') ? '&' : '?'
  const res = await fetch(`${FMP}${path}${sep}apikey=${apiKey}`, { next: { revalidate: 3600 } })
  if (!res.ok) throw new Error(`FMP ${path.split('?')[0]} responded with status ${res.status}`)
  return res.json()
}

async function quotePrice(symbol: string, apiKey: string): Promise<number | null> {
  try {
    const data = await fmpJson(`/quote/${symbol}`, apiKey)
    const price = Array.isArray(data) ? data[0]?.price : null
    return typeof price === 'number' && price > 0 ? price : null
  } catch {
    return null
  }
}

export async function getFxRate(from: string, to: string, apiKey: string): Promise<number | null> {
  if (from === to) return 1
  const direct = await quotePrice(`${from}${to}`, apiKey)
  if (direct != null) return direct
  const inverse = await quotePrice(`${to}${from}`, apiKey)
  return inverse != null ? 1 / inverse : null
}

export async function getReportingCurrencyInfo(ticker: string, apiKey: string): Promise<ReportingCurrencyInfo> {
  const [profile, income] = await Promise.all([
    fmpJson(`/profile/${ticker}`, apiKey).catch(() => []),
    fmpJson(`/income-statement/${ticker}?limit=1`, apiKey).catch(() => []),
  ])
  const { currency: tradingCurrency, factor: quoteToTradingFactor } = normalizeQuoteCurrency(profile?.[0]?.currency)
  const reportedCurrency: string | null = income?.[0]?.reportedCurrency || null

  if (!tradingCurrency || !reportedCurrency) {
    return { reportedCurrency, tradingCurrency, fxToTrading: null, quoteToTradingFactor }
  }
  return {
    reportedCurrency,
    tradingCurrency,
    fxToTrading: await getFxRate(reportedCurrency, tradingCurrency, apiKey),
    quoteToTradingFactor,
  }
}

/** true, wenn Berichts- und Handelswährung bekannt sind und sich unterscheiden */
export function isForeignReporting(info: ReportingCurrencyInfo): boolean {
  return !!(info.reportedCurrency && info.tradingCurrency && info.reportedCurrency !== info.tradingCurrency)
}

// ─── Währung der Analystenschätzungen ────────────────────────────────────────
//
// FMP liefert die Schätzungen nicht durchgehend in der Berichtswährung. Bei
// Alibaba und NetEase steht der Umsatz in CNY, der Gewinn je Aktie (und der
// daraus abgeleitete Gewinn) aber schon in USD je ADS; bei JD, PDD, Baidu, TSM
// oder Novo Nordisk steht alles in der Berichtswährung. Wer pauschal umrechnet,
// rechnet bei Alibaba zweimal: aus 6,38 USD wurden 0,96 USD und aus einem
// erwarteten KGV von rund 13 eines von 89.
//
// Erkannt wird das an den abgeschlossenen Jahren: Dort liegen Schätzung und
// Ist-Wert vor. Stehen beide in derselben Währung, liegt ihr Verhältnis nahe 1,
// steht die Schätzung schon in der Kurswährung, liegt es nahe am Devisenkurs.

export type EstimateGroup = 'revenue' | 'netIncome' | 'eps'
export type EstimateUnits = Record<EstimateGroup, 'reported' | 'trading'>

const REPORTED_UNITS: EstimateUnits = { revenue: 'reported', netIncome: 'reported', eps: 'reported' }

// Unterhalb von Faktor 2 (EUR/USD, USD/GBP, CHF/USD) liegen "gleiche Währung"
// und "schon umgerechnet" zu dicht beieinander: Schätzung und Ist-Wert weichen
// allein durch bereinigte Gewinne oft um 20 bis 40 % ab. Dann bleibt es bei der
// Berichtswährung.
const MIN_LOG_FX = Math.log(2)

/** Gruppe eines FMP-Schätzfelds (estimatedEpsAvg → eps); null für andere Felder */
export function estimateGroupOf(key: string): EstimateGroup | null {
  if (!key.startsWith('estimated')) return null
  if (key.startsWith('estimatedEps')) return 'eps'
  if (key.startsWith('estimatedNetIncome')) return 'netIncome'
  return 'revenue'
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Bestimmt je Feldgruppe, ob FMP die Schätzungen in der Berichts- oder schon in
 * der Kurswährung liefert. `actuals` sind Jahresabschlüsse (GuV) in der
 * Berichtswährung, `fxToTrading` der Faktor Berichts- → Kurswährung.
 */
export function detectEstimateUnits(
  estimates: Array<Record<string, any>>,
  actuals: Array<Record<string, any>>,
  fxToTrading: number | null,
): EstimateUnits {
  if (fxToTrading == null || !(fxToTrading > 0)) return { ...REPORTED_UNITS }
  const logFx = Math.log(fxToTrading)
  if (Math.abs(logFx) < MIN_LOG_FX) return { ...REPORTED_UNITS }

  const estimateByYear = new Map<string, Record<string, any>>()
  for (const e of estimates) {
    if (typeof e?.date === 'string') estimateByYear.set(e.date.slice(0, 4), e)
  }

  const decide = (estimateKey: string, actualKey: string): 'reported' | 'trading' | null => {
    const logRatios: number[] = []
    for (const a of actuals) {
      if (typeof a?.date !== 'string') continue
      const est = estimateByYear.get(a.date.slice(0, 4))?.[estimateKey]
      const act = a[actualKey]
      if (typeof est !== 'number' || typeof act !== 'number') continue
      const ratio = est / act
      // Vorzeichenwechsel (Verlust erwartet, Gewinn gemeldet) sagt nichts über die Währung
      if (!Number.isFinite(ratio) || ratio <= 0) continue
      logRatios.push(Math.log(ratio))
    }
    if (logRatios.length < 2) return null
    const m = median(logRatios)
    return Math.abs(m - logFx) < Math.abs(m) ? 'trading' : 'reported'
  }

  const eps = decide('estimatedEpsAvg', 'epsdiluted') ?? 'reported'
  return {
    revenue: decide('estimatedRevenueAvg', 'revenue') ?? 'reported',
    // FMP leitet den geschätzten Gewinn aus Gewinn je Aktie mal Aktienzahl ab;
    // ohne eigenes Ergebnis (Verlustjahre) gilt deshalb das der Gewinne je Aktie.
    netIncome: decide('estimatedNetIncomeAvg', 'netIncome') ?? eps,
    eps,
  }
}

/**
 * Bringt rohe FMP-Schätzungen einheitlich in die Berichtswährung: Felder, die
 * FMP schon in der Kurswährung liefert, werden zurückgerechnet. Danach gilt für
 * alle Abnehmer wieder eine Regel (Wert mal fxToTrading ergibt Kurswährung),
 * und die Werte passen zu den historischen Zahlen in den Charts.
 *
 * Bei gleicher Währung, fehlendem Devisenkurs oder zu nahem Kurs (siehe
 * MIN_LOG_FX) kommen die Zeilen unverändert zurück, ohne weiteren FMP-Abruf.
 */
export async function normalizeEstimatesToReported<T extends Record<string, any>>(
  ticker: string,
  apiKey: string,
  estimates: T[],
  info: ReportingCurrencyInfo,
): Promise<T[]> {
  const fx = info.fxToTrading
  if (!isForeignReporting(info) || fx == null || !(fx > 0)) return estimates
  if (Math.abs(Math.log(fx)) < MIN_LOG_FX || estimates.length === 0) return estimates

  // Fehlen die Ist-Werte (FMP-Störung), bleibt es bei der Berichtswährung
  const actuals = await fmpJson(`/income-statement/${ticker}?limit=6`, apiKey).catch(() => null)
  if (!Array.isArray(actuals)) return estimates

  const units = detectEstimateUnits(estimates, actuals, fx)
  if (units.revenue === 'reported' && units.netIncome === 'reported' && units.eps === 'reported') return estimates

  return estimates.map(row => {
    const out: Record<string, any> = { ...row }
    for (const [key, value] of Object.entries(row)) {
      const group = estimateGroupOf(key)
      if (group && units[group] === 'trading' && typeof value === 'number') out[key] = value / fx
    }
    return out as T
  })
}

// In Income-, Balance- und Cashflow-Statements ist jede Zahl ein Geldbetrag
// außer Quoten (grossProfitRatio, ebitdaratio …) und Aktienzahlen.
const STATEMENT_NON_MONETARY = /ratio|shsout|shares/i

/** Rechnet alle Geldbeträge einer FMP-Statement-Zeile um (inkl. EPS). */
export function convertStatementRow<T extends Record<string, any>>(row: T, fx: number, toCurrency: string): T {
  const out: Record<string, any> = { ...row }
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === 'number' && !STATEMENT_NON_MONETARY.test(key)) {
      out[key] = value * fx
    }
  }
  if ('reportedCurrency' in row) {
    out.convertedFrom = row.reportedCurrency
    out.reportedCurrency = toCurrency
  }
  return out as T
}

// Key Metrics mischen Geldbeträge mit Quoten, Renditen und Tagen. Deshalb hier
// eine Positivliste statt eines Ausschlussmusters.
const KEY_METRIC_MONETARY = new Set([
  'marketCap', 'enterpriseValue', 'workingCapital', 'tangibleAssetValue',
  'netCurrentAssetValue', 'investedCapital', 'averageReceivables',
  'averagePayables', 'averageInventory', 'grahamNumber', 'grahamNetNet',
])

/** Rechnet die Geldbeträge einer FMP-Key-Metrics-Zeile um; Quoten bleiben. */
export function convertKeyMetricsRow<T extends Record<string, any>>(row: T, fx: number): T {
  const out: Record<string, any> = { ...row }
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === 'number' && (KEY_METRIC_MONETARY.has(key) || key.endsWith('PerShare'))) {
      out[key] = value * fx
    }
  }
  return out as T
}
