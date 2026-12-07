// src/components/portfolio/DepotManager.tsx
// Ansicht "Depots verwalten" im Workspace (/analyse/portfolio/depots, auf
// depot.finclue.de /depots): alle Depots als Tabelle mit denselben Zahlen wie in
// Seitenleiste und Übersicht (Wert = Wertpapiere plus Bargeld), dazu die Aktionen
// Hauptdepot, Bearbeiten, Leeren und Löschen.
//
// Ersetzt die frühere eigene Seite "Meine Depots", die außerhalb des Workspace lag
// und als "Wert" nur die Wertpapiere zeigte.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArchiveBoxXMarkIcon, ArrowRightIcon, EllipsisHorizontalIcon, PencilIcon, PlusIcon, ShareIcon, StarIcon, TrashIcon } from '@heroicons/react/24/outline'
import { StarIcon as StarIconSolid } from '@heroicons/react/24/solid'
import { DepotIcon, SampleBadge, sortDepots } from '@/components/portfolio/DepotList'
import type { DepotSummary, Portfolio } from '@/hooks/usePortfolio'
import { getBrokerDisplayName } from '@/lib/brokerConfig'
import type { DepotShare } from '@/lib/depotShare'
import { countedDepots, depotLabel, isSampleDepot } from '@/lib/sampleDepotShared'
import { supabase } from '@/lib/supabaseClient'
import { perfColor } from '@/utils/formatters'

const NEW_DEPOT_HREF = '/analyse/portfolio/depots/neu'
const editHref = (depotId: string) => `/analyse/portfolio/depots/${depotId}/edit`

interface DepotManagerProps {
  depots: Portfolio[]
  summaries: Map<string, DepotSummary>
  onOpen: (depotId: string) => void
  /** Nach Hauptdepot, Leeren oder Löschen: Depots und Werte neu laden */
  onChanged: () => void
  formatCurrency: (value: number) => string
  formatPercentage: (value: number) => string
  /** Depots mit öffentlichem Link (Depot-ID → Freigabe) */
  shares?: Map<string, DepotShare>
  /** Dialog "Depot teilen" öffnen */
  onShare?: (depotId: string) => void
}

