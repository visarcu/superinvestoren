// src/components/chart-builder/CompareControls.tsx
// Linke Spalte: Aktien suchen und Kennzahlen wählen. Eine Kennzahl gilt immer
// für alle gewählten Aktien; ein zweiter Klick nimmt sie wieder heraus.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CheckIcon, LockClosedIcon, MagnifyingGlassIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { stocks as STOCK_LIST } from '@/data/stocks'
import { METRIC_CATEGORIES, getMetricsByCategory, searchMetrics } from './metricRegistry'
import { metricOrder } from './dataProcessing'
import { slotColor } from './colors'
import type { ChartBuilderAction, ChartBuilderState } from './types'

interface Props {
  state: ChartBuilderState
  dispatch: React.Dispatch<ChartBuilderAction>
  maxStocks: number
  maxMetrics: number
  isPremium: boolean
}

export default function CompareControls({ state, dispatch, maxStocks, maxMetrics, isPremium }: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [metricQuery, setMetricQuery] = useState('')
  const [category, setCategory] = useState<string>('financial')
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const upper = q.toUpperCase()
    const rank = (s: { ticker: string; name: string }) =>
      s.ticker === upper ? 0 : s.ticker.startsWith(upper) ? 1 : s.name.toLowerCase().startsWith(q) ? 2 : 3
    return STOCK_LIST
      .filter(s => !state.stocks.includes(s.ticker) && (s.ticker.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)))
      .sort((a, b) => rank(a) - rank(b) || a.ticker.length - b.ticker.length)
      .slice(0, 8)
  }, [query, state.stocks])

  const full = state.stocks.length >= maxStocks
  const chosen = metricOrder(state.activeMetrics)
  const metricLimit = !isPremium && chosen.length >= maxMetrics
  const metrics = metricQuery.trim() ? searchMetrics(metricQuery) : getMetricsByCategory(category)

  const add = (ticker: string, name: string) => {
    if (full) return
    dispatch({ type: 'ADD_STOCK', ticker, name })
    setQuery('')
    setOpen(false)
    setActive(0)
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(matches.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(0, i - 1)) }
    else if (e.key === 'Enter' && matches[active]) { e.preventDefault(); add(matches[active].ticker, matches[active].name) }
    else if (e.key === 'Escape') setOpen(false)
  }

  return (
    <aside className="cmp-side st-card" aria-label="Auswahl">
      <section className="cmp-sec">
        <div className="cmp-sechead">
          <h2>Aktien</h2>
          <span className="st-num">{state.stocks.length}/{maxStocks}</span>
        </div>
        <div className="cmp-search" ref={boxRef}>
          <label className="cmp-field">
            <MagnifyingGlassIcon aria-hidden="true" />
            <input
              type="text"
              value={query}
              disabled={full}
              placeholder={full ? 'Höchstzahl erreicht' : 'Name oder Kürzel'}
              aria-label="Aktie suchen"
              onChange={e => { setQuery(e.target.value); setOpen(true); setActive(0) }}
              onFocus={() => setOpen(true)}
              onKeyDown={onKey}
            />
          </label>
          {open && matches.length > 0 && (
            <div className="cmp-drop" role="listbox">
              {matches.map((s, i) => (
                <button
                  key={s.ticker}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  data-active={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => add(s.ticker, s.name)}
                >
                  <b>{s.ticker}</b>
                  <span>{s.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {state.stocks.length > 0 && (
          <div className="cmp-stocks">
            {state.stocks.map(ticker => (
              <span key={ticker} className="cmp-stock" title={state.stockNames[ticker]}>
                <i style={{ background: slotColor(state.stockColors[ticker] ?? 0) }} />
                {ticker}
                <button type="button" aria-label={`${ticker} entfernen`} onClick={() => dispatch({ type: 'REMOVE_STOCK', ticker })}>
                  <XMarkIcon />
                </button>
              </span>
            ))}
          </div>
        )}
        {full && !isPremium && (
          <p className="cmp-hint">Im kostenlosen Zugang sind zwei Aktien möglich, mit <a href="/pricing">Premium</a> bis zu acht.</p>
        )}
        {Object.entries(state.errors).map(([ticker, message]) => (
          <p key={ticker} className="cmp-err">{ticker}: {message}</p>
        ))}
      </section>

      <section className="cmp-sec">
        <div className="cmp-sechead">
          <h2>Kennzahlen</h2>
          {!isPremium && <span className="st-num">{chosen.length}/{maxMetrics}</span>}
        </div>
        <label className="cmp-field">
          <MagnifyingGlassIcon aria-hidden="true" />
          <input
            type="text"
            value={metricQuery}
            placeholder="Kennzahl suchen"
            aria-label="Kennzahl suchen"
            onChange={e => setMetricQuery(e.target.value)}
          />
        </label>
        {!metricQuery.trim() && (
          <div className="cmp-cats st-seg st-seg--scroll" role="group" aria-label="Bereich">
            {METRIC_CATEGORIES.map(cat => (
              <button key={cat.key} type="button" aria-pressed={category === cat.key} onClick={() => setCategory(cat.key)}>
                {cat.label}
              </button>
            ))}
          </div>
        )}
        {state.stocks.length === 0 && <p className="cmp-hint" style={{ marginTop: 4, marginBottom: 6 }}>Zuerst eine Aktie wählen.</p>}
        <div className="cmp-metrics">
          {metrics.map(metric => {
            const on = chosen.includes(metric.key)
            const locked = !on && metricLimit
            return (
              <button
                key={metric.key}
                type="button"
                className="cmp-metric"
                aria-pressed={on}
                disabled={state.stocks.length === 0 || locked}
                title={locked ? 'Im kostenlosen Zugang zwei Kennzahlen' : undefined}
                onClick={() => dispatch({ type: on ? 'REMOVE_METRIC' : 'ADD_METRIC', metricKey: metric.key })}
              >
                <b>{metric.label}</b>
                {on ? <CheckIcon aria-hidden="true" /> : locked ? <LockClosedIcon aria-hidden="true" /> : <PlusIcon aria-hidden="true" />}
                <small>{metric.description}</small>
              </button>
            )
          })}
          {metrics.length === 0 && <p className="cmp-hint" style={{ padding: '0 6px' }}>Keine Kennzahl gefunden.</p>}
        </div>
        {metricLimit && (
          <p className="cmp-hint">Mehr als zwei Kennzahlen zugleich gibt es mit <a href="/pricing">Premium</a>.</p>
        )}
      </section>
    </aside>
  )
}
