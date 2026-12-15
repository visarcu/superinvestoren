// src/components/AnalysisClient.tsx
// Überblick der Aktienseite: Kennzahlen-Leiste, Kurschart mit den drei Spuren
// (Superinvestoren, Insider, Kongress), vier Kennzahlen-Felder und darunter
// Quartalsbericht, Nachrichten, Analysten und Unternehmen.
'use client'

import { hasPremiumAccess } from '@/lib/premiumAccess'
import React, { useState, useEffect, useMemo } from 'react'
import { stocks } from '../data/stocks'
import { supabase } from '@/lib/supabaseClient'
import { useEarningsQuality } from '@/hooks/useEarningsQuality'
import { useValuationMultiples } from '@/hooks/useValuationMultiples'
import { affectsPe, cleanPeFor, describeEarnings } from '@/lib/earningsQualityRules'
import LoadingSpinner from '@/components/LoadingSpinner'
import { useCurrency } from '@/lib/CurrencyContext'
import { detectTickerCurrency, fmpPriceToTickerCurrency } from '@/lib/fmp'
import { currencySymbol } from '@/lib/displayFormat'
import MarketInsightSummary from '@/components/MarketInsightSummary'
import StockLatestNews from '@/components/StockLatestNews'
import StockAISidebar from '@/components/ai/StockAISidebar'
import type { CongressEvent, InsiderEvent, SmartMoneyEvent } from '@/lib/smartMoney.types'
import StockKpiStrip, { type KpiCell } from '@/components/stock/StockKpiStrip'
import StockSignature from '@/components/stock/StockSignature'
import MetricFields from '@/components/stock/MetricFields'
import { AnalystCard, CompanyCard, MoreFigures, type FigureGroup } from '@/components/stock/OverviewCards'
import { big, dateDE, money, num, pct } from '@/components/stock/format'
import type { MetricFrame } from '@/components/stock/metricData'
import { useFinclueScore } from '@/components/stock/useFinclueScore'
import { scoreGrade } from '@/lib/scoreGrade'
import { isLenderIndustry } from '@/lib/lenderIndustry'
import EtfOverviewClient from '@/components/stock/EtfOverviewClient'
import '@/components/stock/stock.css'

// ─── Typdefinitionen ────────────────────────────────────────────────────────
type Profile = {
  companyName?: string
  description?: string
  sector?: string
  industry?: string
  fullTimeEmployees?: number | string
  ipoDate?: string
  address?: string
  city?: string
  state?: string
  zip?: string
  country?: string
  phone?: string
  website?: string
  beta?: number
  volAvg?: number
  ceo?: string
  isin?: string
  isEtf?: boolean
}

type SegmentEntry = {
  date: string
  [key: string]: number | string
}

interface User {
  id: string
  email: string
  isPremium: boolean
}

interface PayoutSafetyData {
  text: string
  color: 'green' | 'yellow' | 'red' | 'gray'
  level: 'very_safe' | 'safe' | 'moderate' | 'risky' | 'critical' | 'unsustainable' | 'no_data'
  payout: number
}

interface EnhancedDividendData {
  currentYield?: number
  payoutRatio?: number
  exDividendDate?: string | null
  dividendPerShareTTM?: number
  lastDividendDate?: string | null
  dividendGrowthRate?: number
  dividendQuality?: string
  yieldClassification?: string
  growthTrend?: string
  payoutSafety?: PayoutSafetyData
  /** Aus status der Dividenden-Route: false heißt, die Nullen oben stehen für fehlende Daten */
  historyLoaded?: boolean
  priceAvailable?: boolean
}

