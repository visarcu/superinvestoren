// src/components/stock/MetricFields.tsx
// Kennzahlen im Überblick: vier gleich gebaute Felder statt einer langen Reihe
// einzelner Charts. Jedes Feld lässt sich auf eine andere Kennzahl stellen,
// Vorlagen füllen alle vier auf einmal. Eine Chart-Sprache für alle: ein
// Farbton in drei Helligkeiten, Schätzungen als Umriss, Achse links mit feinem
// Raster. Grün und Rot stehen nur an Veränderungen.
//
// Ohne Premium wie bisher: die letzten fünf Geschäftsjahre, Quartale gesperrt.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronDownIcon } from '@heroicons/react/24/outline'
import { LockClosedIcon } from '@heroicons/react/24/solid'
import { currencySymbol } from '@/lib/displayFormat'
import SeriesChart, {
  DeltaTag, TONE, deltaOf, formatUnit,
  type ChartConfig, type Delta, type Line, type Unit,
} from './SeriesChart'
import { big, currencyName, dateDE, MONTHS_LONG, num, pct } from './format'
import {
  buildFrame, buildSegments, ratioPercent, sliceFrame,
  type MetricFrame, type Period, type SegmentSnapshot,
} from './metricData'
import './stock.css'

interface MetricDef {
  name: string
  group: string
  kind: 'bars' | 'lines' | 'grouped' | 'rank'
  unit: Unit
  /** Mehr ist besser: nur dann trägt die Veränderung Grün oder Rot */
  good: boolean
  /** Welche Reihe den großen Wert stellt */
  lead?: number
  lines?: (frame: MetricFrame) => Line[]
  estimate?: 'revenue' | 'eps'
  segment?: 'product' | 'geographic'
}
type MetricId =
  | 'revenue' | 'ebitda' | 'operatingIncome' | 'netIncome' | 'eps' | 'fcf'
  | 'margins' | 'roe' | 'roic'
  | 'cashDebt' | 'shares' | 'dps' | 'capex' | 'rd'
  | 'valuation' | 'segProduct' | 'segGeo'

const single = (name: string, pick: (f: MetricFrame) => Array<number | null>) => (f: MetricFrame): Line[] => [{ name, tone: 'a', values: pick(f) }]

const METRICS: Record<MetricId, MetricDef> = {
  revenue: { name: 'Umsatz', group: 'Wachstum', kind: 'bars', unit: 'money', good: true, estimate: 'revenue', lines: single('Umsatz', f => f.revenue) },
  ebitda: { name: 'EBITDA', group: 'Wachstum', kind: 'bars', unit: 'money', good: true, lines: single('EBITDA', f => f.ebitda) },
  operatingIncome: { name: 'EBIT', group: 'Wachstum', kind: 'bars', unit: 'money', good: true, lines: single('EBIT', f => f.operatingIncome) },
  netIncome: { name: 'Nettogewinn', group: 'Wachstum', kind: 'bars', unit: 'money', good: true, lines: single('Nettogewinn', f => f.netIncome) },
  eps: { name: 'Gewinn je Aktie', group: 'Wachstum', kind: 'bars', unit: 'share', good: true, estimate: 'eps', lines: single('Gewinn je Aktie', f => f.eps) },
  fcf: { name: 'Free Cash Flow', group: 'Wachstum', kind: 'bars', unit: 'money', good: true, lines: single('Free Cash Flow', f => f.fcf) },
  margins: {
    name: 'Margen', group: 'Rentabilität', kind: 'lines', unit: 'pct', good: true, lead: 2,
    lines: f => [
      { name: 'Brutto', long: 'Bruttomarge', tone: 'c', values: ratioPercent(f.grossProfit, f.revenue) },
      { name: 'Operativ', long: 'Operative Marge', tone: 'b', values: ratioPercent(f.operatingIncome, f.revenue) },
      { name: 'Netto', long: 'Nettomarge', tone: 'a', values: ratioPercent(f.netIncome, f.revenue) },
    ],
  },
  roe: { name: 'Eigenkapitalrendite', group: 'Rentabilität', kind: 'bars', unit: 'pct', good: true, lines: single('Eigenkapitalrendite', f => f.roe) },
  roic: { name: 'Kapitalrendite (ROIC)', group: 'Rentabilität', kind: 'bars', unit: 'pct', good: true, lines: single('Kapitalrendite (ROIC)', f => f.roic) },
  cashDebt: {
    name: 'Cash und Schulden', group: 'Kapital', kind: 'grouped', unit: 'money', good: false, lead: 0,
    lines: f => [{ name: 'Cash', tone: 'a', values: f.cash }, { name: 'Schulden', tone: 'b', values: f.debt }],
  },
  shares: { name: 'Aktien im Umlauf', group: 'Kapital', kind: 'bars', unit: 'shares', good: false, lines: single('Aktien im Umlauf', f => f.shares) },
  dps: { name: 'Dividende je Aktie', group: 'Kapital', kind: 'bars', unit: 'share', good: true, lines: single('Dividende je Aktie', f => f.dps) },
  capex: { name: 'Investitionen (CapEx)', group: 'Kapital', kind: 'bars', unit: 'money', good: false, lines: single('Investitionen', f => f.capex) },
  rd: { name: 'Forschung und Entwicklung', group: 'Kapital', kind: 'bars', unit: 'money', good: false, lines: single('Forschung und Entwicklung', f => f.rd) },
  valuation: {
    name: 'Bewertung (KGV, KBV, KUV)', group: 'Bewertung', kind: 'lines', unit: 'x', good: false, lead: 0,
    lines: f => [{ name: 'KGV', tone: 'a', values: f.pe }, { name: 'KBV', tone: 'b', values: f.pb }, { name: 'KUV', tone: 'c', values: f.ps }],
  },
  segProduct: { name: 'Umsatz nach Produkten', group: 'Segmente', kind: 'rank', unit: 'money', good: true, segment: 'product' },
  segGeo: { name: 'Umsatz nach Regionen', group: 'Segmente', kind: 'rank', unit: 'money', good: true, segment: 'geographic' },
}
const METRIC_IDS = Object.keys(METRICS) as MetricId[]

