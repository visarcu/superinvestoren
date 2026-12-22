// src/components/stock/SeriesChart.tsx
// Der Chart der Aktienseite: Balken, gruppierte Balken oder Linien über
// Perioden. Eine Sprache für alle Tabs: ein Farbton in drei Helligkeiten,
// Schätzungen und Annahmen als gestrichelter Umriss, Achse links mit feinem
// Raster, Werte am Zeiger. Genutzt von den Kennzahlen-Feldern im Überblick
// (MetricFields), vom Tab Wachstum, vom DCF-Rechner, vom Tab Prognosen
// (dort auch gestapelt und als Ist gegen Erwartung) und vom Tab Investoren
// (Käufe nach oben, Verkäufe nach unten; Quartal per Klick wählbar).
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import FloatingTip from './FloatingTip'
import { Tri } from './Marks'
import { big, clamp, money, niceTicks, num, pct } from './format'
import './stock.css'

export type Unit = 'money' | 'share' | 'pct' | 'shares' | 'x' | 'count'
/** a, b, c: der Hauptton in drei Helligkeiten; up und down nur für Käufe und Verkäufe */
export type Tone = 'a' | 'b' | 'c' | 'up' | 'down'
export interface Line { name: string; long?: string; tone: Tone; values: Array<number | null> }

export const TONE: Record<Tone, string> = { a: 'var(--st-a)', b: 'var(--st-b)', c: 'var(--st-c)', up: 'var(--st-up)', down: 'var(--st-down)' }

export function formatUnit(value: number | null | undefined, unit: Unit, symbol: string): string {
  if (value == null) return '–'
  if (unit === 'money') return big(value, symbol)
  if (unit === 'share') return money(value, symbol)
  if (unit === 'pct') return pct(value, 1)
  if (unit === 'shares') return `${num(value / 1e9, 2)} Mrd.`
  if (unit === 'count') return num(value, 0)
  return num(value, 1)
}

export interface Delta { value: number; text: string }
export function deltaOf(values: Array<number | null>, index: number, lag: number, unit: Unit): Delta | null {
  const current = values[index]
  const previous = values[index - lag]
  if (current == null || previous == null) return null
  if (unit === 'pct') return { value: current - previous, text: `${num(current - previous, 1, true)} PP` }
  if (unit === 'x') return { value: current - previous, text: num(current - previous, 1, true) }
  if (!previous) return null
  const change = ((current - previous) / Math.abs(previous)) * 100
  return { value: change, text: pct(change, 1, true) }
}

/** Veränderung mit Dreieck. Grün und Rot nur, wenn mehr auch besser ist (`good`). */
export function DeltaTag({ delta, good }: { delta: Delta | null; good: boolean }) {
  if (!delta) return null
  const dir = delta.value > 0 ? 'up' : delta.value < 0 ? 'down' : null
  const tone = good && dir ? (dir === 'up' ? 'st-up' : 'st-down') : ''
  return (
    <span className={`st-delta st-num ${tone}`}>
      {good && dir ? <Tri dir={dir} /> : null}{delta.text}
    </span>
  )
}

