import { NextRequest, NextResponse } from 'next/server'
import { getFinancialData as getSecData } from '@/lib/sec/secDataStore'
import { fiscalYearOfPeriodEnd } from '@/lib/sec/secFinancialService'
import {
  getReportingCurrencyInfo,
  isForeignReporting,
  convertStatementRow,
  convertKeyMetricsRow,
} from '@/lib/fmpCurrency'

// Wrapper um fetch + next-cache. Schützt vor dem Pattern, dass FMP bei
// Rate-Limit eine leere Response liefert und Vercel diese dann für die
// volle TTL cached → User sieht 1h lang "Keine Daten verfügbar" obwohl
// FMP längst wieder antwortet.
//
// Strategie: Bei leerer/fehlerhafter Response einmal mit cache:'no-store'
// retry — das bustet potentiell den schlechten Cache und holt frische Daten.
// TTL ist auf 10min reduziert (vorher 1h), damit der Worst-Case-Stuck-State
// auf max. 10min begrenzt ist.
async function fmpFetchSafe(url: string, ttlSeconds = 600): Promise<unknown> {
  const r = await fetch(url, { next: { revalidate: ttlSeconds } })
  if (!r.ok) return null
  const data = await r.json()

  const isInvalid =
    (Array.isArray(data) && data.length === 0) ||
    (data && typeof data === 'object' && 'Error Message' in (data as Record<string, unknown>))

  if (isInvalid) {
    console.warn(`[FMP] Empty/error response from ${url.split('?')[0].split('/').slice(-3).join('/')}, retrying without cache`)
    try {
      const r2 = await fetch(url, { cache: 'no-store' })
      if (r2.ok) {
        const data2 = await r2.json()
        if (Array.isArray(data2) && data2.length > 0) return data2
      }
    } catch {
      // Retry fehlgeschlagen — Original (leer) zurückgeben
    }
  }
  return data
}

// ─── SEC → FMP Format Adapter ────────────────────────────────────────────────
// Wandelt SEC XBRL Daten ins FMP Income-Statement Format um,
// sodass der Client (FinancialAnalysisClient) nichts ändern muss.

// SEC Override: Alle verfügbaren Metriken aus SEC XBRL
interface SecOverride {
  // Income Statement
  revenue?: number
  netIncome?: number
  grossProfit?: number
  operatingIncome?: number
  costOfRevenue?: number
  eps?: number
  researchAndDevelopmentExpenses?: number
  sellingGeneralAndAdministrative?: number
  incomeTaxExpense?: number
  depreciationAndAmortization?: number
  // Balance Sheet
  totalAssets?: number
  totalLiabilities?: number
  stockholdersEquity?: number
  cashAndShortTermInvestments?: number
  cashAndCashEquivalents?: number
  longTermDebt?: number
  inventory?: number
  netReceivables?: number
  accountPayables?: number
  goodwill?: number
  propertyPlantEquipmentNet?: number
  commonStockSharesOutstanding?: number
  weightedAverageShsOut?: number
  // Cash Flow
  operatingCashFlow?: number
  capitalExpenditure?: number
  freeCashFlow?: number
  dividendsPaid?: number
  commonStockRepurchased?: number
}

/**
 * Schlüssel einer FMP-Jahreszeile für die Zuordnung der SEC-Periode: aus dem
 * Stichtag, nicht aus calendarYear. FMP benennt das Jahr so, wie die Firma es
 * nennt, und das ist nicht einheitlich: Home Depot führt das Jahr bis 01.02.2026
 * als 2025, Nvidia das Jahr bis 25.01.2026 als 2026. Mit calendarYear trug bei
 * Home Depot, Target und Lowe's jede Zeile die SEC-Werte des Vorjahres (HD 2025:
 * Umsatz 159,5 statt 164,7 Mrd. $), bei Johnson & Johnson die Zeilen 2021 und 2022.
 * Die SEC-Perioden sind nach derselben Funktion benannt (secFinancialService).
 */
