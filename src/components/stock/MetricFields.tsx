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
import FloatingTip from './FloatingTip'
import { Tri } from './Marks'
import { big, clamp, dateDE, money, MONTHS_LONG, niceTicks, num, pct } from './format'
import {
  buildFrame, buildSegments, ratioPercent, sliceFrame,
  type MetricFrame, type Period, type SegmentSnapshot,
} from './metricData'
import './stock.css'

type Unit = 'money' | 'share' | 'pct' | 'shares' | 'x'
type Tone = 'a' | 'b' | 'c'
interface Line { name: string; long?: string; tone: Tone; values: Array<number | null> }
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

const TONE: Record<Tone, string> = { a: 'var(--st-a)', b: 'var(--st-b)', c: 'var(--st-c)' }
const CURRENCY_NAME: Record<string, string> = { USD: 'US-Dollar', EUR: 'Euro', GBP: 'Pfund', CHF: 'Franken', JPY: 'Yen', CAD: 'kanadischen Dollar', DKK: 'dänischen Kronen', SEK: 'schwedischen Kronen', NOK: 'norwegischen Kronen' }

interface Estimate { year: number; revenue: number | null; eps: number | null; revenueAnalysts: number | null; epsAnalysts: number | null }

function formatUnit(value: number | null | undefined, unit: Unit, symbol: string): string {
  if (value == null) return '–'
  if (unit === 'money') return big(value, symbol)
  if (unit === 'share') return money(value, symbol)
  if (unit === 'pct') return pct(value, 1)
  if (unit === 'shares') return `${num(value / 1e9, 2)} Mrd.`
  return num(value, 1)
}

interface Delta { value: number; text: string }
function deltaOf(values: Array<number | null>, index: number, lag: number, unit: Unit): Delta | null {
  const current = values[index]
  const previous = values[index - lag]
  if (current == null || previous == null) return null
  if (unit === 'pct') return { value: current - previous, text: `${num(current - previous, 1, true)} PP` }
  if (unit === 'x') return { value: current - previous, text: num(current - previous, 1, true) }
  if (!previous) return null
  const change = ((current - previous) / Math.abs(previous)) * 100
  return { value: change, text: pct(change, 1, true) }
}

function DeltaTag({ delta, good }: { delta: Delta | null; good: boolean }) {
  if (!delta) return null
  const dir = delta.value > 0 ? 'up' : delta.value < 0 ? 'down' : null
  const tone = good && dir ? (dir === 'up' ? 'st-up' : 'st-down') : ''
  return (
    <span className={`st-delta st-num ${tone}`}>
      {good && dir ? <Tri dir={dir} /> : null}{delta.text}
    </span>
  )
}

// ── Chart ───────────────────────────────────────────────────────────────────
interface TipRow { name?: string; tone?: Tone; value: string }
interface TipContent { title: string; value?: string; delta?: Delta | null; good?: boolean; rows?: TipRow[]; note?: string }
interface ChartConfig {
  labels: string[]
  series: Line[]
  kind: 'bars' | 'lines' | 'grouped'
  unit: Unit
  symbol: string
  estimates: Array<{ label: string; value: number }>
  minEvery: number
  aria: string
  ariaFor: (index: number) => string
  tipFor: (index: number) => TipContent
}

function axisScale(lo: number, hi: number, unit: Unit, symbol: string) {
  const floor = Math.min(0, lo)
  const nice = niceTicks(floor, hi, 3)
  let top = nice.ticks[nice.ticks.length - 1]
  if (top < hi) top += nice.step
  const bottom = nice.ticks[0] > floor ? nice.ticks[0] - nice.step : nice.ticks[0]
  const ticks: number[] = []
  for (let v = bottom; v <= top + nice.step * 1e-9; v += nice.step) ticks.push(Number(v.toPrecision(12)))
  let divisor = 1
  let unitLabel: string
  if (unit === 'money') {
    const max = Math.max(Math.abs(top), Math.abs(bottom))
    divisor = max >= 1e9 ? 1e9 : max >= 1e6 ? 1e6 : 1
    unitLabel = `${divisor === 1e9 ? 'Mrd. ' : divisor === 1e6 ? 'Mio. ' : ''}${symbol}`
  } else if (unit === 'shares') { divisor = 1e9; unitLabel = 'Mrd. Stück' }
  else if (unit === 'share') unitLabel = symbol
  else if (unit === 'pct') unitLabel = '%'
  else unitLabel = 'Vielfaches'
  const scaledStep = nice.step / divisor
  const digits = scaledStep < 1 ? (scaledStep < 0.1 ? 2 : 1) : 0
  return { ticks, bottom, top, divisor, digits, unitLabel }
}

