// src/components/portfolio/wealth/useDepotHistory.ts
// Wertverlauf aller eigenen Depots zusammen, aus derselben Quelle wie das
// Diagramm auf der Depot-Übersicht (/api/portfolio-history).
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { authHeaders } from '@/lib/clientAuth'
import { addDays, daysBetween } from '@/lib/wealth/dates'
import type { DepotPoint } from '@/lib/wealth/valuation'
import type { Holding } from '@/hooks/usePortfolio'

interface Options {
  /** Erst laden, wenn die Positionen aller Depots da sind */
  enabled: boolean
  portfolioIds: string[]
  holdings: Holding[]
  cash: number
  today: string
  days: number
}

export function useDepotHistory({ enabled, portfolioIds, holdings, cash, today, days }: Options) {
  const [result, setResult] = useState<{ key: string; points: DepotPoint[] } | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const cache = useRef(new Map<string, DepotPoint[]>())

  const active = enabled && portfolioIds.length > 0 && holdings.length > 0
  const body = active
    ? JSON.stringify({
        portfolioIds,
        holdings: holdings.map(holding => ({
          portfolio_id: holding.portfolio_id ?? portfolioIds[0],
          symbol: holding.symbol,
          quantity: holding.quantity,
          purchase_date: holding.purchase_date,
          purchase_price: holding.purchase_price,
        })),
        cashPosition: cash,
        days,
      })
    : null
  const key = body ? `${today}|${body}` : ''

  useEffect(() => {
    if (!body) return
    const cached = cache.current.get(key)
    if (cached) {
      setResult({ key, points: cached })
      return
    }
    const controller = new AbortController()
    setFailedKey(null)
    const load = async () => {
      try {
        const response = await fetch('/api/portfolio-history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
          body,
          signal: controller.signal,
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const json = await response.json()
        // Im Modus 'cost_basis' enthält die Reihe nur Wertpapiere: Cash mit heutigem Stand dazu
        const offset = json.meta?.investedMode === 'deposits' ? 0 : cash
        const points: DepotPoint[] = ((json.data ?? []) as { date: string; value: number }[])
          .filter(point => point.date && Number.isFinite(point.value))
          .map(point => ({ date: point.date.slice(0, 10), value: point.value + offset }))
        // Beginnt der Zeitraum am Wochenende, kommt der erste Kurs ein paar Tage später
        const start = addDays(today, -days)
        if (points.length > 0 && points[0].date > start && daysBetween(start, points[0].date) <= 5) {
          points.unshift({ date: start, value: points[0].value })
        }
        if (controller.signal.aborted) return
        cache.current.set(key, points)
        setResult({ key, points })
      } catch (error) {
        if (controller.signal.aborted) return
        console.error('[Vermögen] Depotverlauf', error instanceof Error ? error.message : error)
        setFailedKey(key)
      }
    }
    load()
    return () => controller.abort()
    // key enthält body, today und days
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const retry = useCallback(() => setAttempt(count => count + 1), [])
  if (!active) return { points: [] as DepotPoint[], loading: false, failed: false, retry }
  return {
    points: result?.key === key ? result.points : [],
    loading: result?.key !== key && failedKey !== key,
    failed: failedKey === key,
    retry,
  }
}
