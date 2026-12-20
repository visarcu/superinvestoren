// src/components/chart-builder/useChartBuilderData.ts
// Lädt je Aktie die Abschlüsse (jährlich oder quartalsweise; Q-TTM rechnet aus
// den Quartalen, braucht also keinen eigenen Abruf) und bei Bedarf den
// Kursverlauf. Zwischengespeichert wird 30 Minuten, ein Wechsel der Ansicht
// verwirft nichts.
'use client'

import { useEffect, useRef } from 'react'
import { fmpPriceToTickerCurrency } from '@/lib/fmp'
import { finKey, yearsToLoad } from './dataProcessing'
import type { ChartBuilderAction, ChartBuilderState, FinancialSet, PricePoint } from './types'

const FRESH_MS = 30 * 60 * 1000
/** Hängt ein Abruf (Netz, FMP), soll die Ladeanzeige nicht ewig stehen */
const TIMEOUT_MS = 90 * 1000

function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  return fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer))
}

async function loadFinancials(ticker: string, period: 'annual' | 'quarterly', years: number): Promise<FinancialSet> {
  const res = await fetchWithTimeout(`/api/financial-data/${encodeURIComponent(ticker)}?years=${years}&period=${period}`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = await res.json()
  return {
    incomeStatements: Array.isArray(json?.incomeStatements) ? json.incomeStatements : [],
    cashFlows: Array.isArray(json?.cashFlows) ? json.cashFlows : [],
    balanceSheets: Array.isArray(json?.balanceSheets) ? json.balanceSheets : [],
    keyMetrics: Array.isArray(json?.keyMetrics) ? json.keyMetrics : [],
    currency: typeof json?._currency?.currency === 'string' ? json._currency.currency : null,
    years,
    fetchedAt: Date.now(),
  }
}

async function loadPrices(ticker: string, years: number): Promise<PricePoint[]> {
  const from = new Date()
  from.setUTCDate(from.getUTCDate() - Math.round(years * 365.25) - 120)
  const res = await fetchWithTimeout(`/api/historical/${encodeURIComponent(ticker)}?from=${from.toISOString().slice(0, 10)}`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = await res.json()
  const rows: any[] = Array.isArray(json?.historical) ? json.historical : []
  return rows
    .filter(h => typeof h?.date === 'string' && typeof h?.close === 'number' && Number.isFinite(h.close))
    .map(h => ({ date: String(h.date).slice(0, 10), close: fmpPriceToTickerCurrency(ticker, h.close) }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

export function useChartBuilderData(state: ChartBuilderState, dispatch: React.Dispatch<ChartBuilderAction>) {
  const inFlight = useRef<Set<string>>(new Set())
  const { stocks, granularity, timeRange, activeMetrics, financials, prices } = state

  useEffect(() => {
    const years = yearsToLoad(timeRange)
    const period = granularity === 'annual' ? 'annual' : 'quarterly'
    const needsFundamentals = new Set(
      activeMetrics.filter(m => m.metricKey !== 'stockPrice').map(m => m.stockTicker)
    )
    const needsPrice = new Set(activeMetrics.filter(m => m.metricKey === 'stockPrice').map(m => m.stockTicker))

    for (const ticker of stocks) {
      // Abschlüsse auch für reine Kursreihen, damit der Kurs am Stichtag der Firma steht
      const key = finKey(ticker, granularity)
      const cached = financials[key]
      const stale = !cached || cached.years < years || Date.now() - cached.fetchedAt > FRESH_MS
      const wanted = needsFundamentals.has(ticker) || needsPrice.has(ticker) || activeMetrics.length === 0
      if (stale && wanted && !inFlight.current.has(key)) {
        inFlight.current.add(key)
        dispatch({ type: 'FETCH_START', key })
        loadFinancials(ticker, period, years)
          .then(data => {
            dispatch({ type: 'CACHE_FINANCIALS', key, data })
            const empty = data.incomeStatements.length === 0
            dispatch({ type: 'SET_ERROR', ticker, message: empty ? 'Für diese Aktie liegen keine Abschlüsse vor.' : null })
          })
          .catch(() => dispatch({ type: 'SET_ERROR', ticker, message: 'Abschlüsse konnten nicht geladen werden.' }))
          .finally(() => {
            inFlight.current.delete(key)
            dispatch({ type: 'FETCH_END', key })
          })
      }

      const priceKey = `${ticker}:price`
      const cachedPrices = prices[ticker]
      const priceStale = !cachedPrices || cachedPrices.years < years || Date.now() - cachedPrices.fetchedAt > FRESH_MS
      if (needsPrice.has(ticker) && priceStale && !inFlight.current.has(priceKey)) {
        inFlight.current.add(priceKey)
        dispatch({ type: 'FETCH_START', key: priceKey })
        loadPrices(ticker, years)
          .then(points => dispatch({ type: 'CACHE_PRICES', ticker, data: { points, years, fetchedAt: Date.now() } }))
          .catch(() => dispatch({ type: 'CACHE_PRICES', ticker, data: { points: [], years, fetchedAt: Date.now() } }))
          .finally(() => {
            inFlight.current.delete(priceKey)
            dispatch({ type: 'FETCH_END', key: priceKey })
          })
      }
    }
  }, [stocks, granularity, timeRange, activeMetrics, financials, prices, dispatch])
}
