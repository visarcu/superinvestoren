// src/components/chart-builder/ChartBuilder.tsx
// Vergleich: mehrere Aktien und Kennzahlen über die Zeit. Der Zustand steht
// in der Adresse (?stocks=AAPL,MSFT&metrics=revenue&period=ttm&range=5Y), so
// lässt sich jeder Vergleich als Link weitergeben oder als Lesezeichen sichern.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownTrayIcon,
  CheckIcon,
  LinkIcon,
  LockClosedIcon,
  SparklesIcon,
  Squares2X2Icon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import { hasPremiumAccess } from '@/lib/premiumAccess'
import { supabase } from '@/lib/supabaseClient'
import { stocks as STOCK_LIST } from '@/data/stocks'
import '@/components/stock/stock.css'
import './compare.css'
import { useChartBuilderReducer } from './useChartBuilderReducer'
import { useChartBuilderData } from './useChartBuilderData'
import { GRANULARITY_LABEL, buildChartView, metricOrder, styleIndexFor } from './dataProcessing'
import { getMetricDefinition } from './metricRegistry'
import { BAR_OPACITY, LINE_DASH, slotColor } from './colors'
import CompareControls from './CompareControls'
import CompareChart, { Swatch } from './CompareChart'
import CompareTable from './CompareTable'
import PresetModal from './PresetModal'
import { exportChartPng } from './exportPng'
import type { Granularity, TimeRange, ViewMode } from './types'

const GRANULARITIES: Granularity[] = ['annual', 'quarterly', 'quarterly_ttm']
const RANGES: Array<{ value: TimeRange; label: string; premium: boolean }> = [
  { value: '1Y', label: '1J', premium: false },
  { value: '3Y', label: '3J', premium: false },
  { value: '5Y', label: '5J', premium: false },
  { value: '10Y', label: '10J', premium: true },
  { value: 'MAX', label: 'MAX', premium: true },
]
const MODES: Array<{ value: ViewMode; label: string; title: string }> = [
  { value: 'normal', label: 'Werte', title: 'Werte wie berichtet' },
  { value: 'change', label: 'Veränderung', title: 'Veränderung seit Beginn des Zeitraums in Prozent' },
  { value: 'log', label: 'Log', title: 'Logarithmische Achse' },
]
const PERIOD_PARAM: Record<Granularity, string> = { annual: 'annual', quarterly: 'quarterly', quarterly_ttm: 'ttm' }

const FREE_STOCKS = 2
const PREMIUM_STOCKS = 8
const FREE_METRICS = 2

const QUICK_STARTS: Array<{ label: string; stocks: string[]; metrics: string[]; granularity?: Granularity }> = [
  { label: 'Apple und Microsoft: Umsatz', stocks: ['AAPL', 'MSFT'], metrics: ['revenue'] },
  { label: 'Alphabet und Meta: KGV', stocks: ['GOOGL', 'META'], metrics: ['peRatio'], granularity: 'quarterly_ttm' },
  { label: 'Nvidia: Umsatz und Nettomarge', stocks: ['NVDA'], metrics: ['revenue', 'netMargin'] },
]

const nameOf = (ticker: string) => STOCK_LIST.find(s => s.ticker === ticker)?.name ?? ticker

