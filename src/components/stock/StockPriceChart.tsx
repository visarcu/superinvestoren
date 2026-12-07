// src/components/stock/StockPriceChart.tsx
// Kurschart der Aktienseite. Die Kurslinie ist neutral; darunter liegen drei
// Spuren auf derselben Zeitachse: Superinvestoren je Quartal (13F), Insider
// und Kongress je Handelstag. Käufe stehen oberhalb der Mitte, Verkäufe
// unterhalb. Ein Klick auf eine Marke wählt sie für die Spalte daneben aus.
//
// Das Depot nutzt weiter WorkingStockChart (mit Kauf- und Verkaufsmarken).
'use client'

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowsPointingInIcon, ArrowsPointingOutIcon, ShareIcon } from '@heroicons/react/24/outline'
import { detectTickerCurrency, fmpPriceToTickerCurrency } from '@/lib/fmp'
import { currencySymbol } from '@/lib/displayFormat'
import { FourMark, Tri } from './Marks'
import {
  amountRangeDE, big, clamp, dateDE, daySpanDE, dayToIso, isoToDay, money, MONTHS_SHORT, niceTicks, num, pct, WEEKDAYS_SHORT,
} from './format'
import type { CongressDay, InsiderDay, SmartMoneyModel, SmartSelection } from './smartMoneyModel'
import './stock.css'

interface PricePoint {
  date: string
  close: number
}

interface Props {
  ticker: string
  companyName?: string | null
  /** Schlusskurse in der Handelswährung des Tickers (Londoner Titel in Pfund) */
  data: PricePoint[]
  /** Kurs der Kopfzeile: der letzte Chartpunkt zeigt denselben Wert */
  livePrice?: number | null
  previousClose?: number | null
  week52High?: number | null
  week52Low?: number | null
  ipoYear?: string | null
  model: SmartMoneyModel
  selection: SmartSelection
  onSelect: (next: SmartSelection) => void
  /** Höhe der Spalte daneben; steht sie neben dem Chart, füllt der Chart sie aus */
  matchHeight?: number | null
  /** Reiner Kurschart (ETF-Seite): ohne Quartalsteilung der 13F-Meldungen und ohne Zeile zu den Spuren */
  plain?: boolean
}

type RangeId = '1T' | '5T' | '1M' | '3M' | '6M' | 'YTD' | '1J' | '5J' | '10J' | 'MAX'
type LaneId = 'sup' | 'ins' | 'con'
interface Point { t: number; c: number; label?: string }

