// src/app/(terminal)/analyse/finder/page.tsx
// Aktien-Finder: US-Aktien nach Kennzahlen filtern, in Worten oder von Hand.
// Jeder aktive Filter steht als Marke über der Liste und lässt sich entfernen;
// was die Suche in Worten nicht als Filter ausdrücken kann, wird benannt.
// Regeln und Einheiten: lib/stockFinder. Daten: /api/stock-finder/search
// (Fundamentaldaten aus der Datei, Kurse live).
'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { MagnifyingGlassIcon, XMarkIcon, ChevronUpIcon, ChevronDownIcon } from '@heroicons/react/24/outline'
import Logo from '@/components/Logo'
import { authHeaders } from '@/lib/clientAuth'
import { big, dateDE, integer, money, num, pct } from '@/components/stock/format'
import {
  DEFAULT_SORT,
  FINDER_METRICS,
  FINDER_SECTORS,
  filtersFromSearchParams,
  finderSearchParams,
  hasAnyFilter,
  metricDef,
  sectorLabel,
  type FinderFilters,
  type FinderSort,
  type FinderStock,
  type MetricKey,
  type RangeKey,
} from '@/lib/stockFinder'
import '@/components/stock/stock.css'

interface AsOf {
  prices: string
  pricesAreMarketTime: boolean
  fundamentals: string
}

interface SearchResult {
  stocks: FinderStock[]
  total: number
  universe: number
  /** Untergrenze der Marktkapitalisierung der Auswahl, in US-Dollar */
  minMarketCap: number | null
  /** Die Filter, wie die Route sie nach ihrer Prüfung angewendet hat */
  filters: FinderFilters
  asOf: AsOf
}

// Vorlagen sind feste Filter, kein Suchtext: Sie brauchen kein Sprachmodell und
// treffen immer genau die genannten Kennzahlen.
const TEMPLATES: Array<{ id: string; label: string; filters: FinderFilters }> = [
  { id: 'dividend', label: 'Dividendenaktien', filters: { dividendYieldMin: 3, marketCapMin: 10_000_000_000 } },
  { id: 'quality', label: 'Qualitätsaktien', filters: { roeMin: 20, netProfitMarginMin: 15 } },
  { id: 'growth', label: 'Wachstumsaktien', filters: { revenueGrowth3YMin: 15, roeMin: 15 } },
  { id: 'valueTech', label: 'Günstige Tech-Werte', filters: { sector: 'Technology', peMax: 25 } },
]

const BASE_COLUMNS: MetricKey[] = ['price', 'marketCap', 'pe', 'dividendYield', 'roe', 'netProfitMargin', 'revenueGrowth1Y', 'revenueGrowth3Y']
const PAGE_SIZE = 100
/** Mehr Zeilen liefert die Route nicht in einer Antwort; wer so viele Treffer hat, grenzt besser ein */
const MAX_ROWS = 500
const GROWTH_KEYS = new Set<MetricKey>(['revenueGrowth1Y', 'revenueGrowth3Y', 'revenueGrowth5Y', 'epsGrowth1Y', 'epsGrowth3Y', 'epsGrowth5Y'])

const canonical = (filters: FinderFilters) => JSON.stringify(Object.entries(filters).sort(([a], [b]) => a.localeCompare(b)))
const sameFilters = (a: FinderFilters, b: FinderFilters) => canonical(a) === canonical(b)

// ── Schreibweisen ───────────────────────────────────────────────────────────

/** Grenzwert eines Filters in der Schreibweise der Marke: "20 %", "10,0 Mrd. $", "25" */
function boundText(key: MetricKey, value: number): string {
  const unit = metricDef(key).unit
  const digits = Number.isInteger(value) ? 0 : Math.abs(value) < 10 ? 2 : 1
  if (unit === 'percent') return pct(value, digits)
  if (unit === 'usdBig') return big(value)
  if (unit === 'usd') return money(value, '$', Number.isInteger(value) ? 0 : 2)
  return num(value, digits)
}