function secPeriodKey(stmt: any): string | null {
  const fiscalYear = fiscalYearOfPeriodEnd(stmt?.date)
  if (fiscalYear != null) return String(fiscalYear)
  return stmt?.calendarYear ? String(stmt.calendarYear) : null
}

/** Ab dieser Abweichung der Umsatzkosten (in Anteilen vom Umsatz) gilt der SEC-Bruttogewinn als unbrauchbar */
const MAX_COST_GAP = 0.05
/** Passen die Kosten nicht, genügt eine Bruttomarge, die höchstens so weit von der FMP-Marge entfernt liegt */
const MAX_MARGIN_GAP = 0.05

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Passt der Bruttogewinn aus den SEC-Daten zu den Kosten, die FMP ausweist?
 *
 * Viele Firmen melden keinen Bruttogewinn. secFinancialService rechnet ihn dann
 * als Umsatz minus Umsatzkosten, und das Kostenfeld der SEC deckt nicht immer
 * alle Kosten ab: Bei UnitedHealth sind es nur die Kosten verkaufter Produkte
 * (50,7 Mrd. $), die Leistungen für Versicherte fehlen. Heraus kamen 396,9 Mrd. $
 * Bruttogewinn bei 447,6 Mrd. $ Umsatz, also 88,7 % Marge statt 18,5 %. Genauso
 * bei Elevance (89 statt 26 %), CVS (45 statt 14 %) und Cigna (22 statt 10 %).
 *
 * Verglichen werden die Kosten (Umsatz minus Bruttogewinn) beider Quellen, jede
 * mit ihrem eigenen Umsatz, damit ein anders abgegrenzter Umsatz hier nicht
 * mitzählt. Kleine Unterschiede sind Abgrenzung (Caterpillar 1,5 Punkte), die
 * falschen Fälle liegen ab 12 Punkten aufwärts. Ohne Vergleichswert von FMP
 * bleibt es beim SEC-Wert.
 *
 * Zweiter Weg über die Marge: Trägt die SEC für ein Jahr die später angepassten
 * Zahlen (Danaher 2017 nach der Abspaltung von Envista: 15,5 statt 18,3 Mrd. $
 * Umsatz), dann sind Umsatz und Kosten beide kleiner als bei FMP und der
 * Kostenvergleich schlägt fehl. Der FMP-Bruttogewinn stünde neben dem SEC-Umsatz
 * (65,9 % Marge, richtig sind 55,2 %). Deshalb passt der SEC-Bruttogewinn auch
 * dann, wenn seine Marge (jede Quelle mit ihrem eigenen Umsatz) höchstens 5 Punkte
 * von der FMP-Marge abweicht. Bei gleichem Umsatz sind beide Wege dieselbe Rechnung,
 * UnitedHealth und die anderen bleiben also draußen.
 */
function secGrossProfitFits(stmt: any, o: SecOverride): boolean {
  if (o.grossProfit === undefined) return false
  const fmpRevenue = finite(stmt?.revenue)
  const fmpGross = finite(stmt?.grossProfit)
  if (fmpRevenue == null || fmpRevenue <= 0 || fmpGross == null) return true
  const fmpCost = fmpRevenue - fmpGross
  // FMP ohne Umsatzkosten (Bruttogewinn gleich Umsatz) taugt nicht als Maßstab
  if (fmpCost <= 0) return true
  const secRevenue = o.revenue ?? fmpRevenue
  const secCost = secRevenue - o.grossProfit
  if (Math.abs(secCost - fmpCost) / fmpRevenue <= MAX_COST_GAP) return true
  if (secRevenue <= 0) return false
  return Math.abs(o.grossProfit / secRevenue - fmpGross / fmpRevenue) <= MAX_MARGIN_GAP
}

