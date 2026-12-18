// src/components/stock/EventPriceChart.tsx
// Kursverlauf mit Käufen und Verkäufen als Marken: Dreieck nach oben unter der
// Linie für Käufe, nach unten über der Linie für Verkäufe, die Größe nach dem
// Betrag. Genutzt von den Ansichten Insider und Kongress im Tab Investoren.
// Gleiche Sprache wie der Kursziel-Chart: Linie im Hauptton, Achse rechts,
// Quartale als feine Linien; die Höhe kommt vom Kasten (.st-tplot).
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import FloatingTip from './FloatingTip'
import { dateDE, dayToIso, isoToDay, money, MONTHS_SHORT, niceTicks, num } from './format'
import type { PricePoint } from './StockTargetChart'
import './stock.css'

export interface PriceEvent {
  id: string
  /** Tag des Geschäfts (ISO) */
  date: string
  /** Kurs des Geschäfts; ohne Angabe steht die Marke am Schlusskurs des Tages */
  price: number | null
  dir: 'up' | 'down'
  /** Bestimmt die Größe der Marke, etwa der Betrag in US-Dollar */
  weight: number
}

interface Props {
  history: PricePoint[]
  events: PriceEvent[]
  symbol: string
  /** Zeitraum in Tagen bis zum letzten Kurstag */
  days: number
  /** Inhalt des Hinweises für die Marken unter dem Zeiger, größte zuerst */
  renderTip: (ids: string[]) => React.ReactNode
  ariaLabel: string
  emptyText?: string
}

type Hover =
  | { kind: 'price'; index: number; cx: number; cy: number }
  | { kind: 'events'; ids: string[]; cx: number; cy: number }

/** Halbe Breite der Marken in px, nach der Wurzel des Betrags */
const MIN_SIZE = 3.5
const MAX_SIZE = 8.5

