// src/app/api/dividends/[ticker]/route.ts - ENHANCED: Professional Dividend Analysis
import { NextResponse } from 'next/server'
import { fmpPriceToTickerCurrency, isPenceTicker } from '@/lib/fmp'
import { normalizeQuoteCurrency } from '@/lib/fmpCurrency'
import { isOutage } from '@/lib/marketData/fmpRequest'

interface FmpDividendRow {
  date: string
  dividend?: number
  adjDividend?: number
  recordDate?: string
  paymentDate?: string
  [key: string]: unknown
}

/**
 * Abrufe bei FMP, die in dieser Anfrage an einer Störung der Quelle gescheitert
 * sind (Abruflimit, Serverfehler, Netzfehler). Ist die Liste nicht leer, sind die
 * Nullen und Lücken der Antwort nur vorübergehend: Sie wird dann nicht
 * zwischengespeichert, sonst stünde sie bis zu 24 Stunden.
 */
type Outages = Set<string>

/** Ein erschöpftes Abruflimit meldet FMP auch als gewöhnliche Antwort mit Fehlertext */
const isLimitBody = (body: unknown): boolean =>
  /limit reach/i.test(String((body as Record<string, unknown> | null)?.['Error Message'] ?? ''))

/**
 * JSON eines FMP-Abrufs, sonst null. Eine Störung wird in `outages` vermerkt.
 * Ein gewöhnliches "gibt es nicht" (403, 404) liefert null ohne Vermerk: Das ist
 * ein Dauerzustand und darf wie bisher zwischengespeichert werden.
 * Geloggt wird nur die Quelle, nie die Adresse (sie enthält den Schlüssel).
 */
async function fmpJson(url: string, source: string, outages?: Outages): Promise<any | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) {
      if (isOutage(response.status)) outages?.add(source)
      console.warn(`⚠️ FMP ${source}: HTTP ${response.status}`)
      return null
    }
    const body = await response.json()
    if (isLimitBody(body)) {
      outages?.add(source)
      console.warn(`⚠️ FMP ${source}: Abruflimit erreicht`)
      return null
    }
    return body
  } catch (error) {
    outages?.add(source)
    console.warn(`⚠️ FMP ${source}: ${error instanceof Error ? error.name : 'Fehler'} beim Abruf`)
    return null
  }
}

/**
 * Dividendenhistorie von FMP in der Handelswährung des Tickers. Londoner
 * Titel (.L) kommen in Pence (ULVR.L: 39,07 statt 0,3907 GBP), Kurs-EPS und
 * Oberfläche rechnen aber in Pfund. Ohne Umrechnung stand die Ausschüttungs-
 * quote am Deckel von 200 Prozent und die Dividende bei "39,07 £".
 * Wirft, wenn nichts geladen wurde (HTTP-Fehler, Abruflimit, Netzfehler); die
 * Aufrufer behalten ihr bisheriges Fallback.
 */
async function fetchDividendHistorical(ticker: string, apiKey: string, outages?: Outages): Promise<FmpDividendRow[]> {
  const data = await fmpJson(
    `https://financialmodelingprep.com/api/v3/historical-price-full/stock_dividend/${ticker}?apikey=${apiKey}`,
    'history',
    outages,
  )
  if (data === null) throw new Error(`FMP stock_dividend ${ticker}: nicht geladen`)
  const historical: FmpDividendRow[] = (Array.isArray(data) ? data[0]?.historical : data?.historical) || []
  if (!isPenceTicker(ticker)) return historical
  return historical.map(row => ({
    ...row,
    dividend: typeof row.dividend === 'number' ? fmpPriceToTickerCurrency(ticker, row.dividend) : row.dividend,
    adjDividend: typeof row.adjDividend === 'number' ? fmpPriceToTickerCurrency(ticker, row.adjDividend) : row.adjDividend,
  }))
}

// ✅ SPLIT ADJUSTMENT INTERFACE
interface StockSplit {
  date: string
  numerator: number
  denominator: number
}

// ✅ SPLIT-ADJUSTED DIVIDEND CALCULATION
async function fetchStockSplits(ticker: string, apiKey: string, outages?: Outages): Promise<StockSplit[]> {
  // Ohne Splits bleibt die Historie unbereinigt: Ein gescheiterter Abruf ist
  // deshalb eine Störung der Antwort, kein "hatte nie einen Split".
  const splits = await fmpJson(
    `https://financialmodelingprep.com/stable/splits?symbol=${ticker}&apikey=${apiKey}`,
    'splits',
    outages,
  )
  return Array.isArray(splits) ? splits : []
}

