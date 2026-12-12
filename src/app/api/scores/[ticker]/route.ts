// src/app/api/scores/[ticker]/route.ts - REALISTIC SCORING SYSTEM
import { NextResponse } from 'next/server'
import { cleanPeFor, earningsQuality } from '@/lib/earningsQuality'

interface RouteParams {
  params: Promise<{ ticker: string }>
}


// Ohne Angabe fror Next 13.5 diese GET-Route samt FMP-Antworten pro Deployment
// ein (Kurs, Kursziele, Surprises blieben auf dem Stand des ersten Aufrufs)
export const revalidate = 900
export async function GET(request: Request, { params }: RouteParams) {
  try {
    const resolvedParams = await params
    const ticker = resolvedParams.ticker.toUpperCase()
    const apiKey = process.env.FMP_API_KEY

    if (!apiKey) {
      return NextResponse.json({ error: 'API key not configured' }, { status: 500 })
    }

    // Enhanced data fetching: Include financial statements for growth calculation
    const [altmanRes, piotroskiRes, ratiosRes, metricsRes, quoteRes, financialsRes, quality] = await Promise.all([
      fetch(`https://financialmodelingprep.com/api/v4/score?symbol=${ticker}&type=altman&apikey=${apiKey}`),
      fetch(`https://financialmodelingprep.com/api/v4/score?symbol=${ticker}&type=piotroski&apikey=${apiKey}`),
      fetch(`https://financialmodelingprep.com/api/v3/ratios/${ticker}?period=annual&limit=3&apikey=${apiKey}`),
      fetch(`https://financialmodelingprep.com/api/v3/key-metrics/${ticker}?period=annual&limit=3&apikey=${apiKey}`),  
      fetch(`https://financialmodelingprep.com/api/v3/quote/${ticker}?apikey=${apiKey}`),
      fetch(`https://financialmodelingprep.com/api/v3/income-statement/${ticker}?period=annual&limit=3&apikey=${apiKey}`), // For growth calculation
      earningsQuality(ticker),
    ])

    const [altmanData, piotroskiData, ratiosData, metricsData, quoteData, financialsData] = await Promise.all([
      altmanRes.json(),
      piotroskiRes.json(),
      ratiosRes.json(),
      metricsRes.json(),
      quoteRes.json(),
      financialsRes.json()
    ])

    // Ein durch Sondererträge gedrücktes KGV ließe die Aktie günstiger wirken, als sie
    // ist (Alphabet: 14,5 statt rund 26). Nur in diese Richtung bereinigt: Belastungen
    // kehren oft wieder und sollen das Rating nicht verbessern.
    const quote = quoteData?.[0]
    const cleanPe = quality && quality.amount > 0 ? cleanPeFor(quality, quote?.pe) : null
    const ratedQuote = cleanPe != null ? { ...quote, pe: cleanPe } : quote

    // Calculate growth metrics from financial statements
    let revenueGrowth = null, epsGrowth = null
    if (financialsData && financialsData.length >= 2) {
      const current = financialsData[0]
      const previous = financialsData[1]
      
      if (current.revenue && previous.revenue && previous.revenue > 0) {
        revenueGrowth = (current.revenue - previous.revenue) / previous.revenue
      }
      
      if (current.eps && previous.eps && previous.eps > 0) {
        epsGrowth = (current.eps - previous.eps) / previous.eps
      }
    }

    const factors = scoreFactors({
      altman: altmanData?.[0],
      piotroski: piotroskiData?.[0],
      ratios: ratiosData?.[0],
      metrics: metricsData?.[0],
      quote: ratedQuote,
      peAdjusted: cleanPe != null,
      calculatedGrowth: { revenueGrowth, epsGrowth },
    })

    return NextResponse.json({
      altmanZScore: altmanData?.[0]?.altmanZScore ?? null,
      piotroskiScore: piotroskiData?.[0]?.piotroskiScore ?? null,
      // null, wenn kein Faktor Daten hat: dann gibt es keinen Score statt einer erfundenen Zahl
      finclueScore: weightedScore(factors),
      breakdown: Object.fromEntries(
        FACTOR_ORDER.map(key => [key, {
          score: factors[key].score != null ? Math.round(factors[key].score as number) : null,
          weight: factors[key].weight,
          metrics: factors[key].metrics,
        }]),
      ),
    })

  } catch (error) {
    console.error('API Error:', error)
    return NextResponse.json({ 
      error: 'Failed to fetch scores',
      details: error instanceof Error ? error.message : 'Unknown error'
    }, { status: 500 })
  }
}