function cellText(key: MetricKey, value: number | null): { text: string; tone?: 'up' | 'down' | 'muted' } {
  if (value == null) return { text: '–', tone: 'muted' }
  if (key === 'price') return { text: money(value) }
  if (key === 'marketCap') return { text: big(value) }
  if (key === 'dividendYield') return value === 0 ? { text: 'keine', tone: 'muted' } : { text: pct(value, 2) }
  if (GROWTH_KEYS.has(key)) {
    const tone = value > 0 ? 'up' : value < 0 ? 'down' : undefined
    // Aus einem Fast-Nulljahr entstehen Raten von mehreren tausend Prozent; die Zahl selbst sagt dann nichts mehr
    if (value > 999) return { text: '> 999 %', tone }
    if (value < -999) return { text: '< −999 %', tone }
    return { text: pct(value, 1, true), tone }
  }
  if (metricDef(key).unit === 'percent') {
    // Fast kein Eigenkapital ergibt Renditen von mehreren tausend Prozent
    if (value > 999) return { text: '> 999 %' }
    if (value < -999) return { text: '< −999 %' }
    return { text: pct(value, 1) }
  }
  return { text: num(value, key === 'pe' ? 1 : 2) }
}

interface Chip { id: string; label: string; remove: (filters: FinderFilters) => FinderFilters }

function filterChips(filters: FinderFilters): Chip[] {
  const chips: Chip[] = []
  const without = (key: keyof FinderFilters) => (current: FinderFilters) => {
    const next = { ...current }
    delete next[key]
    return next
  }
  if (filters.sector) chips.push({ id: 'sector', label: `Sektor: ${sectorLabel(filters.sector)}`, remove: without('sector') })
  if (filters.industries?.length) {
    const shown = filters.industries.slice(0, 2).join(', ')
    const more = filters.industries.length - 2
    chips.push({
      id: 'industries',
      label: `${filters.industries.length > 1 ? 'Branchen' : 'Branche'}: ${shown}${more > 0 ? ` und ${more} weitere` : ''}`,
      remove: without('industries'),
    })
  }
  if (filters.country) chips.push({ id: 'country', label: `Sitzland: ${filters.country}`, remove: without('country') })
  if (filters.exchange) chips.push({ id: 'exchange', label: `Börse: ${filters.exchange}`, remove: without('exchange') })
  if (filters.nameContains) chips.push({ id: 'name', label: `Name enthält „${filters.nameContains}“`, remove: without('nameContains') })
  for (const metric of FINDER_METRICS) {
    for (const [bound, word] of [['Min', 'ab'], ['Max', 'bis']] as const) {
      const key = `${metric.key}${bound}` as RangeKey
      const value = filters[key]
      if (value == null) continue
      chips.push({ id: key, label: `${metric.short} ${word} ${boundText(metric.key, value)}`, remove: without(key) })
    }
  }
  return chips
}

const BERLIN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
const BERLIN_TIME = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })

/** Tag eines Zeitpunkts nach deutscher Zeit: "06.12.2026" */
const dayStamp = (iso: string): string => dateDE(BERLIN_DAY.format(new Date(iso)))

/** "Kurse von heute, 16:42 Uhr" oder "Schlusskurse vom 04.12.2026" */
function priceStamp(asOf: AsOf): string {
  const at = new Date(asOf.prices)
  const day = BERLIN_DAY.format(at)
  // Ohne Handelszeit ist nur der Zeitpunkt des Abrufs bekannt, nicht der Tag der Kurse
  if (!asOf.pricesAreMarketTime) return `Kurse abgerufen am ${dateDE(day)}, ${BERLIN_TIME.format(at)} Uhr`
  if (day === BERLIN_DAY.format(new Date())) return `Kurse von heute, ${BERLIN_TIME.format(at)} Uhr`
  return `Schlusskurse vom ${dateDE(day)}`
}

/**
 * Zahl aus dem Eingabefeld, deutsch oder englisch geschrieben: "3,5", "3.5",
 * "1.000", "1.000,5". Ein einzelner Punkt mit genau drei Ziffern dahinter gilt
 * als Tausenderpunkt, jeder andere als Dezimalpunkt. Alles andere ergibt null.
 */
function parseNumber(text: string): number | null {
  const cleaned = text.trim().replace(/\s+/g, '').replace(/[%$]$/, '').replace(/^−/, '-')
  let normalized: string
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) normalized = cleaned.replace(/\./g, '').replace(',', '.')
  else if (/^-?\d+(,\d+)?$/.test(cleaned)) normalized = cleaned.replace(',', '.')
  else if (/^-?\d+\.\d+$/.test(cleaned)) normalized = cleaned
  else return null
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

// ── Seite ───────────────────────────────────────────────────────────────────

type Phase = 'idle' | 'parsing' | 'loading' | 'ready'

