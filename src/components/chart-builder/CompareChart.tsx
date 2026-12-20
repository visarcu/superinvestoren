// src/components/chart-builder/CompareChart.tsx
// Chart des Vergleichs. Jede Einheit bekommt ein eigenes Feld (Beträge,
// Prozent, Vielfache), alle Felder teilen sich die Zeitachse und den Zeiger.
// Zwei Achsen in einem Feld gibt es nicht. Farbe = Aktie, Helligkeit bzw.
// Strichart = Kennzahl. Linien tragen ihren letzten Wert am rechten Rand,
// solange höchstens vier im Feld stehen.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import FloatingTip from '@/components/stock/FloatingTip'
import { MONTHS_SHORT, niceTicks, num } from '@/components/stock/format'
import { formatValue, periodNote, type ChartView, type PanelUnit, type PanelView, type SeriesView } from './dataProcessing'
import { BAR_OPACITY, LINE_DASH, slotColor } from './colors'

// ── Skalen ──────────────────────────────────────────────────────────────────

interface Scale {
  min: number
  max: number
  ticks: number[]
  log: boolean
  divisor: number
  digits: number
  unitText: string
}

function unitInfo(unit: PanelUnit, maxAbs: number, symbol: string): { divisor: number; unitText: string } {
  switch (unit) {
    case 'money': {
      const [divisor, word] = maxAbs >= 1e12 ? [1e12, 'Bio.'] : maxAbs >= 1e9 ? [1e9, 'Mrd.'] : maxAbs >= 1e6 ? [1e6, 'Mio.'] : [1, '']
      return { divisor, unitText: ['in', word, symbol].filter(Boolean).join(' ') }
    }
    case 'perShare':
    case 'price': return { divisor: 1, unitText: symbol ? `in ${symbol}` : '' }
    case 'pct': return { divisor: 1, unitText: 'in %' }
    case 'multiple': return { divisor: 1, unitText: 'Vielfaches' }
    case 'shares': return maxAbs >= 1e9 ? { divisor: 1e9, unitText: 'in Mrd. Stück' } : { divisor: 1e6, unitText: 'in Mio. Stück' }
    case 'change': return { divisor: 1, unitText: 'in % seit Beginn' }
  }
}

function digitsFor(step: number): number {
  return step >= 1 ? 0 : step >= 0.1 ? 1 : 2
}

function linearScale(values: number[], bars: boolean, unit: PanelUnit, symbol: string): Scale {
  let lo = Math.min(...values)
  let hi = Math.max(...values)
  // Balken stehen auf der Null; Linien nur, wenn sie ohnehin nah daran liegen
  if (bars || unit === 'change') { lo = Math.min(lo, 0); hi = Math.max(hi, 0) }
  else if (lo > 0 && lo < (hi - lo) * 0.6) lo = 0
  if (lo === hi) { const pad = Math.abs(lo) * 0.1 || 1; lo -= pad; hi += pad }
  const nice = niceTicks(lo, hi, 4)
  const step = nice.step
  const bottom = nice.ticks[0] > lo + step * 1e-9 ? nice.ticks[0] - step : nice.ticks[0]
  let top = nice.ticks[nice.ticks.length - 1]
  if (top < hi - step * 1e-9) top += step
  const ticks: number[] = []
  for (let v = bottom; v <= top + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)))
  const { divisor, unitText } = unitInfo(unit, Math.max(Math.abs(bottom), Math.abs(top)), symbol)
  return { min: bottom, max: top, ticks, log: false, divisor, digits: digitsFor(step / divisor), unitText }
}

function logScale(values: number[], unit: PanelUnit, symbol: string): Scale {
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const candidates: number[] = []
  for (let e = Math.floor(Math.log10(lo)) - 1; e <= Math.ceil(Math.log10(hi)) + 1; e++) {
    for (const m of [1, 2, 5]) candidates.push(Number((m * Math.pow(10, e)).toPrecision(12)))
  }
  const min = Math.max(...candidates.filter(c => c <= lo))
  const max = Math.min(...candidates.filter(c => c >= hi))
  let ticks = candidates.filter(c => c >= min && c <= max)
  if (ticks.length > 7) ticks = ticks.filter(c => /^1(e|$|0*$)/.test(String(c)) || c === min || c === max)
  const { divisor, unitText } = unitInfo(unit, max, symbol)
  const smallest = Math.min(...ticks) / divisor
  return { min, max, ticks, log: true, divisor, digits: smallest >= 1 ? 0 : smallest >= 0.1 ? 1 : 2, unitText }
}

