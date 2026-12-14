// src/components/portfolio/wealth/useInvestments.ts
// Käufe minus Verkäufe aller eigenen Depots je Monat, aus der ganzen Historie.
'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'

const PAGE = 1000

export interface Investments {
  status: 'loading' | 'ready' | 'error'
  /** "2026-12" → netto investiert */
  byMonth: Map<string, number>
}

export function useInvestments(portfolioIds: string[]): Investments {
  const key = portfolioIds.join('|')
  const [state, setState] = useState<Investments & { key: string }>({ status: 'loading', byMonth: new Map(), key: '' })

  useEffect(() => {
    if (!key) return
    let cancelled = false
    const load = async () => {
      const byMonth = new Map<string, number>()
      try {
        for (let offset = 0; ; offset += PAGE) {
          const { data, error } = await supabase
            .from('portfolio_transactions')
            .select('date, type, total_value, quantity, price')
            .in('portfolio_id', key.split('|'))
            .in('type', ['buy', 'sell'])
            .order('date', { ascending: true })
            .order('id', { ascending: true })
            .range(offset, offset + PAGE - 1)
          if (error) throw new Error(error.message)
          for (const tx of data ?? []) {
            const value = Number(tx.total_value) || (Number(tx.quantity) || 0) * (Number(tx.price) || 0)
            if (!(value > 0)) continue
            const month = String(tx.date).slice(0, 7)
            byMonth.set(month, (byMonth.get(month) ?? 0) + (tx.type === 'buy' ? value : -value))
          }
          if (!data || data.length < PAGE) break
        }
        if (!cancelled) setState({ status: 'ready', byMonth, key })
      } catch (error) {
        console.error('[Vermögen] Depotkäufe', error instanceof Error ? error.message : error)
        if (!cancelled) setState({ status: 'error', byMonth: new Map(), key })
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [key])

  if (!key) return { status: 'ready', byMonth: new Map() }
  return state.key === key ? state : { status: 'loading', byMonth: new Map() }
}