// ─── Komponente: AnalysisClient ───────────────────────────────────────────────
export default function AnalysisClient({ ticker }: { ticker: string }) {
  const { setCurrency, detectCurrencyFromTicker } = useCurrency()

  const stock = stocks.find((s) => s.ticker === ticker)

  // 2) User State
  const [user, setUser] = useState<User | null>(null)
  const [loadingUser, setLoadingUser] = useState(true)

  // 4) States für Live-Daten
  const [dataLoaded, setDataLoaded] = useState(false)
  const [livePrice, setLivePrice] = useState<number | null>(null)
  const [liveMarketCap, setLiveMarketCap] = useState<number | null>(null)
  const [liveChangePct, setLiveChangePct] = useState<number | null>(null)
  const [livePriceAvg200, setLivePriceAvg200] = useState<number | null>(null)
  const [volume, setVolume] = useState<number | null>(null)
  const [previousClose, setPreviousClose] = useState<number | null>(null)
  const [dayLow, setDayLow] = useState<number | null>(null)
  const [dayHigh, setDayHigh] = useState<number | null>(null)
  const [week52Low, setWeek52Low] = useState<number | null>(null)
  const [week52High, setWeek52High] = useState<number | null>(null)

  // 5) States für andere Daten
  const [profileData, setProfileData] = useState<Profile | null>(null)
  const [irWebsite, setIrWebsite] = useState<string | null>(null)
  const [history, setHistory] = useState<{ date: string; close: number }[]>([])
  const [smartMoneyEvents, setSmartMoneyEvents] = useState<SmartMoneyEvent[]>([])
  const [insiderEvents, setInsiderEvents] = useState<InsiderEvent[]>([])
  const [congressEvents, setCongressEvents] = useState<CongressEvent[]>([])
  const [dividendHistory, setDividendHistory] = useState<{ date: string; dividend: number }[]>([])
  const [segmentData, setSegmentData] = useState<SegmentEntry[]>([])
  const [keyMetrics, setKeyMetrics] = useState<Record<string, any>>({})
  const [hasKeyMetrics, setHasKeyMetrics] = useState(false)

  // 6) States für Bilanz
  const [cashBS, setCashBS] = useState<number | null>(null)
  const [debtBS, setDebtBS] = useState<number | null>(null)
  const [netDebtBS, setNetDebtBS] = useState<number | null>(null)

  // 7) States für Dividend Dates
  const [exDate, setExDate] = useState<string | null>(null)
  const [payDate, setPayDate] = useState<string | null>(null)

  // 8) States für Bewertung & Margins
  const [peTTM, setPeTTM] = useState<number | null>(null)
  const earningsQuality = useEarningsQuality(ticker)
  const { data: ev } = useValuationMultiples(ticker, user?.isPremium ?? false)
  // Derselbe Abruf wie im Kopf der Seite; am Handy steht der Score in der Leiste
  const { scores } = useFinclueScore(ticker)
  const [pegTTM, setPegTTM] = useState<number | null>(null)
  const [psTTM, setPsTTM] = useState<number | null>(null)
  // Für Banken und Versicherer statt FCF-Rendite und Bruttomarge
  const [pbTTM, setPbTTM] = useState<number | null>(null)
  const [roeTTM, setRoeTTM] = useState<number | null>(null)
  const [grossMargin, setGrossMargin] = useState<number | null>(null)
  const [operatingMargin, setOperatingMargin] = useState<number | null>(null)
  const [profitMargin, setProfitMargin] = useState<number | null>(null)

  // 9) States für Estimates & Recommendations
  const [estimates, setEstimates] = useState<any[]>([])
  const [recs, setRecs] = useState<null | {
    strongBuy: number
    buy: number
    hold: number
    sell: number
    strongSell: number
  }>(null)

  // 10) States für Outstanding Shares & Forward P/E
  const [currentShares, setCurrentShares] = useState<number | null>(null)
  const [sharesOutstanding, setSharesOutstanding] = useState<number | null>(null)
  // Jahreszahlen aus den Kennzahlen-Feldern: Vorjahresmargen für die Leiste, Basis für die Analystenkarte
  const [annualFrame, setAnnualFrame] = useState<MetricFrame | null>(null)
  const [forwardPE, setForwardPE] = useState<number | null>(null)

  // Enhanced Dividend Data State
  const [enhancedDividendData, setEnhancedDividendData] = useState<EnhancedDividendData | null>(null)

  // ✅ FCF Yield State
  const [fcfYield, setFcfYield] = useState<number | null>(null)

  // ✅ SBC (Stock-Based Compensation) States
  const [sbcAdjFcfYield, setSbcAdjFcfYield] = useState<number | null>(null)
  const [sbcImpact, setSbcImpact] = useState<number | null>(null)
  const [stockBasedCompensation, setStockBasedCompensation] = useState<number | null>(null)




  // User-Daten laden
  useEffect(() => {
    async function loadUser() {
      try {
        const { data: { session } } = await supabase.auth.getSession()

        if (session?.user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('is_premium, subscription_status, subscription_end_date')
            .eq('user_id', session.user.id)
            .maybeSingle()

          setUser({
            id: session.user.id,
            email: session.user.email || '',
            isPremium: hasPremiumAccess(profile)
          })
        }
      } catch (error) {
        console.error('[AnalysisClient] Error loading user:', error)
      } finally {
        setLoadingUser(false)
      }
    }

    loadUser()
  }, [])

  // Handelswährung aus dem Ticker (dieselbe Regel wie Kopfzeile und /api/quotes).
  // Alle Kurswerte hier sind in dieser Währung: Schätzungen und GuV liefern
  // die Routen umgerechnet, Kurse werden beim Laden von Pence in Pfund gebracht.
  useEffect(() => {
    setCurrency(detectCurrencyFromTicker(ticker))
  }, [ticker, setCurrency, detectCurrencyFromTicker])

  // Forward P/E Berechnung - MEMOIZED
  const forwardPECalculated = useMemo(() => {
    if (!livePrice || estimates.length === 0) return null;

    const currentYear = new Date().getFullYear()
    const nextYear = currentYear + 1

    const nextYearEstimate = estimates.find(e =>
      parseInt(e.date.slice(0, 4), 10) === nextYear
    )

    if (nextYearEstimate && nextYearEstimate.estimatedEpsAvg > 0) {
      return livePrice / nextYearEstimate.estimatedEpsAvg
    }

    const currentYearEstimate = estimates.find(e =>
      parseInt(e.date.slice(0, 4), 10) === currentYear
    )

    if (currentYearEstimate && currentYearEstimate.estimatedEpsAvg > 0) {
      return livePrice / currentYearEstimate.estimatedEpsAvg
    }

    return null;
  }, [livePrice, estimates])

  // Update state when calculation changes
  useEffect(() => {
    setForwardPE(forwardPECalculated);
  }, [forwardPECalculated])

  // Memoized payout safety styling calculations
  const payoutSafetyStyles = useMemo(() => {
    if (!enhancedDividendData?.payoutSafety) return null;

    const colorMap = {
      green: { bg: 'bg-green-400 animate-pulse', text: 'text-brand-light' },
      yellow: { bg: 'bg-yellow-400 animate-pulse', text: 'text-yellow-400' },
      red: { bg: 'bg-red-400 animate-pulse', text: 'text-red-400' },
      gray: { bg: 'bg-gray-400', text: 'text-gray-400' }
    };

    return colorMap[enhancedDividendData.payoutSafety.color as keyof typeof colorMap] || colorMap.gray;
  }, [enhancedDividendData?.payoutSafety?.color])

  // Smart-Money-Events (Superinvestor-Käufe/-Verkäufe) für den Chart-Layer.
  // Separater Fetch: die Route wertet serverseitig die komplette 13F-Historie
  // aus und soll den kritischen Datenpfad oben nicht blockieren.
  useEffect(() => {
    let cancelled = false
    setSmartMoneyEvents([])
    setInsiderEvents([])
    setCongressEvents([])
    fetch(`/api/stocks/${ticker}/smart-money`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (cancelled) return
        if (Array.isArray(data?.events)) setSmartMoneyEvents(data.events)
        if (Array.isArray(data?.insiderEvents)) setInsiderEvents(data.insiderEvents)
        if (Array.isArray(data?.congressEvents)) setCongressEvents(data.congressEvents)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [ticker])

  // ✅ OPTIMIZED: Single combined API call instead of 13 separate calls
  // Läuft für jeden Ticker – auch ohne Eintrag in der statischen stocks-Liste.
  // Ob es die Aktie gibt, entscheidet die API (Profile/Quote), nicht die Liste.
  useEffect(() => {
    async function loadAllDataOptimized() {
      // TEMPORARILY: Use fallback until combined API is fully implemented
      console.log(`🔄 [AnalysisClient] Using individual API calls for ${ticker} (combined API disabled temporarily)`)
      loadAllDataFallback()
    }

    // Optimized fallback function with parallel API calls  
    async function loadAllDataFallback() {
      console.log(`🚀 [AnalysisClient] Using optimized parallel API calls for ${ticker}`)

      // Start all API calls in parallel using Promise.allSettled
      const apiCalls = await Promise.allSettled([
        fetch(`/api/profile/${ticker}`),           // 0
        fetch(`/api/historical/${ticker}`),        // 1
        fetch(`/api/financials/${ticker}`),        // 2
        fetch(`/api/dividends/${ticker}`),         // 3
        fetch(`/api/quote/${ticker}`),             // 4
        fetch(`/api/shares/${ticker}`),            // 5
        fetch(`/api/outlook/${ticker}`),           // 6
        fetch(`/api/balance-sheet/${ticker}`),     // 7
        fetch(`/api/income-statement/${ticker}`),  // 8
        fetch(`/api/analyst-estimates/${ticker}`), // 9 (Kurswährung, siehe Route)
        fetch(`/api/recommendations/${ticker}`),   // 10
        fetch(`/api/cash-flow-statement/${ticker}`) // 11
      ])

      // Process Profile data
      if (apiCalls[0].status === 'fulfilled' && apiCalls[0].value.ok) {
        try {
          const data = await apiCalls[0].value.json()
          const [p] = data as Profile[]
          setProfileData(p)
          setIrWebsite(p.website ?? null)
        } catch {
          console.warn(`[AnalysisClient] Profile für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] Profile für ${ticker} fehlgeschlagen.`)
      }

      // Process Historical data
      if (apiCalls[1].status === 'fulfilled' && apiCalls[1].value.ok) {
        try {
          const { historical = [] } = await apiCalls[1].value.json()
          // FMP liefert .L in Pence; Chart und Kennzahlen rechnen in Pfund
          const arr = (historical as any[])
            .slice()
            .reverse()
            .map((h) => ({ date: h.date, close: fmpPriceToTickerCurrency(ticker, h.close) }))
          setHistory(arr)
        } catch {
          console.warn(`[AnalysisClient] History für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] History für ${ticker} fehlgeschlagen.`)
      }

      // Process Key Metrics
      if (apiCalls[2].status === 'fulfilled' && apiCalls[2].value.ok) {
        try {
          const { keyMetrics: km = {} } = await apiCalls[2].value.json()
          setKeyMetrics(km)
          setHasKeyMetrics(Object.keys(km).length > 0)
        } catch {
          console.warn(`[AnalysisClient] KeyMetrics für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] KeyMetrics für ${ticker} fehlgeschlagen.`)
      }

      // Process Enhanced Dividend Data
      if (apiCalls[3].status === 'fulfilled' && apiCalls[3].value.ok) {
        try {
          console.log(`🔍 [AnalysisClient] Loading enhanced dividend data...`)
          const dividendData = await apiCalls[3].value.json()
          // Die Kennzeichen aus status mitnehmen: Ohne sie sähe ein fehlgeschlagener
          // Abruf (Rendite 0, Dividende 0) genauso aus wie eine Aktie ohne Dividende.
          setEnhancedDividendData(dividendData.currentInfo
            ? {
                ...dividendData.currentInfo,
                historyLoaded: dividendData.status?.historyLoaded,
                priceAvailable: dividendData.status?.priceAvailable,
              }
            : null)
          console.log(`✅ [AnalysisClient] Enhanced dividend data loaded:`, dividendData)
        } catch (error) {
          console.warn(`⚠️ [AnalysisClient] Enhanced dividend data failed for ${ticker}:`, error)
        }
      } else {
        console.warn(`⚠️ [AnalysisClient] Enhanced dividend data failed for ${ticker}`)
      }

      // Process Live Quote
      if (apiCalls[4].status === 'fulfilled' && apiCalls[4].value.ok) {
        try {
          const [q] = (await apiCalls[4].value.json()) as any[]
          // Kurswerte in der Handelswährung (Pence → Pfund bei .L); die
          // Marktkapitalisierung liefert FMP bereits in Pfund.
          const inUnit = (v: unknown): number | null =>
            typeof v === 'number' && Number.isFinite(v) ? fmpPriceToTickerCurrency(ticker, v) : null
          setLivePrice(inUnit(q.price))
          setLiveMarketCap(q.marketCap)
          setSharesOutstanding(typeof q.sharesOutstanding === 'number' && q.sharesOutstanding > 0 ? q.sharesOutstanding : null)
          setLiveChangePct(q.changesPercentage)
          setLivePriceAvg200(inUnit(q.priceAvg200))
          setVolume(q.volume)
          setPreviousClose(inUnit(q.previousClose))
          setDayLow(typeof q.dayLow === 'number' && q.dayLow > 0 ? inUnit(q.dayLow) : null)
          setDayHigh(typeof q.dayHigh === 'number' && q.dayHigh > 0 ? inUnit(q.dayHigh) : null)
          setWeek52Low(inUnit(q.yearLow))
          setWeek52High(inUnit(q.yearHigh))
        } catch {
          console.warn(`[AnalysisClient] LiveQuote für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] LiveQuote für ${ticker} fehlgeschlagen.`)
      }

      // Process Current Shares
      if (apiCalls[5].status === 'fulfilled' && apiCalls[5].value.ok) {
        try {
          const sharesData = (await apiCalls[5].value.json()) as any[]
          if (Array.isArray(sharesData) && sharesData.length > 0) {
            setCurrentShares(sharesData[0].outstandingShares)
          }
        } catch {
          console.warn(`[AnalysisClient] CurrentShares für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] CurrentShares für ${ticker} fehlgeschlagen.`)
      }

      // Process Company Outlook
      if (apiCalls[6].status === 'fulfilled' && apiCalls[6].value.ok) {
        try {
          const { ratios = [] } = (await apiCalls[6].value.json()) as any
          const r = ratios[0] ?? {}
          setPeTTM(r.peRatioTTM ?? null)
          setPegTTM(r.pegRatioTTM ?? null)
          setPsTTM(r.priceSalesRatioTTM ?? null)
          setPbTTM(r.priceToBookRatioTTM ?? null)
          setRoeTTM(r.returnOnEquityTTM ?? null)
        } catch {
          console.warn(`[AnalysisClient] CompanyOutlook für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] CompanyOutlook für ${ticker} fehlgeschlagen.`)
      }

      // Process Balance Sheet
      if (apiCalls[7].status === 'fulfilled' && apiCalls[7].value.ok) {
        try {
          const fin = (await apiCalls[7].value.json()) as any
          const L = Array.isArray(fin.financials) ? fin.financials[0] : fin[0]
          setCashBS(L.cashAndShortTermInvestments ?? null)
          setDebtBS(L.totalDebt ?? null)
          setNetDebtBS(L.netDebt ?? null)
        } catch {
          console.warn(`[AnalysisClient] Bilanzdaten für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] Bilanzdaten für ${ticker} fehlgeschlagen.`)
      }

      // Process Income Statement (for Margins)
      if (apiCalls[8].status === 'fulfilled' && apiCalls[8].value.ok) {
        try {
          const [inc] = (await apiCalls[8].value.json()) as any[]
          setGrossMargin(inc.grossProfitRatio ?? null)
          setOperatingMargin(inc.operatingIncomeRatio ?? null)
          setProfitMargin(inc.netIncomeRatio ?? null)
        } catch {
          console.warn(`[AnalysisClient] Margins für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] Margins für ${ticker} fehlgeschlagen.`)
      }

      // Process Estimates
      if (apiCalls[9].status === 'fulfilled' && apiCalls[9].value.ok) {
        try {
          const all = (await apiCalls[9].value.json()) as any[]
          const thisYear = new Date().getFullYear()
          setEstimates(all.filter((e) => parseInt(e.date.slice(0, 4), 10) >= thisYear))
        } catch {
          console.warn(`[AnalysisClient] Estimates für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] Estimates für ${ticker} fehlgeschlagen.`)
      }

      // Process Recommendations
      if (apiCalls[10].status === 'fulfilled' && apiCalls[10].value.ok) {
        try {
          const [a] = (await apiCalls[10].value.json()) as any[]
          setRecs({
            strongBuy: a.analystRatingsStrongBuy ?? 0,
            buy: a.analystRatingsbuy ?? 0,
            hold: a.analystRatingsHold ?? 0,
            sell: a.analystRatingsSell ?? 0,
            strongSell: a.analystRatingsStrongSell ?? 0,
          })
        } catch {
          console.warn(`[AnalysisClient] Recs für ${ticker} fehlgeschlagen.`)
        }
      } else {
        console.warn(`[AnalysisClient] Recs für ${ticker} fehlgeschlagen.`)
      }

      // Process Free Cash Flow Yield + SBC Analysis
      if (apiCalls[11].status === 'fulfilled' && apiCalls[11].value.ok && liveMarketCap) {
        try {
          const cfData = await apiCalls[11].value.json()
          const latestCF = Array.isArray(cfData) ? cfData[0] : cfData.financials?.[0]

          console.log(`🔍 [SBC Debug] Cash Flow Data for ${ticker}:`, {
            freeCashFlow: latestCF?.freeCashFlow,
            stockBasedCompensation: latestCF?.stockBasedCompensation,
            operatingCashFlow: latestCF?.operatingCashFlow,
            capitalExpenditure: latestCF?.capitalExpenditure,
            marketCap: liveMarketCap
          })

          if (latestCF?.freeCashFlow) {
            const fcf = latestCF.freeCashFlow
            // SBC ist in FMP als positiver Wert (Add-Back), wir brauchen den absoluten Wert
            const sbcRaw = latestCF.stockBasedCompensation || 0
            const sbc = Math.abs(sbcRaw) // Sicherstellen dass positiv

            // FCF Yield = Free Cash Flow / Market Cap
            const fcfYieldValue = fcf / liveMarketCap
            setFcfYield(fcfYieldValue)
            console.log(`✅ FCF Yield for ${ticker}: ${(fcfYieldValue * 100).toFixed(2)}%`)

            // SBC Analysis (only if SBC > 0)
            if (sbc > 0 && fcf > 0) {
              setStockBasedCompensation(sbc)
              const operatingCF = latestCF.operatingCashFlow || 0

              // WICHTIG: FMP's FCF beinhaltet SBC bereits als Add-Back im Operating Cash Flow
              // Adjusted FCF = FCF - SBC (der "wahre" FCF ohne SBC-Inflation)
              const adjustedFCF = fcf - sbc
              const adjFcfYieldValue = adjustedFCF / liveMarketCap
              setSbcAdjFcfYield(adjFcfYieldValue)

              // SBC Impact = SBC als % des Operating Cash Flow (Qualtrim-Style)
              // Das ist aussagekräftiger als SBC/FCF weil OCF die echte Basis ist
              const sbcImpactValue = operatingCF > 0 ? (-sbc / operatingCF) * 100 : (-sbc / fcf) * 100
              setSbcImpact(sbcImpactValue)

              console.log(`✅ SBC Analysis for ${ticker}:`)
              console.log(`   - Operating CF: ${(operatingCF / 1e9).toFixed(2)}B`)
              console.log(`   - FCF: ${(fcf / 1e9).toFixed(2)}B`)
              console.log(`   - SBC: ${(sbc / 1e9).toFixed(2)}B`)
              console.log(`   - Adjusted FCF: ${(adjustedFCF / 1e9).toFixed(2)}B`)
              console.log(`   - FCF Yield: ${(fcfYieldValue * 100).toFixed(2)}%`)
              console.log(`   - SBC Adj. FCF Yield: ${(adjFcfYieldValue * 100).toFixed(2)}%`)
              console.log(`   - SBC Impact (vs OCF): ${sbcImpactValue.toFixed(2)}%`)
            }
          }
        } catch (error) {
          console.warn(`[AnalysisClient] FCF Yield/SBC calculation failed for ${ticker}:`, error)
        }
      } else {
        console.warn(`[AnalysisClient] FCF Yield/SBC calculation failed for ${ticker}`)
      }

      setDataLoaded(true)
    }

    loadAllDataOptimized()
  }, [ticker, stock, liveMarketCap])



  // Loading State
  if (loadingUser) {
    return (
      <div className="flex h-64 items-center justify-center">
        <LoadingSpinner />
      </div>
    )
  }

  // ETF außerhalb der kuratierten Liste (vor allem US-ETFs): eigene Ansicht mit
  // Zusammensetzung, Kosten und Ausschüttungen statt Unternehmenskennzahlen.
  if (profileData?.isEtf) {
    return <EtfOverviewClient ticker={ticker} />
  }

  // Ticker außerhalb der statischen Liste: erst laden lassen, dann anhand der
  // API entscheiden. "Nicht gefunden" nur, wenn weder Profil noch Kurs existieren.
  if (!stock && !dataLoaded) {
    return (
      <div className="flex h-64 items-center justify-center">
        <LoadingSpinner />
      </div>
    )
  }
  if (!stock && !profileData && livePrice === null) {
    return (
      <div className="py-16 text-center">
        <h2 className="text-2xl font-bold text-theme-primary mb-2">Aktie nicht gefunden</h2>
        <p className="text-theme-secondary">
          Für das Symbol "{ticker}" sind keine Daten verfügbar.
        </p>
      </div>
    )
  }

  const displayName = profileData?.companyName ?? stock?.name ?? ticker
  const premium = user?.isPremium ?? false
  const symbol = currencySymbol(detectTickerCurrency(ticker))
  const base = `/analyse/stocks/${ticker.toLowerCase()}`

  // Margen des jüngsten Geschäftsjahres und des Vorjahres aus derselben Zahlenreihe,
  // den Jahreszahlen der Kennzahlen-Felder (/api/financial-data). Vorher kam der
  // aktuelle Wert aus /api/income-statement (nur FMP), das Vorjahr aus dieser Reihe
  // (bei US-Firmen SEC). Bei Banken rechnet FMP die Zinserträge zum Umsatz, die SEC
  // nicht: JPMorgan stand mit 20,4 % Nettomarge neben "Vorjahr 32,9 %".
  // Die FMP-Quote bleibt nur als Ersatz, solange die Reihe fehlt, dann ohne Vorjahr.
  const frameLast = annualFrame ? annualFrame.labels.length - 1 : -1
  const marginAt = (part: Array<number | null> | undefined, index: number): number | null => {
    const revenue = annualFrame?.revenue[index]
    const value = part?.[index]
    return revenue && value != null ? (value / revenue) * 100 : null
  }
  const marginPair = (part: Array<number | null> | undefined, fallbackRatio: number | null) => {
    const current = frameLast >= 0 ? marginAt(part, frameLast) : null
    return {
      current: current ?? (fallbackRatio != null ? fallbackRatio * 100 : null),
      previous: current != null && frameLast > 0 ? marginAt(part, frameLast - 1) : null,
    }
  }
  const grossMargins = marginPair(annualFrame?.grossProfit, grossMargin)
  const operatingMargins = marginPair(annualFrame?.operatingIncome, operatingMargin)
  const netMargins = marginPair(annualFrame?.netIncome, profitMargin)

  const shares = sharesOutstanding ?? currentShares
  // KGV ohne Sondereffekte: gleiche Regel wie bisher in der Übersicht
  const cleanPe = earningsQuality && affectsPe(earningsQuality, peTTM) ? cleanPeFor(earningsQuality, peTTM) : null
  const peNote = earningsQuality && affectsPe(earningsQuality, peTTM) ? describeEarnings(earningsQuality) : null
  // Dividende in drei Zuständen: Rendite bekannt, sicher keine Dividende, unbekannt.
  // Die Route liefert bei fehlendem Kurs oder fehlgeschlagenem Abruf Nullen. "keine"
  // steht deshalb nur da, wenn die Historie geladen wurde und nichts gezahlt wird.
  const dividendYield = enhancedDividendData?.currentYield ?? null
  const dividendPerShare = enhancedDividendData?.dividendPerShareTTM ?? null
  const hasDividend = dividendYield != null && dividendYield > 0
  const paysDividend = hasDividend || (dividendPerShare != null && dividendPerShare > 0)
  const noDividend = enhancedDividendData != null && !paysDividend && enhancedDividendData.historyLoaded !== false
  const rangePosition = livePrice != null && week52Low != null && week52High != null && week52High > week52Low
    ? (livePrice - week52Low) / (week52High - week52Low)
    : null

  // Banken, Versicherer und Kreditgeber: Free Cashflow und Bruttomarge sagen dort
  // nichts (JPMorgan stand mit negativer FCF-Rendite und 63 % Bruttomarge da).
  // An ihrer Stelle stehen Kurs-Buchwert-Verhältnis und Eigenkapitalrendite. Die
  // Bewertungsrechnung kennt zusätzlich den Zinsanteil am Umsatz, sie lädt aber
  // nur mit Premium, deshalb gilt bis dahin die Branche aus dem Profil.
  const lender = ev?.lender ?? isLenderIndustry(profileData?.industry)

  const kpiCells: KpiCell[] = [
    { key: 'cap', label: 'Marktkap.', value: liveMarketCap != null ? big(liveMarketCap, symbol) : null, sub: shares ? big(shares, 'Aktien') : null },
    {
      key: 'pe', label: 'KGV', locked: !premium,
      // Bei Verlust gibt es kein KGV: Rivian stand hier mit "−5,3", der Tab Bewertung
      // zeigte für dieselbe Aktie richtig keinen Wert.
      value: peTTM != null && peTTM > 0 ? num(peTTM, 1) : null,
      sub: peTTM != null && peTTM < 0 ? 'Verlust in den letzten 12 Monaten'
        : cleanPe != null ? `bereinigt rund ${num(cleanPe, 0)}` : 'letzte 12 Monate',
      title: peNote ? `${peNote.label}: ${peNote.short}` : undefined,
    },
    {
      key: 'fpe', label: 'KGV erwartet', locked: !premium,
      value: forwardPE != null && forwardPE > 0 ? num(forwardPE, 1) : null,
      sub: forwardPE != null && forwardPE < 0 ? 'Analysten erwarten Verlust' : 'laut Analysten',
    },
    lender
      ? { key: 'pb', label: 'KBV', locked: !premium, value: pbTTM != null && pbTTM > 0 ? num(pbTTM, 2) : null, sub: 'Kurs zu Buchwert' }
      : {
        key: 'fcf', label: 'FCF-Rendite', locked: !premium,
        value: fcfYield != null ? pct(fcfYield * 100, 2) : null,
        sub: sbcAdjFcfYield != null ? `nach SBC ${pct(sbcAdjFcfYield * 100, 2)}` : null,
      },
    {
      key: 'div', label: 'Dividende',
      value: hasDividend ? pct((dividendYield as number) * 100, 2) : noDividend ? 'keine' : null,
      sub: paysDividend && dividendPerShare ? `${money(dividendPerShare, symbol)} je Aktie` : null,
    },
    lender
      ? { key: 'roe', label: 'EK-Rendite', locked: !premium, value: roeTTM != null ? pct(roeTTM * 100, 1) : null, sub: 'letzte 12 Monate', title: 'Eigenkapitalrendite: Gewinn der letzten 12 Monate im Verhältnis zum Eigenkapital' }
      : { key: 'gm', label: 'Bruttomarge', locked: !premium, value: grossMargins.current != null ? pct(grossMargins.current, 1) : null, sub: grossMargins.previous != null ? `Vorjahr ${pct(grossMargins.previous, 1)}` : null },
    { key: 'nm', label: 'Nettomarge', locked: !premium, value: netMargins.current != null ? pct(netMargins.current, 1) : null, sub: netMargins.previous != null ? `Vorjahr ${pct(netMargins.previous, 1)}` : null },
    {
      key: 'range', label: '52 Wochen',
      range: rangePosition != null
        ? { position: rangePosition, description: `Kurs bei ${num(rangePosition * 100, 0)} Prozent der Spanne von ${num(week52Low)} bis ${num(week52High)}` }
        : null,
      sub: week52Low != null && week52High != null ? `${num(week52Low)} bis ${money(week52High, symbol)}` : null,
    },
    {
      key: 'score', label: 'Finclue Score', narrowOnly: true,
      value: scores ? `${scoreGrade(scores.finclueScore).grade} ${scores.finclueScore}` : null,
      mark: scores ? Math.max(1, Math.ceil(scores.finclueScore / 25)) : undefined,
    },
  ]

  // Die übrigen Werte der früheren Karte "Übersicht", aufklappbar unter dem Chart
  const rows = (list: Array<{ label: string; value: string; tone?: 'up' | 'down' } | null | false | undefined>) =>
    list.filter((row): row is { label: string; value: string; tone?: 'up' | 'down' } => !!row)
  const figureGroups: FigureGroup[] = [
    {
      title: 'Marktdaten',
      rows: rows([
        volume != null && { label: 'Volumen', value: big(volume, 'Stück') },
        profileData?.beta != null && { label: 'Beta', value: num(profileData.beta, 2) },
        dayLow && dayHigh ? { label: 'Tagesspanne', value: `${num(dayLow)} bis ${money(dayHigh, symbol)}` } : null,
      ]),
    },
    {
      title: 'Dividende', href: `${base}/dividends`,
      rows: rows([
        // 0 heißt hier "nicht berechenbar" (kein Gewinn je Aktie oder keine Dividende), kein Wert von 0 %
        enhancedDividendData?.payoutRatio != null && enhancedDividendData.payoutRatio > 0 && { label: 'Ausschüttungsquote', value: pct(enhancedDividendData.payoutRatio * 100, 1) },
        enhancedDividendData?.payoutSafety && { label: 'Einschätzung', value: enhancedDividendData.payoutSafety.text },
        enhancedDividendData?.lastDividendDate ? { label: 'Letzte Zahlung', value: dateDE(String(enhancedDividendData.lastDividendDate).slice(0, 10)) } : null,
      ]),
    },
    {
      title: 'Bewertung', href: `${base}/valuation`, locked: !premium,
      rows: premium ? rows([
        peNote && cleanPe != null && { label: peNote.label, value: `rund ${num(cleanPe, 0)}` },
        stockBasedCompensation != null && stockBasedCompensation > 0 && sbcImpact != null && {
          label: 'Aktienvergütung am Cashflow', value: pct(sbcImpact, 1), tone: sbcImpact < -15 ? 'down' as const : undefined,
        },
        !ev?.lender && ev?.evEbit.current != null && { label: 'EV/EBIT', value: num(ev.evEbit.current, 1) },
      ]) : [],
    },
    {
      title: 'Margen', locked: !premium,
      rows: premium ? rows([operatingMargins.current != null && { label: 'Operative Marge', value: pct(operatingMargins.current, 1) }]) : [],
    },
  ]

  const lastFiscalYear = frameLast >= 0 ? Number(annualFrame?.labels[frameLast]) || null : null

  return (
    <div className="stock-ui flex flex-col gap-3">
      <StockKpiStrip cells={kpiCells} />

      {history.length > 0 ? (
        <StockSignature
          ticker={ticker}
          companyName={displayName}
          history={history}
          livePrice={livePrice}
          previousClose={previousClose}
          week52High={week52High}
          week52Low={week52Low}
          ipoYear={profileData?.ipoDate?.slice(0, 4) ?? null}
          smartMoneyEvents={smartMoneyEvents}
          insiderEvents={insiderEvents}
          congressEvents={congressEvents}
        />
      ) : (
        <div className="st-card flex min-h-[420px] items-center justify-center">
          {dataLoaded
            ? <p className="text-sm text-theme-muted">Für diese Aktie liegt kein Kursverlauf vor.</p>
            : <LoadingSpinner />}
        </div>
      )}

      <MoreFigures groups={figureGroups} />

      <MetricFields ticker={ticker} isPremium={premium} onAnnualFrame={setAnnualFrame} lender={lender} />

      <div className="st-sechead mt-3">
        <h2>Aktuelles und Einordnung</h2>
      </div>
      {/* Spalten nach Zahl der Karten: Die KI-Analyse gibt es nicht für jede Aktie */}
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-flow-col xl:auto-cols-fr xl:grid-cols-none">
        <MarketInsightSummary ticker={ticker} />
        <StockLatestNews ticker={ticker} limit={5} />
        <AnalystCard
          ticker={ticker}
          recs={recs}
          estimates={estimates}
          lastYear={lastFiscalYear}
          lastRevenue={frameLast >= 0 ? annualFrame?.revenue[frameLast] ?? null : null}
          lastEps={frameLast >= 0 ? annualFrame?.eps[frameLast] ?? null : null}
          symbol={symbol}
          isPremium={premium}
        />
      </div>

      {profileData && <CompanyCard profile={profileData} />}

      {/* AI-Check: bleibt erreichbar, steht aber nicht mehr über den Daten */}
      <StockAISidebar
        ticker={ticker}
        isPremium={premium}
        financialData={{
          peRatio: peTTM,
          // Unbekannt bleibt leer, damit der AI-Check keine 0 % als Tatsache liest
          dividendYield: hasDividend ? dividendYield : noDividend ? 0 : undefined,
          beta: profileData?.beta,
          mktCap: liveMarketCap,
        }}
      />
    </div>
  )
}