export interface TipRow { name?: string; tone?: Tone; value: string }
export interface TipContent { title: string; value?: string; delta?: Delta | null; good?: boolean; rows?: TipRow[]; note?: string }
export interface ChartConfig {
  labels: string[]
  series: Line[]
  /**
   * stacked: Reihen je Feld aufeinander (nur positive Werte, z. B. Anteile).
   * versus: genau zwei Reihen, die erste als Ring (erwartet), die zweite als Punkt
   * (eingetreten), grün darüber, rot darunter.
   * diverging: genau zwei Reihen mit positiven Werten, die erste nach oben, die zweite
   * nach unten im selben Feld (Käufe und Verkäufe).
   */
  kind: 'bars' | 'lines' | 'grouped' | 'stacked' | 'versus' | 'diverging'
  unit: Unit
  symbol: string
  /**
   * Felder nach den Ist-Werten, als gestrichelter Umriss (Schätzung oder eigene Annahme).
   * Mit low und high steht die Spanne der Schätzungen als feine Linie im Balken.
   */
  estimates: Array<{ label: string; value: number; low?: number | null; high?: number | null }>
  /** Mindestens jede wievielte Beschriftung unten steht */
  minEvery: number
  /** Beschriftung unten nur an diesen Feldern (etwa Tagesbeginn bei Stundenwerten), statt in festen Abständen */
  labelAt?: (index: number) => boolean
  aria: string
  ariaFor: (index: number) => string
  tipFor: (index: number) => TipContent
  /** Nachkommastellen der Endwerte bei Linien (Vorgabe 1) */
  endDigits?: number
  /** Eigene Beschriftung der Achse statt der Einheit, z. B. "Index" */
  unitLabel?: string
  /** Angestrebte Zahl der Achsenstufen (Vorgabe 3); mehr lohnt sich, wenn Werte ins Minus reichen */
  steps?: number
  /** Satz, der statt des Charts steht, wenn keine Reihe einen Wert hat */
  emptyText?: string
  /**
   * Balken über diese Grenzen hinaus enden an der Grenze und tragen eine Bruchmarke.
   * So macht ein Ausreißer (Gewinn nach einem Fast-Nulljahr) die übrigen Jahre nicht unlesbar.
   */
  clip?: { min: number; max: number }
  /** Höhe der Zeichenfläche (Vorgabe 160) */
  height?: number
  /** Klick auf ein Feld wählt es aus; das gewählte bleibt hervorgehoben */
  onSelect?: (index: number) => void
  selected?: number | null
}

function axisScale(lo: number, hi: number, unit: Unit, symbol: string, steps: number) {
  // Die Null gehört immer auf die Achse, auch wenn alle Werte negativ sind:
  // Balken stehen auf ihr, und ohne sie fielen Ober- und Untergrenze zusammen.
  const floor = Math.min(0, lo)
  const ceiling = Math.max(0, hi)
  let nice = niceTicks(floor, ceiling, steps)
  // Anzahlen: keine halben Stufen
  if (unit === 'count' && nice.step < 1) {
    const ticks: number[] = []
    for (let v = Math.floor(floor); v <= Math.ceil(ceiling); v++) ticks.push(v)
    nice = { ticks, step: 1 }
  }
  let top = nice.ticks[nice.ticks.length - 1]
  if (top < ceiling) top += nice.step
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
  else if (unit === 'count') unitLabel = 'Anzahl'
  else unitLabel = 'Vielfaches'
  const scaledStep = nice.step / divisor
  const digits = scaledStep < 1 ? (scaledStep < 0.1 ? 2 : 1) : 0
  return { ticks, bottom, top, divisor, digits, unitLabel }
}