export default function DepotManager({ depots, summaries, onOpen, onChanged, formatCurrency, formatPercentage, shares, onShare }: DepotManagerProps) {
  const sorted = useMemo(() => sortDepots(depots), [depots])
  const [menuId, setMenuId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // Menü schließt bei Klick daneben und mit Escape
  useEffect(() => {
    if (!menuId) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuId(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuId(null)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuId])

  const run = async (depotId: string, action: () => Promise<void>) => {
    setMenuId(null)
    setBusyId(depotId)
    setError(null)
    try {
      await action()
      onChanged()
    } catch (err) {
      console.error('Depot-Aktion fehlgeschlagen:', err)
      setError('Das hat nicht geklappt. Bitte versuche es noch einmal.')
    } finally {
      setBusyId(null)
    }
  }

  const fail = (result: { error: { message: string } | null }) => {
    if (result.error) throw new Error(result.error.message)
  }

  const setDefault = (depot: Portfolio) =>
    run(depot.id, async () => {
      const { data } = await supabase.auth.getSession()
      const userId = data.session?.user?.id
      if (!userId) throw new Error('Nicht angemeldet')
      fail(await supabase.from('portfolios').update({ is_default: false }).eq('user_id', userId))
      fail(await supabase.from('portfolios').update({ is_default: true }).eq('id', depot.id))
    })

  // Depot leeren: Positionen und Transaktionen löschen, Cash und Kredit auf 0. Das Depot
  // selbst bleibt bestehen (z. B. vor einem kompletten neuen Import).
  const clear = (depot: Portfolio) => {
    if (!confirm(`Depot "${depot.name}" wirklich leeren? Alle Positionen und Transaktionen werden gelöscht, Cash und Kredit auf 0 gesetzt. Das Depot selbst bleibt bestehen.`)) {
      setMenuId(null)
      return
    }
    return run(depot.id, async () => {
      fail(await supabase.from('portfolio_holdings').delete().eq('portfolio_id', depot.id))
      fail(await supabase.from('portfolio_transactions').delete().eq('portfolio_id', depot.id))
      fail(await supabase.from('portfolios').update({ cash_position: 0, broker_credit: 0 }).eq('id', depot.id))
    })
  }

  const remove = (depot: Portfolio) => {
    if (!confirm(`Depot "${depot.name}" wirklich löschen? Alle Positionen und Transaktionen werden gelöscht.`)) {
      setMenuId(null)
      return
    }
    return run(depot.id, async () => {
      fail(await supabase.from('portfolio_holdings').delete().eq('portfolio_id', depot.id))
      fail(await supabase.from('portfolio_transactions').delete().eq('portfolio_id', depot.id))
      fail(await supabase.from('portfolios').delete().eq('id', depot.id))
    })
  }

  // Summen nur über die Depots, die zählen (das Beispieldepot nicht, sobald es eigene gibt)
  const counted = useMemo(() => countedDepots(depots), [depots])
  const totals = useMemo(() => {
    let value = 0
    let cash = 0
    let positions = 0
    let totalReturn = 0
    let complete = true
    for (const depot of counted) {
      const s = summaries.get(depot.id)
      if (!s) {
        complete = false
        continue
      }
      cash += depot.cash_position || 0
      value += s.stockValue + (depot.cash_position || 0)
      positions += s.positions
      totalReturn += s.totalReturn
    }
    return { value, cash, positions, totalReturn, complete }
  }, [counted, summaries])
  const sampleExcluded = counted.length < depots.length

  const signed = (value: number) => `${value > 0 ? '+' : ''}${formatCurrency(value)}`
  const cols = 'sm:grid sm:grid-cols-[minmax(0,2.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.65fr)_minmax(0,1.15fr)_2rem] sm:items-center sm:gap-x-3 lg:gap-x-4'
  const menuItem = 'flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] transition-colors'

  return (
    <section className="rounded-xl border border-theme bg-theme-card px-5 pb-3 pt-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-theme-primary">Depots verwalten</h2>
          <p className="mt-1 text-xs text-theme-muted">Wert ist überall Wertpapiere plus Bargeld, wie in der Übersicht.</p>
        </div>
        <Link
          href={NEW_DEPOT_HREF}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-theme px-3 py-1.5 text-[13px] font-medium text-theme-primary transition-colors hover:bg-theme-hover"
        >
          <PlusIcon className="h-3.5 w-3.5" />
          Neues Depot
        </Link>
      </div>

      {error && <p className="mb-2 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>}

      <div className={`${cols} hidden pb-2 text-[11px] text-theme-muted`}>
        <span>Depot</span>
        <span className="text-right">Wert</span>
        <span className="text-right">davon Bargeld</span>
        <span className="text-right">Positionen</span>
        <span className="text-right">Gesamtrendite</span>
        <span />
      </div>

      {sorted.map(depot => {
        const summary = summaries.get(depot.id)
        const sample = isSampleDepot(depot)
        const cash = depot.cash_position || 0
        const value = summary ? summary.stockValue + cash : undefined
        const busy = busyId === depot.id
        const shared = !sample && !!shares?.has(depot.id)
        // Derselbe Brokername wie in der Seitenleiste (aus dem Brokertyp, nicht nur aus dem freien Namensfeld)
        const broker = getBrokerDisplayName(depot.broker_type, depot.broker_name)
        return (
          <div key={depot.id} className={`relative border-t border-theme py-3 ${cols} ${busy ? 'opacity-50' : ''}`}>
            <div className="flex min-w-0 items-center gap-3 pr-10 sm:pr-0">
              <DepotIcon depot={depot} size={32} />
              <div className="min-w-0">
                <div className="flex max-w-full items-center gap-2">
                  <button type="button" onClick={() => onOpen(depot.id)} className="group flex min-w-0 items-center gap-2 text-left">
                    <span className="line-clamp-2 text-[13px] font-medium leading-snug text-theme-primary underline-offset-4 group-hover:underline">{depotLabel(depot)}</span>
                    {depot.is_default && !sample && (
                      <StarIconSolid className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-label="Hauptdepot" />
                    )}
                    {sample && <SampleBadge />}
                  </button>
                  {shared && onShare && (
                    <button
                      type="button"
                      onClick={() => onShare(depot.id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium leading-none text-emerald-600 transition-colors hover:bg-emerald-500/20 dark:text-emerald-400"
                      title="Dieses Depot hat einen öffentlichen Link"
                    >
                      <ShareIcon className="h-2.5 w-2.5" />
                      Öffentlich
                    </button>
                  )}
                </div>
                <p className="truncate text-[11px] text-theme-muted">
                  {sample ? 'Zählt in den Summen nicht mit' : depot.is_default ? `${broker} · Hauptdepot` : broker}
                </p>
              </div>
            </div>

            {/* Schmal: die Zahlen als zwei Zeilen unter dem Namen. Ab sm: Spalten. */}
            <div className="mt-2 flex items-baseline justify-between pl-11 sm:mt-0 sm:block sm:pl-0 sm:text-right">
              <span className="text-[11px] text-theme-muted sm:hidden">Wert</span>
              <span className="text-[13px] font-medium tabular-nums text-theme-primary">{value === undefined ? '…' : formatCurrency(value)}</span>
            </div>
            <div className="flex items-baseline justify-between pl-11 sm:block sm:pl-0 sm:text-right">
              <span className="text-[11px] text-theme-muted sm:hidden">davon Bargeld</span>
              <span className="text-[12px] tabular-nums text-theme-secondary sm:text-[13px]">{formatCurrency(cash)}</span>
            </div>
            <div className="flex items-baseline justify-between pl-11 sm:block sm:pl-0 sm:text-right">
              <span className="text-[11px] text-theme-muted sm:hidden">Positionen</span>
              <span className="text-[12px] tabular-nums text-theme-secondary sm:text-[13px]">{summary ? summary.positions : '…'}</span>
            </div>
            <div className="flex items-baseline justify-between pl-11 sm:block sm:pl-0 sm:text-right">
              <span className="text-[11px] text-theme-muted sm:hidden">Gesamtrendite</span>
              <span className={`text-[12px] tabular-nums sm:text-[13px] ${perfColor(summary?.totalReturn ?? 0)}`}>
                {summary ? signed(summary.totalReturn) : ''}
                {summary && <span className="ml-1.5 text-[11px]">{formatPercentage(summary.totalReturnPercent)}</span>}
              </span>
            </div>

            <div className="absolute right-0 top-3 sm:static sm:justify-self-end" ref={menuId === depot.id ? menuRef : undefined}>
              <button
                type="button"
                onClick={() => setMenuId(menuId === depot.id ? null : depot.id)}
                disabled={busy}
                aria-haspopup="menu"
                aria-expanded={menuId === depot.id}
                aria-label={`Aktionen für ${depotLabel(depot)}`}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-theme-muted transition-colors hover:bg-theme-hover hover:text-theme-primary"
              >
                <EllipsisHorizontalIcon className="h-5 w-5" />
              </button>
              {menuId === depot.id && (
                <div role="menu" className="absolute right-0 top-9 z-20 w-48 overflow-hidden rounded-lg border border-theme bg-theme-card py-1 shadow-xl">
                  <button type="button" role="menuitem" onClick={() => { setMenuId(null); onOpen(depot.id) }} className={`${menuItem} text-theme-primary hover:bg-theme-hover`}>
                    <ArrowRightIcon className="h-4 w-4 text-theme-muted" />
                    Öffnen
                  </button>
                  <Link href={editHref(depot.id)} role="menuitem" className={`${menuItem} text-theme-primary hover:bg-theme-hover`}>
                    <PencilIcon className="h-4 w-4 text-theme-muted" />
                    Bearbeiten
                  </Link>
                  {onShare && !sample && (
                    <button type="button" role="menuitem" onClick={() => { setMenuId(null); onShare(depot.id) }} className={`${menuItem} text-theme-primary hover:bg-theme-hover`}>
                      <ShareIcon className="h-4 w-4 text-theme-muted" />
                      {shared ? 'Öffentlicher Link' : 'Teilen'}
                    </button>
                  )}
                  {!depot.is_default && !sample && (
                    <button type="button" role="menuitem" onClick={() => setDefault(depot)} className={`${menuItem} text-theme-primary hover:bg-theme-hover`}>
                      <StarIcon className="h-4 w-4 text-theme-muted" />
                      Als Hauptdepot
                    </button>
                  )}
                  <div className="my-1 h-px bg-white/[0.07]" />
                  <button type="button" role="menuitem" onClick={() => clear(depot)} className={`${menuItem} text-amber-400 hover:bg-amber-500/10`}>
                    <ArchiveBoxXMarkIcon className="h-4 w-4" />
                    Leeren
                  </button>
                  <button type="button" role="menuitem" onClick={() => remove(depot)} className={`${menuItem} text-red-400 hover:bg-red-500/10`}>
                    <TrashIcon className="h-4 w-4" />
                    Löschen
                  </button>
                </div>
              )}
            </div>
          </div>
        )
      })}

      {counted.length > 1 && (
        <div className={`border-t border-theme py-3 ${cols}`}>
          <div className="pl-11 text-[13px] font-medium text-theme-primary">
            Alle Depots
            {sampleExcluded && <span className="ml-2 text-[11px] font-normal text-theme-muted">ohne Beispieldepot</span>}
          </div>
          <div className="mt-2 flex items-baseline justify-between pl-11 sm:mt-0 sm:block sm:pl-0 sm:text-right">
            <span className="text-[11px] text-theme-muted sm:hidden">Wert</span>
            <span className="text-[13px] font-medium tabular-nums text-theme-primary">{totals.complete ? formatCurrency(totals.value) : '…'}</span>
          </div>
          <div className="flex items-baseline justify-between pl-11 sm:block sm:pl-0 sm:text-right">
            <span className="text-[11px] text-theme-muted sm:hidden">davon Bargeld</span>
            <span className="text-[12px] tabular-nums text-theme-secondary sm:text-[13px]">{formatCurrency(totals.cash)}</span>
          </div>
          <div className="flex items-baseline justify-between pl-11 sm:block sm:pl-0 sm:text-right">
            <span className="text-[11px] text-theme-muted sm:hidden">Positionen</span>
            <span className="text-[12px] tabular-nums text-theme-secondary sm:text-[13px]">{totals.complete ? totals.positions : '…'}</span>
          </div>
          <div className="flex items-baseline justify-between pl-11 sm:block sm:pl-0 sm:text-right">
            <span className="text-[11px] text-theme-muted sm:hidden">Gesamtrendite</span>
            <span className={`text-[12px] tabular-nums sm:text-[13px] ${perfColor(totals.totalReturn)}`}>{totals.complete ? signed(totals.totalReturn) : ''}</span>
          </div>
          <span />
        </div>
      )}
    </section>
  )
}