export default function EventPriceChart({ history, events, symbol, days, renderTip, ariaLabel, emptyText }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [hover, setHover] = useState<Hover | null>(null)

  useEffect(() => {
    const node = hostRef.current
    if (!node) return
    const update = () => setSize({ w: Math.floor(node.clientWidth), h: Math.floor(node.clientHeight) })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const scene = useMemo(() => {
    const { w: width, h: H } = size
    if (width < 160 || H < 140) return null

    const all = history
      .filter(p => typeof p.close === 'number' && Number.isFinite(p.close) && p.close > 0 && /^\d{4}-\d{2}-\d{2}/.test(p.date))
      .map(p => ({ t: isoToDay(p.date), v: p.close }))
      .sort((a, b) => a.t - b.t)
    if (all.length < 2) return null
    const t1 = all[all.length - 1].t
    const t0 = t1 - days
    const line = all.filter(p => p.t >= t0)
    if (line.length < 2) return null

    // Schlusskurs eines Tages, für Marken ohne eigenen Kurs (Kongress) und als Rückfall
    const closeAt = (t: number): number | null => {
      let lo = 0
      let hi = all.length - 1
      if (t < all[0].t || t > all[hi].t + 4) return null
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (all[mid].t <= t) lo = mid
        else hi = mid
      }
      return all[hi].t <= t ? all[hi].v : all[lo].v
    }

    const marks0 = events
      .map(event => {
        const t = isoToDay(event.date)
        const close = closeAt(t)
        // Eigener Kurs nur, wenn er zum Schlusskurs passt (Teilausführungen vor einem Split nicht)
        const v = event.price != null && close != null && event.price / close < 1.5 && event.price / close > 0.67 ? event.price : close
        return { event, t, v }
      })
      .filter((m): m is { event: PriceEvent; t: number; v: number } => m.v != null && m.t >= t0 && m.t <= t1)
    const maxWeight = Math.max(1, ...marks0.map(m => m.event.weight))

    let lo = Infinity
    let hi = -Infinity
    for (const p of line) { lo = Math.min(lo, p.v); hi = Math.max(hi, p.v) }
    for (const m of marks0) { lo = Math.min(lo, m.v); hi = Math.max(hi, m.v) }
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.1
    lo -= pad
    hi += pad

    const mt = 14
    const mb = 20
    const plotH = H - mt - mb
    const ticks = niceTicks(lo, hi, plotH < 200 ? 3 : 4)
    const tickDigits = ticks.step < 1 ? 2 : 0
    const longest = Math.max(4, ...ticks.ticks.map(v => num(v, tickDigits).length), num(line[line.length - 1].v).length)
    const mr = Math.max(44, Math.round(longest * 6.4 + 14))
    const plotW = width - mr
    const x = (t: number) => ((t - t0) / (t1 - t0)) * plotW
    const y = (v: number) => mt + (1 - (v - lo) / (hi - lo)) * plotH

    const back: React.ReactNode[] = []
    for (const v of ticks.ticks) {
      const yy = Math.round(y(v)) + 0.5
      if (yy < mt - 4 || yy > mt + plotH + 1) continue
      back.push(<line key={`g${v}`} x1={0} x2={plotW} y1={yy} y2={yy} stroke="var(--st-grid)" />)
      back.push(<text key={`t${v}`} x={plotW + 8} y={yy + 3.5}>{num(v, tickDigits)}</text>)
    }

    // Quartale als feine Linien, beschriftet so dicht, wie der Platz erlaubt
    const pxQuarter = plotW / ((t1 - t0) / 91.31)
    const labelEvery = pxQuarter >= 54 ? 1 : pxQuarter >= 27 ? 2 : 4
    const first = new Date(dayToIso(t0))
    let year = first.getUTCFullYear()
    let month = Math.floor(first.getUTCMonth() / 3) * 3 + 3
    if (month > 11) { month -= 12; year += 1 }
    for (let guard = 0; guard < 40; guard++) {
      const start = Date.UTC(year, month, 1) / 86_400_000
      if (start >= t1) break
      const xx = Math.round(x(start)) + 0.5
      back.push(<line key={`q${start}`} x1={xx} x2={xx} y1={mt - 4} y2={mt + plotH} stroke="var(--st-grid)" strokeOpacity={0.6} />)
      if ((month / 3) % labelEvery === 0 && xx > 18 && xx < plotW - 18) {
        back.push(<text key={`m${start}`} x={xx} y={H - 6} textAnchor="middle">{`${MONTHS_SHORT[month]} ${String(year).slice(2)}`}</text>)
      }
      month += 3
      if (month > 11) { month -= 12; year += 1 }
    }

    const stride = Math.max(1, Math.floor(line.length / (plotW * 2)))
    let d = ''
    line.forEach((p, i) => {
      if (i % stride !== 0 && i !== line.length - 1) return
      d += `${d ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`
    })
    const floor = mt + plotH
    const area = `${d}L${x(line[line.length - 1].t).toFixed(1)} ${floor}L${x(line[0].t).toFixed(1)} ${floor}Z`

    // Marken: Käufe unter dem Punkt (Spitze zeigt auf ihn), Verkäufe darüber
    const marks = marks0
      .map(m => {
        const s = MIN_SIZE + (MAX_SIZE - MIN_SIZE) * Math.sqrt(m.event.weight / maxWeight)
        const px = x(m.t)
        const py = y(m.v)
        const up = m.event.dir === 'up'
        const tip = up ? py + 2.5 : py - 2.5
        const base = up ? tip + s * 1.6 : tip - s * 1.6
        return { id: m.event.id, dir: m.event.dir, weight: m.event.weight, px, cy: (tip + base) / 2, s, path: `M${px} ${tip}L${px + s} ${base}L${px - s} ${base}Z` }
      })
      // Große zuerst zeichnen, damit kleine obenauf sichtbar bleiben
      .sort((a, b) => b.weight - a.weight)

    const last = line[line.length - 1]
    return { width, H, mt, plotW, plotH, x, y, line, back, d, area, marks, last }
  }, [size, history, events, days])

  const locate = (event: React.PointerEvent<SVGRectElement>) => {
    if (!scene) return
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect()
    if (!box) return
    const px = event.clientX - box.left
    const py = event.clientY - box.top
    // Marken im Umkreis haben Vorrang; liegen mehrere übereinander, zeigt der Hinweis alle
    const near = scene.marks
      .filter(m => Math.hypot(m.px - px, m.cy - py) <= Math.max(9, m.s + 3))
      .sort((a, b) => b.weight - a.weight)
    if (near.length) { setHover({ kind: 'events', ids: near.map(m => m.id), cx: event.clientX, cy: event.clientY }); return }
    let lo = 0
    let hi = scene.line.length - 1
    const t = scene.line[0].t + (px / Math.max(1, scene.plotW)) * (scene.line[hi].t - scene.line[0].t)
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (scene.line[mid].t < t) lo = mid
      else hi = mid
    }
    const index = Math.abs(scene.line[lo].t - t) <= Math.abs(scene.line[hi].t - t) ? lo : hi
    setHover({ kind: 'price', index, cx: event.clientX, cy: event.clientY })
  }

  const active = hover?.kind === 'events' ? new Set(hover.ids) : null
  const hoverPoint = scene && hover?.kind === 'price' ? scene.line[hover.index] : null

  return (
    <div ref={hostRef} className="st-tplot">
      {scene ? (
        <svg width={scene.width} height={scene.H} viewBox={`0 0 ${scene.width} ${scene.H}`} role="img" aria-label={ariaLabel}>
          {scene.back}
          <path d={scene.area} fill="var(--st-a)" fillOpacity={0.045} />
          <path d={scene.d} fill="none" stroke="var(--st-a)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
          {scene.marks.map(m => (
            <path
              key={m.id}
              d={m.path}
              fill={m.dir === 'up' ? 'var(--st-up)' : 'var(--st-down)'}
              fillOpacity={active ? (active.has(m.id) ? 1 : 0.35) : 0.85}
              stroke="var(--color-bg-card)"
              strokeWidth={1}
              strokeLinejoin="round"
            />
          ))}
          <circle cx={scene.x(scene.last.t)} cy={scene.y(scene.last.v)} r={3.5} fill="var(--st-a)" stroke="var(--color-bg-card)" strokeWidth={2} />
          {hoverPoint && (
            <g pointerEvents="none">
              <line x1={scene.x(hoverPoint.t)} x2={scene.x(hoverPoint.t)} y1={scene.mt - 4} y2={scene.mt + scene.plotH} stroke="var(--color-text-muted)" />
              <circle cx={scene.x(hoverPoint.t)} cy={scene.y(hoverPoint.v)} r={4} fill="var(--st-a)" stroke="var(--color-bg-card)" strokeWidth={2} />
            </g>
          )}
          <rect
            x={0} y={scene.mt - 4} width={scene.plotW} height={scene.plotH + 4}
            fill="transparent"
            onPointerEnter={locate}
            onPointerMove={locate}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      ) : (
        size.w > 0 && (
          <div className="absolute inset-0 flex items-center justify-center px-4 text-center text-xs text-theme-muted">
            {emptyText ?? 'Für diesen Zeitraum liegen keine Kurse vor.'}
          </div>
        )
      )}
      {hover && scene && (
        <FloatingTip x={hover.cx} y={hover.cy}>
          {hover.kind === 'price' ? (
            <>
              <div className="text-[11px] text-theme-muted">{dateDE(dayToIso(scene.line[hover.index].t))}</div>
              <div className="st-num whitespace-nowrap text-[13px] font-semibold text-theme-primary">{money(scene.line[hover.index].v, symbol)}</div>
            </>
          ) : (
            renderTip(hover.ids)
          )}
        </FloatingTip>
      )}
    </div>
  )
}