// Hilfsfunktion für sichere Werte
function safeNumber(value: any, defaultValue: number = 0): number {
  if (value === null || value === undefined || isNaN(value)) {
    return defaultValue
  }
  return Number(value)
}

// ── Rechenweg ───────────────────────────────────────────────────────────────
// Fünf Faktoren mit festen Gewichten. Der Finclue Score ist ihr gewichtetes
// Mittel; ein Faktor ohne Daten fällt heraus, sein Gewicht verteilt sich auf
// die übrigen. Der Tab Rating zeigt genau diese Faktoren mit diesen Gewichten.
//
// Vorher rechnete der Score mit Stabilität und Qualität, die Aufschlüsselung
// zeigte stattdessen Momentum und Sicherheit mit anderen Punktekurven, und der
// Fußtext nannte eine dritte Gewichtung: Die Zeilen ergaben den Score nie.

type FactorKey = 'profitability' | 'growth' | 'valuation' | 'stability' | 'quality'

interface Factor {
  /** 0 bis 100, null ohne Daten */
  score: number | null
  /** Gewicht in Prozent */
  weight: number
  metrics: Record<string, unknown>
}

const FACTOR_ORDER: FactorKey[] = ['profitability', 'growth', 'valuation', 'stability', 'quality']
const FACTOR_WEIGHTS: Record<FactorKey, number> = {
  profitability: 30,
  growth: 25,
  valuation: 25,
  stability: 10,
  quality: 10,
}