const RANGES: Array<[RangeId, string]> = [
  ['1T', '1T'], ['5T', '5T'], ['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['YTD', 'YTD'], ['1J', '1J'], ['5J', '5J'], ['10J', '10J'], ['MAX', 'Max'],
]
const RANGE_DAYS: Partial<Record<RangeId, number>> = { '1M': 31, '3M': 92, '6M': 183, '1J': 366, '5J': 1827, '10J': 3653 }
const LANE_CAPTION: Record<LaneId, string> = { sup: 'SUPERINVESTOREN', ins: 'INSIDER', con: 'KONGRESS' }
const LANE_LABEL: Record<LaneId, string> = { sup: 'Superinvestoren', ins: 'Insider', con: 'Kongress' }
const LANE_ORDER: LaneId[] = ['sup', 'ins', 'con']
const LANE_HEIGHT = 40
const BENCHMARK_SYMBOL = '^GSPC'
const BENCHMARK_LABEL = 'S&P 500'

interface QuarterHit { lane: 'sup'; x0: number; x1: number; key: string; label: string; buys: number; sells: number }
interface BucketHit<T> { lane: 'ins' | 'con'; cx: number; from: number; to: number; buys: T[]; sells: T[] }
type Hit = QuarterHit | BucketHit<InsiderDay> | BucketHit<CongressDay>

interface Hover { index: number; clientX: number; clientY: number; hit: Hit | null }

function rangeText(range: RangeId, ipoYear?: string | null): string {
  switch (range) {
    case '1T': return 'heute'
    case '5T': return 'in 5 Handelstagen'
    case '1M': return 'in 1 Monat'
    case '3M': return 'in 3 Monaten'
    case '6M': return 'in 6 Monaten'
    case 'YTD': return 'seit Jahresbeginn'
    case '1J': return 'in 1 Jahr'
    case '5J': return 'in 5 Jahren'
    case '10J': return 'in 10 Jahren'
    default: return ipoYear ? `seit dem Börsengang ${ipoYear}` : 'seit Beginn der Daten'
  }
}

export default function StockPriceChart({
  ticker, companyName, data, livePrice, previousClose, week52High, week52Low, ipoYear, model, selection, onSelect, matchHeight, plain = false,
}: Props) {
  const [range, setRange] = useState<RangeId>('1J')
  const [mode, setMode] = useState<'price' | 'perf'>('price')
  const [layers, setLayers] = useState<Record<LaneId, boolean>>({ sup: true, ins: true, con: true })
  const [showMA, setShowMA] = useState(false)
  const [show52, setShow52] = useState(false)
  const [showBench, setShowBench] = useState(false)
  const [width, setWidth] = useState(0)
  const [plotBase, setPlotBase] = useState<number | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [intraday, setIntraday] = useState<{ day: string; points: Point[] } | null>(null)
  const [intradayState, setIntradayState] = useState<'idle' | 'loading' | 'ready' | 'empty'>('idle')
  const [bench, setBench] = useState<Point[] | null>(null)
  const [benchState, setBenchState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [mounted, setMounted] = useState(false)

  const colRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)

  const symbol = useMemo(() => currencySymbol(detectTickerCurrency(ticker)), [ticker])

  useEffect(() => setMounted(true), [])

  // Tageskurse aufsteigend; der letzte Punkt trägt den Kurs der Kopfzeile, wenn
  // er von heute oder gestern stammt (sonst stünden zwei verschiedene Kurse da).
  const points = useMemo((): Point[] => {
    const list = data
      .filter(d => typeof d.close === 'number' && d.close > 0 && d.date)
      .map(d => ({ t: isoToDay(d.date), c: d.close }))
      .sort((a, b) => a.t - b.t)
    if (list.length && typeof livePrice === 'number' && livePrice > 0) {
      const today = Math.floor(Date.now() / 86_400_000)
      const last = list[list.length - 1]
      if (last.t >= today - 1) list[list.length - 1] = { t: last.t, c: livePrice }
    }
    return list
  }, [data, livePrice])
  const lastDay = points.length ? points[points.length - 1].t : 0

  // Breite der Zeichenfläche
  useEffect(() => {
    const node = hostRef.current
    if (!node) return
    const update = () => setWidth(Math.floor(node.clientWidth))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  // Tagesverlauf erst laden, wenn 1T gewählt wird
  useEffect(() => {
    if (range !== '1T') return
    let cancelled = false
    setIntradayState('loading')
    fetch(`/api/intraday/${ticker}`)
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (cancelled) return
        const rows: Array<{ date: string; close: number }> = Array.isArray(json?.intraday) ? json.intraday : []
        const list = rows
          .filter(row => typeof row.close === 'number' && row.close > 0 && typeof row.date === 'string')
          .map((row, index) => ({
            t: index,
            c: fmpPriceToTickerCurrency(ticker, row.close),
            label: row.date.includes(' ') ? row.date.split(' ')[1].slice(0, 5) : row.date,
          }))
        setIntraday({ day: json?.tradingDate || (rows[0]?.date ?? '').slice(0, 10), points: list })
        setIntradayState(list.length > 1 ? 'ready' : 'empty')
      })
      .catch(() => { if (!cancelled) setIntradayState('empty') })
    return () => { cancelled = true }
  }, [range, ticker])

  // Andere Aktie: Tagesverlauf und Vergleich gehören zur vorigen
  const benchRequested = useRef<string | null>(null)
  useEffect(() => {
    benchRequested.current = null
    setBench(null)
    setBenchState('idle')
    setIntraday(null)
    setIntradayState('idle')
    setHover(null)
  }, [ticker])

  // S&P 500 erst beim Einschalten laden, je Aktie einmal
  useEffect(() => {
    if (!showBench || !points.length || benchRequested.current === ticker) return
    benchRequested.current = ticker
    const requested = ticker
    setBenchState('loading')
    const from = dayToIso(points[0].t - 7)
    fetch(`/api/historical/${encodeURIComponent(BENCHMARK_SYMBOL)}?from=${from}`)
      .then(res => { if (!res.ok) throw new Error(String(res.status)); return res.json() })
      .then(json => {
        if (benchRequested.current !== requested) return
        const list: Point[] = (Array.isArray(json?.historical) ? json.historical : [])
          .filter((row: any) => typeof row?.close === 'number' && row.close > 0 && row.date)
          .map((row: any) => ({ t: isoToDay(row.date), c: row.close }))
          .sort((a: Point, b: Point) => a.t - b.t)
        setBench(list)
        setBenchState(list.length ? 'ready' : 'error')
      })
      .catch(() => {
        if (benchRequested.current !== requested) return
        benchRequested.current = null
        setBenchState('error')
      })
  }, [showBench, points, ticker])

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === colRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const isIntraday = range === '1T'
  const visible = useMemo((): Point[] => {
    if (isIntraday) return intraday?.points ?? []
    if (!points.length) return []
    if (range === '5T') return points.slice(-5)
    const span = RANGE_DAYS[range]
    let from = 0
    if (span) from = lastDay - span
    else if (range === 'YTD') from = Date.UTC(new Date(lastDay * 86_400_000).getUTCFullYear(), 0, 1) / 86_400_000
    const list = points.filter(p => p.t >= from)
    return list.length > 1 ? list : points.slice(-10)
  }, [isIntraday, intraday, points, range, lastDay])

  // Ohne jede Meldung (viele Aktien außerhalb der USA) entfallen die Spuren ganz
  const hasEvents = model.quarters.length + model.insider.length + model.congress.length > 0
  const lanes = useMemo(
    () => (isIntraday || !hasEvents ? [] : LANE_ORDER.filter(id => layers[id])),
    [isIntraday, hasEvents, layers],
  )

  // Höhe der Kursfläche: neben der rechten Spalte so hoch wie diese, sonst fest.
  // Ausgeblendete Spuren geben ihre Höhe an den Kurs ab, damit nichts springt.
  const small = width > 0 && width < 560
  useLayoutEffect(() => {
    const col = colRef.current
    const host = hostRef.current
    if (!col || !host) return
    const fixed = 18 + 10 + 3 * LANE_HEIGHT + 20
    const other = col.offsetHeight - host.offsetHeight
    let next: number | null = null
    if (isFullscreen) next = Math.max(240, window.innerHeight - other - fixed)
    else if (matchHeight && !small) next = clamp(matchHeight - other - fixed, 230, 400)
    setPlotBase(prev => (prev === next || (prev !== null && next !== null && Math.abs(prev - next) < 1) ? prev : next))
  }, [matchHeight, small, isFullscreen, width, range, mode])
  const plotH = (plotBase ?? (small ? 176 : 264)) + (3 - lanes.length) * LANE_HEIGHT

  const perfMode = mode === 'perf'
  const benchOn = showBench && perfMode && !isIntraday && benchState === 'ready' && !!bench?.length

  const scene = useMemo(() => {
    if (width < 120 || visible.length < 2) return null
    const pts = visible
    const base = isIntraday && typeof previousClose === 'number' && previousClose > 0 ? previousClose : pts[0].c
    const value = (c: number) => (perfMode ? (c / base - 1) * 100 : c)
    const values = pts.map(p => value(p.c))
    const last = pts[pts.length - 1]
    const perf = (last.c / base - 1) * 100
    const t0 = pts[0].t
    const t1 = last.t

    // Gleitender Durchschnitt über 50 Handelstage, aus der ganzen Reihe gerechnet
    let ma: Array<number | null> = []
    if (showMA && !perfMode && !isIntraday) {
      const start = points.findIndex(p => p.t === t0)
      if (start >= 0) {
        let sum = 0
        const window: number[] = []
        const all: Array<number | null> = []
        for (let i = 0; i < points.length; i++) {
          window.push(points[i].c); sum += points[i].c
          if (window.length > 50) sum -= window.shift() as number
          all.push(window.length === 50 ? sum / 50 : null)
        }
        ma = all.slice(start, start + pts.length)
      }
    }

    // Vergleichslinie: letzter Indexschluss am oder vor dem Tag, gleiche Basis wie die Aktie
    let benchValues: Array<number | null> = []
    let benchPerf: number | null = null
    if (benchOn && bench) {
      let j = -1
      let benchBase: number | null = null
      benchValues = pts.map(p => {
        while (j + 1 < bench.length && bench[j + 1].t <= p.t) j++
        const close = j >= 0 ? bench[j].c : null
        if (close !== null && benchBase === null) benchBase = close
        return close !== null && benchBase ? (close / benchBase - 1) * 100 : null
      })
      const lastBench = benchValues[benchValues.length - 1]
      benchPerf = typeof lastBench === 'number' ? lastBench : null
    }

    let lo = Math.min(...values)
    let hi = Math.max(...values)
    for (const v of ma) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
    for (const v of benchValues) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
    const lines52: Array<{ v: number; label: string }> = []
    if (show52 && !perfMode && !isIntraday) {
      if (week52High) lines52.push({ v: week52High, label: `52 Wochen Hoch ${num(week52High)}` })
      if (week52Low) lines52.push({ v: week52Low, label: `52 Wochen Tief ${num(week52Low)}` })
      for (const line of lines52) { lo = Math.min(lo, line.v); hi = Math.max(hi, line.v) }
    }
    if (perfMode) { lo = Math.min(lo, 0); hi = Math.max(hi, 0) }
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.08
    lo -= pad; hi += pad

    const W = width
    const mr = small ? 50 : 60
    const mt = 18
    const plotW = W - mr
    const x = (t: number) => (t1 === t0 ? plotW / 2 : ((t - t0) / (t1 - t0)) * plotW)
    const y = (v: number) => mt + (1 - (v - lo) / (hi - lo)) * plotH
    const lanesTop = mt + plotH + 10
    const lanesBottom = lanesTop + lanes.length * LANE_HEIGHT
    const axisY = lanesBottom
    const H = axisY + 20
    const yLast = y(values[values.length - 1])
    const days = t1 - t0
    const pxQuarter = isIntraday ? 0 : plotW / Math.max(days / 91.31, 0.01)

    const back: React.ReactNode[] = []
    const marks: React.ReactNode[] = []
    const hits: Hit[] = []
    const laneBox: Partial<Record<LaneId, { top: number; bottom: number }>> = {}

    // Raster und Preisachse
    const yTicks = niceTicks(lo, hi, small ? 3 : 4)
    for (const v of yTicks.ticks) {
      const yy = Math.round(y(v)) + 0.5
      const zero = perfMode && v === 0
      back.push(<line key={`g${v}`} x1={0} x2={plotW} y1={yy} y2={yy} stroke={zero ? 'var(--color-text-muted)' : 'var(--st-grid)'} strokeOpacity={zero ? 0.45 : 1} />)
      if (Math.abs(yy - yLast) < 14) continue
      const label = perfMode ? `${num(v, yTicks.step < 1 ? 1 : 0, true)} %` : num(v, yTicks.step < 1 ? 2 : 0)
      back.push(<text key={`t${v}`} x={plotW + 8} y={yy + 3.5}>{label}</text>)
    }

    // Bahnen der Spuren
    lanes.forEach((id, index) => {
      const top = lanesTop + index * LANE_HEIGHT
      laneBox[id] = { top: top + 12, bottom: top + LANE_HEIGHT }
      back.push(<rect key={`lane-${id}`} x={0} y={top + 14} width={plotW} height={24} rx={4} fill="var(--st-track)" />)
    })

    // Quartalsgrenzen: 13F ist quartalsgenau, deshalb teilt das Quartal den Chart
    if (!plain && !isIntraday && pxQuarter >= 30 && days > 40) {
      const first = new Date(t0 * 86_400_000)
      let year = first.getUTCFullYear()
      let quarter = Math.floor(first.getUTCMonth() / 3)
      for (let guard = 0; guard < 80; guard++) {
        const start = Date.UTC(year, quarter * 3, 1) / 86_400_000
        const end = Date.UTC(year, quarter * 3 + 3, 0) / 86_400_000
        if (start > t1) break
        const xa = x(Math.max(start, t0))
        const xb = x(Math.min(end + 1, t1))
        if (start > t0) {
          const xx = Math.round(xa) + 0.5
          back.push(<line key={`q${year}-${quarter}`} x1={xx} x2={xx} y1={mt - 6} y2={lanes.length ? lanesBottom - 2 : mt + plotH} stroke="var(--st-grid)" />)
        }
        if (pxQuarter >= 70 && xb - xa >= 64) {
          const cx = (xa + xb) / 2
          back.push(
            <g key={`ql${year}-${quarter}`} transform={`translate(${Math.round(cx - 24)}, 2)`}>
              <FourMark only={quarter + 1} size={8} y={0.5} on="var(--color-text-muted)" />
              <text x={13} y={8}>{`Q${quarter + 1} ${String(year).slice(2)}`}</text>
            </g>,
          )
        }
        quarter += 1
        if (quarter > 3) { quarter = 0; year += 1 }
      }
    }

    // Kurslinie, für lange Zeiträume ausgedünnt (mehr Punkte als Pixel bringen nichts)
    const stride = Math.max(1, Math.floor(pts.length / (plotW * 2)))
    let line = ''
    for (let i = 0; i < pts.length; i++) {
      if (i % stride !== 0 && i !== pts.length - 1) continue
      line += `${line ? 'L' : 'M'}${x(pts[i].t).toFixed(1)} ${y(values[i]).toFixed(1)}`
    }
    const floor = perfMode ? y(0) : mt + plotH
    marks.push(<path key="area" d={`${line}L${x(t1).toFixed(1)} ${floor.toFixed(1)}L${x(t0).toFixed(1)} ${floor.toFixed(1)}Z`} fill="var(--st-a)" fillOpacity={0.045} />)

    lines52.forEach((l52, index) => {
      const yy = Math.round(y(l52.v)) + 0.5
      marks.push(<line key={`w${index}`} x1={0} x2={plotW} y1={yy} y2={yy} stroke="var(--st-c)" />)
      marks.push(<text key={`wl${index}`} x={4} y={index === 0 ? yy - 5 : yy + 12} className="st-capn">{l52.label}</text>)
    })
    if (benchValues.length) {
      let d = ''
      benchValues.forEach((v, i) => { if (v != null && (i % stride === 0 || i === pts.length - 1)) d += `${d ? 'L' : 'M'}${x(pts[i].t).toFixed(1)} ${y(v).toFixed(1)}` })
      marks.push(<path key="bench" d={d} fill="none" stroke="var(--st-c)" strokeWidth={1.5} strokeLinejoin="round" />)
    }
    if (ma.length) {
      let d = ''
      ma.forEach((v, i) => { if (v != null && (i % stride === 0 || i === pts.length - 1)) d += `${d ? 'L' : 'M'}${x(pts[i].t).toFixed(1)} ${y(v).toFixed(1)}` })
      if (d) marks.push(<path key="ma" d={d} fill="none" stroke="var(--st-b)" strokeWidth={1.25} strokeLinejoin="round" />)
    }
    marks.push(<path key="line" d={line} fill="none" stroke="var(--st-a)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />)
    marks.push(<circle key="end" cx={x(t1)} cy={yLast} r={4} fill="var(--st-a)" stroke="var(--color-bg-card)" strokeWidth={2} />)
    marks.push(<rect key="tagbox" x={plotW + 5} y={yLast - 8.5} width={mr - 5} height={17} rx={4} fill="var(--st-a)" />)
    marks.push(
      <text key="tag" x={plotW + 5 + (mr - 5) / 2} y={yLast + 3.6} textAnchor="middle" className="st-tag">
        {perfMode ? `${num(perf, 1, true)} %` : num(last.c)}
      </text>,
    )

    // Spuren: oberhalb der Mitte Käufe, unterhalb Verkäufe
    lanes.forEach((id, index) => {
      const top = lanesTop + index * LANE_HEIGHT
      const mid = top + 26
      let buys = 0
      let sells = 0

      if (id === 'sup') {
        const byYear = pxQuarter < 7
        const groups = new Map<string, { key: string; a: number; b: number; buys: number; sells: number; lastKey: string; label: string }>()
        for (const group of model.quarters) {
          if (group.end < t0 || group.start > t1) continue
          const key = byYear ? String(group.year) : group.key
          const a = Math.max(group.start, t0)
          const b = Math.min(group.end + 1, t1)
          const entry = groups.get(key) ?? { key, a, b, buys: 0, sells: 0, lastKey: group.key, label: byYear ? String(group.year) : `Q${group.quarter} ${group.year}` }
          entry.a = Math.min(entry.a, a); entry.b = Math.max(entry.b, b)
          entry.buys += group.buys; entry.sells += group.sells; entry.lastKey = group.key
          groups.set(key, entry)
        }
        const list = Array.from(groups.values())
        const maxCount = Math.max(1, ...list.map(g => Math.max(g.buys, g.sells)))
        for (const group of list) {
          const xa = x(group.a)
          const xb = x(group.b)
          if (xb - xa < 3) continue
          buys += group.buys; sells += group.sells
          const cx = (xa + xb) / 2
          const bw = clamp((xb - xa) * 0.3, 2.5, 14)
          const up = group.buys ? Math.max(1.5, (group.buys / maxCount) * 9.5) : 0
          const down = group.sells ? Math.max(1.5, (group.sells / maxCount) * 9.5) : 0
          const withNumbers = xb - xa >= 46
          const bx = withNumbers ? cx - bw / 2 - 5 : cx - bw / 2
          const radius = Math.min(1.5, bw / 2)
          if (up) marks.push(<rect key={`su${group.key}`} x={bx} y={mid - 1 - up} width={bw} height={up} rx={radius} fill="var(--st-up)" />)
          if (down) marks.push(<rect key={`sd${group.key}`} x={bx} y={mid + 1} width={bw} height={down} rx={radius} fill="var(--st-down)" />)
          if (withNumbers) {
            marks.push(<text key={`sb${group.key}`} x={bx + bw + 4} y={mid - 2} className="st-cnt">{group.buys}</text>)
            marks.push(<text key={`ss${group.key}`} x={bx + bw + 4} y={mid + 9.5} className="st-cnt">{group.sells}</text>)
          }
          if (!byYear && selection.sup === group.lastKey) {
            marks.push(<rect key={`sx${group.key}`} x={xa + 2} y={top + 15.5} width={Math.max(4, xb - xa - 4)} height={21} rx={4} fill="none" stroke="var(--color-text-muted)" />)
          }
          hits.push({ lane: 'sup', x0: xa, x1: xb, key: group.lastKey, label: group.label, buys: group.buys, sells: group.sells })
        }
        // Laufendes Quartal: 13F-Meldungen folgen bis 45 Tage nach Quartalsende
        const lastQuarter = model.quarters[model.quarters.length - 1]
        if (lastQuarter && lastQuarter.end < t1) {
          const xa = x(Math.max(lastQuarter.end + 1, t0))
          if (plotW - xa >= 70) marks.push(<text key="pending" x={(xa + plotW) / 2} y={mid + 3.5} textAnchor="middle" className="st-capn">13F folgt</text>)
        }
      } else {
        const source: Array<InsiderDay | CongressDay> = id === 'ins' ? model.insider : model.congress
        const amount = (event: InsiderDay | CongressDay) => ('valueUsd' in event ? event.valueUsd : event.amountMidUsd)
        const tiers = id === 'ins' ? [1e6, 1e7] : [15e3, 1e5]
        const buckets = new Map<number, { cx: number; from: number; to: number; buys: Array<InsiderDay | CongressDay>; sells: Array<InsiderDay | CongressDay> }>()
        for (const event of source) {
          if (event.day < t0 || event.day > t1) continue
          const key = Math.round(x(event.day) / 8)
          const bucket = buckets.get(key) ?? { cx: clamp(key * 8, 4, plotW - 4), from: event.day, to: event.day, buys: [], sells: [] }
          ;(event.action === 'buy' ? bucket.buys : bucket.sells).push(event)
          bucket.from = Math.min(bucket.from, event.day); bucket.to = Math.max(bucket.to, event.day)
          buckets.set(key, bucket)
        }
        const picked = id === 'ins' ? selection.ins : selection.con
        buckets.forEach((bucket, key) => {
          for (const side of ['buys', 'sells'] as const) {
            const events = bucket[side]
            if (!events.length) continue
            if (side === 'buys') buys += events.length; else sells += events.length
            const total = events.reduce((sum, event) => sum + amount(event), 0)
            const r = total < tiers[0] ? 3.2 : total < tiers[1] ? 4.3 : 5.6
            const cy = side === 'buys' ? mid - 5.5 : mid + 5.5
            const d = side === 'buys'
              ? `M${bucket.cx} ${cy - r}L${bucket.cx + r} ${cy + r * 0.75}H${bucket.cx - r}Z`
              : `M${bucket.cx} ${cy + r}L${bucket.cx + r} ${cy - r * 0.75}H${bucket.cx - r}Z`
            marks.push(<path key={`${id}${key}${side}`} d={d} fill={side === 'buys' ? 'var(--st-up)' : 'var(--st-down)'} stroke="var(--st-track)" strokeWidth={1} paintOrder="stroke" />)
          }
          if (picked && picked.from === bucket.from && picked.to === bucket.to) {
            marks.push(<rect key={`${id}${key}x`} x={bucket.cx - 9} y={top + 15.5} width={18} height={21} rx={4} fill="none" stroke="var(--color-text-muted)" />)
          }
          hits.push({ lane: id, cx: bucket.cx, from: bucket.from, to: bucket.to, buys: bucket.buys, sells: bucket.sells } as Hit)
        })
      }

      marks.push(
        <text key={`cap-${id}`} x={0} y={top + 9} className="st-cap">
          {LANE_CAPTION[id]}
          <tspan className="st-capn" dx={8}>
            {buys + sells === 0 ? 'keine Meldung im Zeitraum' : `${buys} ${buys === 1 ? 'Kauf' : 'Käufe'} · ${sells} ${sells === 1 ? 'Verkauf' : 'Verkäufe'}`}
          </tspan>
        </text>,
      )
    })

    // Zeitachse
    const ticks: Array<{ x: number; label: string }> = []
    const shortDate = (day: number) => { const iso = dayToIso(day); return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` }
    if (isIntraday) {
      for (const p of pts) if (p.label && p.label.endsWith(':00')) ticks.push({ x: x(p.t), label: p.label })
    } else if (range === '5T') {
      for (const p of pts) ticks.push({ x: x(p.t), label: shortDate(p.t) })
    } else if (days <= 45) {
      for (let day = t0; day <= t1; day++) if (new Date(day * 86_400_000).getUTCDay() === 1) ticks.push({ x: x(day), label: shortDate(day) })
    } else {
      const first = new Date(t0 * 86_400_000)
      const monthly = days <= 800
      const yearStep = days <= 5000 ? 1 : 5
      let year = first.getUTCFullYear()
      let month = monthly ? first.getUTCMonth() : 0
      for (let guard = 0; guard < 400; guard++) {
        const day = Date.UTC(year, month, 1) / 86_400_000
        if (day > t1) break
        if (day >= t0 && (monthly || year % yearStep === 0)) {
          ticks.push({ x: x(day), label: monthly ? (month === 0 ? `Jan ${String(year).slice(2)}` : MONTHS_SHORT[month]) : String(year) })
        }
        if (monthly) { month += 1; if (month > 11) { month = 0; year += 1 } } else year += 1
      }
    }
    let lastRight = -1e9
    for (const tick of ticks) {
      const w = tick.label.length * 6.4
      const cx = clamp(tick.x, w / 2, plotW - w / 2)
      if (cx - w / 2 < lastRight + 12) continue
      lastRight = cx + w / 2
      back.push(<text key={`x${tick.label}${Math.round(cx)}`} x={cx} y={axisY + 14} textAnchor="middle">{tick.label}</text>)
    }

    const locate = (mx: number, my: number): { index: number; hit: Hit | null } => {
      const tt = t0 + (clamp(mx, 0, plotW) / plotW) * (t1 - t0)
      let a = 0
      let b = pts.length - 1
      while (b - a > 1) { const m = (a + b) >> 1; if (pts[m].t < tt) a = m; else b = m }
      let index = Math.abs(pts[a].t - tt) <= Math.abs(pts[b].t - tt) ? a : b
      let hit: Hit | null = null
      for (const id of lanes) {
        const box = laneBox[id]
        if (!box || my < box.top || my > box.bottom) continue
        let best = 1e9
        for (const candidate of hits) {
          if (candidate.lane !== id) continue
          if (candidate.lane === 'sup') { if (mx >= candidate.x0 && mx <= candidate.x1) hit = candidate } else {
            const distance = Math.abs(candidate.cx - mx)
            if (distance <= 10 && distance < best) { best = distance; hit = candidate }
          }
        }
      }
      // Fadenkreuz auf den Tag der Marke, damit Datum und Meldung zusammenpassen
      if (hit && hit.lane !== 'sup') {
        let best = 1e9
        const target = hit.to
        pts.forEach((p, j) => { const distance = Math.abs(p.t - target); if (distance < best) { best = distance; index = j } })
      }
      return { index, hit }
    }

    return { W, H, plotW, mt, axisY, pts, values, base, perf, benchPerf, x, y, back, marks, locate }
  }, [width, visible, isIntraday, previousClose, perfMode, showMA, points, benchOn, bench, show52, week52High, week52Low, small, plotH, lanes, model, selection, range, plain])

  // Hinweis am Zeiger nach dem Zeichnen an den Rand anpassen
  useLayoutEffect(() => {
    const tip = tipRef.current
    if (!tip || !hover) return
    const box = tip.getBoundingClientRect()
    let left = hover.clientX + 14
    if (left + box.width > window.innerWidth - 8) left = hover.clientX - box.width - 14
    left = clamp(left, 8, Math.max(8, window.innerWidth - box.width - 8))
    let top = hover.clientY - box.height - 12
    if (top < 8) top = hover.clientY + 16
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
  }, [hover])

  const pointer = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!scene || !svgRef.current) return
    const box = svgRef.current.getBoundingClientRect()
    const { index, hit } = scene.locate(event.clientX - box.left, event.clientY - box.top)
    setHover({ index, clientX: event.clientX, clientY: event.clientY, hit })
  }
  const click = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!scene || !svgRef.current) return
    const box = svgRef.current.getBoundingClientRect()
    const { hit } = scene.locate(event.clientX - box.left, event.clientY - box.top)
    if (!hit) return
    if (hit.lane === 'sup') onSelect({ ...selection, sup: selection.sup === hit.key ? null : hit.key })
    else if (hit.lane === 'ins') onSelect({ ...selection, ins: selection.ins?.from === hit.from && selection.ins?.to === hit.to ? null : { from: hit.from, to: hit.to } })
    else onSelect({ ...selection, con: selection.con?.from === hit.from && selection.con?.to === hit.to ? null : { from: hit.from, to: hit.to } })
  }

  const toggleFullscreen = async () => {
    const node = colRef.current
    if (!node) return
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await node.requestFullscreen?.()
    } catch { /* Vollbild ist nicht überall erlaubt */ }
  }

  const hoverPoint = scene && hover ? scene.pts[Math.min(hover.index, scene.pts.length - 1)] : null
  const hoverValue = scene && hover ? scene.values[Math.min(hover.index, scene.values.length - 1)] : null
  const hoverChange = scene && hoverPoint ? (hoverPoint.c / scene.base - 1) * 100 : 0
  const anyLayer = layers.sup || layers.ins || layers.con

  return (
    <div ref={colRef} className={`st-chartcol ${isFullscreen ? 'bg-theme-card p-6' : ''}`}>
      <div className="st-perf flex min-w-0 flex-wrap items-baseline gap-x-2">
        {scene ? (
          <>
            <b className={`st-num whitespace-nowrap text-[17px] font-semibold tracking-tight ${scene.perf >= 0 ? 'st-up' : 'st-down'}`}>
              {pct(scene.perf, isIntraday || range === '5T' ? 2 : 1, true)}
            </b>
            <span className="whitespace-nowrap text-xs text-theme-muted">{rangeText(range, ipoYear)}</span>
            {benchOn && scene.benchPerf !== null && (
              <span className="whitespace-nowrap text-xs text-theme-muted">
                {BENCHMARK_LABEL} <span className="st-num">{pct(scene.benchPerf, 1, true)}</span>, Vorsprung{' '}
                <span className={`st-num font-medium ${scene.perf - scene.benchPerf >= 0 ? 'st-up' : 'st-down'}`}>{num(scene.perf - scene.benchPerf, 1, true)}{' '}PP</span>
              </span>
            )}
          </>
        ) : (
          <span className="text-xs text-theme-muted">{isIntraday && intradayState === 'loading' ? 'Tagesverlauf lädt' : 'Kursverlauf'}</span>
        )}
      </div>

      <div className="st-ranges flex min-w-0 max-w-full items-center gap-1.5">
        <div className="st-seg st-seg--mono st-seg--scroll min-w-0" role="group" aria-label="Zeitraum">
          {RANGES.map(([id, label]) => (
            <button key={id} type="button" className="st-num" aria-pressed={range === id} onClick={() => { setRange(id); setHover(null) }}>{label}</button>
          ))}
        </div>
        {model.quarters.length > 0 && (
          <a
            href={`/api/og/smart-money/${ticker}`}
            target="_blank"
            rel="noopener noreferrer"
            title="Chart als Bild teilen"
            aria-label="Chart als Bild teilen"
            className="hidden h-[30px] w-[30px] flex-none items-center justify-center rounded-lg border border-theme text-theme-muted transition-colors hover:text-theme-primary sm:flex"
          >
            <ShareIcon className="h-3.5 w-3.5" />
          </a>
        )}
        <button
          type="button"
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Vollbild verlassen' : 'Vollbild'}
          aria-label={isFullscreen ? 'Vollbild verlassen' : 'Vollbild'}
          className="hidden h-[30px] w-[30px] flex-none items-center justify-center rounded-lg border border-theme text-theme-muted transition-colors hover:text-theme-primary sm:flex"
        >
          {isFullscreen ? <ArrowsPointingInIcon className="h-3.5 w-3.5" /> : <ArrowsPointingOutIcon className="h-3.5 w-3.5" />}
        </button>
      </div>

      <div className="st-mode st-seg" role="group" aria-label="Darstellung">
        <button type="button" aria-pressed={mode === 'price'} onClick={() => setMode('price')}>Kurs</button>
        <button type="button" aria-pressed={mode === 'perf'} onClick={() => setMode('perf')}>Performance</button>
      </div>

      <div className="st-layers flex flex-wrap items-center gap-1.5" role="group" aria-label="Spuren und Linien">
        {hasEvents && LANE_ORDER.map(id => (
          <button key={id} type="button" className="st-chip" aria-pressed={layers[id]} onClick={() => setLayers(current => ({ ...current, [id]: !current[id] }))}>
            <span className="st-chip-dot" />{LANE_LABEL[id]}
          </button>
        ))}
        <button type="button" className="st-chip" aria-pressed={showMA} disabled={perfMode || isIntraday} title="Gleitender Durchschnitt über 50 Handelstage" onClick={() => setShowMA(v => !v)}>MA50</button>
        {(week52High || week52Low) && (
          <button type="button" className="st-chip" aria-pressed={show52} disabled={perfMode || isIntraday} title="Hoch und Tief der letzten 52 Wochen" onClick={() => setShow52(v => !v)}>52 Wochen</button>
        )}
        <button
          type="button"
          className="st-chip"
          aria-pressed={showBench && perfMode}
          disabled={isIntraday}
          title={benchState === 'error' ? `${BENCHMARK_LABEL} konnte nicht geladen werden` : `Kursentwicklung mit dem ${BENCHMARK_LABEL} vergleichen, ohne Dividenden`}
          onClick={() => {
            if (!perfMode) { setMode('perf'); setShowBench(true) } else setShowBench(v => !v)
          }}
        >
          vs. {BENCHMARK_LABEL}
        </button>
      </div>

      <div ref={hostRef} className="st-plot">
        {scene ? (
          <svg
            ref={svgRef}
            width={scene.W}
            height={scene.H}
            viewBox={`0 0 ${scene.W} ${scene.H}`}
            role="img"
            aria-label={`Kursverlauf ${companyName || ticker}, ${rangeText(range, ipoYear)}: ${pct(scene.perf, 1, true)}. Käufe und Verkäufe stehen als Text daneben.`}
            style={{ cursor: hover?.hit ? 'pointer' : 'crosshair' }}
            onPointerMove={pointer}
            onPointerDown={pointer}
            onPointerLeave={event => { if (event.pointerType !== 'touch') setHover(null) }}
            onClick={click}
          >
            {scene.back}
            {scene.marks}
            {hover && hoverPoint && hoverValue !== null && (
              <g pointerEvents="none">
                <line x1={scene.x(hoverPoint.t)} x2={scene.x(hoverPoint.t)} y1={scene.mt - 6} y2={scene.axisY} stroke="var(--color-text-muted)" />
                <circle cx={scene.x(hoverPoint.t)} cy={scene.y(hoverValue)} r={4} fill="var(--st-a)" stroke="var(--color-bg-card)" strokeWidth={2} />
              </g>
            )}
          </svg>
        ) : (
          <div className="flex items-center justify-center text-sm text-theme-muted" style={{ height: plotH + 18 + 10 + lanes.length * LANE_HEIGHT + 20 }}>
            {isIntraday
              ? intradayState === 'loading' ? 'Tagesverlauf lädt' : 'Für heute liegt noch kein Tagesverlauf vor.'
              : width > 0 ? 'Für diesen Zeitraum liegen keine Kurse vor.' : ''}
          </div>
        )}
      </div>

      {(!plain || benchOn || (showMA && !perfMode && !isIntraday)) && <div className="st-foot flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-theme-muted">
        {plain ? null : isIntraday ? (
          <span>Im Tagesverlauf gibt es keine Spuren. Sie erscheinen ab 5 Handelstagen.</span>
        ) : !hasEvents ? (
          <span>Für diese Aktie liegen keine Meldungen von Superinvestoren, Insidern oder aus dem Kongress vor.</span>
        ) : !anyLayer ? (
          <span>Alle Spuren sind ausgeblendet.</span>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Tri dir="up" size={9} />Kauf</span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Tri dir="down" size={9} />Verkauf</span>
            <span className="min-w-0">Superinvestoren je Quartal (13F), Insider und Kongress je Handelstag</span>
          </>
        )}
        {benchOn && <span className="min-w-0">Graue Linie: {BENCHMARK_LABEL}, Kursentwicklung ohne Dividenden</span>}
        {showMA && !perfMode && !isIntraday && <span className="min-w-0">Dünne Linie: Durchschnitt der letzten 50 Handelstage</span>}
      </div>}

      {mounted && scene && hover && hoverPoint && createPortal(
        <div ref={tipRef} className="stock-ui st-tip">
          <div className="text-[11px] text-theme-muted">
            {isIntraday
              ? `${dateDE(intraday?.day)}, ${hoverPoint.label} Uhr New York`
              : `${WEEKDAYS_SHORT[new Date(hoverPoint.t * 86_400_000).getUTCDay()]}, ${dateDE(dayToIso(hoverPoint.t))}`}
          </div>
          <div className="st-num whitespace-nowrap text-[13px] font-semibold text-theme-primary">
            {money(hoverPoint.c, symbol)}
            <span className={`ml-2 text-[11.5px] font-medium ${hoverChange >= 0 ? 'st-up' : 'st-down'}`}>{pct(hoverChange, 1, true)}</span>
          </div>
          {hover.hit && (
            <div className="mt-1.5 border-t border-theme pt-1.5 leading-normal">
              {hover.hit.lane === 'sup' ? (
                <>
                  <div className="font-semibold text-theme-primary">Superinvestoren {hover.hit.label}</div>
                  <div>{hover.hit.buys} Käufe, {hover.hit.sells} Verkäufe</div>
                </>
              ) : (
                <>
                  <div className="font-semibold text-theme-primary">{LANE_LABEL[hover.hit.lane]} {daySpanDE(hover.hit.from, hover.hit.to)}</div>
                  {[...hover.hit.buys, ...hover.hit.sells].slice(0, 3).map((event, index) => (
                    <div key={index} className="flex justify-between gap-3.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5"><Tri dir={event.action === 'buy' ? 'up' : 'down'} />{event.name}</span>
                      <span className="st-num text-theme-primary">{'valueUsd' in event ? big(event.valueUsd) : amountRangeDE(event.amountRange)}</span>
                    </div>
                  ))}
                  {hover.hit.buys.length + hover.hit.sells.length > 3 && <div>und {hover.hit.buys.length + hover.hit.sells.length - 3} weitere</div>}
                </>
              )}
              <div className="mt-0.5 text-theme-muted">Anklicken für Details</div>
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}