// ── Markierungen ────────────────────────────────────────────────────────────

/** Muster der Reihe: Balken in abgestufter Helligkeit, Linien mit eigener Strichart */
export function Swatch({ slot, styleIndex, mark }: { slot: number; styleIndex: number; mark: 'bar' | 'line' }) {
  const color = slotColor(slot)
  return (
    <svg className="cmp-sw" width="14" height="10" viewBox="0 0 14 10" aria-hidden="true" style={{ flex: 'none' }}>
      {mark === 'bar' ? (
        <rect
          x="2.5" y="1.5" width="9" height="7" rx="2"
          fill={color} fillOpacity={BAR_OPACITY[styleIndex]}
          stroke={styleIndex >= 2 ? color : 'none'} strokeWidth="1"
        />
      ) : (
        <line x1="0.5" y1="5" x2="13.5" y2="5" stroke={color} strokeWidth="2" strokeDasharray={LINE_DASH[styleIndex] || undefined} />
      )}
    </svg>
  )
}

function barPath(x: number, w: number, base: number, value: number): string {
  const h = Math.abs(value - base)
  const r = Math.min(3, w / 2, h)
  if (value <= base) {
    return `M${x},${base}V${value + r}Q${x},${value} ${x + r},${value}H${x + w - r}Q${x + w},${value} ${x + w},${value + r}V${base}Z`
  }
  return `M${x},${base}V${value - r}Q${x},${value} ${x + r},${value}H${x + w - r}Q${x + w},${value} ${x + w},${value - r}V${base}Z`
}

// ── Aufbau ──────────────────────────────────────────────────────────────────

const TITLE_H = 24
const PANEL_GAP = 14
const AXIS_H = 22
const CHAR_W = 6.5

interface PanelGeo {
  panel: PanelView
  scale: Scale | null
  top: number
  height: number
  y: (v: number) => number
  bars: SeriesView[]
  lines: SeriesView[]
  barWidth: number
  endLabels: Array<{ series: SeriesView; y: number; text: string }>
}

function plotHeightFor(count: number): number {
  return count <= 1 ? 300 : count === 2 ? 200 : 160
}

function compact(value: number, scale: Scale, unit: PanelUnit): string {
  const digits = unit === 'perShare' || unit === 'price' || unit === 'shares' ? 2 : 1
  return num(value / scale.divisor, digits, unit === 'change')
}

function tickText(value: number, scale: Scale): string {
  if (!scale.log) return num(value / scale.divisor, scale.digits)
  const scaled = value / scale.divisor
  return num(scaled, scaled >= 1 ? 0 : scaled >= 0.1 ? 1 : 2)
}

function sharedSymbol(series: SeriesView[]): string {
  const symbols = new Set(series.map(s => s.symbol))
  return symbols.size === 1 ? series[0]?.symbol ?? '' : ''
}