// ✅ NEW: Apply split adjustments based on quarterly dividend dates
async function applySplitAdjustmentsQuarterly(
  ticker: string,
  apiKey: string,
  stockSplits: StockSplit[],
  outages?: Outages
): Promise<Record<string, number>> {
  if (!stockSplits || stockSplits.length === 0) {
    // If no splits, use the original yearly aggregation
    return await getOriginalYearlyDividends(ticker, apiKey, outages)
  }
  
  try {
    // Get quarterly dividend data
    const quarterlyData = await getQuarterlyDividendHistory(ticker, apiKey, outages)
    
    if (!quarterlyData || quarterlyData.length === 0) {
      console.warn(`⚠️ No quarterly data for ${ticker}, using yearly fallback`)
      return await getOriginalYearlyDividends(ticker, apiKey, outages)
    }
    
    // Sort splits by date
    const sortedSplits = [...stockSplits].sort((a, b) => 
      new Date(a.date).getTime() - new Date(b.date).getTime()
    )
    
    // Apply split adjustments to quarterly data
    const adjustedQuarterly = quarterlyData.map(quarter => {
      let adjustedAmount = quarter.amount
      const quarterDate = new Date(quarter.date)
      
      // Apply all splits that happened AFTER this quarter
      for (const split of sortedSplits) {
        const splitDate = new Date(split.date)
        
        if (splitDate > quarterDate) {
          const splitRatio = split.numerator / split.denominator
          adjustedAmount = adjustedAmount / splitRatio
          
          // Debug for Apple 2020
          if (quarter.year === 2020) {
            console.log(`🔍 Q${Math.ceil((quarterDate.getMonth() + 1) / 3)} ${quarter.year}: ${quarter.amount} → ${adjustedAmount.toFixed(4)} (split ${split.numerator}:${split.denominator} on ${split.date})`)
          }
        }
      }
      
      return {
        ...quarter,
        adjustedAmount
      }
    })
    
    // Group by year and sum adjusted amounts
    const yearlyTotals: Record<string, number> = {}
    
    adjustedQuarterly.forEach(quarter => {
      const year = quarter.year.toString()
      yearlyTotals[year] = (yearlyTotals[year] || 0) + quarter.adjustedAmount
    })
    
    console.log(`📊 Split adjustment complete for ${ticker}: ${quarterlyData.length} quarters → ${Object.keys(yearlyTotals).length} years`)
    
    // Debug key years
    const debugYears = ['2020', '2019', '2014', '2013']
    debugYears.forEach((year: string) => {
      if (yearlyTotals[year]) {
        const originalYearlyTotal = adjustedQuarterly
          .filter(q => q.year.toString() === year)
          .reduce((sum, q) => sum + q.amount, 0)
        console.log(`🔍 ${year}: ${originalYearlyTotal.toFixed(4)} → ${yearlyTotals[year].toFixed(4)}`)
      }
    })
    
    return yearlyTotals
    
  } catch (error) {
    console.error(`❌ Error in quarterly split adjustment for ${ticker}:`, error)
    return await getOriginalYearlyDividends(ticker, apiKey, outages)
  }
}

// Helper function to get original yearly dividends (fallback)
async function getOriginalYearlyDividends(ticker: string, apiKey: string, outages?: Outages): Promise<Record<string, number>> {
  try {
    const historical = await fetchDividendHistorical(ticker, apiKey, outages)

    const yearlyDividends: Record<string, number> = {}
    
    historical.forEach((dividend: { date: string; dividend?: number }) => {
      if (dividend.dividend && dividend.dividend > 0) {
        const year = new Date(dividend.date).getFullYear().toString()
        yearlyDividends[year] = (yearlyDividends[year] || 0) + dividend.dividend
      }
    })
    
    return filterModernDividends(yearlyDividends)
  } catch (error) {
    console.warn(`⚠️ Failed to get yearly dividends for ${ticker}:`, error)
    return {}
  }
}

// ✅ ENHANCED INTERFACES
interface PayoutSafetyResult {
  text: string
  color: 'green' | 'yellow' | 'red' | 'gray'
  level: 'very_safe' | 'safe' | 'moderate' | 'risky' | 'critical' | 'unsustainable' | 'no_data'
  payout: number
}

interface QuarterlyDividend {
  date: string
  amount: number
  quarter: string
  year: number
  adjAmount: number
  exDividendDate?: string
  recordDate?: string
  /** Zahltag. FMP nennt das Feld paymentDate, nicht payableDate. */
  paymentDate?: string
}

interface PayoutRatioHistory {
  year: number
  payoutRatio: number
  ttmEPS: number
  ttmDividend: number
}

interface DividendCAGR {
  period: string
  years: number
  cagr: number
  startValue: number
  endValue: number
  totalReturn: number
}

interface FinancialHealthMetrics {
  freeCashFlowCoverage: number
  debtToEquity: number
  interestCoverage: number
  currentRatio: number
  quickRatio: number
  roe: number
  roa: number
}

// ✅ FILTER: Modern dividends only (2005+)
function filterModernDividends(historicalDividends: Record<string, number>): Record<string, number> {
  const cutoffYear = 2005
  const currentYear = new Date().getFullYear()
  
  const filteredDividends: Record<string, number> = {}
  
  Object.entries(historicalDividends).forEach(([year, amount]) => {
    const yearNum = parseInt(year)
    if (yearNum >= cutoffYear && yearNum < currentYear) {
      filteredDividends[year] = amount
    }
  })
  
  console.log(`📊 Filtered to modern years: ${Object.keys(historicalDividends).length} → ${Object.keys(filteredDividends).length} years`)
  return filteredDividends
}


