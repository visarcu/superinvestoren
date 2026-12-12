'use client'

// Portfolio-Check: ein Depot des Nutzers gegen die Portfolios bekannter
// Superinvestoren stellen (Auswertung in PortfolioJudge, /api/ai/portfolio-audit).
//
// Vorher lud die Seite nur das Depot mit is_default. Wer mehrere Depots hat,
// konnte kein anderes wählen; ohne Standarddepot (oder mit zweien) hieß es
// "Du hast noch keine Aktien", ebenso für nicht angemeldete Besucher. Die
// Gewichte entstanden aus Kursen in Börsenwährung, Dollar- und Euro-Positionen
// wurden unverrechnet addiert.

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeftIcon } from '@heroicons/react/24/outline'
import PortfolioJudge from '@/components/PortfolioJudge'
import { supabase } from '@/lib/supabaseClient'
import { detectTickerCurrency } from '@/lib/fmp'
import { convertPriceToEurStrict, fetchEurRatesFor } from '@/lib/portfolioValuation'
import { countedDepots, depotLabel, isSampleDepot } from '@/lib/sampleDepotShared'
import { depotHref } from '@/lib/siteHosts'

interface Depot {
  id: string
  name: string
  broker_name: string | null
  is_default: boolean | null
  user_id: string
}

interface CheckHolding {
  symbol: string
  name?: string
  quantity: number
  /** Marktwert in Euro */
  value: number
  price: number
}

type Status = 'loading' | 'signed-out' | 'error' | 'ready'

const eur = (value: number) =>
  value.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