async function getSecOverrides(
  ticker: string,
  period: 'annual' | 'quarterly',
  years: number
): Promise<{ overrides: Map<string, SecOverride>; source: 'sec-xbrl' | 'none' }> {
  if (period !== 'annual') {
    return { overrides: new Map(), source: 'none' }
  }

  try {
    const secData = await getSecData(ticker, { years, period: 'annual' })

    if (!secData.periods || secData.periods.length === 0) {
      return { overrides: new Map(), source: 'none' }
    }

    const overrides = new Map<string, SecOverride>()

    for (const p of secData.periods) {
      const year = p.period
      const o: SecOverride = {}

      // Income Statement
      if (p.revenue !== null) o.revenue = p.revenue
      if (p.netIncome !== null) o.netIncome = p.netIncome
      if (p.grossProfit !== null) o.grossProfit = p.grossProfit
      if (p.operatingIncome !== null) o.operatingIncome = p.operatingIncome
      if (p.costOfRevenue !== null) o.costOfRevenue = p.costOfRevenue
      // Kein EPS und keine Aktienzahlen aus SEC: XBRL-Fakten sind "as reported" zum
      // Filing-Zeitpunkt und nicht splitbereinigt. NVDA zeigte 2022 3,85 $ neben
      // 2023 0,17 $ (10:1-Split), die Aktienzahl eine Verzehnfachung. FMP ist bereinigt.
      if (p.rd !== null) o.researchAndDevelopmentExpenses = p.rd
      if (p.sga !== null) o.sellingGeneralAndAdministrative = p.sga
      if (p.incomeTax !== null) o.incomeTaxExpense = p.incomeTax
      if (p.depreciation !== null) o.depreciationAndAmortization = p.depreciation
      // Balance Sheet
      if (p.totalAssets !== null) o.totalAssets = p.totalAssets
      if (p.totalLiabilities !== null) o.totalLiabilities = p.totalLiabilities
      if (p.shareholdersEquity !== null) o.stockholdersEquity = p.shareholdersEquity
      if (p.cash !== null) { o.cashAndShortTermInvestments = p.cash; o.cashAndCashEquivalents = p.cash }
      if (p.longTermDebt !== null) o.longTermDebt = p.longTermDebt
      // Keine Gesamtschulden aus SEC. FMP rechnet die Leasingverbindlichkeiten mit, die
      // Bilanzposten der SEC nicht, und der SEC-Wert lag nur für einen Teil der Jahre vor.
      // Jahr für Jahr gemischt sprang die Reihe: Pfizer zeigte 2020 4,0 Mrd. $ zwischen
      // 50,8 und 37,0, Coca-Cola bis 2023 rund 6 Mrd. $ weniger als danach. Aus einer
      // Quelle passt totalDebt auch zu netDebt und den Kennzahlen, die von FMP kommen.
      if (p.inventory !== null) o.inventory = p.inventory
      if (p.accountsReceivable !== null) o.netReceivables = p.accountsReceivable
      if (p.accountsPayable !== null) o.accountPayables = p.accountsPayable
      if (p.goodwill !== null) o.goodwill = p.goodwill
      if (p.propertyPlantEquip !== null) o.propertyPlantEquipmentNet = p.propertyPlantEquip
      // Cash Flow
      if (p.operatingCashFlow !== null) o.operatingCashFlow = p.operatingCashFlow
      if (p.capex !== null) o.capitalExpenditure = -Math.abs(p.capex) // FMP speichert CapEx als negativ
      if (p.freeCashFlow !== null) o.freeCashFlow = p.freeCashFlow
      if (p.dividendsPaid !== null) o.dividendsPaid = -Math.abs(p.dividendsPaid) // FMP: negativ
      if (p.shareRepurchase !== null) o.commonStockRepurchased = -Math.abs(p.shareRepurchase) // FMP: negativ

      if (Object.keys(o).length > 0) {
        overrides.set(year, o)
      }
    }

    console.log(`✅ [SEC] ${ticker}: ${overrides.size} Jahre, alle Metriken von SEC XBRL`)
    return { overrides, source: 'sec-xbrl' }
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown'
    console.warn(`⚠️ [SEC] Fallback auf FMP für ${ticker}: ${msg}`)
    return { overrides: new Map(), source: 'none' }
  }
}