// ✅ Growth Trend Analysis
function analyzeDividendGrowth(dividendHistory: Record<string, number>) {
  const years = Object.keys(dividendHistory)
    .map(y => parseInt(y))
    .sort((a, b) => a - b)
    
  if (years.length < 3) return null
  
  const growthRates: number[] = []
  for (let i = 1; i < years.length; i++) {
    const prevYear = years[i - 1]
    const currYear = years[i]
    const prevDiv = dividendHistory[prevYear.toString()]
    const currDiv = dividendHistory[currYear.toString()]
    
    if (prevDiv > 0 && currDiv > 0) {
      growthRates.push((currDiv - prevDiv) / prevDiv)
    }
  }
  
  if (growthRates.length === 0) return null
  
  const avgGrowth = growthRates.reduce((a, b) => a + b, 0) / growthRates.length
  const increases = growthRates.filter(rate => rate > 0).length
  const consistency = increases / growthRates.length
  
  return {
    avgGrowthRate: avgGrowth,
    consistency: consistency,
    totalYears: years.length,
    consecutiveIncreases: increases,
    growthRates: growthRates
  }
}

// ✅ NEW: Get Quarterly Dividend History
async function getQuarterlyDividendHistory(ticker: string, apiKey: string, outages?: Outages): Promise<QuarterlyDividend[]> {
  try {
    const historical = await fetchDividendHistorical(ticker, apiKey, outages)

    // Get quarterly payments (limit to last 20 years = ~80 quarters)
    const quarterlyData: QuarterlyDividend[] = historical
      .slice(0, 80)
      .map((div: { date: string; dividend?: number; adjDividend?: number; recordDate?: string; paymentDate?: string }) => {
        const date = new Date(div.date)
        const quarter = `Q${Math.ceil((date.getMonth() + 1) / 3)}`
        
        return {
          date: div.date,
          amount: div.dividend || 0,
          adjAmount: div.adjDividend || div.dividend || 0,
          quarter,
          year: date.getFullYear(),
          exDividendDate: div.date,
          recordDate: div.recordDate,
          paymentDate: div.paymentDate
        }
      })
      .sort((a: QuarterlyDividend, b: QuarterlyDividend) => new Date(b.date).getTime() - new Date(a.date).getTime())
    
    console.log(`✅ [Quarterly Dividends] ${ticker}: ${quarterlyData.length} quarters loaded`)
    return quarterlyData
    
  } catch (error) {
    console.warn(`⚠️ Quarterly dividend fetch failed for ${ticker}:`, error)
    return []
  }
}

// ✅ NEW: Calculate Payout Ratio History
async function getPayoutRatioHistory(ticker: string, apiKey: string, modernDividends: Record<string, number>, outages?: Outages): Promise<PayoutRatioHistory[]> {
  try {
    // Get historical income statements for EPS data
    const incomeUrl = `https://financialmodelingprep.com/api/v3/income-statement/${ticker}?limit=10&apikey=${apiKey}`
    const incomeData = await fmpJson(incomeUrl, 'income', outages)
    
    if (!Array.isArray(incomeData)) {
      console.warn(`⚠️ Income statement fetch failed for ${ticker}`)
      return []
    }

    const payoutHistory: PayoutRatioHistory[] = []
    
    incomeData.forEach((annual: { date: string; eps?: number }) => {
      const year = new Date(annual.date).getFullYear()
      const eps = annual.eps || 0
      const dividend = modernDividends[year.toString()] || 0
      
      if (eps > 0 && dividend > 0 && year >= 2015) { // Last 10 years
        payoutHistory.push({
          year,
          payoutRatio: dividend / eps,
          ttmEPS: eps,
          ttmDividend: dividend
        })
      }
    })
    
    console.log(`✅ [Payout History] ${ticker}: ${payoutHistory.length} years of payout ratios`)
    return payoutHistory.sort((a: PayoutRatioHistory, b: PayoutRatioHistory) => a.year - b.year)
    
  } catch (error) {
    console.warn(`⚠️ Payout ratio history failed for ${ticker}:`, error)
    return []
  }
}

// ✅ NEW: Calculate Dividend CAGR for different periods
function calculateDividendCAGR(modernDividends: Record<string, number>): DividendCAGR[] {
  const years = Object.keys(modernDividends)
    .map(y => parseInt(y))
    .sort((a, b) => a - b)
  
  if (years.length < 2) return []
  
  const latestYear = years[years.length - 1]
  const latestDividend = modernDividends[latestYear.toString()]
  
  const periods = [
    { period: '1Y', years: 1 },
    { period: '3Y', years: 3 },
    { period: '5Y', years: 5 },
    { period: '10Y', years: 10 }
  ]
  
  const cagrResults: DividendCAGR[] = []
  
  periods.forEach(({ period, years: periodYears }) => {
    const startYear = latestYear - periodYears
    const startDividend = modernDividends[startYear.toString()]
    
    if (startDividend && startDividend > 0) {
      const cagr = Math.pow(latestDividend / startDividend, 1 / periodYears) - 1
      const totalReturn = (latestDividend / startDividend - 1) * 100
      
      cagrResults.push({
        period,
        years: periodYears,
        cagr: cagr * 100,
        startValue: startDividend,
        endValue: latestDividend,
        totalReturn
      })
    }
  })
  
  console.log(`✅ [CAGR Analysis] Calculated ${cagrResults.length} period CAGRs`)
  return cagrResults
}