const PRESETS: Array<{ id: string; label: string; slots: MetricId[] }> = [
  { id: 'basis', label: 'Basis', slots: ['revenue', 'eps', 'fcf', 'margins'] },
  { id: 'ertrag', label: 'Ertrag', slots: ['ebitda', 'operatingIncome', 'netIncome', 'roe'] },
  { id: 'kapital', label: 'Kapital', slots: ['cashDebt', 'shares', 'dps', 'roic'] },
  { id: 'segmente', label: 'Segmente und Einsatz', slots: ['segProduct', 'segGeo', 'rd', 'capex'] },
]
// Banken, Versicherer und Kreditgeber: Der Free Cashflow schwankt dort mit dem
// Kredit- und Einlagengeschäft (JPMorgan: -148 Mrd. $) und die Bruttomarge sagt
// nichts. In der Vorlage "Basis" stehen deshalb Eigenkapitalrendite und Dividende.
const BASIS_LENDER: MetricId[] = ['revenue', 'eps', 'roe', 'dps']
const PRESETS_LENDER = PRESETS.map(preset => (preset.id === 'basis' ? { ...preset, slots: BASIS_LENDER } : preset))


interface Estimate { year: number; revenue: number | null; eps: number | null; revenueAnalysts: number | null; epsAnalysts: number | null }

// ── Ein Feld ────────────────────────────────────────────────────────────────
interface CardProps {
  id: MetricId
  slot: number
  onChange: (slot: number, id: MetricId) => void
  frame: MetricFrame | null
  full: MetricFrame | null
  period: Period
  span: number
  symbol: string
  estimates: Estimate[]
  segments: Partial<Record<'product' | 'geographic', SegmentSnapshot | null>>
  loading: boolean
}

function MetricSelect({ id, slot, onChange }: Pick<CardProps, 'id' | 'slot' | 'onChange'>) {
  const groups = useMemo(() => {
    const map = new Map<string, MetricId[]>()
    for (const key of METRIC_IDS) map.set(METRICS[key].group, [...(map.get(METRICS[key].group) ?? []), key])
    return Array.from(map.entries())
  }, [])
  // Die Auswahl ist so breit wie ihr Text, damit der Pfeil direkt dahinter steht
  const width = useMemo(() => {
    if (typeof document === 'undefined') return undefined
    const context = document.createElement('canvas').getContext('2d')
    if (!context) return undefined
    context.font = '600 13px Inter, system-ui, sans-serif'
    return Math.ceil(context.measureText(METRICS[id].name).width) + 28
  }, [id])
  return (
    <label className="st-msel">
      <select
        id={`stock-metric-${slot}`}
        aria-label={`Kennzahl in Feld ${slot + 1}`}
        value={id}
        style={width ? { width } : undefined}
        onChange={event => onChange(slot, event.target.value as MetricId)}
      >
        {groups.map(([group, ids]) => (
          <optgroup key={group} label={group}>
            {ids.map(key => <option key={key} value={key}>{METRICS[key].name}</option>)}
          </optgroup>
        ))}
      </select>
      <ChevronDownIcon />
    </label>
  )
}

