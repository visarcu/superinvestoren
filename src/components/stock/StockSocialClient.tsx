// src/components/stock/StockSocialClient.tsx
// Ansicht "Stimmung" im Tab News: Beiträge zur Aktie auf StockTwits und X,
// erfasst und bewertet von Financial Modeling Prep.
//
// Oben vier Werte für den gewählten Zeitraum (24 Stunden oder 7 Tage), jeweils
// gegen den gleich langen Zeitraum davor. Darunter die Beiträge als gestapelte
// Balken (je Stunde, bei 7 Tagen je vier Stunden), rechts die beiden Plattformen
// im Vergleich und unten eine Tabelle je Tag.
//
// Der Stimmungswert ist der Durchschnitt der FMP-Bewertung (0 bis 1, 0,5 neutral)
// über alle Beiträge, gewichtet nach der Zahl der Beiträge je Stunde und Plattform:
// Stunden ohne Beitrag führt FMP mit 0,5 und zählen deshalb nicht mit.
// Daten: /api/social-sentiment/[ticker], gut zwei Wochen Stundenwerte.
'use client'

import React, { useEffect, useMemo, useState } from 'react'
import SeriesChart, { type ChartConfig } from './SeriesChart'
import { Key } from './Legend'
import { big, integer, num, pct, WEEKDAYS_SHORT } from './format'
import { KpiStrip, NoticeCard, RailHead, RailRow, SectionHead, type Tile } from './InvestorParts'
import './stock.css'

const HOUR_MS = 3_600_000

interface Platform { posts: number; comments: number; likes: number; impressions: number; sentiment: number }
interface Hour { time: string; stocktwits: Platform; x: Platform }
interface Row { t: number; stocktwits: Platform; x: Platform }

type Range = '24h' | '7d'
const RANGES: Record<Range, { hours: number; bucket: number; label: string; before: string; same: string }> = {
  '24h': { hours: 24, bucket: 1, label: '24 Std', before: 'zu den 24 Std davor', same: 'wie in den 24 Std davor' },
  '7d': { hours: 168, bucket: 4, label: '7 Tage', before: 'zu den 7 Tagen davor', same: 'wie in den 7 Tagen davor' },
}

interface Stats {
  posts: number
  stocktwits: number
  x: number
  impressions: number
  interactions: number
  /** 0 bis 100, null ohne Beitrag */
  score: number | null
  scoreStocktwits: number | null
  scoreX: number | null
  impressionsStocktwits: number
  impressionsX: number
}

function statsOf(rows: Row[]): Stats {
  let st = 0, x = 0, stW = 0, xW = 0, impSt = 0, impX = 0, inter = 0
  for (const r of rows) {
    st += r.stocktwits.posts
    x += r.x.posts
    stW += r.stocktwits.sentiment * r.stocktwits.posts
    xW += r.x.sentiment * r.x.posts
    impSt += r.stocktwits.impressions
    impX += r.x.impressions
    inter += r.stocktwits.likes + r.stocktwits.comments + r.x.likes + r.x.comments
  }
  const posts = st + x
  return {
    posts,
    stocktwits: st,
    x,
    impressions: impSt + impX,
    interactions: inter,
    score: posts > 0 ? ((stW + xW) / posts) * 100 : null,
    scoreStocktwits: st > 0 ? (stW / st) * 100 : null,
    scoreX: x > 0 ? (xW / x) * 100 : null,
    impressionsStocktwits: impSt,
    impressionsX: impX,
  }
}

/** Worte zum Stimmungswert; die Spanne um 50 gilt als ausgeglichen */
function mood(score: number | null): string {
  if (score == null) return 'keine Beiträge'
  if (score >= 52) return 'eher positiv'
  if (score <= 48) return 'eher negativ'
  return 'ausgeglichen'
}

const pad = (n: number) => String(n).padStart(2, '0')
const dayShort = (d: Date) => `${WEEKDAYS_SHORT[d.getDay()]}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`

function changeText(current: number, previous: number | null, before: string): string | null {
  if (previous == null || previous <= 0) return null
  return `${pct(((current - previous) / previous) * 100, 0, true)} ${before}`
}