// ✅ NEW: Get Financial Health Metrics
async function getFinancialHealthMetrics(ticker: string, apiKey: string, outages?: Outages): Promise<FinancialHealthMetrics | null> {
  try {
    // fmpJson wirft nicht: Ein gescheiterter Abruf liefert null und steht in outages
    const [balanceData, incomeData, cashFlowData] = await Promise.all([
      fmpJson(`https://financialmodelingprep.com/api/v3/balance-sheet-statement/${ticker}?limit=1&apikey=${apiKey}`, 'statements', outages),
      fmpJson(`https://financialmodelingprep.com/api/v3/income-statement/${ticker}?limit=1&apikey=${apiKey}`, 'statements', outages),
      fmpJson(`https://financialmodelingprep.com/api/v3/cash-flow-statement/${ticker}?limit=1&apikey=${apiKey}`, 'statements', outages)
    ])

    const balance: any = balanceData?.[0] ?? null
    const income: any = incomeData?.[0] ?? null
    const cashFlow: any = cashFlowData?.[0] ?? null

    if (!balance || !income || !cashFlow) {
      console.warn(`⚠️ Incomplete financial data for ${ticker}`)
      return null
    }
    
    // Calculate key metrics with proper type checking
    const metrics: FinancialHealthMetrics = {
      // Freier Cashflow je ausgeschüttetem Euro. Vorher stand hier FCF / totalDebt
      // aus der GuV, wo es kein totalDebt gibt: jeder Titel zeigte 0,00x.
      freeCashFlowCoverage: (cashFlow.freeCashFlow && cashFlow.dividendsPaid) ?
        cashFlow.freeCashFlow / Math.abs(cashFlow.dividendsPaid) : 0,
      debtToEquity: (balance.totalDebt && balance.totalStockholdersEquity) ? 
        balance.totalDebt / balance.totalStockholdersEquity : 0,
      interestCoverage: (income.ebitda && income.interestExpense) ? 
        income.ebitda / Math.abs(income.interestExpense || 1) : 0,
      currentRatio: (balance.totalCurrentAssets && balance.totalCurrentLiabilities) ? 
        balance.totalCurrentAssets / balance.totalCurrentLiabilities : 0,
      quickRatio: (balance.cashAndCashEquivalents && balance.totalCurrentLiabilities) ?
        balance.cashAndCashEquivalents / balance.totalCurrentLiabilities : 0,
      roe: (income.netIncome && balance.totalStockholdersEquity) ?
        (income.netIncome / balance.totalStockholdersEquity) * 100 : 0,
      roa: (income.netIncome && balance.totalAssets) ?
        (income.netIncome / balance.totalAssets) * 100 : 0
    }
    
    console.log(`✅ [Financial Health] ${ticker}: FCF Coverage ${metrics.freeCashFlowCoverage.toFixed(2)}, D/E ${metrics.debtToEquity.toFixed(2)}`)
    return metrics
    
  } catch (error) {
    console.warn(`⚠️ Financial health metrics failed for ${ticker}:`, error)
    return null
  }
}

// Ergebnis der TTM-Rechnung. amount ist die Summe der letzten zwölf Monate.
// failed: Die Zahlungen ließen sich nicht laden. bridgeGap: In den zwölf Monaten
// liegt keine Zahlung, aber ein Jahreszahler ist nur mit seinem Termin im Verzug.
interface TtmDividend {
  amount: number
  failed: boolean
  bridgeGap: boolean
}

const DAY_MS = 24 * 60 * 60 * 1000
// Jahreszahler: zwischen den letzten beiden Zahlungen liegen rund zwölf Monate
const ANNUAL_PAYER_MIN_GAP_DAYS = 300
// So lange nach der letzten Zahlung gilt ein Jahreszahler noch als zahlend (15 Monate)
const ANNUAL_PAYER_MAX_DAYS_SINCE_PAYMENT = 456

// ✅ ENHANCED: Get TTM with split-adjusted data
async function getTTMDividendSplitAdjusted(ticker: string, apiKey: string, outages?: Outages): Promise<TtmDividend> {
  try {
    const historical = await fetchDividendHistorical(ticker, apiKey, outages)

    const now = new Date()
    const twelveMonthsAgo = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate())
    
    const recentDividends = historical
      .filter((div: { date: string }) => {
        const divDate = new Date(div.date)
        return divDate >= twelveMonthsAgo && divDate <= now
      })
      .map((div: { date: string; adjDividend?: number; dividend?: number }) => ({
        date: div.date,
        amount: div.adjDividend || div.dividend || 0
      }))
    
    if (recentDividends.length > 0) {
      const ttmTotal = recentDividends.reduce((sum: number, div: { amount: number }) => sum + div.amount, 0)
      console.log(`✅ [TTM Split-Adjusted] ${ticker}: ${ttmTotal.toFixed(4)} from ${recentDividends.length} payments`)
      return { amount: ttmTotal, failed: false, bridgeGap: false }
    }
    
    // Zwölf Monate ohne Zahlung. Zahlt jemand einmal im Jahr, kann der Termin nur
    // etwas später liegen als im Vorjahr; dann gilt das letzte volle Jahr weiter.
    // Wer länger nichts gezahlt hat oder öfter als jährlich zahlte, zahlt nicht mehr.
    const paidAt = historical
      .filter((div: { adjDividend?: number; dividend?: number }) => (div.adjDividend || div.dividend || 0) > 0)
      .map((div: { date: string }) => new Date(div.date).getTime())
      .filter((time: number) => Number.isFinite(time) && time <= now.getTime())
      .sort((a: number, b: number) => b - a)
    const daysSinceLast = paidAt.length > 0 ? (now.getTime() - paidAt[0]) / DAY_MS : Infinity
    const lastGapDays = paidAt.length > 1 ? (paidAt[0] - paidAt[1]) / DAY_MS : 0
    const bridgeGap = daysSinceLast <= ANNUAL_PAYER_MAX_DAYS_SINCE_PAYMENT && lastGapDays >= ANNUAL_PAYER_MIN_GAP_DAYS

    return { amount: 0, failed: false, bridgeGap }
  } catch (error) {
    console.warn(`⚠️ TTM calculation failed for ${ticker}:`, error)
    return { amount: 0, failed: true, bridgeGap: false }
  }
}