function MetricCard({ id, slot, onChange, frame, full, period, span, symbol, estimates, segments, loading }: CardProps) {
  const def = METRICS[id]
  const head = <MetricSelect id={id} slot={slot} onChange={onChange} />

  if (def.kind === 'rank') {
    const snapshot = def.segment ? segments[def.segment] : null
    if (snapshot === undefined) {
      return <section className="st-card st-mcard">{head}<div className="st-mcap mt-2">Segmente laden</div><div style={{ height: 168 }} /></section>
    }
    if (!snapshot) {
      return <section className="st-card st-mcard">{head}<div className="st-mcap mt-2">Für diese Aktie liegen keine Segmentzahlen vor.</div><div style={{ height: 168 }} /></section>
    }
    const total = snapshot.items.reduce((sum, item) => sum + item.value, 0)
    const previous = snapshot.items.reduce((sum, item) => sum + (item.previous || 0), 0)
    const max = Math.max(...snapshot.items.map(item => item.value))
    const delta: Delta | null = previous ? { value: (total / previous - 1) * 100, text: pct((total / previous - 1) * 100, 1, true) } : null
    return (
      <section className="st-card st-mcard">
        {head}
        <div className="st-mval"><b className="st-num">{big(total, symbol)}</b><DeltaTag delta={delta} good /></div>
        <div className="st-mcap"><span>Geschäftsjahr {snapshot.year}, Veränderung ggü. Vorjahr</span></div>
        <div className="st-rank">
          {snapshot.items.slice(0, 6).map(item => {
            const change = item.previous ? (item.value / item.previous - 1) * 100 : null
            return (
              <div key={item.name}>
                <span className="st-nm">{item.name}</span>
                <span className="st-vl st-num">{big(item.value, null)}</span>
                <span className={`st-dl st-num ${change == null ? '' : change >= 0 ? 'st-up' : 'st-down'}`}>{change == null ? '–' : pct(change, 1, true)}</span>
                <i style={{ width: `${((item.value / max) * 100).toFixed(1)}%` }} />
              </div>
            )
          })}
        </div>
      </section>
    )
  }

  if (!frame || !full || !def.lines) {
    return (
      <section className="st-card st-mcard">
        {head}
        <div className="st-mcap mt-2">{loading ? 'Zahlen laden' : 'Für diese Aktie liegen keine Zahlen vor.'}</div>
        <div style={{ height: 192 }} />
      </section>
    )
  }

  const series = def.lines(frame)
  const fullSeries = def.lines(full)
  const lead = def.lead ?? 0
  const lag = period === 'annual' ? 1 : 4
  const offset = full.labels.length - frame.labels.length
  const lastIndex = full.labels.length - 1
  const current = fullSeries[lead].values[lastIndex]
  const delta = deltaOf(fullSeries[lead].values, lastIndex, lag, def.unit)
  const lastActualYear = Number(full.labels[lastIndex]) || 0
  const future = def.estimate && period === 'annual'
    ? estimates
        .filter(e => e.year > lastActualYear && (def.estimate === 'revenue' ? e.revenue : e.eps) != null)
        .slice(0, 2)
        .map(e => ({
          year: e.year,
          label: `${String(e.year).slice(2)}e`,
          value: (def.estimate === 'revenue' ? e.revenue : e.eps) as number,
          analysts: def.estimate === 'revenue' ? e.revenueAnalysts : e.epsAnalysts,
        }))
    : []

  const multi = series.length > 1
  let caption: React.ReactNode
  if (multi) {
    caption = series.map(s => (
      <span key={s.name} className="st-key"><i className={def.kind === 'grouped' ? 'st-box' : ''} style={{ background: TONE[s.tone] }} />{s.name}</span>
    ))
  } else {
    const values = series[0].values
    const first = values.findIndex(v => v != null)
    let growth = ''
    if (period === 'annual' && def.unit !== 'pct' && first >= 0 && first < values.length - 1 && (values[first] as number) > 0 && current != null && current > 0) {
      const years = values.length - 1 - first
      growth = ` · Ø ${pct((Math.pow(current / (values[first] as number), 1 / years) - 1) * 100, 1, true)} pro Jahr seit ${frame.labels[first]}`
    }
    caption = <span>{(lag === 1 ? 'ggü. Vorjahr' : 'ggü. Vorjahresquartal') + growth}</span>
  }

  const periodName = (index: number): string => {
    if (index >= frame.labels.length) return `Schätzung Geschäftsjahr ${future[index - frame.labels.length].year}`
    if (period === 'annual') return `Geschäftsjahr ${frame.labels[index]}`
    return `${frame.labels[index].replace(' ', ' 20')}, bis ${dateDE(frame.dates[index])}`
  }
  const config: ChartConfig = {
    labels: period === 'annual' ? frame.labels.map(l => l.slice(2)) : frame.labels,
    series,
    kind: def.kind,
    unit: def.unit,
    symbol,
    estimates: future.map(e => ({ label: e.label, value: e.value })),
    minEvery: period === 'annual' ? (span > 5 ? 2 : 1) : 4,
    aria: `${def.name}, ${frame.labels[0]} bis ${frame.labels[frame.labels.length - 1]}`,
    ariaFor: index => (index >= frame.labels.length
      ? `${periodName(index)}: ${formatUnit(future[index - frame.labels.length].value, def.unit, symbol)}`
      : `${periodName(index)}: ${series.map(s => `${s.name} ${formatUnit(s.values[index], def.unit, symbol)}`).join(', ')}`),
    tipFor: index => {
      if (index >= frame.labels.length) {
        const e = future[index - frame.labels.length]
        return { title: periodName(index), value: formatUnit(e.value, def.unit, symbol), note: e.analysts ? `Mittel aus ${e.analysts} Analysten` : 'Mittel der Analysten' }
      }
      if (!multi) {
        return { title: periodName(index), value: formatUnit(series[0].values[index], def.unit, symbol), delta: deltaOf(fullSeries[0].values, offset + index, lag, def.unit), good: def.good }
      }
      return { title: periodName(index), rows: series.map(s => ({ name: s.name, tone: s.tone, value: formatUnit(s.values[index], def.unit, symbol) })) }
    },
  }

  return (
    <section className="st-card st-mcard">
      {head}
      <div className="st-mval">
        <b className="st-num">{multi ? <span className="st-pre">{series[lead].name}</span> : null}{formatUnit(current, def.unit, symbol)}</b>
        <DeltaTag delta={delta} good={def.good} />
      </div>
      <div className="st-mcap">{caption}</div>
      <SeriesChart config={config} />
    </section>
  )
}