async function load(ticker: string): Promise<Row[] | null> {
  try {
    const res = await fetch(`/api/social-sentiment/${encodeURIComponent(ticker)}`)
    if (!res.ok) return null
    const json = await res.json()
    const hours: Hour[] = Array.isArray(json?.hours) ? json.hours : []
    return hours
      .map(h => ({ t: Date.parse(h.time), stocktwits: h.stocktwits, x: h.x }))
      .filter(r => Number.isFinite(r.t) && r.stocktwits && r.x)
      .sort((a, b) => a.t - b.t)
  } catch {
    return null
  }
}

interface Bucket { start: Date; hours: number; rows: Row[] }

/** Stunden zu Feldern von `size` Stunden, ausgerichtet an der Ortszeit (0, 4, 8 … Uhr) */
function bucketsOf(rows: Row[], size: number): Bucket[] {
  const out: Bucket[] = []
  for (const r of rows) {
    const start = new Date(r.t)
    start.setMinutes(0, 0, 0)
    start.setHours(Math.floor(start.getHours() / size) * size)
    const last = out[out.length - 1]
    if (last && last.start.getTime() === start.getTime()) last.rows.push(r)
    else out.push({ start, hours: size, rows: [r] })
  }
  return out
}

export default function StockSocialClient({ ticker }: { ticker: string }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [range, setRange] = useState<Range>('24h')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setRows(null)
    load(ticker).then(result => {
      if (cancelled) return
      setRows(result)
      setStatus(result ? 'ready' : 'error')
    })
    return () => { cancelled = true }
  }, [ticker, attempt])

  const view = useMemo(() => {
    if (!rows || rows.length === 0) return null
    const end = rows[rows.length - 1].t
    const spec = RANGES[range]
    const from = end - (spec.hours - 1) * HOUR_MS
    const inRange = rows.filter(r => r.t >= from)
    const before = rows.filter(r => r.t < from && r.t >= from - spec.hours * HOUR_MS)
    // Vergleich nur, wenn der Zeitraum davor fast vollständig vorliegt
    const comparable = before.length >= spec.hours * 0.9
    return {
      end,
      stats: statsOf(inRange),
      prev: comparable ? statsOf(before) : null,
      buckets: bucketsOf(inRange, spec.bucket),
    }
  }, [rows, range])

  // Tage am Ort des Lesers, neueste zuerst; der älteste Tag fehlt, wenn er nicht vollständig vorliegt
  const days = useMemo(() => {
    if (!rows || rows.length === 0) return []
    const byDay = new Map<string, { date: Date; rows: Row[] }>()
    for (const r of rows) {
      const d = new Date(r.t)
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
      const entry = byDay.get(key)
      if (entry) entry.rows.push(r)
      else byDay.set(key, { date: new Date(d.getFullYear(), d.getMonth(), d.getDate()), rows: [r] })
    }
    const list = Array.from(byDay.values()).sort((a, b) => b.date.getTime() - a.date.getTime())
    const oldest = list[list.length - 1]
    if (list.length > 1 && oldest.rows.length < 23) list.pop()
    return list.slice(0, 14)
  }, [rows])

  const spec = RANGES[range]
  const fullWeek = !!rows && rows.length >= 168
  const lastSeen = view ? new Date(view.end) : null

  const head = (
    <SectionHead
      title="Stimmung"
      caption={lastSeen
        ? `Beiträge zu ${ticker} auf StockTwits und X, zuletzt erfasst ${dayShort(lastSeen)} ${pad(lastSeen.getHours())} Uhr`
        : `Beiträge zu ${ticker} auf StockTwits und X`}
    >
      {view && (
        <div className="st-seg" role="group" aria-label="Zeitraum">
          {(Object.keys(RANGES) as Range[]).map(key => (
            <button key={key} type="button" aria-pressed={range === key} disabled={key === '7d' && !fullWeek} onClick={() => setRange(key)}>
              {RANGES[key].label}
            </button>
          ))}
        </div>
      )}
    </SectionHead>
  )

  if (status === 'loading') {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>Beiträge laden</NoticeCard>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>
          <span>
            Die Beiträge konnten gerade nicht geladen werden.{' '}
            <button type="button" onClick={() => setAttempt(n => n + 1)} className="font-medium text-theme-secondary underline decoration-[var(--color-border)] underline-offset-[3px] transition-colors hover:text-theme-primary">
              Erneut versuchen
            </button>
          </span>
        </NoticeCard>
      </div>
    )
  }

  if (!view || days.every(d => statsOf(d.rows).posts === 0)) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>Zu {ticker} liegen keine Beiträge aus StockTwits und X vor.</NoticeCard>
      </div>
    )
  }

  const { stats, prev, buckets } = view
  const scoreDelta = stats.score != null && prev?.score != null ? stats.score - prev.score : null

  const tiles: Tile[] = [
    {
      label: 'Stimmungswert',
      value: stats.score != null ? num(stats.score, 0) : '–',
      sub: scoreDelta == null
        ? `von 100, ${mood(stats.score)}`
        : Math.round(scoreDelta) === 0
          ? `${mood(stats.score)}, ${spec.same}`
          : `${mood(stats.score)}, ${num(scoreDelta, 0, true)} ${Math.abs(Math.round(scoreDelta)) === 1 ? 'Punkt' : 'Punkte'} ${spec.before}`,
    },
    {
      label: 'Beiträge',
      value: integer(stats.posts),
      sub: changeText(stats.posts, prev?.posts ?? null, spec.before) ?? `StockTwits ${integer(stats.stocktwits)} · X ${integer(stats.x)}`,
    },
    {
      label: 'Reichweite',
      value: big(stats.impressions, null),
      sub: changeText(stats.impressions, prev?.impressions ?? null, spec.before) ?? 'Aufrufe der Beiträge',
    },
    {
      label: 'Likes und Kommentare',
      value: big(stats.interactions, null),
      sub: changeText(stats.interactions, prev?.interactions ?? null, spec.before) ?? 'auf beiden Plattformen',
    },
  ]

  const bucketLabel = (b: Bucket) => (spec.bucket === 1 ? `${pad(b.start.getHours())}:00` : `${pad(b.start.getDate())}.${pad(b.start.getMonth() + 1)}.`)
  const bucketSpan = (b: Bucket) => {
    const endHour = b.start.getHours() + b.hours
    return `${dayShort(b.start)} ${b.start.getHours()} bis ${endHour} Uhr`
  }
  const chart: ChartConfig = {
    labels: buckets.map(bucketLabel),
    series: [
      { name: 'StockTwits', tone: 'a', values: buckets.map(b => b.rows.reduce((s, r) => s + r.stocktwits.posts, 0)) },
      { name: 'X', tone: 'c', values: buckets.map(b => b.rows.reduce((s, r) => s + r.x.posts, 0)) },
    ],
    kind: 'stacked',
    unit: 'count',
    unitLabel: 'Beiträge',
    symbol: '',
    estimates: [],
    minEvery: 1,
    labelAt: index => {
      const start = buckets[index].start
      return spec.bucket === 1 ? start.getHours() % 6 === 0 : start.getHours() === 0
    },
    height: 220,
    aria: `Beiträge zu ${ticker} auf StockTwits und X ${spec.bucket === 1 ? 'je Stunde' : 'je vier Stunden'}, ${spec.label}`,
    ariaFor: index => {
      const s = statsOf(buckets[index].rows)
      return `${bucketSpan(buckets[index])}: ${integer(s.posts)} Beiträge`
    },
    tipFor: index => {
      const s = statsOf(buckets[index].rows)
      return {
        title: bucketSpan(buckets[index]),
        value: `${integer(s.posts)} ${s.posts === 1 ? 'Beitrag' : 'Beiträge'}`,
        rows: [
          { name: 'StockTwits', tone: 'a', value: integer(s.stocktwits) },
          { name: 'X', tone: 'c', value: integer(s.x) },
        ],
        note: s.score != null ? `Stimmungswert ${num(s.score, 0)}, ${mood(s.score)}` : undefined,
      }
    },
    emptyText: 'In diesem Zeitraum gab es keine Beiträge.',
  }

  const share = (part: number) => (stats.posts > 0 ? pct((part / stats.posts) * 100, 0) : '–')
  const today = new Date()
  const isToday = (d: Date) => d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate()

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}

      <KpiStrip tiles={tiles} label={`Stimmung ${spec.label}`} />

      <section className="st-card st-sig">
        <div className="st-tcol">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h3 className="text-[13px] font-semibold text-theme-primary">Beiträge {spec.bucket === 1 ? 'je Stunde' : 'je vier Stunden'}</h3>
            <span className="text-xs text-theme-muted">{spec.bucket === 1 ? 'letzte 24 Stunden' : 'letzte 7 Tage'}, Uhrzeit in deiner Ortszeit</span>
          </div>
          <SeriesChart config={chart} />
          <div className="st-mcap">
            <Key mark="bar">StockTwits</Key>
            <Key mark="c">X</Key>
          </div>
        </div>

        <aside className="st-rail">
          <div className="st-rail-in">
            <div className="st-rail-title">Nach Plattform</div>
            <div className="st-rail-sec">
              <ul>
                <RailRow
                  name="StockTwits"
                  action={`${integer(stats.stocktwits)} Beiträge`}
                  tone={null}
                  sub={`${share(stats.stocktwits)} der Beiträge · Stimmungswert ${stats.scoreStocktwits != null ? num(stats.scoreStocktwits, 0) : '–'} · ${big(stats.impressionsStocktwits, null)} Aufrufe`}
                />
                <RailRow
                  name="X"
                  action={`${integer(stats.x)} Beiträge`}
                  tone={null}
                  sub={`${share(stats.x)} der Beiträge · Stimmungswert ${stats.scoreX != null ? num(stats.scoreX, 0) : '–'} · ${big(stats.impressionsX, null)} Aufrufe`}
                />
              </ul>
            </div>
            <div className="st-rail-sec">
              <RailHead title="So ist der Stimmungswert gebaut" />
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-theme-muted">
                Financial Modeling Prep bewertet jeden erfassten Beitrag. Der Wert ist der Durchschnitt über alle Beiträge im Zeitraum: 0 sehr negativ, 50 neutral, 100 sehr positiv. Stunden ohne Beitrag zählen nicht mit.
              </p>
            </div>
          </div>
        </aside>
      </section>

      <section className="st-card">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 px-4 pb-1 pt-3">
          <h3 className="text-[13px] font-semibold text-theme-primary">Je Tag</h3>
          <span className="text-xs text-theme-muted">nach Kalendertagen in deiner Ortszeit</span>
        </div>
        <div className="st-tablewrap">
          <table className="st-nums">
            <thead>
              <tr>
                <th scope="col">Tag</th>
                <th scope="col">Beiträge</th>
                <th scope="col">StockTwits</th>
                <th scope="col">X</th>
                <th scope="col">Stimmungswert</th>
                <th scope="col">Reichweite</th>
              </tr>
            </thead>
            <tbody>
              {days.map(day => {
                const s = statsOf(day.rows)
                const lastHour = new Date(day.rows[day.rows.length - 1].t).getHours() + 1
                return (
                  <tr key={day.date.getTime()}>
                    <td>{isToday(day.date) ? `Heute, bis ${lastHour} Uhr` : dayShort(day.date)}</td>
                    <td className="st-num text-theme-primary">{integer(s.posts)}</td>
                    <td className="st-num">{integer(s.stocktwits)}</td>
                    <td className="st-num">{integer(s.x)}</td>
                    <td className="st-num text-theme-primary">{s.score != null ? num(s.score, 0) : '–'}</td>
                    <td className="st-num">{big(s.impressions, null)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <p className="text-[11.5px] text-theme-muted">Quelle: Financial Modeling Prep, erfasste Beiträge auf StockTwits und X.</p>
    </div>
  )
}