// ✅ PROFESSIONAL getPayoutSafety
function getPayoutSafety(payoutRatio: number): PayoutSafetyResult {
  if (!payoutRatio || payoutRatio === 0 || isNaN(payoutRatio)) {
    return {
      text: 'Keine Daten',
      color: 'gray',
      level: 'no_data',
      payout: 0
    }
  }
  
  if (payoutRatio < 0) {
    return {
      text: 'Verluste',
      color: 'red',
      level: 'critical',
      payout: payoutRatio
    }
  }
  
  if (payoutRatio < 0.25) {
    return {
      text: 'Konservativ',
      color: 'green',
      level: 'very_safe',
      payout: payoutRatio
    }
  }
  
  if (payoutRatio < 0.45) {
    return {
      text: 'Solide',
      color: 'green',
      level: 'safe',
      payout: payoutRatio
    }
  }
  
  if (payoutRatio < 0.65) {
    return {
      text: 'Moderat',
      color: 'yellow',
      level: 'moderate',
      payout: payoutRatio
    }
  }
  
  if (payoutRatio < 0.85) {
    return {
      text: 'Erhöht',
      color: 'yellow',
      level: 'risky',
      payout: payoutRatio
    }
  }
  
  if (payoutRatio < 1.10) {
    return {
      text: 'Kritisch',
      color: 'red',
      level: 'critical',
      payout: payoutRatio
    }
  }
  
  return {
    text: 'Nicht nachhaltig',
    color: 'red',
    level: 'unsustainable',
    payout: payoutRatio
  }
}

// ✅ ENHANCED: Financial Context with modern data
async function getFinancialContextModern(ticker: string, modernDividends: Record<string, number>, outages?: Outages) {
  const apiKey = process.env.FMP_API_KEY
  if (!apiKey) {
    console.warn(`⚠️ No FMP API key available for ${ticker}`)
    return null
  }
  
  try {
    console.log(`🔍 [Enhanced Financial Context] Loading for ${ticker}`)
    
    // fmpJson wirft nicht: Ein gescheiterter Abruf liefert null und steht in outages
    const [quoteData, profileData] = await Promise.all([
      fmpJson(`https://financialmodelingprep.com/api/v3/quote/${ticker}?apikey=${apiKey}`, 'quote', outages),
      fmpJson(`https://financialmodelingprep.com/api/v3/profile/${ticker}?apikey=${apiKey}`, 'profile', outages)
    ])

    const sources: { liveQuote: any, profile: any } = {
      liveQuote: Array.isArray(quoteData) ? quoteData[0] : quoteData,
      profile: Array.isArray(profileData) ? profileData[0] : profileData
    }

    const ttm = await getTTMDividendSplitAdjusted(ticker, apiKey, outages)

    // Rückfall auf das letzte volle Jahr. Er galt früher immer, sobald zwölf Monate
    // nichts kam, auch mit Jahren alten Werten: Boeing trug 2026 noch die Dividende
    // von 2020 als aktuell, samt Rendite. Jetzt nur noch in zwei Fällen: Die
    // Zahlungen ließen sich nicht laden und das letzte Jahr ist das Vorjahr, oder
    // ein Jahreszahler ist mit seinem Termin im Verzug (bridgeGap).
    let fallbackTTM = ttm.amount
    if (fallbackTTM === 0 && (ttm.failed || ttm.bridgeGap)) {
      const years = Object.keys(modernDividends)
        .map(y => parseInt(y))
        .sort((a: number, b: number) => b - a)
      
      if (years.length > 0) {
        const latestYear = years[0]
        const yearlyDiv = modernDividends[latestYear.toString()]
        const recentEnough = ttm.bridgeGap || latestYear >= new Date().getFullYear() - 1
        if (yearlyDiv > 0 && recentEnough) {
          fallbackTTM = yearlyDiv
          console.log(`✅ [TTM Fallback] Using ${latestYear} dividend: ${fallbackTTM}`)
        }
      }
    }
    
    const reliableEPS = sources.liveQuote?.eps || sources.profile?.eps || null
    // Kurs in der Handelswährung wie die Dividenden (Pence → Pfund bei .L)
    const rawPrice = sources.liveQuote?.price || sources.profile?.price || null
    const reliablePrice = typeof rawPrice === 'number' ? fmpPriceToTickerCurrency(ticker, rawPrice) : null
    const { currency } = normalizeQuoteCurrency(sources.profile?.currency)
    
    let payoutRatio = 0
    let currentYield = 0
    
    if (reliableEPS && reliableEPS > 0 && fallbackTTM > 0) {
      payoutRatio = fallbackTTM / reliableEPS
      console.log(`📊 [Payout] TTM ${fallbackTTM.toFixed(4)} / EPS ${reliableEPS.toFixed(3)} = ${(payoutRatio * 100).toFixed(1)}%`)
    }
    
    if (reliablePrice && reliablePrice > 0 && fallbackTTM > 0) {
      currentYield = fallbackTTM / reliablePrice
      console.log(`📊 [Yield] TTM ${fallbackTTM.toFixed(4)} / Price ${reliablePrice} = ${(currentYield * 100).toFixed(2)}%`)
    }
    
    const payoutSafetyResult = getPayoutSafety(payoutRatio)
    
    return {
      dividendYield: currentYield,
      // Ohne Kurs bleibt die Rendite oben bei 0, obwohl sie nur unbekannt ist
      priceAvailable: typeof reliablePrice === 'number' && reliablePrice > 0,
      payoutRatio: Math.min(Math.max(payoutRatio, 0), 2.0),
      exDividendDate: null,
      dividendPerShareTTM: fallbackTTM,
      currency,
      modernDataUsed: true,
      dataRange: `2005-${new Date().getFullYear()}`,
      splitAdjusted: true,
      payoutSafety: payoutSafetyResult
    }
    
  } catch (error) {
    console.warn(`⚠️ Financial context failed for ${ticker}:`, error)
    return null
  }
}

