// src/components/stock/StockTargetChart.tsx
// Kursziele im Bild: links der Kurs der letzten zwölf Monate mit jedem
// Kursziel, das ein Haus in dieser Zeit veröffentlicht hat (Punkt am Tag der
// Meldung), rechts der Fächer vom heutigen Kurs zu tiefstem, mittlerem und
// höchstem Kursziel in zwölf Monaten. Gleiche Sprache wie der Kurschart im
// Überblick: Linie im Hauptton, Achse rechts, Marken am Rand.
//
// Die Höhe kommt vom Kasten (flex), nicht vom Inhalt: Steht die Spalte daneben,
// füllt der Chart ihre Höhe.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import FloatingTip from './FloatingTip'
import { dateDE, dayToIso, isoToDay, money, MONTHS_SHORT, niceTicks, num, pct } from './format'
import './stock.css'

export interface PricePoint { date: string; close: number }
export interface TargetPoint {
  /** Tag der Meldung (ISO) */
  date: string
  target: number
  company: string
  analyst: string | null
  /** Kurs am Tag der Meldung */
  priceThen: number | null
  /** Voriges Kursziel desselben Hauses */
  previous: number | null
}
export interface TargetConsensus { low: number; high: number; mean: number; median: number | null }

interface Props {
  history: PricePoint[]
  price: number | null
  consensus: TargetConsensus | null
  targets: TargetPoint[]
  symbol: string
}

const HORIZON = 365
const TODAY = () => Math.floor(Date.now() / 86_400_000)

type Hover =
  | { kind: 'price'; index: number; cx: number; cy: number }
  | { kind: 'target'; index: number; cx: number; cy: number }
  | { kind: 'future'; cx: number; cy: number }