// ── Tabelle ─────────────────────────────────────────────────────────────────
function MetricTable({ slots, frame, period, symbol, segments }: {
  slots: MetricId[]
  frame: MetricFrame
  period: Period
  symbol: string
  segments: CardProps['segments']
}) {
  const unitName: Record<Unit, string> = { money: `Mrd. ${symbol}`, share: symbol, pct: '%', shares: 'Mrd. Stück', x: '', count: '' }
  const cell = (value: number | null, unit: Unit) => (value == null ? '–' : unit === 'money' || unit === 'shares' ? num(value / 1e9, unit === 'shares' ? 2 : 1) : unit === 'share' ? num(value, 2) : num(value, 1))
  const rows: React.ReactNode[] = []
  for (const id of slots) {
    const def = METRICS[id]
    if (def.kind === 'rank') {
      const snapshot = def.segment ? segments[def.segment] : null
      if (!snapshot || period !== 'annual') continue
      for (const item of snapshot.items) {
        rows.push(
          <tr key={`${id}-${item.name}`}>
            <td>{item.name} (Mrd. {symbol})</td>
            {frame.labels.map(label => {
              const v = label === snapshot.year ? item.value : Number(label) === Number(snapshot.year) - 1 ? item.previous : null
              return <td key={label}>{v == null ? '–' : num(v / 1e9, 1)}</td>
            })}
          </tr>,
        )
      }
      continue
    }
    for (const s of def.lines ? def.lines(frame) : []) {
      rows.push(
        <tr key={`${id}-${s.name}`}>
          <td>{s.long || s.name}{unitName[def.unit] ? ` (${unitName[def.unit]})` : ''}</td>
          {s.values.map((v, i) => <td key={i}>{cell(v, def.unit)}</td>)}
        </tr>,
      )
    }
  }
  return (
    <section className="st-card st-tablewrap">
      <table className="st-nums st-num">
        <thead><tr><th>Kennzahl</th>{frame.labels.map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows}</tbody>
      </table>
    </section>
  )
}