// Helper function to get stock quote directly from FMP
async function getDirectStockQuote(ticker: string, apiKey: string) {
  try {
    const response = await fetch(`https://financialmodelingprep.com/api/v3/quote/${ticker}?apikey=${apiKey}`)
    if (!response.ok) return null
    const data = await response.json()
    return Array.isArray(data) ? data[0] : data
  } catch (error) {
    console.error('Error fetching stock quote:', error)
    return null
  }
}


// Ohne Angabe fror Next 13.5 diese GET-Route samt FMP-Antworten pro Deployment
// ein (Kurs, Kursziele, Surprises blieben auf dem Stand des ersten Aufrufs)
export const revalidate = 900
export async function GET(
  req: Request,
  { params }: { params: { ticker: string } }
) {
  const { ticker } = params
  
  try {
    console.log(`🚀 [API] Enhanced dividend analysis for ${ticker}`)
    
    const apiKey = process.env.FMP_API_KEY
    if (!apiKey) {
      throw new Error('FMP API key not configured')
    }
    
    // Sammelt, welche Abrufe an einer Störung der Quelle scheitern (siehe Outages)
    const outages: Outages = new Set()

    // ✅ Direct FMP API Calls (no recursive dataService)
    let dividendHistorical: FmpDividendRow[] = []
    // Schlägt der Abruf fehl, ist offen, ob die Aktie Dividenden zahlt. Die Antwort
    // sagt das unten in status.historyLoaded, damit die Oberfläche in dem Fall
    // nicht "keine Dividende" behauptet.
    let historyLoaded = true
    try {
      dividendHistorical = await fetchDividendHistorical(ticker, apiKey, outages)
    } catch (fetchError) {
      historyLoaded = false
      console.warn(`⚠️ Dividend history fetch failed for ${ticker}:`, fetchError)
    }
    
    // ✅ Convert array to yearly aggregates first
    const yearlyDividends: Record<string, number> = {}
    dividendHistorical.forEach((dividend: any) => {
      if (dividend.date && dividend.dividend) {
        const year = new Date(dividend.date).getFullYear().toString()
        yearlyDividends[year] = (yearlyDividends[year] || 0) + dividend.dividend
      }
    })
    
    // ✅ Filter to modern data only  
    const modernDividends = filterModernDividends(yearlyDividends)
    
    // 🔧 SPLIT ADJUSTMENT: Load stock splits and adjust dividends quarterly
    const stockSplits = await fetchStockSplits(ticker, apiKey, outages)
    const splitAdjustedRaw = await applySplitAdjustmentsQuarterly(ticker, apiKey, stockSplits, outages)
    // ✅ Filter out the current (incomplete) calendar year — otherwise the latest
    // partial year distorts yearly history, year-over-year growth and CAGR.
    // Quarterly history below still shows the current year's actual payments.
    const splitAdjustedDividends = filterModernDividends(splitAdjustedRaw)
    
    console.log(`📊 Split adjustment for ${ticker}: ${stockSplits.length} splits found`)
    if (stockSplits.length > 0) {
      console.log(`📊 Original vs Adjusted (sample):`, {
        original: Object.keys(modernDividends).slice(0, 3).reduce((acc, year) => ({
          ...acc, 
          [year]: modernDividends[year]
        }), {}),
        adjusted: Object.keys(splitAdjustedDividends).slice(0, 3).reduce((acc, year) => ({
          ...acc, 
          [year]: splitAdjustedDividends[year]
        }), {})
      })
    }
    
    // ✅ PARALLEL: Load all enhanced data (using split-adjusted dividends)
    const [financialData, currentQuote, quarterlyData, payoutHistory, healthMetrics] = await Promise.allSettled([
      getFinancialContextModern(ticker, splitAdjustedDividends, outages),
      getDirectStockQuote(ticker, apiKey),
      getQuarterlyDividendHistory(ticker, apiKey, outages),
      getPayoutRatioHistory(ticker, apiKey, splitAdjustedDividends, outages),
      getFinancialHealthMetrics(ticker, apiKey, outages)
    ])
    
    const financial = financialData.status === 'fulfilled' ? financialData.value : null
    const quote = currentQuote.status === 'fulfilled' ? currentQuote.value : null
    const quarterly = quarterlyData.status === 'fulfilled' ? quarterlyData.value : []
    const payoutRatioHistory = payoutHistory.status === 'fulfilled' ? payoutHistory.value : []
    const health = healthMetrics.status === 'fulfilled' ? healthMetrics.value : null
    
    // ✅ Calculate CAGR analysis - enhanced version (using split-adjusted data)
    const growthAnalysis = analyzeDividendGrowth(splitAdjustedDividends)
    const cagrAnalysis = calculateDividendCAGR(splitAdjustedDividends) // Use split-adjusted data 
    
    // ✅ Add detailed CAGR periods - use existing function structure
    const detailedCAGRs = {
      summary: 'CAGR periods calculated from historical data',
      periods: cagrAnalysis || []
    }
    
    // ✅ Process modern data for categorization
    const processedData = Object.entries(splitAdjustedDividends)
      .map(([year, amount]) => ({
        year: parseInt(year),
        dividendPerShare: amount as number,
        growth: 0
      }))
      .sort((a, b) => a.year - b.year)

    // Calculate growth rates
    processedData.forEach((entry, index) => {
      if (index > 0) {
        const prevAmount = processedData[index - 1].dividendPerShare
        if (prevAmount > 0) {
          entry.growth = ((entry.dividendPerShare - prevAmount) / prevAmount) * 100
        }
      }
    })
    
    // 🚀 ENHANCED Response with professional dividend analysis
    const response = {
      historical: splitAdjustedDividends,
      forecasts: [], // TODO: Add analyst estimates if available
      
      // ✅ Current dividend information
      currentInfo: financial ? {
        currentYield: financial.dividendYield || 0,
        payoutRatio: financial.payoutRatio || 0,
        exDividendDate: financial.exDividendDate,
        dividendPerShareTTM: financial.dividendPerShareTTM || 0,
        lastDividendDate: getLastDividendDateModern(splitAdjustedDividends, quarterly),
        dividendGrowthRate: calculateDividendGrowthRateModern(splitAdjustedDividends),
        
        // ✅ PROFESSIONAL categorization
        dividendQuality: getDividendQualityModern(processedData),
        growthTrend: getGrowthTrendModern(processedData),
        payoutSafety: financial.payoutSafety
      } : null,
      
      // ✅ NEW: Enhanced analysis sections
      quarterlyHistory: quarterly,
      payoutRatioHistory: payoutRatioHistory,
      cagrAnalysis: cagrAnalysis,
      financialHealth: health,
      
      // ✅ RESTORED: Growth analysis and detailed CAGRs
      growthAnalysis: growthAnalysis,
      detailedCAGRs: detailedCAGRs,
      
      dataQuality: {
        score: Math.min(100, (dividendHistorical.length * 5) + 20),
        issues: [],
        sources: ['FMP Dividend History', 'FMP Financial Data'],
        coverage: Math.min(100, dividendHistorical.length * 5),
        recommendations: [
          `20-Jahres Dividendendaten für Konsistenz`,
          `Split-adjusted Werte für Genauigkeit`,
          `Quartalsweise Historie für Details`
        ]
      },
      
      ticker: ticker.toUpperCase(),
      // Währung aller Beträge (Handelswährung des Kurses, bei .L GBP statt Pence)
      currency: financial?.currency ?? (isPenceTicker(ticker) ? 'GBP' : null),
      lastUpdated: new Date().toISOString(),

      status: {
        success: true,
        dataQuality: modernDividends && Object.keys(modernDividends).length >= 10 ? 'excellent' : 'good',
        sourcesUsed: 2,
        yearsOfData: Object.keys(modernDividends).length,
        ttmCalculationSuccess: (financial?.dividendPerShareTTM ?? 0) > 0,
        yieldCalculationSuccess: (financial?.dividendYield ?? 0) > 0,
        // Unterscheiden "nichts gezahlt" von "nicht geladen": Bei false stehen die
        // Nullen in currentInfo für fehlende Daten, nicht für einen Wert von null.
        // Die Historie wird je Anfrage mehrfach abgerufen; scheitert einer dieser
        // Abrufe an einer Störung, gilt sie ebenfalls als nicht geladen.
        historyLoaded: historyLoaded && !outages.has('history'),
        priceAvailable: financial?.priceAvailable ?? false,
        // Abrufe, die an einer Störung der Quelle scheiterten; leer im Normalfall
        temporaryFailures: Array.from(outages),
        modernDataFilter: true,
        splitAdjusted: true,
        dataRange: `2005-${new Date().getFullYear()-1}`,
        enhancedAnalysis: true,
        quarterlyDataAvailable: quarterly.length > 0,
        payoutHistoryAvailable: payoutRatioHistory.length > 0,
        healthMetricsAvailable: health !== null
      }
    }
    
    console.log(`✅ [API] ${ticker} enhanced dividend analysis served - Years: ${Object.keys(modernDividends).length}, Quarterly: ${quarterly.length}, Health: ${health ? 'Yes' : 'No'}`)
    
    // Eine Antwort aus einer Störung nicht zwischenspeichern, damit der nächste
    // Abruf es erneut versucht. Sonst stünden ihre Nullen bis zu 24 Stunden.
    const degraded = outages.size > 0
    if (degraded) {
      console.warn(`⚠️ [API] ${ticker} dividend analysis degraded, not cached: ${Array.from(outages).join(', ')}`)
    }

    return NextResponse.json(response, {
      headers: {
        'Cache-Control': degraded ? 'no-store' : 'public, s-maxage=86400, stale-while-revalidate=43200'
      }
    })
    
  } catch (error) {
    console.error(`❌ [API] Error in enhanced dividend analysis for ${ticker}:`, error)    
    return NextResponse.json({
      error: 'Failed to fetch enhanced dividend data',
      ticker: ticker.toUpperCase(),
      lastUpdated: new Date().toISOString()
    }, { status: 500 })
  }
}