export default function StockTargetChart({ history, price, consensus, targets, symbol }: Props) {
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

    const pts = history
      .filter(p => typeof p.close === 'number' && Number.isFinite(p.close) && p.close > 0 && /^\d{4}-\d{2}-\d{2}/.test(p.date))
      .map(p => ({ t: isoToDay(p.date), v: p.close }))
      .sort((a, b) => a.t - b.t)
    const lastClose = pts.length ? pts[pts.length - 1] : null
    // Der Fächer beginnt beim Kurs von heute; die Linie endet dort ebenfalls
    const nowT = Math.max(lastClose?.t ?? 0, TODAY())
    const now = price ?? lastClose?.v ?? null
    if (now == null) return null
    if (price != null && lastClose && nowT > lastClose.t) pts.push({ t: nowT, v: price })
    else if (price != null && lastClose) pts[pts.length - 1] = { t: lastClose.t, v: price }

    const t0 = nowT - HORIZON
    const t1 = nowT + HORIZON
    const line = pts.filter(p => p.t >= t0)
    const dots = targets
      .map((target, index) => ({ index, t: isoToDay(target.date), v: target.target }))
      .filter(d => d.t >= t0 && d.t <= nowT && Number.isFinite(d.v) && d.v > 0)

    let lo = now
    let hi = now
    for (const p of line) { lo = Math.min(lo, p.v); hi = Math.max(hi, p.v) }
    for (const d of dots) { lo = Math.min(lo, d.v); hi = Math.max(hi, d.v) }
    if (consensus) { lo = Math.min(lo, consensus.low); hi = Math.max(hi, consensus.high) }
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.08
    lo -= pad
    hi += pad

    const mt = 22
    const mb = 20
    const plotH = H - mt - mb
    const ticks = niceTicks(lo, hi, plotH < 200 ? 3 : 4)
    const tickDigits = ticks.step < 1 ? 2 : 0
    const tags = consensus
      ? [
          { key: 'high', value: consensus.high, word: 'Hoch' },
          { key: 'mean', value: consensus.mean, word: 'Konsens' },
          { key: 'low', value: consensus.low, word: 'Tief' },
        ]
      : []
    const longest = Math.max(4, ...tags.map(t => num(t.value).length), ...ticks.ticks.map(v => num(v, tickDigits).length))
    const mr = Math.max(50, Math.round(longest * 6.4 + 16))
    const plotW = width - mr
    const x = (t: number) => ((t - t0) / (t1 - t0)) * plotW
    const y = (v: number) => mt + (1 - (v - lo) / (hi - lo)) * plotH
    const xNow = x(nowT)
    const yNow = y(now)

    // Marken am rechten Rand, bei Enge auseinandergeschoben
    const placed = tags.map(tag => ({ ...tag, line: y(tag.value), at: y(tag.value) }))
    placed.sort((a, b) => a.at - b.at)
    for (let i = 1; i < placed.length; i++) if (placed[i].at - placed[i - 1].at < 19) placed[i].at = placed[i - 1].at + 19
    const overflow = placed.length ? placed[placed.length - 1].at - (mt + plotH + 6) : 0
    if (overflow > 0) placed.forEach(tag => { tag.at -= overflow })

    const back: React.ReactNode[] = []
    const marks: React.ReactNode[] = []

    // Fläche der Erwartung leicht abgesetzt
    back.push(<rect key="future" x={xNow} y={mt - 8} width={plotW - xNow} height={plotH + 8} fill="var(--color-text-primary)" fillOpacity={0.025} />)

    for (const v of ticks.ticks) {
      const yy = Math.round(y(v)) + 0.5
      if (yy < mt - 6 || yy > mt + plotH + 1) continue
      back.push(<line key={`g${v}`} x1={0} x2={plotW} y1={yy} y2={yy} stroke="var(--st-grid)" />)
      if (placed.some(tag => Math.abs(tag.at - yy) < 13)) continue
      back.push(<text key={`t${v}`} x={plotW + 8} y={yy + 3.5}>{num(v, tickDigits)}</text>)
    }

    // Quartale als feine Linien, beschriftet so dicht, wie der Platz erlaubt
    const pxQuarter = plotW / ((t1 - t0) / 91.31)
    const labelEvery = pxQuarter >= 54 ? 1 : pxQuarter >= 27 ? 2 : 4
    const first = new Date(dayToIso(t0))
    let year = first.getUTCFullYear()
    let month = Math.floor(first.getUTCMonth() / 3) * 3 + 3
    if (month > 11) { month -= 12; year += 1 }
    for (let guard = 0; guard < 16; guard++) {
      const start = Date.UTC(year, month, 1) / 86_400_000
      if (start >= t1) break
      const xx = Math.round(x(start)) + 0.5
      back.push(<line key={`q${start}`} x1={xx} x2={xx} y1={mt - 8} y2={mt + plotH} stroke="var(--st-grid)" strokeOpacity={0.6} />)
      if ((month / 3) % labelEvery === 0 && xx > 18 && xx < plotW - 18) {
        back.push(<text key={`m${start}`} x={xx} y={H - 6} textAnchor="middle">{`${MONTHS_SHORT[month]} ${String(year).slice(2)}`}</text>)
      }
      month += 3
      if (month > 11) { month -= 12; year += 1 }
    }

    // Heute
    back.push(<line key="now" x1={Math.round(xNow) + 0.5} x2={Math.round(xNow) + 0.5} y1={mt - 8} y2={mt + plotH} stroke="var(--color-text-muted)" strokeDasharray="2 3" />)
    back.push(<text key="nowl" x={xNow - 6} y={11} textAnchor="end" className="st-capn">Letzte 12 Monate</text>)
    back.push(<text key="futl" x={xNow + 6} y={11} className="st-capn">{width >= 420 ? 'Kursziele für die nächsten 12 Monate' : 'In 12 Monaten'}</text>)

    // Fächer
    if (consensus) {
      const yHigh = y(consensus.high)
      const yLow = y(consensus.low)
      const yMean = y(consensus.mean)
      marks.push(
        <path key="fan" d={`M${xNow} ${yNow}L${plotW} ${yHigh}L${plotW} ${yLow}Z`} fill="var(--st-a)" fillOpacity={hover?.kind === 'future' ? 0.11 : 0.06} />,
        <path key="hl" d={`M${xNow} ${yNow}L${plotW} ${yHigh}M${xNow} ${yNow}L${plotW} ${yLow}`} fill="none" stroke="var(--st-c)" strokeWidth={1} strokeDasharray="3 3" />,
        <path key="mean" d={`M${xNow} ${yNow}L${plotW} ${yMean}`} fill="none" stroke="var(--st-a)" strokeWidth={1.5} strokeDasharray="5 4" />,
      )
      // Wörter an den Enden, nur wenn Platz ist
      if (width >= 460) {
        const byKey = Object.fromEntries(placed.map(tag => [tag.key, tag]))
        const gapAbove = byKey.mean && byKey.high ? byKey.mean.line - byKey.high.line : 99
        const gapBelow = byKey.mean && byKey.low ? byKey.low.line - byKey.mean.line : 99
        marks.push(<text key="wh" x={plotW - 6} y={yHigh - 6} textAnchor="end" className="st-capn">Hoch</text>)
        marks.push(<text key="wl" x={plotW - 6} y={yLow + 13} textAnchor="end" className="st-capn">Tief</text>)
        if (gapAbove >= 24) marks.push(<text key="wm" x={plotW - 6} y={yMean - 6} textAnchor="end" className="st-capn">Konsens</text>)
        else if (gapBelow >= 24) marks.push(<text key="wm" x={plotW - 6} y={yMean + 13} textAnchor="end" className="st-capn">Konsens</text>)
      }
      placed.forEach(tag => {
        const mean = tag.key === 'mean'
        if (Math.abs(tag.at - tag.line) > 1) {
          marks.push(<path key={`ld${tag.key}`} d={`M${plotW} ${tag.line}L${plotW + 5} ${tag.at}`} stroke="var(--st-c)" fill="none" />)
        }
        marks.push(
          <rect
            key={`tb${tag.key}`}
            x={plotW + 5} y={tag.at - 8.5} width={mr - 5} height={17} rx={4}
            fill={mean ? 'var(--st-a)' : 'var(--color-bg-card)'}
            stroke={mean ? 'none' : 'var(--color-border)'}
          />,
          <text key={`tt${tag.key}`} x={plotW + 5 + (mr - 5) / 2} y={tag.at + 3.6} textAnchor="middle" className={mean ? 'st-tag' : 'st-end'}>
            {num(tag.value)}
          </text>,
        )
      })
    }

    // Kurs
    if (line.length > 1) {
      const stride = Math.max(1, Math.floor(line.length / (plotW * 2)))
      let d = ''
      line.forEach((p, i) => {
        if (i % stride !== 0 && i !== line.length - 1) return
        d += `${d ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`
      })
      const floor = mt + plotH
      marks.push(<path key="area" d={`${d}L${x(line[line.length - 1].t).toFixed(1)} ${floor}L${x(line[0].t).toFixed(1)} ${floor}Z`} fill="var(--st-a)" fillOpacity={0.045} />)
      marks.push(<path key="price" d={d} fill="none" stroke="var(--st-a)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />)
    }

    // Kursziele der einzelnen Häuser
    dots.forEach(dot => {
      const active = hover?.kind === 'target' && hover.index === dot.index
      if (active) return
      marks.push(<circle key={`d${dot.index}`} cx={x(dot.t)} cy={y(dot.v)} r={2.75} fill="var(--st-b)" fillOpacity={0.7} />)
    })

    marks.push(<circle key="nowdot" cx={xNow} cy={yNow} r={4} fill="var(--st-a)" stroke="var(--color-bg-card)" strokeWidth={2} />)
    if (width >= 360) {
      // Kurs als Zahl neben dem Punkt, auf der Seite, von der die Linie nicht kommt
      const before = line.length > 1 ? line[Math.max(0, line.length - 8)].v : now
      const below = (before > now && yNow < mt + plotH - 16) || yNow < mt + 18
      marks.push(
        <text
          key="nowv" x={xNow - 8} y={below ? yNow + 16 : yNow - 9} textAnchor="end" className="st-end"
          stroke="var(--color-bg-card)" strokeWidth={3} strokeLinejoin="round" style={{ paintOrder: 'stroke' }}
        >
          {num(now)}
        </text>,
      )
    }

    return { width, H, mt, mb, plotW, plotH, x, y, xNow, yNow, now, line, dots, back, marks }
  }, [size, history, price, consensus, targets, hover])

  const locate = (event: React.PointerEvent<SVGRectElement>) => {
    if (!scene) return
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect()
    if (!box) return
    const px = event.clientX - box.left
    const py = event.clientY - box.top
    // Nächstes Kursziel im Umkreis von 10 px hat Vorrang
    let best: { index: number; distance: number } | null = null
    for (const dot of scene.dots) {
      const distance = Math.hypot(scene.x(dot.t) - px, scene.y(dot.v) - py)
      if (distance <= 10 && (!best || distance < best.distance)) best = { index: dot.index, distance }
    }
    if (best) { setHover({ kind: 'target', index: best.index, cx: event.clientX, cy: event.clientY }); return }
    if (px > scene.xNow + 2) {
      if (consensus) setHover({ kind: 'future', cx: event.clientX, cy: event.clientY })
      else setHover(null)
      return
    }
    if (!scene.line.length) { setHover(null); return }
    // Nächster Kurstag zur Zeigerposition
    let lo = 0
    let hi = scene.line.length - 1
    const t = scene.line[0].t + (px / Math.max(1, scene.xNow)) * (scene.line[scene.line.length - 1].t - scene.line[0].t)
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (scene.line[mid].t < t) lo = mid
      else hi = mid
    }
    const index = Math.abs(scene.line[lo].t - t) <= Math.abs(scene.line[hi].t - t) ? lo : hi
    setHover({ kind: 'price', index, cx: event.clientX, cy: event.clientY })
  }

  const aria = consensus
    ? `Kurs der letzten 12 Monate und Kursziele der Analysten: Konsens ${money(consensus.mean, symbol)}, Spanne ${money(consensus.low, symbol)} bis ${money(consensus.high, symbol)}`
    : 'Kurs der letzten 12 Monate mit den Kurszielen der Analysten'

  const change = (to: number, from: number | null | undefined) => (from ? ((to - from) / from) * 100 : null)
  const changeTag = (value: number | null) =>
    value == null ? null : <span className={`st-num text-[11.5px] font-medium ${value >= 0 ? 'st-up' : 'st-down'}`}>{pct(value, 1, true)}</span>

  let tip: React.ReactNode = null
  if (scene && hover) {
    if (hover.kind === 'price') {
      const point = scene.line[hover.index]
      tip = (
        <>
          <div className="text-[11px] text-theme-muted">{dateDE(dayToIso(point.t))}</div>
          <div className="st-num whitespace-nowrap text-[13px] font-semibold text-theme-primary">{money(point.v, symbol)}</div>
        </>
      )
    } else if (hover.kind === 'target') {
      const target = targets[hover.index]
      tip = (
        <>
          <div className="text-[11px] text-theme-muted">{dateDE(target.date)}{target.analyst ? ` · ${target.analyst}` : ''}</div>
          <div className="whitespace-nowrap text-[13px] font-semibold text-theme-primary">{target.company}</div>
          <div className="mt-0.5 flex justify-between gap-3.5 whitespace-nowrap">
            <span>Kursziel</span>
            <span className="st-num text-theme-primary">{money(target.target, symbol)}</span>
          </div>
          {target.priceThen != null && (
            <div className="flex justify-between gap-3.5 whitespace-nowrap">
              <span>Kurs am Tag</span>
              <span className="st-num text-theme-primary">{money(target.priceThen, symbol)}</span>
            </div>
          )}
          {target.previous != null && (
            <div className="flex justify-between gap-3.5 whitespace-nowrap">
              <span>Voriges Ziel</span>
              <span className="st-num text-theme-primary">{money(target.previous, symbol)}</span>
            </div>
          )}
        </>
      )
    } else if (consensus) {
      const rows: Array<[string, number]> = [['Höchstes', consensus.high], ['Konsens', consensus.mean], ...(consensus.median != null ? [['Median', consensus.median] as [string, number]] : []), ['Tiefstes', consensus.low]]
      tip = (
        <>
          <div className="text-[11px] text-theme-muted">Kursziele, Abstand zum Kurs von {money(scene.now, symbol)}</div>
          {rows.map(([name, value]) => (
            <div key={name} className="flex items-baseline justify-between gap-3.5 whitespace-nowrap">
              <span>{name}</span>
              <span className="flex items-baseline gap-2">
                <span className="st-num text-theme-primary">{money(value, symbol)}</span>
                {changeTag(change(value, scene.now))}
              </span>
            </div>
          ))}
        </>
      )
    }
  }

  const hoverPoint = scene && hover?.kind === 'price' ? scene.line[hover.index] : null
  const hoverDot = scene && hover?.kind === 'target' ? scene.dots.find(dot => dot.index === hover.index) : null

  return (
    <div ref={hostRef} className="st-tplot">
      {scene && (
        <svg width={scene.width} height={scene.H} viewBox={`0 0 ${scene.width} ${scene.H}`} role="img" aria-label={aria}>
          {scene.back}
          {scene.marks}
          {hoverPoint && (
            <g pointerEvents="none">
              <line x1={scene.x(hoverPoint.t)} x2={scene.x(hoverPoint.t)} y1={scene.mt - 8} y2={scene.mt + scene.plotH} stroke="var(--color-text-muted)" />
              <circle cx={scene.x(hoverPoint.t)} cy={scene.y(hoverPoint.v)} r={4} fill="var(--st-a)" stroke="var(--color-bg-card)" strokeWidth={2} />
            </g>
          )}
          {hoverDot && (
            <circle cx={scene.x(hoverDot.t)} cy={scene.y(hoverDot.v)} r={4.5} fill="var(--st-a)" stroke="var(--color-bg-card)" strokeWidth={2} pointerEvents="none" />
          )}
          <rect
            x={0} y={scene.mt - 8} width={scene.plotW} height={scene.plotH + 8}
            fill="transparent"
            onPointerEnter={locate}
            onPointerMove={locate}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      )}
      {tip && hover && <FloatingTip x={hover.cx} y={hover.cy}>{tip}</FloatingTip>}
    </div>
  )
}