// ── Abschnitt ───────────────────────────────────────────────────────────────
interface Props {
  ticker: string
  isPremium: boolean
  /** Jahreszahlen an die Seite zurückgeben (für die Kennzahlen-Leiste) */
  onAnnualFrame?: (frame: MetricFrame | null) => void
  /** Bank, Versicherer oder Kreditgeber: andere Vorauswahl der vier Felder */
  lender?: boolean
}

export default function MetricFields({ ticker, isPremium, onAnnualFrame, lender = false }: Props) {
  const [period, setPeriod] = useState<Period>('annual')
  const [span, setSpan] = useState(isPremium ? 10 : 5)
  const [view, setView] = useState<'charts' | 'table'>('charts')
  const [slots, setSlots] = useState<MetricId[]>(PRESETS[0].slots)
  const [annual, setAnnual] = useState<MetricFrame | null>(null)
  const [quarterly, setQuarterly] = useState<MetricFrame | null>(null)
  const [currency, setCurrency] = useState('USD')
  const [estimates, setEstimates] = useState<Estimate[]>([])
  const [segments, setSegments] = useState<CardProps['segments']>({})
  const [loading, setLoading] = useState(true)
  const onAnnualRef = useRef(onAnnualFrame)
  onAnnualRef.current = onAnnualFrame
  const tickerRef = useRef(ticker)
  tickerRef.current = ticker

  // Die Branche steht erst nach dem Laden des Profils fest. Die Vorauswahl
  // wechselt nur, solange niemand ein Feld umgestellt hat.
  const presets = lender ? PRESETS_LENDER : PRESETS
  useEffect(() => {
    const from = lender ? PRESETS[0].slots : BASIS_LENDER
    const to = lender ? BASIS_LENDER : PRESETS[0].slots
    setSlots(current => (current.join() === from.join() ? to : current))
  }, [lender])

  // Ohne Premium: fünf Jahre, keine Quartale
  useEffect(() => {
    if (isPremium) setSpan(current => (current === 5 ? 10 : current))
    else { setSpan(5); setPeriod('annual') }
  }, [isPremium])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setAnnual(null)
    setQuarterly(null)
    setSegments({})
    segmentsRequested.current = {}
    const years = isPremium ? 10 : 5
    fetch(`/api/financial-data/${ticker}?years=${years}&period=annual`)
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (cancelled) return
        const frame = json ? buildFrame(json, 'annual', years) : null
        const usable = frame && frame.labels.length > 0 ? frame : null
        setAnnual(usable)
        if (json?._currency?.currency) setCurrency(json._currency.currency)
        onAnnualRef.current?.(usable)
      })
      .catch(() => { if (!cancelled) { setAnnual(null); onAnnualRef.current?.(null) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [ticker, isPremium])

  useEffect(() => {
    if (period !== 'quarterly' || !isPremium || quarterly) return
    let cancelled = false
    fetch(`/api/financial-data/${ticker}?years=5&period=quarterly`)
      .then(res => (res.ok ? res.json() : null))
      .then(json => { if (!cancelled && json) setQuarterly(buildFrame(json, 'quarterly', 20)) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [period, isPremium, quarterly, ticker])

  // Schätzungen der Analysten: kommen in Berichtswährung, die Ist-Zahlen bei
  // ADRs schon in Kurswährung. Ohne Wechselkurs lieber keine Schätzung zeigen.
  useEffect(() => {
    let cancelled = false
    setEstimates([])
    fetch(`/api/v1/analyst-estimates/${ticker}`)
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (cancelled || !Array.isArray(json?.estimates)) return
        const foreign = !!(json.currency && json.quoteCurrency && json.currency !== json.quoteCurrency)
        const fx: number | null = foreign ? json.fxToQuote ?? null : 1
        if (fx == null) return
        setEstimates(
          (json.estimates as any[])
            .filter(e => typeof e?.year === 'number')
            .sort((a, b) => a.year - b.year)
            .map(e => ({
              year: e.year,
              revenue: typeof e?.revenue?.avg === 'number' ? e.revenue.avg * fx : null,
              eps: typeof e?.eps?.avg === 'number' ? e.eps.avg * fx : null,
              revenueAnalysts: e?.revenue?.analystCount ?? null,
              epsAnalysts: e?.eps?.analystCount ?? null,
            })),
        )
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [ticker])

  // Segmente erst laden, wenn ein Feld sie zeigt, je Aktie und Art einmal
  const wantsProduct = slots.includes('segProduct')
  const wantsGeo = slots.includes('segGeo')
  const segmentsRequested = useRef<Record<string, boolean>>({})
  useEffect(() => {
    const load = (kind: 'product' | 'geographic') => {
      const key = `${ticker}:${kind}`
      if (segmentsRequested.current[key]) return
      segmentsRequested.current[key] = true
      const stillCurrent = () => tickerRef.current === ticker
      fetch(`/api/revenue-segmentation/${ticker}${kind === 'geographic' ? '?type=geographic' : ''}`)
        .then(res => (res.ok ? res.json() : null))
        .then(json => { if (stillCurrent()) setSegments(current => ({ ...current, [kind]: buildSegments(json) })) })
        .catch(() => { if (stillCurrent()) setSegments(current => ({ ...current, [kind]: null })) })
    }
    if (wantsProduct) load('product')
    if (wantsGeo) load('geographic')
  }, [wantsProduct, wantsGeo, ticker])

  const full = period === 'annual' ? annual : quarterly
  const frame = useMemo(() => (full ? sliceFrame(full, period === 'annual' ? span : span * 4) : null), [full, period, span])
  const symbol = currencySymbol(currency)
  const spans = period === 'annual' ? [5, 10] : [3, 5]
  const changeSlot = (slot: number, id: MetricId) => setSlots(current => current.map((value, index) => (index === slot ? id : value)))

  const lastDate = annual?.dates[annual.dates.length - 1]
  const fiscalMonth = lastDate ? MONTHS_LONG[Number(lastDate.slice(5, 7)) - 1] : null
  const lockedLink = (label: string) => (
    <Link href="/pricing" title="Mit Premium verfügbar" className="inline-flex h-[26px] items-center gap-1 rounded-md px-2 text-xs font-medium text-theme-muted transition-colors hover:text-theme-primary">
      <LockClosedIcon className="h-3 w-3" />{label}
    </Link>
  )

  return (
    <div className="st-cq flex flex-col gap-3">
      <div className="st-sechead">
        <h2>Kennzahlen</h2>
        <span className="text-xs text-theme-muted">
          {fiscalMonth ? `Geschäftsjahr endet im ${fiscalMonth}, Angaben in ${currencyName(currency)}` : ''}
        </span>
        <div className="st-ctrls">
          <div className="st-seg" role="group" aria-label="Periode">
            <button type="button" aria-pressed={period === 'annual'} onClick={() => { setPeriod('annual'); setSpan(isPremium ? 10 : 5) }}>Jahr</button>
            {isPremium
              ? <button type="button" aria-pressed={period === 'quarterly'} onClick={() => { setPeriod('quarterly'); setSpan(5) }}>Quartal</button>
              : lockedLink('Quartal')}
          </div>
          <div className="st-seg" role="group" aria-label="Zeitraum">
            {spans.map(years => (
              !isPremium && years > 5
                ? <React.Fragment key={years}>{lockedLink(`${years} J.`)}</React.Fragment>
                : <button key={years} type="button" aria-pressed={span === years} onClick={() => setSpan(years)}>{years}{' '}J.</button>
            ))}
          </div>
          <div className="st-seg" role="group" aria-label="Ansicht">
            <button type="button" aria-pressed={view === 'charts'} onClick={() => setView('charts')}>Charts</button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>Tabelle</button>
          </div>
        </div>
      </div>

      <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Vorlagen">
        {presets.map(preset => (
          <button key={preset.id} type="button" className="st-chip" aria-pressed={preset.slots.join() === slots.join()} onClick={() => setSlots(preset.slots)}>
            {preset.label}
          </button>
        ))}
      </div>

      {view === 'charts' || !frame ? (
        <div className="st-mgrid">
          {slots.map((id, slot) => (
            <MetricCard
              key={slot}
              id={id}
              slot={slot}
              onChange={changeSlot}
              frame={frame}
              full={full}
              period={period}
              span={span}
              symbol={symbol}
              estimates={estimates}
              segments={segments}
              loading={loading || (period === 'quarterly' && !quarterly)}
            />
          ))}
        </div>
      ) : (
        <MetricTable slots={slots} frame={frame} period={period} symbol={symbol} segments={segments} />
      )}

      {!isPremium && (
        <p className="text-xs text-theme-muted">
          Ohne Premium siehst du die letzten fünf Geschäftsjahre.{' '}
          <Link href="/pricing" className="text-theme-secondary transition-colors hover:text-theme-primary">Ganze Historie und Quartale freischalten →</Link>
        </p>
      )}
    </div>
  )
}