function scoreFactors(data: any): Record<FactorKey, Factor> {
  const { altman, piotroski, ratios, metrics, quote, calculatedGrowth } = data || {}

  // 1. Profitabilität: Eigenkapitalrendite und Nettomarge, je zur Hälfte
  const roe = safeNumber(ratios?.returnOnEquity, 0)
  const netMargin = safeNumber(ratios?.netProfitMargin, 0)
  let profitability: number | null = null
  if (roe !== 0 || netMargin !== 0) {
    // 5 % = 20, 10 % = 40, 15 % = 60, 20 % = 80, ab 25 % = 100 Punkte
    let roeScore = 0
    if (roe < 0) roeScore = 0
    else if (roe < 0.05) roeScore = roe * 400
    else if (roe < 0.10) roeScore = 20 + (roe - 0.05) * 400
    else if (roe < 0.15) roeScore = 40 + (roe - 0.10) * 400
    else if (roe < 0.20) roeScore = 60 + (roe - 0.15) * 400
    else roeScore = Math.min(100, 80 + (roe - 0.20) * 400)

    // 2 % = 20, 5 % = 40, 10 % = 60, 15 % = 80, ab 20 % = 100 Punkte
    let marginScore = 0
    if (netMargin < 0) marginScore = 0
    else if (netMargin < 0.02) marginScore = netMargin * 1000
    else if (netMargin < 0.05) marginScore = 20 + (netMargin - 0.02) * 666
    else if (netMargin < 0.10) marginScore = 40 + (netMargin - 0.05) * 400
    else if (netMargin < 0.15) marginScore = 60 + (netMargin - 0.10) * 400
    else marginScore = Math.min(100, 80 + (netMargin - 0.15) * 400)

    profitability = (roeScore + marginScore) / 2
  }

  // 2. Wachstum: Umsatz gegen das Vorjahr aus den Abschlüssen
  const revenueGrowthRate: number = calculatedGrowth?.revenueGrowth ?? (metrics?.revenuePerShareGrowth || 0)
  let growth: number | null = null
  if (Number.isFinite(revenueGrowthRate) && revenueGrowthRate !== 0) {
    if (revenueGrowthRate < -0.10) growth = 0
    else if (revenueGrowthRate < 0) growth = 20 + (revenueGrowthRate + 0.10) * 200
    else if (revenueGrowthRate < 0.05) growth = 20 + revenueGrowthRate * 600
    else if (revenueGrowthRate < 0.10) growth = 50 + (revenueGrowthRate - 0.05) * 600
    else if (revenueGrowthRate < 0.20) growth = 80 + (revenueGrowthRate - 0.10) * 200
    else growth = 100
  }

  // 3. Bewertung: aktuelles KGV. Bei Verlust gibt es keins, der Faktor entfällt.
  const pe = safeNumber(quote?.pe || ratios?.priceEarningsRatio, 0)
  let valuation: number | null = null
  if (pe > 0) {
    let valuationScore = 0
    if (pe <= 10) valuationScore = 90 + pe
    else if (pe <= 15) valuationScore = 90 - (pe - 10) * 4
    else if (pe <= 20) valuationScore = 70 - (pe - 15) * 6
    else if (pe <= 30) valuationScore = 40 - (pe - 20) * 2
    else if (pe <= 50) valuationScore = 20 - (pe - 30)
    else valuationScore = 0
    valuation = Math.max(0, valuationScore)
  }

  // 4. Stabilität: Altman Z-Score
  const altmanZ = safeNumber(altman?.altmanZScore, 0)
  let stability: number | null = null
  if (altmanZ > 0) {
    if (altmanZ >= 3.0) stability = 100
    else if (altmanZ >= 2.5) stability = 80
    else if (altmanZ >= 2.0) stability = 60
    else if (altmanZ >= 1.8) stability = 40
    else if (altmanZ >= 1.0) stability = 20
    else stability = 0
  }

  // 5. Qualität: Piotroski F-Score (0 bis 9). Fehlt er, zählt er nicht als null
  // Punkte (vorher drückte ein fehlender Wert den Score um bis zu ein Zehntel).
  const pScore = typeof piotroski?.piotroskiScore === 'number' && Number.isFinite(piotroski.piotroskiScore)
    ? piotroski.piotroskiScore
    : null
  const quality = pScore != null ? Math.min(100, Math.max(0, (pScore / 9) * 100)) : null

  const factor = (key: FactorKey, score: number | null, factorMetrics: Record<string, unknown>): Factor => ({
    score,
    weight: FACTOR_WEIGHTS[key],
    metrics: factorMetrics,
  })

  return {
    profitability: factor('profitability', profitability, {
      roe: ratios?.returnOnEquity ?? null,
      netMargin: ratios?.netProfitMargin ?? null,
    }),
    growth: factor('growth', growth, {
      revenueGrowth: calculatedGrowth?.revenueGrowth ?? metrics?.revenuePerShareGrowth ?? null,
    }),
    valuation: factor('valuation', valuation, {
      pe: pe > 0 ? pe : null,
      peAdjusted: data?.peAdjusted === true,
    }),
    stability: factor('stability', stability, { altmanZScore: altman?.altmanZScore ?? null }),
    quality: factor('quality', quality, { piotroskiScore: pScore }),
  }
}

/** Gewichtetes Mittel der Faktoren mit Daten; null, wenn keiner Daten hat */
function weightedScore(factors: Record<FactorKey, Factor>): number | null {
  let total = 0
  let weight = 0
  for (const key of FACTOR_ORDER) {
    const { score, weight: factorWeight } = factors[key]
    if (score == null) continue
    total += score * factorWeight
    weight += factorWeight
  }
  if (weight === 0) return null
  return Math.round(Math.min(100, Math.max(0, total / weight)))
}