export default function CompareChart({ view, mode, svgRef }: {
  view: ChartView
  mode: 'normal' | 'change' | 'log'
  svgRef?: React.Ref<SVGSVGElement>
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null)

  useEffect(() => {
    const node = hostRef.current
    if (!node) return
    const observer = new ResizeObserver(entries => setWidth(Math.floor(entries[0].contentRect.width)))
    observer.observe(node)
    setWidth(Math.floor(node.getBoundingClientRect().width))
    return () => observer.disconnect()
  }, [])

  const n = view.axis.length
  const geo = useMemo(() => {
    if (width <= 0 || n === 0) return null
    const plotH = plotHeightFor(view.panels.length)

    // Skalen zuerst, die Breite der Achsenbeschriftung hängt davon ab
    const scales = view.panels.map(panel => {
      const values = panel.series.flatMap(s => s.values).filter((v): v is number => v != null)
      if (values.length === 0) return null
      const symbol = sharedSymbol(panel.series)
      const hasBars = panel.series.some(s => s.mark === 'bar')
      return mode === 'log' ? logScale(values, panel.unit, symbol) : linearScale(values, hasBars, panel.unit, symbol)
    })
    const tickChars = Math.max(2, ...scales.flatMap(s => (s ? s.ticks.map(t => tickText(t, s).length) : [])))
    const left = Math.round(tickChars * CHAR_W + 12)

    // Endwerte: nur Linien, höchstens vier je Feld
    const endChars = view.panels.map((panel, i) => {
      const scale = scales[i]
      if (!scale) return 0
      const lines = panel.series.filter(s => s.mark === 'line')
      if (lines.length === 0 || lines.length > 4) return 0
      return Math.max(0, ...lines.map(s => {
        const last = [...s.values].reverse().find(v => v != null)
        return last == null ? 0 : compact(last, scale, panel.unit).length
      }))
    })
    const maxEnd = Math.max(0, ...endChars)
    const right = maxEnd > 0 ? Math.round(maxEnd * CHAR_W + 18) : 12
    const plotW = Math.max(40, width - left - right)
    const step = view.daily ? plotW / Math.max(1, n - 1) : plotW / n
    const xAt = (i: number) => (view.daily ? left + (n === 1 ? plotW / 2 : i * step) : left + (i + 0.5) * step)

    let cursor = 0
    const panels: PanelGeo[] = view.panels.map((panel, pi) => {
      const scale = scales[pi]
      const top = cursor + TITLE_H
      cursor = top + plotH + PANEL_GAP
      const y = (v: number) => {
        if (!scale) return top + plotH
        if (scale.log) {
          const span = Math.log10(scale.max) - Math.log10(scale.min) || 1
          return top + plotH * (1 - (Math.log10(v) - Math.log10(scale.min)) / span)
        }
        return top + plotH * (1 - (v - scale.min) / (scale.max - scale.min || 1))
      }
      let bars = panel.series.filter(s => s.mark === 'bar')
      let lines = panel.series.filter(s => s.mark === 'line')
      const groupW = step * (bars.length > 1 ? 0.78 : 0.56)
      let barWidth = bars.length ? (groupW - 2 * (bars.length - 1)) / bars.length : 0
      // Zu schmale Balken werden zu Linien (viele Perioden, viele Aktien)
      if (bars.length && barWidth < 2.5) { lines = [...bars, ...lines]; bars = []; barWidth = 0 }
      barWidth = Math.min(barWidth, 56)

      const endLabels: PanelGeo['endLabels'] = []
      if (scale && endChars[pi] > 0) {
        for (const s of lines) {
          const last = [...s.values].reverse().find(v => v != null)
          if (last == null) continue
          endLabels.push({ series: s, y: y(last), text: compact(last, scale, panel.unit) })
        }
        endLabels.sort((a, b) => a.y - b.y)
        for (let i = 1; i < endLabels.length; i++) {
          if (endLabels[i].y - endLabels[i - 1].y < 12) endLabels[i].y = endLabels[i - 1].y + 12
        }
        const overflow = endLabels.length ? endLabels[endLabels.length - 1].y - (top + plotH) : 0
        if (overflow > 0) for (const label of endLabels) label.y -= overflow
      }
      return { panel, scale, top, height: plotH, y, bars, lines, barWidth, endLabels }
    })
    const height = cursor - PANEL_GAP + AXIS_H

    // Beschriftung der Zeitachse
    const xLabels: Array<{ x: number; text: string; anchor: 'start' | 'middle' | 'end' }> = []
    if (view.daily) {
      const months = n / 21
      const interval = [1, 2, 3, 6, 12, 24, 60].find(m => (months / m) * 54 <= plotW) ?? 120
      let previous = ''
      view.axis.forEach((point, i) => {
        const month = point.key.slice(0, 7)
        if (month === previous) return
        previous = month
        const m = Number(point.key.slice(5, 7)) - 1
        const yr = Number(point.key.slice(0, 4))
        const show = interval >= 12 ? m === 0 && yr % (interval / 12) === 0 : m % interval === 0
        if (!show || i === 0) return
        const x = xAt(i)
        if (x < left + 14 || x > left + plotW - 14) return
        xLabels.push({ x, text: interval >= 12 ? String(yr) : `${MONTHS_SHORT[m]} ${String(yr).slice(2)}`, anchor: 'middle' })
      })
    } else {
      const quarterly = view.axis[0]?.key.includes('-Q')
      const labelW = quarterly ? 40 : 30
      const options = quarterly ? [1, 2, 4, 8, 12, 16, 20, 40] : [1, 2, 5, 10]
      const every = options.find(e => e * step >= labelW + 6) ?? options[options.length - 1]
      view.axis.forEach((point, i) => {
        if ((n - 1 - i) % every !== 0) return
        xLabels.push({ x: xAt(i), text: quarterly ? point.short : point.label, anchor: 'middle' })
      })
    }

    return { left, right, plotW, step, xAt, panels, height, xLabels }
  }, [view, width, n, mode])

  const hoverIndex = hover?.index ?? null

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!geo) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - rect.left
    if (x < geo.left - 4 || x > geo.left + geo.plotW + 4) { setHover(null); return }
    const raw = view.daily ? Math.round((x - geo.left) / geo.step) : Math.floor((x - geo.left) / geo.step)
    const index = Math.max(0, Math.min(n - 1, raw))
    setHover({ index, x: event.clientX, y: event.clientY })
  }

  const aria = view.panels.length
    ? `${view.panels.map(p => p.title).join('; ')}, ${view.axis[0]?.label ?? ''} bis ${view.axis[n - 1]?.label ?? ''}`
    : 'Vergleich'

  return (
    <div ref={hostRef} style={{ minWidth: 0 }}>
      {geo ? (
        <svg
          ref={svgRef}
          width={width}
          height={geo.height}
          viewBox={`0 0 ${width} ${geo.height}`}
          role="img"
          aria-label={aria}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {geo.panels.map(({ panel, scale, top, height, y, bars, lines, barWidth, endLabels }, pi) => {
            const bottom = top + height
            const zero = scale && !scale.log && scale.min < 0 && scale.max > 0 ? y(0) : null
            const base = scale && !scale.log ? y(Math.max(scale.min, Math.min(0, scale.max))) : bottom
            const maxTitle = Math.max(10, Math.floor((width - 120) / 6.8))
            const title = panel.title.length > maxTitle ? `${panel.title.slice(0, maxTitle - 1)}…` : panel.title
            return (
              <g key={`${panel.unit}-${pi}`}>
                <text x={2} y={top - 9} className="cmp-ptitle">
                  {title}
                  {scale?.unitText ? <tspan className="cmp-punit" dx="8">{scale.unitText}</tspan> : null}
                </text>
                {scale ? (
                  <>
                    {scale.ticks.map(t => (
                      <g key={t}>
                        <line x1={geo.left} x2={geo.left + geo.plotW} y1={y(t)} y2={y(t)} stroke="var(--st-grid)" strokeWidth="1" />
                        <text x={geo.left - 6} y={y(t) + 3.5} textAnchor="end">{tickText(t, scale)}</text>
                      </g>
                    ))}
                    {zero != null && (
                      <line x1={geo.left} x2={geo.left + geo.plotW} y1={zero} y2={zero} stroke="var(--color-text-muted)" strokeOpacity="0.55" strokeWidth="1" />
                    )}
                  </>
                ) : (
                  <text x={geo.left + geo.plotW / 2} y={top + height / 2} textAnchor="middle" className="cmp-punit">
                    Keine Werte im Zeitraum
                  </text>
                )}

                {/* Markierung der Periode unter dem Zeiger */}
                {hoverIndex != null && bars.length > 0 && (
                  <rect
                    x={geo.xAt(hoverIndex) - geo.step / 2}
                    y={top}
                    width={geo.step}
                    height={height}
                    fill="var(--color-bg-hover)"
                    opacity="0.7"
                  />
                )}

                {scale && bars.map((s, bi) => {
                  const color = slotColor(s.colorSlot)
                  const groupW = bars.length * barWidth + 2 * (bars.length - 1)
                  return (
                    <g key={s.id} fill={color} fillOpacity={BAR_OPACITY[s.styleIndex]} stroke={s.styleIndex >= 2 ? color : 'none'} strokeWidth="1">
                      {s.values.map((v, i) => {
                        if (v == null) return null
                        const x = geo.xAt(i) - groupW / 2 + bi * (barWidth + 2)
                        return <path key={i} d={barPath(x, barWidth, base, y(v))} />
                      })}
                    </g>
                  )
                })}

                {scale && lines.map(s => {
                  const color = slotColor(s.colorSlot)
                  const segments: string[] = []
                  const singles: Array<[number, number]> = []
                  let current = ''
                  let count = 0
                  let lastPoint: [number, number] = [0, 0]
                  s.values.forEach((v, i) => {
                    if (v == null) {
                      if (count === 1) singles.push(lastPoint)
                      if (count > 1) segments.push(current)
                      current = ''; count = 0
                      return
                    }
                    const px = geo.xAt(i)
                    const py = y(v)
                    current += `${count === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`
                    lastPoint = [px, py]
                    count++
                  })
                  if (count === 1) singles.push(lastPoint)
                  if (count > 1) segments.push(current)
                  return (
                    <g key={s.id}>
                      {segments.map((d, k) => (
                        <path key={k} d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={LINE_DASH[s.styleIndex] || undefined} />
                      ))}
                      {singles.map(([px, py], k) => <circle key={`p${k}`} cx={px} cy={py} r="2.5" fill={color} />)}
                    </g>
                  )
                })}

                {/* Letzter Wert am rechten Rand */}
                {endLabels.map(label => (
                  <g key={label.series.id}>
                    <line
                      x1={geo.left + geo.plotW + 4}
                      x2={geo.left + geo.plotW + 10}
                      y1={label.y}
                      y2={label.y}
                      stroke={slotColor(label.series.colorSlot)}
                      strokeWidth="2"
                    />
                    <text x={geo.left + geo.plotW + 13} y={label.y + 3.5} className="cmp-endv">{label.text}</text>
                  </g>
                ))}

                {/* Punkte der Linien unter dem Zeiger */}
                {hoverIndex != null && lines.map(s => {
                  const v = s.values[hoverIndex]
                  if (v == null) return null
                  return <circle key={s.id} cx={geo.xAt(hoverIndex)} cy={y(v)} r="3.5" fill={slotColor(s.colorSlot)} stroke="var(--color-bg-card)" strokeWidth="2" />
                })}
              </g>
            )
          })}

          {hoverIndex != null && geo.panels.some(p => p.lines.length > 0) && (
            <line
              x1={geo.xAt(hoverIndex)}
              x2={geo.xAt(hoverIndex)}
              y1={geo.panels[0].top}
              y2={geo.panels[geo.panels.length - 1].top + geo.panels[geo.panels.length - 1].height}
              stroke="var(--color-text-muted)"
              strokeOpacity="0.6"
              strokeDasharray="3 3"
              pointerEvents="none"
            />
          )}

          {geo.xLabels.map((label, i) => (
            <text key={i} x={label.x} y={geo.height - 6} textAnchor={label.anchor}>{label.text}</text>
          ))}
        </svg>
      ) : (
        <div style={{ height: plotHeightFor(view.panels.length) + TITLE_H + AXIS_H }} />
      )}

      {hover && geo && hoverIndex != null && (
        <FloatingTip x={hover.x} y={hover.y}>
          <Tip view={view} index={hoverIndex} mode={mode} />
        </FloatingTip>
      )}
    </div>
  )
}