// ✅ Helper Functions - FIXED: Use quarterly data for last dividend date
function getLastDividendDateModern(modernDividends: Record<string, number>, quarterlyData?: QuarterlyDividend[]): string | null {
  // ✅ PRIORITY: Use quarterly data if available (more current)
  if (quarterlyData && quarterlyData.length > 0) {
    const latestQuarterly = quarterlyData
      .filter(q => q.amount > 0)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0]
    
    if (latestQuarterly) {
      return latestQuarterly.date
    }
  }
  
  // ✅ FALLBACK: Use annual data
  const years = Object.keys(modernDividends)
    .map(y => parseInt(y))
    .sort((a, b) => b - a)
  
  if (years.length === 0) return null
  
  for (const year of years) {
    if (modernDividends[year.toString()] > 0) {
      return `${year}-12-31`
    }
  }
  
  return null
}

function calculateDividendGrowthRateModern(modernDividends: Record<string, number>): number {
  const years = Object.keys(modernDividends)
    .map(y => parseInt(y))
    .sort()
  
  if (years.length < 2) return 0
  
  const recentYears = years.slice(-5)
  
  if (recentYears.length < 2) {
    const latestYear = years[years.length - 1]
    const previousYear = years[years.length - 2]
    
    const latest = modernDividends[latestYear.toString()]
    const previous = modernDividends[previousYear.toString()]
    
    if (previous === 0) return 0
    return ((latest - previous) / previous) * 100
  }
  
  const growthRates: number[] = []
  
  for (let i = 1; i < recentYears.length; i++) {
    const currentDiv = modernDividends[recentYears[i].toString()]
    const previousDiv = modernDividends[recentYears[i - 1].toString()]
    
    if (previousDiv > 0) {
      const growthRate = ((currentDiv - previousDiv) / previousDiv) * 100
      growthRates.push(growthRate)
    }
  }
  
  if (growthRates.length === 0) return 0
  
  return growthRates.reduce((sum, rate) => sum + rate, 0) / growthRates.length
}