function SeriesChart({ config }: { config: ChartConfig }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null)

  useEffect(() => {
    const node = hostRef.current
    if (!node) return
    const update = () => setWidth(Math.floor(node.clientWidth))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const H = 160
  const scene = useMemo(() => {
    if (width < 80) return null
    const lines = config.kind === 'lines'
    const ml = 34
    const mr = lines ? 44 : 4
    const mt = 16
    const mb = 20
    const plotW = width - ml - mr
    const plotH = H - mt - mb
    const slots = config.labels.length + config.estimates.length
    if (slots === 0) return null
    const slot = plotW / slots
    const all: number[] = []
    for (const s of config.series) for (const v of s.values) if (v != null) all.push(v)
    for (const e of config.estimates) all.push(e.value)
    if (all.length === 0) return null
    const scale = axisScale(Math.min(...all), Math.max(...all), config.unit, config.symbol)
    const y = (v: number) => mt + (1 - (v - scale.bottom) / (scale.top - scale.bottom)) * plotH
    const cx = (i: number) => ml + slot * (i + 0.5)

    const back: React.ReactNode[] = [<text key="unit" x={0} y={8} className="st-capn">{scale.unitLabel}</text>]
    for (const v of scale.ticks) {
      const yy = Math.round(y(v)) + 0.5
      back.push(<line key={`g${v}`} x1={ml} x2={width - mr} y1={yy} y2={yy} stroke={v === 0 ? 'var(--color-text-muted)' : 'var(--st-grid)'} strokeOpacity={v === 0 ? 0.5 : 1} />)
      back.push(<text key={`t${v}`} x={ml - 6} y={yy + 3.5} textAnchor="end">{num(v / scale.divisor, scale.digits)}</text>)
    }
    // Beschriftung unten: vom letzten Feld rückwärts, damit das jüngste immer steht
    const labels = config.labels.concat(config.estimates.map(e => e.label))
    const labelWidth = Math.max(...labels.map(l => l.length)) * 6.4 + 8
    const every = Math.max(config.minEvery, Math.ceil(labelWidth / slot))
    labels.forEach((label, i) => {
      if ((labels.length - 1 - i) % every !== 0) return
      const w = label.length * 6.4
      back.push(<text key={`x${i}`} x={clamp(cx(i), w / 2, width - w / 2)} y={H - 6} textAnchor="middle">{label}</text>)
    })

    const marksBySlot: React.ReactNode[][] = Array.from({ length: slots }, () => [])
    const overlay: React.ReactNode[] = []
    if (lines) {
      const ends: Array<{ y: number; text: string }> = []
      config.series.forEach((s, si) => {
        let d = ''
        s.values.forEach((v, i) => { if (v != null) d += `${d ? 'L' : 'M'}${cx(i).toFixed(1)} ${y(v).toFixed(1)}` })
        if (!d) return
        overlay.push(<path key={`l${si}`} d={d} fill="none" stroke={TONE[s.tone]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)
        const lastIndex = s.values.length - 1
        const lastValue = s.values[lastIndex]
        if (lastValue != null) {
          overlay.push(<circle key={`c${si}`} cx={cx(lastIndex)} cy={y(lastValue)} r={4} fill={TONE[s.tone]} stroke="var(--color-bg-card)" strokeWidth={2} />)
          ends.push({ y: y(lastValue), text: num(lastValue, 1) })
        }
      })
      // Endwerte bei Enge auseinanderschieben, statt sie zu stapeln
      ends.sort((a, b) => a.y - b.y)
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 11) ends[i].y = ends[i - 1].y + 11
      ends.forEach((e, i) => overlay.push(<text key={`e${i}`} x={width - mr + 9} y={e.y + 3.5} className="st-end">{e.text}</text>))
    } else {
      const count = config.series.length
      const bw = count === 1 ? Math.min(24, Math.max(3, slot * 0.6)) : Math.min(11, Math.max(2.5, (slot * 0.7 - 2) / 2))
      const base = y(0)
      config.series.forEach((s, si) => {
        s.values.forEach((v, i) => {
          if (v == null) return
          const x0 = count === 1 ? cx(i) - bw / 2 : cx(i) - bw - 1 + si * (bw + 2)
          const yy = y(v)
          const top = Math.min(yy, base)
          const height = Math.max(1, Math.abs(base - yy))
          const r = Math.min(4, bw / 2, height)
          // Runde Kante nur am Datenende, an der Grundlinie eckig
          const d = v >= 0
            ? `M${x0} ${base}V${top + r}Q${x0} ${top} ${x0 + r} ${top}H${x0 + bw - r}Q${x0 + bw} ${top} ${x0 + bw} ${top + r}V${base}Z`
            : `M${x0} ${base}V${top + height - r}Q${x0} ${top + height} ${x0 + r} ${top + height}H${x0 + bw - r}Q${x0 + bw} ${top + height} ${x0 + bw} ${top + height - r}V${base}Z`
          marksBySlot[i].push(<path key={`b${si}`} d={d} fill={TONE[s.tone]} />)
        })
      })
      // Schätzungen: gleiche Form, aber nur als gestrichelter Umriss
      config.estimates.forEach((e, j) => {
        const i = config.labels.length + j
        const x0 = cx(i) - bw / 2
        const yy = y(e.value)
        const r = Math.min(4, bw / 2)
        marksBySlot[i].push(
          <path
            key="est"
            d={`M${x0 + 0.5} ${base}V${yy + r}Q${x0 + 0.5} ${yy + 0.5} ${x0 + r} ${yy + 0.5}H${x0 + bw - r}Q${x0 + bw - 0.5} ${yy + 0.5} ${x0 + bw - 0.5} ${yy + r}V${base}`}
            fill="none" stroke="var(--st-b)" strokeWidth={1} strokeDasharray="3 2"
          />,
        )
      })
    }
    return { back, marksBySlot, overlay, slots, slot, ml, mt, mb, plotH, cx, lines }
  }, [width, config])

  return (
    <div ref={hostRef} className="st-mplot">
      {scene ? (
        <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label={config.aria}>
          {scene.back}
          {scene.marksBySlot.map((marks, i) => (
            <g key={i} opacity={hover && hover.index !== i ? 0.45 : 1}>{marks}</g>
          ))}
          {scene.overlay}
          {scene.lines && hover && (
            <line x1={scene.cx(hover.index)} x2={scene.cx(hover.index)} y1={scene.mt} y2={scene.mt + scene.plotH} stroke="var(--color-text-muted)" pointerEvents="none" />
          )}
          {Array.from({ length: scene.slots }, (_, i) => {
            const show = (event: React.PointerEvent<SVGRectElement> | React.FocusEvent<SVGRectElement>) => {
              const box = event.currentTarget.getBoundingClientRect()
              const px = 'clientX' in event && event.clientX ? event.clientX : box.left + box.width / 2
              const py = 'clientY' in event && event.clientY ? event.clientY : box.top
              setHover({ index: i, x: px, y: py })
            }
            return (
              <rect
                key={`h${i}`}
                x={scene.ml + scene.slot * i}
                y={scene.mt}
                width={scene.slot}
                height={scene.plotH + scene.mb}
                fill="transparent"
                tabIndex={0}
                aria-label={config.ariaFor(i)}
                onPointerEnter={show}
                onPointerMove={show}
                onPointerLeave={() => setHover(null)}
                onFocus={show}
                onBlur={() => setHover(null)}
                style={{ outline: 'none' }}
              />
            )
          })}
        </svg>
      ) : (
        <div className="flex items-center justify-center text-xs text-theme-muted" style={{ height: H }}>
          {width > 0 ? 'Für diese Kennzahl liegen keine Werte vor.' : ''}
        </div>
      )}
      {hover && (() => {
        const tip = config.tipFor(hover.index)
        return (
          <FloatingTip x={hover.x} y={hover.y}>
            <div className="text-[11px] text-theme-muted">{tip.title}</div>
            {tip.value != null && (
              <div className="st-num whitespace-nowrap text-[13px] font-semibold text-theme-primary">
                {tip.value}
                {tip.delta && (
                  <span className={`ml-2 text-[11.5px] font-medium ${tip.good ? (tip.delta.value >= 0 ? 'st-up' : 'st-down') : 'text-theme-secondary'}`}>{tip.delta.text}</span>
                )}
              </div>
            )}
            {tip.rows?.map((row, index) => (
              <div key={index} className="flex justify-between gap-3.5 whitespace-nowrap">
                <span>
                  {row.tone && <i className="mr-1.5 inline-block h-0.5 w-2.5 rounded-sm align-middle" style={{ background: TONE[row.tone] }} />}
                  {row.name}
                </span>
                <span className="st-num text-theme-primary">{row.value}</span>
              </div>
            ))}
            {tip.note && <div className="text-[11px] text-theme-muted">{tip.note}</div>}
          </FloatingTip>
        )
      })()}
    </div>
  )
}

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
  const unitName: Record<Unit, string> = { money: `Mrd. ${symbol}`, share: symbol, pct: '%', shares: 'Mrd. Stück', x: '' }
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
}

export default function MetricFields({ ticker, isPremium, onAnnualFrame }: Props) {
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
          {fiscalMonth ? `Geschäftsjahr endet im ${fiscalMonth}, Angaben in ${CURRENCY_NAME[currency] ?? currency}` : ''}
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
        {PRESETS.map(preset => (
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