export default function PortfolioCheckPage() {
  const [status, setStatus] = useState<Status>('loading')
  const [depots, setDepots] = useState<Depot[]>([])
  const [depotId, setDepotId] = useState<string | null>(null)
  const [holdings, setHoldings] = useState<CheckHolding[]>([])
  const [totalValue, setTotalValue] = useState(0)
  /** Positionen ohne aktuellen Kurs oder Wechselkurs, zum Einstand bewertet */
  const [atCost, setAtCost] = useState<string[]>([])
  const [loadingHoldings, setLoadingHoldings] = useState(false)

  // Depots des Nutzers
  useEffect(() => {
    let cancelled = false
    async function loadDepots() {
      try {
        const { data: { session } } = await supabase.auth.getSession()
        if (cancelled) return
        if (!session?.user) {
          setStatus('signed-out')
          return
        }
        const { data, error } = await supabase
          .from('portfolios')
          .select('id, name, broker_name, is_default, user_id')
          .eq('user_id', session.user.id)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true })
        if (cancelled) return
        if (error) throw error

        // Das Beispieldepot steht nur zur Wahl, solange es kein eigenes Depot gibt
        const list = countedDepots((data ?? []) as Depot[])
        setDepots(list)
        setDepotId(list[0]?.id ?? null)
        setStatus('ready')
      } catch (error) {
        console.error('Portfolio-Check: Depots nicht ladbar:', error)
        if (!cancelled) setStatus('error')
      }
    }
    loadDepots()
    return () => { cancelled = true }
  }, [])

  // Positionen des gewählten Depots, bewertet in Euro
  useEffect(() => {
    if (!depotId) return
    let cancelled = false
    async function loadHoldings() {
      setLoadingHoldings(true)
      try {
        const { data, error } = await supabase
          .from('portfolio_holdings')
          .select('symbol, name, quantity, purchase_price')
          .eq('portfolio_id', depotId)
        if (cancelled) return
        if (error) throw error

        const rows = (data ?? []).filter(row => Number(row.quantity) > 0)
        const symbols = [...new Set(rows.map(row => row.symbol as string))]

        const quotes = new Map<string, number>()
        if (symbols.length > 0) {
          try {
            const res = await fetch(`/api/quotes?symbols=${encodeURIComponent(symbols.join(','))}`)
            const list = res.ok ? await res.json() : null
            if (Array.isArray(list)) {
              for (const quote of list) {
                if (quote?.symbol && quote.price > 0) quotes.set(quote.symbol, quote.price)
              }
            }
          } catch { /* ohne Kurs zählt der Einstand, siehe unten */ }
        }
        const rates = await fetchEurRatesFor(symbols.map(detectTickerCurrency))
        if (cancelled) return

        const missing: string[] = []
        let total = 0
        const valued: CheckHolding[] = rows.map(row => {
          const quantity = Number(row.quantity) || 0
          const live = quotes.get(row.symbol)
          const priceEur = live ? convertPriceToEurStrict(live, detectTickerCurrency(row.symbol), rates) : null
          // Einstandspreise stehen schon in Euro
          const price = priceEur ?? (Number(row.purchase_price) || 0)
          if (priceEur === null) missing.push(row.symbol)
          const value = price * quantity
          total += value
          return { symbol: row.symbol, name: row.name ?? undefined, quantity, value, price }
        })

        setHoldings(valued.sort((a, b) => b.value - a.value))
        setTotalValue(total)
        setAtCost(missing)
      } catch (error) {
        console.error('Portfolio-Check: Positionen nicht ladbar:', error)
        if (!cancelled) {
          setHoldings([])
          setTotalValue(0)
          setAtCost([])
          setStatus('error')
        }
      } finally {
        if (!cancelled) setLoadingHoldings(false)
      }
    }
    loadHoldings()
    return () => { cancelled = true }
  }, [depotId])

  const depot = depots.find(d => d.id === depotId) ?? null
  const busy = status === 'loading' || loadingHoldings

  return (
    <div className="min-h-screen bg-theme-primary px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <Link
          href="/analyse"
          className="inline-flex items-center gap-2 text-sm text-theme-secondary hover:text-theme-primary transition-colors mb-4"
        >
          <ArrowLeftIcon className="w-4 h-4" />
          Zurück zum Dashboard
        </Link>
        <h1 className="text-xl font-semibold text-theme-primary">Portfolio-Check</h1>
        <p className="text-sm text-theme-secondary mt-1">
          Vergleiche dein Depot mit den Portfolios bekannter Superinvestoren.
        </p>
      </div>

      {status === 'signed-out' ? (
        <div className="text-center py-12 bg-theme-card rounded-xl border border-theme">
          <p className="text-theme-secondary mb-4">Melde dich an, um dein Depot prüfen zu lassen.</p>
          <Link
            href={`/auth/signin?redirect=${encodeURIComponent('/analyse/portfolio-check')}`}
            className="inline-block px-5 py-2 bg-brand text-white text-sm font-medium rounded-lg hover:bg-brand-hover transition-colors"
          >
            Anmelden
          </Link>
        </div>
      ) : status === 'error' ? (
        <div className="text-center py-12 bg-theme-card rounded-xl border border-theme">
          <p className="text-theme-secondary mb-4">Dein Depot konnte gerade nicht geladen werden.</p>
          <button
            onClick={() => window.location.reload()}
            className="px-5 py-2 bg-brand text-white text-sm font-medium rounded-lg hover:bg-brand-hover transition-colors"
          >
            Erneut versuchen
          </button>
        </div>
      ) : status === 'ready' && depots.length === 0 ? (
        <div className="text-center py-12 bg-theme-card rounded-xl border border-theme">
          <p className="text-theme-secondary mb-4">Du hast noch kein Depot angelegt.</p>
          <Link
            href={depotHref('/analyse/portfolio')}
            className="inline-block px-5 py-2 bg-brand text-white text-sm font-medium rounded-lg hover:bg-brand-hover transition-colors"
          >
            Depot anlegen
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {status === 'ready' && depot && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-theme-card border border-theme rounded-xl px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="text-sm text-theme-muted">Depot</span>
                {depots.length > 1 ? (
                  <select
                    value={depot.id}
                    onChange={event => setDepotId(event.target.value)}
                    className="bg-theme-secondary border border-theme rounded-md px-3 py-1.5 text-sm text-theme-primary focus:outline-none focus:border-brand"
                  >
                    {depots.map(d => (
                      <option key={d.id} value={d.id}>{depotLabel(d)}</option>
                    ))}
                  </select>
                ) : (
                  <span className="text-sm font-medium text-theme-primary">{depotLabel(depot)}</span>
                )}
                {isSampleDepot(depot) && (
                  <span className="text-xs px-2 py-0.5 rounded bg-theme-secondary text-theme-muted">Beispiel</span>
                )}
              </div>
              {!busy && holdings.length > 0 && (
                <p className="text-sm text-theme-muted">
                  {holdings.length} {holdings.length === 1 ? 'Position' : 'Positionen'}, Wertpapiere {eur(totalValue)}
                </p>
              )}
            </div>
          )}

          {busy ? (
            <div className="animate-pulse">
              <div className="h-64 bg-theme-card rounded-xl" />
            </div>
          ) : holdings.length > 0 ? (
            <>
              {atCost.length > 0 && (
                <p className="text-xs text-theme-muted">
                  Ohne aktuellen Kurs, zum Einstand gewichtet: {atCost.join(', ')}
                </p>
              )}
              {/* key: Ein anderes Depot beginnt ohne das Urteil des vorigen */}
              <PortfolioJudge key={depot?.id} holdings={holdings} totalValue={totalValue} />
            </>
          ) : (
            <div className="text-center py-12 bg-theme-card rounded-xl border border-theme">
              <p className="text-theme-secondary mb-4">In diesem Depot liegen noch keine Wertpapiere.</p>
              <Link
                href={depotHref('/analyse/portfolio')}
                className="inline-block px-5 py-2 bg-brand text-white text-sm font-medium rounded-lg hover:bg-brand-hover transition-colors"
              >
                Zum Depot
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