// ✅ PROFESSIONAL, NEUTRAL evaluations
function getDividendQualityModern(data: Array<{ year: number; dividendPerShare: number; growth: number }>): string {
  if (data.length < 5) return 'Unzureichende Daten'
  
  const increases = data.filter(d => d.growth > 0).length
  const cuts = data.filter(d => d.growth < -5).length
  const totalYears = data.length
  
  if (totalYears >= 19 && increases >= 15 && cuts === 0) return 'Konstante Dividende'
  if (totalYears >= 15 && increases >= 12 && cuts <= 1) return 'Stabile Historie'  
  if (cuts === 0 && totalYears >= 10) return 'Keine Kürzungen'
  if (cuts > 2) return 'Variable Historie'
  if (increases > cuts) return 'Überwiegend steigend'
  return 'Rückläufig'
}

function getGrowthTrendModern(data: Array<{ year: number; dividendPerShare: number; growth: number }>): string {
  if (data.length < 3) return 'Unzureichende Daten'
  
  const recent5 = data.slice(-5)
  const avgGrowth = recent5.reduce((sum, d) => sum + d.growth, 0) / recent5.length
  
  if (avgGrowth > 15) return 'Starke Steigerung'
  if (avgGrowth > 10) return 'Überdurchschnittlich'
  if (avgGrowth > 5) return 'Moderater Anstieg'
  if (avgGrowth > 2) return 'Leichter Anstieg'
  if (avgGrowth > -2) return 'Seitwärtstrend'
  if (avgGrowth > -10) return 'Rückläufig'
  return 'Deutlicher Rückgang'
}