export default function StockFinderPage() {
  const inputRef = useRef<HTMLInputElement>(null)
  const requestId = useRef(0)

  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<FinderFilters>({})
  const [sort, setSort] = useState<FinderSort>(DEFAULT_SORT)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [meta, setMeta] = useState<Pick<SearchResult, 'universe' | 'minMarketCap' | 'asOf'> | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [unsupported, setUnsupported] = useState<string[]>([])
  const [notUnderstood, setNotUnderstood] = useState(false)

  // Filter von Hand
  const [manualKey, setManualKey] = useState<MetricKey>('pe')
  const [manualBound, setManualBound] = useState<'Min' | 'Max'>('Max')
  const [manualValue, setManualValue] = useState('')

  const fetchPage = useCallback(async (nextFilters: FinderFilters, nextSort: FinderSort, offset: number, limit = PAGE_SIZE): Promise<SearchResult> => {
    const response = await fetch('/api/stock-finder/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({ filters: nextFilters, sort: nextSort, offset, limit }),
    })
    const body = await response.json().catch(() => null)
    if (!response.ok || !body) {
      throw new Error(response.status === 401 ? 'Bitte melde dich erneut an.' : body?.error || 'Die Suche ist gerade nicht möglich. Bitte versuche es erneut.')
    }
    return body as SearchResult
  }, [])

  // Umfang und Datenstand schon vor der ersten Suche
  useEffect(() => {
    inputRef.current?.focus()
    let cancelled = false
    fetchPage({}, DEFAULT_SORT, 0, 1)
      .then(data => { if (!cancelled) setMeta({ universe: data.universe, minMarketCap: data.minMarketCap, asOf: data.asOf }) })
      .catch((err: Error) => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [fetchPage])

  const runSearch = useCallback(async (nextFilters: FinderFilters, nextSort: FinderSort) => {
    const id = ++requestId.current
    setFilters(nextFilters)
    setSort(nextSort)
    setError(null)
    if (!hasAnyFilter(nextFilters)) {
      setResult(null)
      setPhase('idle')
      if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname)
      return
    }
    setPhase('loading')
    try {
      const data = await fetchPage(nextFilters, nextSort, 0)
      if (id !== requestId.current) return
      // Die Marken zeigen, was wirklich angewendet wurde, nicht was angefragt war
      setFilters(data.filters)
      setResult(data)
      // Die Suche steht im Link: Neu laden und Weitergeben behalten die Filter
      const search = finderSearchParams(data.filters, nextSort)
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${search ? `?${search}` : ''}`)
      setMeta({ universe: data.universe, minMarketCap: data.minMarketCap, asOf: data.asOf })
      setPhase('ready')
    } catch (err) {
      if (id !== requestId.current) return
      setResult(null)
      setError(err instanceof Error ? err.message : 'Die Suche ist gerade nicht möglich.')
      setPhase('idle')
    }
  }, [fetchPage])

  // Filter aus dem Link, zum Beispiel aus einer Antwort der Finclue AI
  useEffect(() => {
    const fromLink = filtersFromSearchParams(new URLSearchParams(window.location.search))
    if (hasAnyFilter(fromLink.filters)) runSearch(fromLink.filters, fromLink.sort)
  }, [runSearch])

  const submitQuery = useCallback(async () => {
    const text = query.trim()
    if (!text) return
    const id = ++requestId.current
    setError(null)
    setUnsupported([])
    setNotUnderstood(false)
    setPhase('parsing')
    try {
      const response = await fetch('/api/stock-finder/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ query: text }),
      })
      const body = await response.json().catch(() => null)
      if (id !== requestId.current) return
      if (!response.ok || !body) throw new Error(body?.error || 'Die Suche konnte gerade nicht ausgewertet werden.')
      const parsed = (body.filters ?? {}) as FinderFilters
      setUnsupported(Array.isArray(body.unsupported) ? body.unsupported : [])
      if (!hasAnyFilter(parsed)) {
        // Nichts als Filter erkannt: lieber sagen, als die größten Aktien zu zeigen
        setFilters({})
        setResult(null)
        setNotUnderstood(true)
        setPhase('idle')
        return
      }
      await runSearch(parsed, DEFAULT_SORT)
    } catch (err) {
      if (id !== requestId.current) return
      setError(err instanceof Error ? err.message : 'Die Suche konnte gerade nicht ausgewertet werden.')
      setPhase('idle')
    }
  }, [query, runSearch])

  const applyTemplate = (template: (typeof TEMPLATES)[number]) => {
    setQuery('')
    setUnsupported([])
    setNotUnderstood(false)
    runSearch(template.filters, DEFAULT_SORT)
  }

  const changeFilters = (next: FinderFilters) => {
    setNotUnderstood(false)
    if (!hasAnyFilter(next)) setUnsupported([])
    runSearch(next, sort)
  }

  const addManualFilter = (event: React.FormEvent) => {
    event.preventDefault()
    const entered = parseNumber(manualValue)
    if (entered == null) return
    // Die Marktkapitalisierung gibt man in Milliarden ein
    const value = manualKey === 'marketCap' ? entered * 1e9 : entered
    setManualValue('')
    changeFilters({ ...filters, [`${manualKey}${manualBound}`]: value })
  }

  const toggleSort = (key: FinderSort['key']) => {
    const next: FinderSort = sort.key === key
      ? { key, dir: sort.dir === 'desc' ? 'asc' : 'desc' }
      : { key, dir: key === 'symbol' ? 'asc' : 'desc' }
    runSearch(filters, next)
  }

  // Lädt die Liste von vorn bis zur neuen Länge: So stammen alle Zeilen aus einer Antwort und
  // damit aus einem Kursstand. Angehängte Seiten könnten sonst Aktien doppelt zeigen oder auslassen.
  const loadMore = async () => {
    if (!result || loadingMore || phase !== 'ready') return
    const id = requestId.current
    setLoadingMore(true)
    try {
      const data = await fetchPage(filters, sort, 0, Math.min(result.stocks.length + PAGE_SIZE, MAX_ROWS))
      if (id !== requestId.current) return
      setResult(data)
      setMeta({ universe: data.universe, minMarketCap: data.minMarketCap, asOf: data.asOf })
    } catch (err) {
      if (id === requestId.current) setError(err instanceof Error ? err.message : 'Weitere Treffer ließen sich nicht laden.')
    } finally {
      setLoadingMore(false)
    }
  }

  const chips = useMemo(() => filterChips(filters), [filters])
  const activeTemplate = TEMPLATES.find(template => sameFilters(template.filters, filters))?.id ?? null

  // Kennzahlen, nach denen gefiltert oder sortiert wird, bekommen eine eigene Spalte
  const columns = useMemo(() => {
    const extra = FINDER_METRICS
      .map(metric => metric.key)
      .filter(key => !BASE_COLUMNS.includes(key))
      .filter(key => filters[`${key}Min`] != null || filters[`${key}Max`] != null || sort.key === key)
    return [...BASE_COLUMNS, ...extra]
  }, [filters, sort.key])

  const busy = phase === 'parsing' || phase === 'loading'
  const manualUnit = manualKey === 'marketCap' ? 'Mrd. $' : metricDef(manualKey).unit === 'percent' ? '%' : metricDef(manualKey).unit === 'usd' ? '$' : ''
  const selectClass = 'h-8 rounded-lg border border-theme bg-theme-card px-2 text-xs text-theme-secondary focus:outline-none focus:border-[var(--color-text-muted)]'

  const sortHead = (column: FinderSort['key'], label: string, title?: string) => (
    <th key={column} aria-sort={sort.key === column ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined} title={title}>
      <button
        type="button"
        onClick={() => toggleSort(column)}
        className={`inline-flex items-center gap-1 transition-colors hover:text-theme-primary ${sort.key === column ? 'text-theme-primary' : ''}`}
      >
        {label}
        {sort.key === column && (sort.dir === 'asc' ? <ChevronUpIcon className="h-3 w-3" /> : <ChevronDownIcon className="h-3 w-3" />)}
      </button>
    </th>
  )

  return (
    <div className="stock-ui min-h-screen bg-theme-primary">
      <div className="px-4 pb-3 pt-6 sm:px-6 lg:px-8">
        <h1 className="text-xl font-semibold text-theme-primary">Aktien-Finder</h1>
        <p className="mt-0.5 text-sm text-theme-muted">
          {meta
            ? `${integer(meta.universe)} in den USA gelistete Aktien nach Kennzahlen durchsuchen. ${priceStamp(meta.asOf)}, Fundamentaldaten vom ${dayStamp(meta.asOf.fundamentals)}.`
            : 'In den USA gelistete Aktien nach Kennzahlen durchsuchen.'}
        </p>
      </div>

      <main className="flex flex-col gap-3 px-4 pb-10 sm:px-6 lg:px-8">
        <section className="st-card flex flex-col gap-3 p-3">
          <form
            className="flex gap-2"
            onSubmit={event => { event.preventDefault(); submitQuery() }}
          >
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Suche in Worten</span>
              <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-theme-muted" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                maxLength={200}
                onChange={event => setQuery(event.target.value)}
                placeholder="Zum Beispiel: Tech-Aktien mit KGV unter 25 und Nettomarge über 20 %"
                className="h-10 w-full rounded-lg border border-theme bg-transparent pl-9 pr-3 text-sm text-theme-primary placeholder:text-theme-muted focus:border-[var(--color-text-muted)] focus:outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={busy || !query.trim()}
              className="h-10 flex-none rounded-lg bg-[var(--color-text-primary)] px-4 text-sm font-medium text-[var(--color-bg-primary)] transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {phase === 'parsing' ? 'Lese Suche' : 'Suchen'}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-theme-muted">Vorlagen</span>
            {TEMPLATES.map(template => (
              <button
                key={template.id}
                type="button"
                className="st-chip"
                aria-pressed={activeTemplate === template.id}
                onClick={() => applyTemplate(template)}
              >
                {template.label}
              </button>
            ))}
          </div>

          <form className="flex flex-wrap items-center gap-2 border-t border-theme-light pt-3" onSubmit={addManualFilter}>
            <span className="text-xs text-theme-muted">Filter von Hand</span>
            <select
              aria-label="Sektor"
              className={selectClass}
              value={filters.sector ?? ''}
              onChange={event => {
                const next = { ...filters }
                if (event.target.value) next.sector = event.target.value
                else delete next.sector
                changeFilters(next)
              }}
            >
              <option value="">Alle Sektoren</option>
              {Object.entries(FINDER_SECTORS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select aria-label="Kennzahl" className={selectClass} value={manualKey} onChange={event => setManualKey(event.target.value as MetricKey)}>
              {FINDER_METRICS.map(metric => <option key={metric.key} value={metric.key}>{metric.label}</option>)}
            </select>
            <select aria-label="Grenze" className={selectClass} value={manualBound} onChange={event => setManualBound(event.target.value as 'Min' | 'Max')}>
              <option value="Min">mindestens</option>
              <option value="Max">höchstens</option>
            </select>
            <span className="st-input !w-28">
              <input
                className="st-num"
                inputMode="decimal"
                aria-label="Wert"
                placeholder="Wert"
                value={manualValue}
                onChange={event => setManualValue(event.target.value)}
              />
              {manualUnit ? <span>{manualUnit}</span> : null}
            </span>
            <button type="submit" className="st-chip" disabled={parseNumber(manualValue) == null}>Hinzufügen</button>
          </form>
        </section>

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" aria-label="Aktive Filter">
            {chips.map(chip => (
              <button
                key={chip.id}
                type="button"
                className="st-chip st-num"
                title="Filter entfernen"
                onClick={() => changeFilters(chip.remove(filters))}
              >
                {chip.label}
                <XMarkIcon className="h-3 w-3 text-theme-muted" />
              </button>
            ))}
            <button type="button" className="text-xs text-theme-muted underline-offset-2 hover:text-theme-primary hover:underline" onClick={() => changeFilters({})}>
              Alle entfernen
            </button>
          </div>
        )}

        {unsupported.length > 0 && (
          <p className="text-xs text-theme-secondary">
            Nicht berücksichtigt: {unsupported.join(', ')}. Der Finder filtert nach Kennzahlen, Sektor, Branche, Sitzland und Größe.
          </p>
        )}

        {notUnderstood && (
          <section className="st-card px-4 py-6 text-sm text-theme-secondary">
            Aus dieser Suche ließ sich kein Filter ableiten. Nenne eine Kennzahl mit Grenze, etwa „Dividende über 3 %“ oder „Umsatzwachstum über 15 %“, oder setze die Filter von Hand.
          </section>
        )}

        {error && (
          <section className="st-card px-4 py-3 text-sm text-theme-primary" role="alert">
            {error}
          </section>
        )}

        {phase === 'loading' && !result && (
          <section className="st-card px-4 py-10 text-center text-sm text-theme-muted">Suche läuft</section>
        )}

        {result && (
          <section className={`st-card overflow-hidden transition-opacity ${phase === 'loading' ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-theme px-3 py-2.5">
              <p className="text-sm text-theme-primary">
                <span className="st-num font-semibold">{integer(result.total)}</span> Treffer{' '}
                <span className="text-theme-muted">von {integer(result.universe)} Aktien</span>
              </p>
              <p className="text-xs text-theme-muted">
                {priceStamp(result.asOf)}. Fundamentaldaten vom {dayStamp(result.asOf.fundamentals)}.
              </p>
            </div>

            {result.stocks.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-theme-secondary">
                Keine Aktie erfüllt alle Bedingungen. Lockere eine Grenze oder entferne einen Filter.
              </p>
            ) : (
              <div className="st-tablewrap">
                <table className="st-nums st-num text-theme-primary">
                  <caption className="sr-only">Trefferliste des Aktien-Finders</caption>
                  <thead>
                    <tr>
                      {sortHead('symbol', 'Unternehmen')}
                      {columns.map(key => sortHead(key, metricDef(key).short, metricDef(key).label))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.stocks.map(stock => (
                      <tr key={stock.symbol} className="hover:[&>td]:!bg-[var(--color-bg-hover)]">
                        <td>
                          <Link href={`/analyse/stocks/${stock.symbol.toLowerCase()}`} className="flex items-center gap-2.5">
                            <Logo ticker={stock.symbol} alt="" variant="icon" className="h-6 w-6 flex-none rounded-md" />
                            <span className="min-w-0">
                              <span className="block font-medium text-theme-primary">{stock.symbol}</span>
                              <span className="block max-w-[220px] truncate text-[11.5px] text-theme-muted" title={`${stock.name}, ${stock.industry}`}>
                                {stock.name}
                              </span>
                            </span>
                          </Link>
                        </td>
                        {columns.map(key => {
                          const cell = cellText(key, stock[key])
                          return (
                            <td key={key} className={cell.tone === 'up' ? 'st-up' : cell.tone === 'down' ? 'st-down' : cell.tone === 'muted' ? 'text-theme-muted' : undefined}>
                              {cell.text}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {result.stocks.length < result.total && (
              <div className="border-t border-theme px-3 py-2.5 text-center">
                {result.stocks.length < MAX_ROWS ? (
                  <button type="button" className="st-chip" onClick={loadMore} disabled={loadingMore || phase !== 'ready'}>
                    {loadingMore ? 'Lade weitere' : `Weitere ${integer(Math.min(PAGE_SIZE, result.total - result.stocks.length, MAX_ROWS - result.stocks.length))} zeigen`}
                  </button>
                ) : (
                  <p className="text-xs text-theme-muted">
                    Die Liste zeigt die ersten {integer(MAX_ROWS)} Treffer. Mit einem weiteren Filter wird sie kürzer.
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {phase === 'idle' && !result && !notUnderstood && !error && (
          <section className="st-card px-4 py-8 text-sm text-theme-secondary">
            Beschreibe oben, was du suchst, wähle eine Vorlage oder setze einen Filter von Hand. Jede Bedingung erscheint danach als Marke und lässt sich einzeln wieder entfernen.
          </section>
        )}

        <p className="max-w-4xl text-[11.5px] leading-relaxed text-theme-muted">
          Aktien an NASDAQ, NYSE und NYSE American{meta?.minMarketCap ? ` ab ${big(meta.minMarketCap)} Marktkapitalisierung` : ''}, ohne Fonds, Vorzugsserien und Börsenmäntel. KGV, KBV, KUV und
          Dividendenrendite: letzte zwölf Monate zum aktuellen Kurs. Eigenkapital- und Kapitalrendite: letzte zwölf Monate. Margen: letztes
          Geschäftsjahr. Wachstum: über Geschäftsjahre, bei 3 und 5 Jahren als Durchschnitt pro Jahr. Bei Banken und Versicherern entfallen
          Bruttomarge, Kapitalrendite, KUV und Verschuldung, bei Banken und Brokern auch Margen und Umsatzwachstum, weil ihr Umsatz
          Zinserträge enthält. Bei negativem Eigenkapital entfallen Eigenkapitalrendite, KBV und Verschuldung. Eine Aktie
          ohne Wert in einer gefilterten Kennzahl erscheint nicht. Quelle: Financial Modeling Prep. Keine Anlageberatung.
        </p>
      </main>
    </div>
  )
}