// ─── Main Route ──────────────────────────────────────────────────────────────

interface FinancialDataResponse {
  incomeStatements: any[]
  balanceSheets: any[]
  cashFlows: any[]
  keyMetrics: any[]
  dividends: any[]
  ticker: string
  period: string
  years: number
  _dataSource?: {
    financials: 'sec-xbrl' | 'fmp'
    revenue?: 'sec-xbrl' | 'fmp'
    netIncome?: 'sec-xbrl' | 'fmp'
    keyMetrics?: 'fmp'
    dividends?: 'fmp'
    other: 'fmp'
  }
  /** Währung der gelieferten Beträge. Bei ADRs (TSM: TWD) wird in die
   *  Handelswährung umgerechnet; `convertedFrom` nennt dann die Berichtswährung. */
  _currency?: {
    currency: string | null
    convertedFrom: string | null
    fxRate: number | null
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: { ticker: string } }
) {
  const { ticker } = params
  const { searchParams } = new URL(request.url)

  const years = parseInt(searchParams.get('years') || '5')
  const period = searchParams.get('period') || 'annual'
  // ?currency=reported liefert die Rohwerte in Berichtswährung (SEC-Vergleichsseite)
  const keepReportedCurrency = searchParams.get('currency') === 'reported'

  if (!/^[A-Z0-9.-]{1,10}$/i.test(ticker)) {
    return NextResponse.json({ error: 'Invalid ticker format' }, { status: 400 })
  }
  if (!['annual', 'quarterly'].includes(period)) {
    return NextResponse.json({ error: 'Invalid period' }, { status: 400 })
  }
  if (years < 1 || years > 20) {
    return NextResponse.json({ error: 'Invalid years range (1-20)' }, { status: 400 })
  }

  const apiKey = process.env.FMP_API_KEY
  if (!apiKey) {
    return NextResponse.json({ error: 'API key not configured' }, { status: 500 })
  }

  try {
    const requestLimit = years * (period === 'quarterly' ? 4 : 1)

    // ── Parallel: SEC XBRL + FMP laden (via fmpFetchSafe mit Auto-Retry) ──
    const [
      secResult,
      incomeData,
      balanceData,
      cashFlowData,
      keyMetricsData,
      dividendsData,
      currencyInfo
    ] = await Promise.all([
      getSecOverrides(ticker.toUpperCase(), period as 'annual' | 'quarterly', years),
      fmpFetchSafe(`https://financialmodelingprep.com/api/v3/income-statement/${ticker}?period=${period}&limit=${requestLimit}&apikey=${apiKey}`),
      fmpFetchSafe(`https://financialmodelingprep.com/api/v3/balance-sheet-statement/${ticker}?period=${period}&limit=${requestLimit}&apikey=${apiKey}`),
      fmpFetchSafe(`https://financialmodelingprep.com/api/v3/cash-flow-statement/${ticker}?period=${period}&limit=${requestLimit}&apikey=${apiKey}`),
      fmpFetchSafe(`https://financialmodelingprep.com/api/v3/key-metrics/${ticker}?period=${period}&limit=${requestLimit}&apikey=${apiKey}`),
      // stock_dividend liefert {historical: [...]} statt array — eigene Behandlung
      fetch(`https://financialmodelingprep.com/api/v3/historical-price-full/stock_dividend/${ticker}?apikey=${apiKey}`, {
        next: { revalidate: 7200 }
      }),
      getReportingCurrencyInfo(ticker, apiKey).catch(() => null),
    ])

    // ADRs mit fremder Berichtswährung (TSM: TWD, Kurs in USD). Die SEC-Werte
    // passen hier nicht dazu: EPS je Stammaktie statt je ADR (TSM: 5 Aktien je
    // ADR) und oft ältere Jahrgänge. Deshalb nur FMP nehmen und umrechnen.
    const foreignReporting = !!currencyInfo && isForeignReporting(currencyInfo)
    const fxRate = foreignReporting && !keepReportedCurrency ? currencyInfo!.fxToTrading : null
    const convertToTrading = fxRate != null
    if (foreignReporting && !keepReportedCurrency && fxRate == null) {
      console.warn(`[financial-data] ${ticker}: kein FX-Kurs ${currencyInfo!.reportedCurrency}->${currencyInfo!.tradingCurrency}, liefere Berichtswährung`)
    }

    // ── Responses normalisieren ──────────────────────────────────────────
    let incomeStatements: any[] = Array.isArray(incomeData) ? incomeData : []
    let balanceSheets: any[] = Array.isArray(balanceData) ? balanceData : []
    let cashFlows: any[] = Array.isArray(cashFlowData) ? cashFlowData : []
    let keyMetrics: any[] = Array.isArray(keyMetricsData) ? keyMetricsData : []

    if (convertToTrading) {
      const to = currencyInfo!.tradingCurrency!
      incomeStatements = incomeStatements.map(r => convertStatementRow(r, fxRate!, to))
      balanceSheets = balanceSheets.map(r => convertStatementRow(r, fxRate!, to))
      cashFlows = cashFlows.map(r => convertStatementRow(r, fxRate!, to))
      keyMetrics = keyMetrics.map(r => convertKeyMetricsRow(r, fxRate!))
    }
    const dividendsRaw = dividendsData.ok ? await dividendsData.json() : null
    const dividends = dividendsRaw?.historical || []

    // ── SEC-Overrides anwenden (ALLE Metriken) ────────────────────────────
    const { overrides, source: secSource } = secResult
    let dataSource: 'sec-xbrl' | 'fmp' = 'fmp'

    if (secSource === 'sec-xbrl' && overrides.size > 0 && !foreignReporting) {
      let secPeriodsApplied = 0

      // Income Statements patchen
      incomeStatements = incomeStatements.map((stmt: any) => {
        const year = secPeriodKey(stmt)
        if (!year) return stmt
        const o = overrides.get(year)
        if (!o) return stmt
        secPeriodsApplied++
        // Bruttogewinn und Umsatzkosten nur gemeinsam und nur, wenn sie zu FMP passen;
        // sonst bleiben beide von FMP (siehe secGrossProfitFits)
        const grossFromSec = secGrossProfitFits(stmt, o)
        return {
          ...stmt,
          // Income Statement Felder
          ...(o.revenue !== undefined && { revenue: o.revenue }),
          ...(o.netIncome !== undefined && { netIncome: o.netIncome }),
          ...(grossFromSec && { grossProfit: o.grossProfit }),
          ...(o.operatingIncome !== undefined && { operatingIncome: o.operatingIncome }),
          ...(grossFromSec && o.costOfRevenue !== undefined && { costOfGoodsAndServicesSold: o.costOfRevenue, costOfRevenue: o.costOfRevenue }),
          ...(o.researchAndDevelopmentExpenses !== undefined && { researchAndDevelopmentExpenses: o.researchAndDevelopmentExpenses }),
          ...(o.sellingGeneralAndAdministrative !== undefined && { sellingGeneralAndAdministrative: o.sellingGeneralAndAdministrative }),
          ...(o.incomeTaxExpense !== undefined && { incomeTaxExpense: o.incomeTaxExpense }),
          ...(o.depreciationAndAmortization !== undefined && { depreciationAndAmortization: o.depreciationAndAmortization }),
          _source: 'sec-xbrl',
        }
      })

      // Balance Sheets patchen
      balanceSheets = (Array.isArray(balanceSheets) ? balanceSheets : []).map((stmt: any) => {
        const year = secPeriodKey(stmt)
        if (!year) return stmt
        const o = overrides.get(year)
        if (!o) return stmt
        return {
          ...stmt,
          ...(o.totalAssets !== undefined && { totalAssets: o.totalAssets }),
          ...(o.totalLiabilities !== undefined && { totalLiabilities: o.totalLiabilities }),
          ...(o.stockholdersEquity !== undefined && { totalStockholdersEquity: o.stockholdersEquity, stockholdersEquity: o.stockholdersEquity }),
          ...(o.cashAndCashEquivalents !== undefined && { cashAndCashEquivalents: o.cashAndCashEquivalents }),
          ...(o.cashAndShortTermInvestments !== undefined && { cashAndShortTermInvestments: o.cashAndShortTermInvestments }),
          ...(o.longTermDebt !== undefined && { longTermDebt: o.longTermDebt }),
          ...(o.inventory !== undefined && { inventory: o.inventory }),
          ...(o.netReceivables !== undefined && { netReceivables: o.netReceivables }),
          ...(o.accountPayables !== undefined && { accountPayables: o.accountPayables }),
          ...(o.goodwill !== undefined && { goodwill: o.goodwill }),
          ...(o.propertyPlantEquipmentNet !== undefined && { propertyPlantEquipmentNet: o.propertyPlantEquipmentNet }),
          _source: 'sec-xbrl',
        }
      })

      // Cash Flows patchen
      cashFlows = (Array.isArray(cashFlows) ? cashFlows : []).map((stmt: any) => {
        const year = secPeriodKey(stmt)
        if (!year) return stmt
        const o = overrides.get(year)
        if (!o) return stmt
        return {
          ...stmt,
          ...(o.operatingCashFlow !== undefined && { operatingCashFlow: o.operatingCashFlow }),
          ...(o.capitalExpenditure !== undefined && { capitalExpenditure: o.capitalExpenditure }),
          ...(o.freeCashFlow !== undefined && { freeCashFlow: o.freeCashFlow }),
          ...(o.dividendsPaid !== undefined && { dividendsPaid: o.dividendsPaid }),
          ...(o.commonStockRepurchased !== undefined && { commonStockRepurchased: o.commonStockRepurchased }),
          ...(o.depreciationAndAmortization !== undefined && { depreciationAndAmortization: o.depreciationAndAmortization }),
          // Die SEC-Tags enthalten teils nur die Abschreibung auf Sachanlagen, ohne Amortisation
          // (MSFT GJ 2025: 22,0 statt 34,2 Mrd.). Owner Earnings brauchen den vollen Wert.
          depreciationAndAmortizationFmp: stmt.depreciationAndAmortization,
          _source: 'sec-xbrl',
        }
      })

      if (secPeriodsApplied > 0) dataSource = 'sec-xbrl'
      console.log(`📊 [SEC→FMP Merge] ${ticker}: ${secPeriodsApplied}/${incomeStatements.length} Perioden von SEC XBRL (Income+Balance+CashFlow)`)
    }

    const response: FinancialDataResponse = {
      incomeStatements,
      balanceSheets: Array.isArray(balanceSheets) ? balanceSheets : [],
      cashFlows: Array.isArray(cashFlows) ? cashFlows : [],
      keyMetrics: Array.isArray(keyMetrics) ? keyMetrics : [],
      dividends: Array.isArray(dividends) ? dividends : [],
      ticker: ticker.toUpperCase(),
      period,
      years,
      _dataSource: {
        financials: dataSource,
        keyMetrics: 'fmp',
        dividends: 'fmp',
        other: 'fmp',
      },
      _currency: {
        currency: convertToTrading
          ? currencyInfo!.tradingCurrency
          : currencyInfo?.reportedCurrency ?? null,
        convertedFrom: convertToTrading ? currencyInfo!.reportedCurrency : null,
        fxRate,
      },
    }

    console.log(`✅ Financial data for ${ticker}: ${incomeStatements.length} periods [Source: ${dataSource}]`)

    return NextResponse.json(response)

  } catch (error) {
    console.error(`Financial data error for ${ticker}:`, error)
    return NextResponse.json({
      error: 'Failed to fetch financial data',
      incomeStatements: [],
      balanceSheets: [],
      cashFlows: [],
      keyMetrics: [],
      dividends: [],
      ticker,
      period,
      years
    }, { status: 500 })
  }
}