export default function ChartBuilder() {
  const [state, dispatch] = useChartBuilderReducer()
  const [isPremium, setIsPremium] = useState(false)
  const [authReady, setAuthReady] = useState(false)
  const [showPresets, setShowPresets] = useState(false)
  const [copied, setCopied] = useState(false)
  const [exporting, setExporting] = useState(false)
  const svgRef = useRef<SVGSVGElement>(null)
  const loadedFromUrl = useRef(false)

  const maxStocks = isPremium ? PREMIUM_STOCKS : FREE_STOCKS
  const maxMetrics = isPremium ? Infinity : FREE_METRICS

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession()
        if (session?.user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('is_premium, subscription_status, subscription_end_date')
            .eq('user_id', session.user.id)
            .maybeSingle()
          if (!cancelled) setIsPremium(hasPremiumAccess(profile))
        }
      } finally {
        if (!cancelled) setAuthReady(true)
      }
    })()
    return () => { cancelled = true }
  }, [])

  // Zustand aus der Adresse, erst wenn feststeht, welche Grenzen gelten
  useEffect(() => {
    if (!authReady || loadedFromUrl.current) return
    loadedFromUrl.current = true
    const params = new URLSearchParams(window.location.search)
    const tickers = (params.get('stocks') ?? '')
      .split(',')
      .map(t => t.trim().toUpperCase())
      .filter(t => /^[A-Z0-9.-]{1,12}$/.test(t))
    if (tickers.length === 0) return
    const metrics = (params.get('metrics') ?? '').split(',').filter(k => getMetricDefinition(k))
    const period = params.get('period')
    const granularity = (Object.keys(PERIOD_PARAM) as Granularity[]).find(g => PERIOD_PARAM[g] === period)
    const rangeParam = params.get('range') as TimeRange | null
    const range = RANGES.find(r => r.value === rangeParam && (isPremium || !r.premium))?.value
    const view = MODES.find(m => m.value === params.get('view'))?.value
    dispatch({
      type: 'LOAD_STATE',
      stocks: Array.from(new Set(tickers)).slice(0, maxStocks).map(ticker => ({ ticker, name: nameOf(ticker) })),
      metrics: metrics.slice(0, isPremium ? metrics.length : FREE_METRICS),
      granularity,
      timeRange: range,
      viewMode: view,
    })
  }, [authReady, isPremium, maxStocks, dispatch])

  // Adresse nachführen; history.state bleibt, sonst verliert der Next-Router seinen Verlauf
  const chosenMetrics = useMemo(() => metricOrder(state.activeMetrics), [state.activeMetrics])
  useEffect(() => {
    if (!loadedFromUrl.current) return
    const params = new URLSearchParams()
    if (state.stocks.length) {
      params.set('stocks', state.stocks.join(','))
      if (chosenMetrics.length) params.set('metrics', chosenMetrics.join(','))
      if (state.granularity !== 'annual') params.set('period', PERIOD_PARAM[state.granularity])
      if (state.timeRange !== '5Y') params.set('range', state.timeRange)
      if (state.viewMode !== 'normal') params.set('view', state.viewMode)
    }
    const query = params.toString().replace(/%2C/g, ',')
    const url = `${window.location.pathname}${query ? `?${query}` : ''}`
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', url)
  }, [state.stocks, chosenMetrics, state.granularity, state.timeRange, state.viewMode])

  useChartBuilderData(state, dispatch)

  const view = useMemo(() => buildChartView(state), [state])
  const loading = state.pending.length > 0
  const visibleCount = state.activeMetrics.filter(m => m.visible).length

  const metricLabels = chosenMetrics.map(k => getMetricDefinition(k)?.label ?? k)
  const subtitle = state.stocks.length
    ? [state.stocks.map(t => state.stockNames[t] ?? t).join(', '), metricLabels.join(', ')].filter(Boolean).join(' · ')
    : 'Kennzahlen mehrerer Aktien über die Zeit, gerechnet aus den Geschäftsberichten'

  const legend = useMemo(() => {
    const order = metricOrder(state.activeMetrics)
    return [...state.activeMetrics]
      .filter(m => state.stocks.includes(m.stockTicker))
      .sort((a, b) => order.indexOf(a.metricKey) - order.indexOf(b.metricKey) || state.stocks.indexOf(a.stockTicker) - state.stocks.indexOf(b.stockTicker))
      .map(m => {
        const def = getMetricDefinition(m.metricKey)!
        const styleIndex = styleIndexFor(m.metricKey, order, state.viewMode)
        const mark: 'bar' | 'line' = state.viewMode === 'normal' && !view.daily ? def.chart : 'line'
        const inView = view.series.find(s => s.id === m.id)
        return { metric: m, def, styleIndex, mark, slot: state.stockColors[m.stockTicker] ?? 0, missing: inView?.missing ?? null }
      })
  }, [state.activeMetrics, state.stocks, state.stockColors, state.viewMode, view])
  const severalMetrics = chosenMetrics.length > 1

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  const download = async () => {
    if (!svgRef.current) return
    setExporting(true)
    try {
      const period = `${GRANULARITY_LABEL[state.granularity]}, ${view.axis[0]?.label ?? ''} bis ${view.axis[view.axis.length - 1]?.label ?? ''}`
      await exportChartPng(
        svgRef.current,
        [state.stocks.join(', '), metricLabels.join(', ')].filter(Boolean).join(' · '),
        view.daily ? `${view.axis[0]?.label ?? ''} bis ${view.axis[view.axis.length - 1]?.label ?? ''}` : period,
        legend.filter(l => l.metric.visible).map(l => ({
          label: severalMetrics ? `${l.metric.stockTicker} ${l.def.label}` : l.metric.stockTicker,
          color: slotColor(l.slot),
          dash: LINE_DASH[l.styleIndex],
          bar: l.mark === 'bar',
          opacity: l.mark === 'bar' ? BAR_OPACITY[l.styleIndex] : 1,
        })),
        `vergleich-${state.stocks.join('-').toLowerCase() || 'finclue'}.png`
      )
    } finally {
      setExporting(false)
    }
  }

  const quickStart = (start: (typeof QUICK_STARTS)[number]) => {
    dispatch({
      type: 'LOAD_STATE',
      stocks: start.stocks.slice(0, maxStocks).map(ticker => ({ ticker, name: nameOf(ticker) })),
      metrics: start.metrics,
      granularity: start.granularity ?? 'annual',
    })
  }

  let body: React.ReactNode
  if (state.stocks.length === 0) {
    body = (
      <div className="cmp-empty">
        <h2>Aktien nebeneinanderlegen</h2>
        <p>
          Links eine Aktie suchen und eine Kennzahl wählen. Umsatz, Margen, Cashflow und Bewertung stehen dann
          über die Jahre oder Quartale nebeneinander. Zum Ausprobieren:
        </p>
        <div className="cmp-starts">
          {QUICK_STARTS.map(start => (
            <button key={start.label} type="button" className="cmp-btn" onClick={() => quickStart(start)}>{start.label}</button>
          ))}
        </div>
      </div>
    )
  } else if (chosenMetrics.length === 0) {
    body = (
      <div className="cmp-empty">
        <h2>Kennzahl wählen</h2>
        <p>Links eine Kennzahl antippen, sie gilt dann für alle gewählten Aktien. Oder eine fertige Zusammenstellung nehmen.</p>
        <div className="cmp-starts">
          <button type="button" className="cmp-btn" onClick={() => setShowPresets(true)}>
            <Squares2X2Icon aria-hidden="true" /> Vorlagen
          </button>
        </div>
      </div>
    )
  } else {
    body = (
      <>
        <div className="cmp-bar">
          <div className="st-seg" role="group" aria-label="Perioden">
            {GRANULARITIES.map(g => (
              <button
                key={g}
                type="button"
                aria-pressed={state.granularity === g}
                disabled={view.daily}
                title={g === 'quarterly_ttm' ? 'Je Quartal die Summe der letzten vier Quartale' : view.daily ? 'Gilt nur für Kennzahlen' : undefined}
                onClick={() => dispatch({ type: 'SET_GRANULARITY', granularity: g })}
              >
                {GRANULARITY_LABEL[g]}
              </button>
            ))}
          </div>
          <div className="st-seg st-seg--mono" role="group" aria-label="Zeitraum">
            {RANGES.map(r => {
              const locked = r.premium && !isPremium
              return (
                <button
                  key={r.value}
                  type="button"
                  aria-pressed={state.timeRange === r.value}
                  title={locked ? 'Mit Premium' : undefined}
                  onClick={() => (locked ? (window.location.href = '/pricing') : dispatch({ type: 'SET_TIME_RANGE', timeRange: r.value }))}
                >
                  <span className="cmp-seg-lock">{r.label}{locked && <LockClosedIcon aria-hidden="true" />}</span>
                </button>
              )
            })}
          </div>
          <span className="cmp-spacer" />
          <div className="st-seg" role="group" aria-label="Darstellung">
            {MODES.map(m => (
              <button key={m.value} type="button" title={m.title} aria-pressed={state.viewMode === m.value} onClick={() => dispatch({ type: 'SET_VIEW_MODE', viewMode: m.value })}>
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="cmp-legend" aria-label="Reihen">
          {legend.map(l => (
            <span key={l.metric.id} className="cmp-chip" data-hidden={!l.metric.visible}>
              <button
                type="button"
                aria-pressed={l.metric.visible}
                title={l.metric.visible ? 'Ausblenden' : 'Einblenden'}
                onClick={() => dispatch({ type: 'TOGGLE_SERIES', id: l.metric.id })}
              >
                <Swatch slot={l.slot} styleIndex={l.styleIndex} mark={l.mark} />
                <b>{l.metric.stockTicker}</b>
                {severalMetrics ? <span>{l.def.label}</span> : null}
                {l.metric.visible && l.missing ? <em>{l.missing}</em> : null}
              </button>
              <button type="button" className="cmp-x" aria-label={`${l.metric.stockTicker} ${l.def.label} entfernen`} onClick={() => dispatch({ type: 'REMOVE_SERIES', id: l.metric.id })}>
                <XMarkIcon />
              </button>
            </span>
          ))}
        </div>

        <div className="cmp-plot">
          {visibleCount === 0 ? (
            <div className="cmp-empty"><p>Alle Reihen sind ausgeblendet. Oben auf eine Reihe tippen, um sie zu zeigen.</p></div>
          ) : view.axis.length === 0 && !loading ? (
            <div className="cmp-empty"><p>Für diese Auswahl liegen im gewählten Zeitraum keine Werte vor.</p></div>
          ) : (
            <CompareChart view={view} mode={state.viewMode} svgRef={svgRef} />
          )}
          {loading && <div className="cmp-loading">Daten werden geladen</div>}
        </div>

        <p className="cmp-foot">
          {view.daily
            ? 'Schlusskurse je Handelstag.'
            : 'Aus den Geschäftsberichten (SEC, FMP). Perioden nach Kalenderquartal ausgerichtet, abweichende Geschäftsjahre nennt der Hinweis am Zeiger. Bewertung und Renditen beziehen sich auf die letzten zwölf Monate.'}
        </p>
      </>
    )
  }

  return (
    <>
      <div className="stock-ui st-cq">
        <div className="cmp">
          <header className="cmp-head">
            <div style={{ minWidth: 0 }}>
              <h1 className="cmp-title">Vergleich</h1>
              <p className="cmp-sub">{subtitle}</p>
            </div>
            <div className="cmp-actions">
              <button type="button" className="cmp-btn" onClick={() => setShowPresets(true)}>
                <Squares2X2Icon aria-hidden="true" /> Vorlagen
              </button>
              <button type="button" className="cmp-btn" onClick={copyLink} disabled={state.stocks.length === 0}>
                {copied ? <CheckIcon aria-hidden="true" /> : <LinkIcon aria-hidden="true" />}
                {copied ? 'Kopiert' : 'Link kopieren'}
              </button>
              <button type="button" className="cmp-btn" onClick={download} disabled={view.series.length === 0 || exporting}>
                <ArrowDownTrayIcon aria-hidden="true" /> Bild
              </button>
              {!isPremium && authReady && (
                <a href="/pricing" className="cmp-btn cmp-btn--accent">
                  <SparklesIcon aria-hidden="true" /> Premium
                </a>
              )}
            </div>
          </header>

          <div className={`cmp-grid${chosenMetrics.length > 0 ? ' cmp-grid--chart' : ''}`}>
            <CompareControls state={state} dispatch={dispatch} maxStocks={maxStocks} maxMetrics={maxMetrics} isPremium={isPremium} />
            <div className="cmp-main">
              <section className="st-card" aria-label="Chart">{body}</section>
              {chosenMetrics.length > 0 && visibleCount > 0 && <CompareTable view={view} />}
            </div>
          </div>
        </div>
      </div>

      <PresetModal
        isOpen={showPresets}
        onClose={() => setShowPresets(false)}
        dispatch={dispatch}
        hasStocks={state.stocks.length > 0}
        maxMetrics={maxMetrics}
      />
    </>
  )
}