export default function SeriesChart({ config }: { config: ChartConfig }) {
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

  const H = config.height ?? 160
  const scene = useMemo(() => {
    if (width < 80) return null
    const lines = config.kind === 'lines'
    const slots = config.labels.length + config.estimates.length
    if (slots === 0) return null
    const clip = config.clip
    const shown = (v: number) => (clip ? clamp(v, clip.min, clip.max) : v)
    const stacked = config.kind === 'stacked'
    const diverging = config.kind === 'diverging'
    const all: number[] = []
    if (stacked) {
      config.labels.forEach((_, i) => {
        // Gerundet: drei Anteile ergeben sonst 100,0000001 und die Achse eine Stufe mehr
        all.push(Number(config.series.reduce((sum, s) => sum + Math.max(0, s.values[i] ?? 0), 0).toPrecision(10)))
      })
    } else if (diverging) {
      config.series[0]?.values.forEach(v => { if (v != null) all.push(v) })
      config.series[1]?.values.forEach(v => { if (v != null) all.push(-v) })
      all.push(0)
    } else {
      for (const s of config.series) for (const v of s.values) if (v != null) all.push(shown(v))
    }
    for (const e of config.estimates) {
      all.push(e.value)
      if (e.low != null && Number.isFinite(e.low)) all.push(e.low)
      if (e.high != null && Number.isFinite(e.high)) all.push(e.high)
    }
    if (all.length === 0) return null
    const scale = axisScale(Math.min(...all), Math.max(...all), config.unit, config.symbol, config.steps ?? 3)
    // Bei Käufen und Verkäufen zählt die Achse nach unten wieder positiv
    const tickText = (v: number) => num((diverging ? Math.abs(v) : v) / scale.divisor, scale.digits)
    // Linker Rand: 34 px reichen für vier Zeichen, längere Beschriftungen ("1.000") bekommen mehr
    const ml = Math.max(34, Math.max(...scale.ticks.map(v => tickText(v).length)) * 6.4 + 8)
    const mr = lines ? 44 : 4
    const mt = 16
    const mb = 20
    const plotW = width - ml - mr
    const plotH = H - mt - mb
    const slot = plotW / slots
    const y = (v: number) => mt + (1 - (v - scale.bottom) / (scale.top - scale.bottom)) * plotH
    const cx = (i: number) => ml + slot * (i + 0.5)

    const back: React.ReactNode[] = [<text key="unit" x={0} y={8} className="st-capn">{config.unitLabel ?? scale.unitLabel}</text>]
    for (const v of scale.ticks) {
      const yy = Math.round(y(v)) + 0.5
      back.push(<line key={`g${v}`} x1={ml} x2={width - mr} y1={yy} y2={yy} stroke={v === 0 ? 'var(--color-text-muted)' : 'var(--st-grid)'} strokeOpacity={v === 0 ? 0.5 : 1} />)
      back.push(<text key={`t${v}`} x={ml - 6} y={yy + 3.5} textAnchor="end">{tickText(v)}</text>)
    }
    // Beschriftung unten: vom letzten Feld rückwärts, damit das jüngste immer steht
    const labels = config.labels.concat(config.estimates.map(e => e.label))
    const labelWidth = Math.max(...labels.map(l => l.length)) * 6.4 + 8
    const every = Math.max(config.minEvery, Math.ceil(labelWidth / slot))
    if (config.labelAt) {
      // Nur an den genannten Feldern, vom jüngsten rückwärts; was zu dicht folgt, entfällt
      let lastLeft = Infinity
      for (let i = labels.length - 1; i >= 0; i--) {
        if (!config.labelAt(i)) continue
        const w = labels[i].length * 6.4
        const x = clamp(cx(i), w / 2, width - w / 2)
        if (x + w / 2 + 8 > lastLeft) continue
        back.push(<text key={`x${i}`} x={x} y={H - 6} textAnchor="middle">{labels[i]}</text>)
        lastLeft = x - w / 2
      }
    } else {
      labels.forEach((label, i) => {
        if ((labels.length - 1 - i) % every !== 0) return
        const w = label.length * 6.4
        back.push(<text key={`x${i}`} x={clamp(cx(i), w / 2, width - w / 2)} y={H - 6} textAnchor="middle">{label}</text>)
      })
    }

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
          ends.push({ y: y(lastValue), text: num(lastValue, config.endDigits ?? 1) })
        }
      })
      // Endwerte bei Enge auseinanderschieben, statt sie zu stapeln
      ends.sort((a, b) => a.y - b.y)
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 11) ends[i].y = ends[i - 1].y + 11
      ends.forEach((e, i) => overlay.push(<text key={`e${i}`} x={width - mr + 9} y={e.y + 3.5} className="st-end">{e.text}</text>))
    } else if (stacked) {
      // Ein Balken je Feld, die Reihen von unten nach oben; runde Kante nur ganz oben
      const bw = Math.min(24, Math.max(3, slot * 0.6))
      config.labels.forEach((_, i) => {
        const x0 = cx(i) - bw / 2
        const parts = config.series.filter(s => (s.values[i] ?? 0) > 0)
        let sum = 0
        parts.forEach((s, k) => {
          const y0 = y(sum)
          sum += s.values[i] as number
          const y1 = y(sum)
          const r = k === parts.length - 1 ? Math.min(3, bw / 2, y0 - y1) : 0
          marksBySlot[i].push(
            <path
              key={`s${k}`}
              d={`M${x0} ${y0}V${y1 + r}Q${x0} ${y1} ${x0 + r} ${y1}H${x0 + bw - r}Q${x0 + bw} ${y1} ${x0 + bw} ${y1 + r}V${y0}Z`}
              fill={TONE[s.tone]}
            />,
          )
          // Fuge in der Farbe der Karte zwischen zwei Reihen
          if (k > 0) marksBySlot[i].push(<line key={`f${k}`} x1={x0} x2={x0 + bw} y1={y0} y2={y0} stroke="var(--color-bg-card)" strokeWidth={1.5} />)
        })
      })
    } else if (config.kind === 'versus') {
      // Erwartet als Ring, eingetreten als Punkt; der Abstand dazwischen trägt die Farbe
      const [expected, actual] = config.series
      config.labels.forEach((_, i) => {
        const a = expected?.values[i] ?? null
        const b = actual?.values[i] ?? null
        const x = cx(i)
        const tone = a == null || b == null || a === b ? null : b > a ? 'var(--st-up)' : 'var(--st-down)'
        if (tone && a != null && b != null) {
          marksBySlot[i].push(<line key="v" x1={x} x2={x} y1={y(a)} y2={y(b)} stroke={tone} strokeWidth={2} strokeOpacity={0.45} />)
        }
        if (a != null) {
          marksBySlot[i].push(<circle key="a" cx={x} cy={y(a)} r={5} fill="var(--color-bg-card)" stroke={TONE[expected.tone]} strokeWidth={1.5} />)
        }
        if (b != null) {
          marksBySlot[i].push(<circle key="b" cx={x} cy={y(b)} r={a != null && a === b ? 3 : 4} fill={tone ?? TONE[actual.tone]} />)
        }
      })
    } else {
      const count = diverging ? 1 : config.series.length
      const gap = 2
      const bw = count === 1 ? Math.min(24, Math.max(3, slot * 0.6)) : Math.min(11, Math.max(2.5, (slot * 0.7 - gap * (count - 1)) / count))
      const group = count * bw + (count - 1) * gap
      const base = y(0)
      config.series.forEach((s, si) => {
        s.values.forEach((raw, i) => {
          if (raw == null || (diverging && raw === 0)) return
          const v = diverging && si === 1 ? -raw : raw
          const x0 = diverging ? cx(i) - bw / 2 : cx(i) - group / 2 + si * (bw + gap)
          const drawn = shown(v)
          const cut = drawn !== v
          const yy = y(drawn)
          const top = Math.min(yy, base)
          const height = Math.max(1, Math.abs(base - yy))
          // Runde Kante nur am Datenende, an der Grundlinie eckig; abgeschnittene Balken enden eckig
          const r = cut ? 0 : Math.min(4, bw / 2, height)
          const d = v >= 0
            ? `M${x0} ${base}V${top + r}Q${x0} ${top} ${x0 + r} ${top}H${x0 + bw - r}Q${x0 + bw} ${top} ${x0 + bw} ${top + r}V${base}Z`
            : `M${x0} ${base}V${top + height - r}Q${x0} ${top + height} ${x0 + r} ${top + height}H${x0 + bw - r}Q${x0 + bw} ${top + height} ${x0 + bw} ${top + height - r}V${base}Z`
          marksBySlot[i].push(<path key={`b${si}`} d={d} fill={TONE[s.tone]} />)
          if (cut && height > 12) {
            // Bruchmarke: zwei schräge Striche in der Farbe der Karte kurz vor dem Balkenende
            const end = v >= 0 ? top + 5 : top + height - 5
            marksBySlot[i].push(
              <path
                key={`k${si}`}
                d={`M${x0 - 1} ${end + 2.5}L${x0 + bw + 1} ${end - 1.5}M${x0 - 1} ${end + 6.5}L${x0 + bw + 1} ${end + 2.5}`}
                stroke="var(--color-bg-card)" strokeWidth={1.6} fill="none"
              />,
            )
          }
        })
      })
      // Schätzungen: gleiche Form, aber nur als gestrichelter Umriss, bei negativen Werten nach unten
      config.estimates.forEach((e, j) => {
        const i = config.labels.length + j
        const x0 = cx(i) - bw / 2
        const yy = y(e.value)
        const r = Math.min(4, bw / 2, Math.abs(base - yy))
        const d = e.value >= 0
          ? `M${x0 + 0.5} ${base}V${yy + r}Q${x0 + 0.5} ${yy + 0.5} ${x0 + r} ${yy + 0.5}H${x0 + bw - r}Q${x0 + bw - 0.5} ${yy + 0.5} ${x0 + bw - 0.5} ${yy + r}V${base}`
          : `M${x0 + 0.5} ${base}V${yy - r}Q${x0 + 0.5} ${yy - 0.5} ${x0 + r} ${yy - 0.5}H${x0 + bw - r}Q${x0 + bw - 0.5} ${yy - 0.5} ${x0 + bw - 0.5} ${yy - r}V${base}`
        marksBySlot[i].push(<path key="est" d={d} fill="none" stroke="var(--st-b)" strokeWidth={1} strokeDasharray="3 2" />)
        // Spanne von der tiefsten bis zur höchsten Schätzung
        if (e.low != null && e.high != null && Number.isFinite(e.low) && Number.isFinite(e.high) && e.high > e.low) {
          const xm = Math.round(cx(i)) + 0.5
          const cap = Math.min(4, bw / 3)
          const yl = y(e.low)
          const yh = y(e.high)
          marksBySlot[i].push(
            <path
              key="span"
              d={`M${xm} ${yl}V${yh}M${xm - cap} ${yl}H${xm + cap}M${xm - cap} ${yh}H${xm + cap}`}
              fill="none" stroke="var(--st-a)" strokeWidth={1.25} strokeLinecap="round"
            />,
          )
        }
      })
    }
    return { back, marksBySlot, overlay, slots, slot, ml, mt, mb, plotH, cx, lines }
  }, [width, config, H])

  return (
    <div ref={hostRef} className="st-mplot">
      {scene ? (
        <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label={config.aria}>
          {scene.back}
          {config.selected != null && config.selected >= 0 && config.selected < scene.slots && (
            <rect
              x={scene.ml + scene.slot * config.selected + 1} y={scene.mt - 6}
              width={Math.max(0, scene.slot - 2)} height={scene.plotH + 6} rx={4}
              fill="var(--color-text-primary)" fillOpacity={0.06} pointerEvents="none"
            />
          )}
          {scene.marksBySlot.map((marks, i) => (
            <g key={i} opacity={hover ? (hover.index !== i ? 0.45 : 1) : config.selected != null && config.selected !== i ? 0.7 : 1}>{marks}</g>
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
                onClick={config.onSelect ? () => config.onSelect?.(i) : undefined}
                onKeyDown={config.onSelect ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); config.onSelect?.(i) } } : undefined}
                role={config.onSelect ? 'button' : undefined}
                aria-pressed={config.onSelect ? config.selected === i : undefined}
                style={{ outline: 'none', cursor: config.onSelect ? 'pointer' : undefined }}
              />
            )
          })}
        </svg>
      ) : (
        <div className="flex items-center justify-center px-3 text-center text-xs text-theme-muted" style={{ height: H }}>
          {width > 0 ? config.emptyText ?? 'Für diese Kennzahl liegen keine Werte vor.' : ''}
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