function Tip({ view, index, mode }: { view: ChartView; index: number; mode: 'normal' | 'change' | 'log' }) {
  const point = view.axis[index]
  const several = view.panels.length > 1
  return (
    <div style={{ minWidth: 190 }}>
      <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: 4 }}>{point?.label}</div>
      {view.panels.map((panel, pi) => {
        const rows = panel.series.filter(s => s.values[index] != null)
        if (rows.length === 0) return null
        const metrics = new Set(panel.series.map(s => s.metricKey)).size
        return (
          <div key={pi} style={{ marginTop: pi > 0 ? 6 : 0 }}>
            {several && <div style={{ fontSize: 11, color: 'var(--color-text-muted)', margin: '2px 0' }}>{panel.title}</div>}
            {rows.map(s => {
              const note = point && !view.daily ? periodNote(point.key, s.ends[index]) : null
              const shown = mode === 'change'
                ? formatValue(s.values[index], 'change', '')
                : formatValue(s.values[index], s.def.unit, s.symbol)
              return (
                <div key={s.id} style={{ padding: '2px 0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Swatch slot={s.colorSlot} styleIndex={s.styleIndex} mark={s.mark} />
                    <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <b style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{s.ticker}</b>
                      {metrics > 1 || mode === 'change' ? ` ${s.def.label}` : ''}
                    </span>
                    <span className="st-num" style={{ fontWeight: 600, color: 'var(--color-text-primary)', whiteSpace: 'nowrap' }}>{shown}</span>
                  </div>
                  {(mode === 'change' || note) && (
                    <div style={{ paddingLeft: 21, fontSize: 11, color: 'var(--color-text-muted)' }}>
                      {mode === 'change' ? <span className="st-num">{formatValue(s.raw[index], s.def.unit, s.symbol)}</span> : null}
                      {mode === 'change' && note ? ', ' : null}
                      {note}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
