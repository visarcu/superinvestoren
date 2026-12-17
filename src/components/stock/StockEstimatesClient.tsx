// src/components/stock/StockEstimatesClient.tsx
// Tab "Prognosen": was die Analysten erwarten. Oben vier Werte, darunter die
// Kursziele als Chart (Kurs, Kursziele der einzelnen Häuser, Fächer für die
// nächsten zwölf Monate) mit Empfehlungen und neuesten Kurszielen daneben,
// dann vier Felder in der Chart-Sprache des Überblicks und die Zahlen je
// Geschäftsjahr als Tabelle.
//
// Zahlen: Ist-Werte aus /api/financial-data (wie Überblick und Wachstum),
// Schätzungen aus /api/analyst-estimates, beide in Kurswährung. Die Zeilen baut
// lib/estimateRows (gemeldete Jahre mit Ist-Zahlen, offene mit der Schätzung).
//
// Sperren wie bisher: ohne Premium die beiden nächsten Prognosejahre, alle
// weiteren gesperrt. Empfehlungen (Kaufen, Halten, Verkaufen) nur mit Premium,
// wie in der Analysten-Karte des Überblicks.
'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { LockClosedIcon } from '@heroicons/react/24/solid'
import { currencySymbol } from '@/lib/displayFormat'
import { detectTickerCurrency, fmpPriceToTickerCurrency } from '@/lib/fmp'
import { buildEstimateRows, type AnnualActual, type EstimateRow } from '@/lib/estimateRows'
import SeriesChart, { DeltaTag, formatUnit, type ChartConfig, type Unit } from './SeriesChart'
import StockTargetChart, { type PricePoint, type TargetConsensus, type TargetPoint } from './StockTargetChart'
import { Tri } from './Marks'
import { big, currencyName, dateDE, dayToIso, isoToDay, MONTHS_LONG, MONTHS_SHORT, money, num, pct } from './format'
import { usePremium } from './usePremium'
import './stock.css'

/** So viele gemeldete Geschäftsjahre stehen vor den Prognosen */
const HISTORY_YEARS = 5
/** Ohne Premium offen: die nächsten zwei Prognosejahre */
const FREE_ESTIMATE_YEARS = 2
const RAIL_TARGETS = 5
/** So weit darf das vorige Kursziel eines Hauses zurückliegen, um als Vergleich zu gelten */
const PREVIOUS_MAX_DAYS = 400
const DAY_MS = 86_400_000

interface RawEstimate {
  date: string
  estimatedRevenueAvg?: number
  estimatedRevenueLow?: number
  estimatedRevenueHigh?: number
  estimatedEpsAvg?: number
  estimatedEpsLow?: number
  estimatedEpsHigh?: number
  numberAnalystEstimatedRevenue?: number
  numberAnalystsEstimatedEps?: number
  currency?: string
  convertedFrom?: string
}
interface Surprise { date: string; actual: number; estimated: number }
interface RecMonth { date: string; buy: number; hold: number; sell: number; total: number }

interface Loaded {
  estimates: RawEstimate[]
  actuals: AnnualActual[]
  actualsCurrency: string | null
  consensus: TargetConsensus | null
  targets: TargetPoint[]
  surprises: Surprise[]
  recs: RecMonth[]
  price: number | null
  history: PricePoint[]
}

const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const today = () => Math.floor(Date.now() / DAY_MS)
const monthLabel = (iso: string) => `${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(2, 4)}`
const monthLong = (iso: string) => `${MONTHS_LONG[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
const surprisePct = (s: Surprise) => (s.estimated ? ((s.actual - s.estimated) / Math.abs(s.estimated)) * 100 : null)
const growthTone = (value: number | null) => (value == null || value === 0 ? '' : value > 0 ? 'st-up' : 'st-down')

async function json(url: string): Promise<any> {
  try {
    const res = await fetch(url)
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

async function load(ticker: string): Promise<Loaded> {
  const from = dayToIso(today() - 372)
  const [estimatesJson, targetsJson, surprisesJson, quoteJson, financialJson, recsJson, historyJson] = await Promise.all([
    json(`/api/analyst-estimates/${ticker}`),
    json(`/api/price-targets/${ticker}`),
    json(`/api/earnings-surprises/${ticker}`),
    json(`/api/quote/${ticker}`),
    // Ein Jahr mehr als gezeigt, damit auch das älteste eine Wachstumsrate hat
    json(`/api/financial-data/${ticker}?years=${HISTORY_YEARS + 1}&period=annual`),
    json(`/api/recommendations/${ticker}`),
    json(`/api/historical/${ticker}?from=${from}`),
  ])

  // FMP nennt Kurse und Kursziele Londoner Titel in Pence; die Seite zeigt Pfund
  const inUnit = (value: unknown): number | null => (isNum(value) ? fmpPriceToTickerCurrency(ticker, value) : null)

  const estimates: RawEstimate[] = Array.isArray(estimatesJson) ? estimatesJson.filter(e => typeof e?.date === 'string') : []

  const statements: any[] = Array.isArray(financialJson?.incomeStatements) ? financialJson.incomeStatements : []
  const actuals: AnnualActual[] = statements.map(row => ({
    date: row.date,
    revenue: isNum(row.revenue) ? row.revenue : null,
    eps: isNum(row.epsdiluted) ? row.epsdiluted : isNum(row.eps) ? row.eps : null,
  }))

  const c = targetsJson?.consensus
  const low = inUnit(c?.targetLow)
  const high = inUnit(c?.targetHigh)
  const mean = inUnit(c?.targetConsensus)
  const consensus: TargetConsensus | null =
    low != null && high != null && mean != null && low > 0 && high >= low
      ? { low, high, mean, median: inUnit(c?.targetMedian) }
      : null

  // Einzelne Kursziele, neueste zuerst. Dieselbe Meldung steht bei FMP teils
  // mehrfach (mehrere Nachrichtenquellen), sie zählt hier einmal.
  const seen = new Set<string>()
  const targets: TargetPoint[] = []
  for (const row of Array.isArray(targetsJson?.targets) ? targetsJson.targets : []) {
    const date = String(row?.publishedDate ?? '').slice(0, 10)
    const target = inUnit(isNum(row?.adjPriceTarget) ? row.adjPriceTarget : row?.priceTarget)
    const company = String(row?.analystCompany || row?.newsPublisher || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || target == null || target <= 0 || !company) continue
    const key = `${date}|${company}|${target}`
    if (seen.has(key)) continue
    seen.add(key)
    let priceThen = inUnit(row?.priceWhenPosted)
    // Kurs vor einem Aktiensplit, Ziel schon bereinigt: lieber keinen Vergleich
    if (priceThen != null && (priceThen <= 0 || target / priceThen > 5 || target / priceThen < 0.2)) priceThen = null
    targets.push({ date, target, company, analyst: String(row?.analystName ?? '').trim() || null, priceThen, previous: null })
  }
  targets.sort((a, b) => b.date.localeCompare(a.date))
  // Voriges Ziel desselben Hauses, wenn es höchstens gut ein Jahr älter ist. Ein Ziel von
  // vor Jahren ist kein Vergleich mehr ("angehoben von 200 $" bei TSM, Ziel aus 2023).
  targets.forEach((target, index) => {
    const before = targets.slice(index + 1).find(other => other.company === target.company)
    target.previous = before && isoToDay(target.date) - isoToDay(before.date) <= PREVIOUS_MAX_DAYS ? before.target : null
  })

  const surprises: Surprise[] = (Array.isArray(surprisesJson) ? surprisesJson : [])
    .filter(s => typeof s?.date === 'string' && isNum(s?.actualEarningResult) && isNum(s?.estimatedEarning))
    .map(s => ({ date: String(s.date).slice(0, 10), actual: s.actualEarningResult, estimated: s.estimatedEarning }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8)
    .reverse()

  // Empfehlungen je Monat (FMP: Stand am Monatsersten), ein Eintrag je Monat
  const byMonth = new Map<string, RecMonth>()
  for (const r of Array.isArray(recsJson) ? recsJson : []) {
    if (typeof r?.date !== 'string') continue
    const buy = (r.analystRatingsStrongBuy ?? 0) + (r.analystRatingsbuy ?? 0)
    const hold = r.analystRatingsHold ?? 0
    const sell = (r.analystRatingsSell ?? 0) + (r.analystRatingsStrongSell ?? 0)
    const total = buy + hold + sell
    const month = r.date.slice(0, 7)
    const current = byMonth.get(month)
    if (total > 0 && (!current || r.date > current.date)) byMonth.set(month, { date: r.date.slice(0, 10), buy, hold, sell, total })
  }
  const recs = Array.from(byMonth.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-13)

  const history: PricePoint[] = (Array.isArray(historyJson?.historical) ? historyJson.historical : [])
    .filter((h: any) => typeof h?.date === 'string' && isNum(h?.close))
    .map((h: any) => ({ date: h.date, close: fmpPriceToTickerCurrency(ticker, h.close) }))

  return {
    estimates,
    actuals,
    actualsCurrency: typeof financialJson?._currency?.currency === 'string' ? financialJson._currency.currency : null,
    consensus,
    targets,
    surprises,
    recs,
    price: inUnit(Array.isArray(quoteJson) ? quoteJson[0]?.price : quoteJson?.price),
    history,
  }
}

/** Kleine Zeichen für die Legenden der Felder */
function Key({ mark, children }: { mark: 'bar' | 'est' | 'span' | 'ring' | 'dot' | 'b' | 'c' | 'line' | 'dash' | 'thin' | 'pt'; children: React.ReactNode }) {
  const shape = {
    bar: <rect x={1} y={1} width={8} height={8} rx={2} fill="var(--st-a)" />,
    b: <rect x={1} y={1} width={8} height={8} rx={2} fill="var(--st-b)" />,
    c: <rect x={1} y={1} width={8} height={8} rx={2} fill="var(--st-c)" />,
    est: <rect x={1.5} y={1.5} width={7} height={7} rx={1.5} fill="none" stroke="var(--st-b)" strokeDasharray="2 1.5" />,
    span: <path d="M5 1V9M2.5 1H7.5M2.5 9H7.5" fill="none" stroke="var(--st-a)" strokeWidth={1.25} strokeLinecap="round" />,
    ring: <circle cx={5} cy={5} r={3.5} fill="none" stroke="var(--st-b)" strokeWidth={1.5} />,
    dot: <circle cx={5} cy={5} r={3.5} fill="var(--st-up)" />,
    pt: <circle cx={5} cy={5} r={2.75} fill="var(--st-b)" fillOpacity={0.7} />,
    line: <path d="M0 5H10" stroke="var(--st-a)" strokeWidth={1.75} />,
    dash: <path d="M0 5H10" stroke="var(--st-a)" strokeWidth={1.5} strokeDasharray="4 2" />,
    thin: <path d="M0 5H10" stroke="var(--st-c)" strokeWidth={1} strokeDasharray="2.5 2" />,
  }[mark]
  return (
    <span className="st-key">
      <svg width={10} height={10} viewBox="0 0 10 10" aria-hidden="true" className="flex-none">{shape}</svg>
      {children}
    </span>
  )
}

const PremiumLink = ({ children }: { children: React.ReactNode }) => (
  <Link href="/pricing" className="inline-flex items-center gap-1 whitespace-nowrap transition-colors hover:text-theme-primary">
    <LockClosedIcon className="h-2.5 w-2.5" />{children}
  </Link>
)

/** Umsatz oder Gewinn je Aktie: gemeldete Jahre als Balken, offene als Umriss mit Spanne */
function EstimateCard({ title, metric, unit, rows, raw, locked, symbol }: {
  title: string
  metric: 'revenue' | 'eps'
  unit: Unit
  rows: EstimateRow[]
  raw: Map<string, RawEstimate>
  locked: Set<string>
  symbol: string
}) {
  const value = (row: EstimateRow) => (metric === 'revenue' ? row.revenue : row.eps)
  const growth = (row: EstimateRow) => (metric === 'revenue' ? row.revenueGrowth : row.epsGrowth)
  const analysts = (row: EstimateRow) => (metric === 'revenue' ? row.revenueAnalysts : row.epsAnalysts)
  const span = (row: EstimateRow) => {
    const e = raw.get(row.date)
    const low = metric === 'revenue' ? e?.estimatedRevenueLow : e?.estimatedEpsLow
    const high = metric === 'revenue' ? e?.estimatedRevenueHigh : e?.estimatedEpsHigh
    return { low: isNum(low) ? low : null, high: isNum(high) ? high : null }
  }

  const actual = rows.filter(row => row.kind === 'actual')
  const open = rows.filter(row => row.kind === 'estimate' && !locked.has(row.date) && value(row) != null)
  const hidden = rows.filter(row => row.kind === 'estimate' && locked.has(row.date)).length
  const slots = [...actual, ...open]
  const lead = open[0] ?? actual[actual.length - 1]

  const config: ChartConfig = {
    labels: actual.map(row => String(row.year).slice(2)),
    series: [{ name: title, tone: 'a', values: actual.map(value) }],
    kind: 'bars',
    unit,
    symbol,
    estimates: open.map(row => ({ label: String(row.year).slice(2), value: value(row) as number, ...span(row) })),
    minEvery: 1,
    aria: `${title} je Geschäftsjahr, gemeldet und geschätzt, ${slots[0]?.year ?? ''} bis ${slots[slots.length - 1]?.year ?? ''}`,
    ariaFor: index => {
      const row = slots[index]
      return `Geschäftsjahr ${row.year}${row.kind === 'estimate' ? ', Schätzung' : ''}: ${formatUnit(value(row), unit, symbol)}`
    },
    tipFor: index => {
      const row = slots[index]
      const g = growth(row)
      const estimate = row.kind === 'estimate'
      const s = span(row)
      const n = analysts(row)
      return {
        title: `Geschäftsjahr ${row.year}${estimate ? ', Schätzung' : ''}`,
        value: formatUnit(value(row), unit, symbol),
        delta: g != null ? { value: g, text: pct(g, 1, true) } : null,
        good: true,
        rows: estimate && s.low != null && s.high != null
          ? [{ name: 'Tiefste', value: formatUnit(s.low, unit, symbol) }, { name: 'Höchste', value: formatUnit(s.high, unit, symbol) }]
          : undefined,
        note: estimate ? (n ? `Mittel aus ${n} Schätzungen` : 'Mittel der Schätzungen') : 'gemeldet',
      }
    },
    emptyText: `Für ${title} liegen keine Werte vor.`,
  }

  const leadGrowth = lead ? growth(lead) : null
  return (
    <section className="st-card st-mcard">
      <h3 className="st-mtitle">{title}</h3>
      <div className="st-mval">
        <b className="st-num">
          {lead && <span className="st-pre">GJ {lead.year}{lead.kind === 'estimate' ? ' erwartet' : ''}</span>}
          {lead ? formatUnit(value(lead), unit, symbol) : '–'}
        </b>
        <DeltaTag delta={leadGrowth != null ? { value: leadGrowth, text: pct(leadGrowth, 1, true) } : null} good />
      </div>
      <div className="st-mcap">
        <Key mark="bar">Ist</Key>
        {open.length > 0 && <Key mark="est">Schätzung</Key>}
        {open.some(row => span(row).low != null) && <Key mark="span">Spanne</Key>}
        {hidden > 0 && <PremiumLink>{hidden} weitere Jahre</PremiumLink>}
      </div>
      <SeriesChart config={config} />
    </section>
  )
}

/** Gewinn je Aktie je Quartal: erwartet als Ring, gemeldet als Punkt */
function SurpriseCard({ surprises }: { surprises: Surprise[] }) {
  const title = <h3 className="st-mtitle">Gewinn je Aktie gegen die Schätzung</h3>
  if (!surprises.length) {
    return (
      <section className="st-card st-mcard">
        {title}
        <div className="st-mcap mt-2">Zu dieser Aktie liegen keine Quartalsmeldungen mit Schätzung vor.</div>
        <div style={{ height: 168 }} />
      </section>
    )
  }
  const last = surprises[surprises.length - 1]
  const lastPct = surprisePct(last)
  const above = surprises.filter(s => s.actual > s.estimated).length
  const config: ChartConfig = {
    labels: surprises.map(s => monthLabel(s.date)),
    series: [
      { name: 'Erwartet', tone: 'b', values: surprises.map(s => s.estimated) },
      { name: 'Gemeldet', tone: 'a', values: surprises.map(s => s.actual) },
    ],
    kind: 'versus',
    unit: 'share',
    unitLabel: 'je Aktie',
    symbol: '',
    estimates: [],
    minEvery: 1,
    steps: surprises.some(s => s.actual < 0 || s.estimated < 0) ? 4 : 3,
    aria: `Gewinn je Aktie gegen die Schätzung, ${surprises.length} Quartale, ${above} davon darüber`,
    ariaFor: index => {
      const s = surprises[index]
      return `Gemeldet am ${dateDE(s.date)}: ${num(s.actual, 2)} gegen ${num(s.estimated, 2)} erwartet`
    },
    tipFor: index => {
      const s = surprises[index]
      const p = surprisePct(s)
      return {
        title: `Gemeldet am ${dateDE(s.date)}`,
        value: p == null ? '–' : `${pct(p, 1, true)} ${p > 0 ? 'darüber' : p < 0 ? 'darunter' : 'getroffen'}`,
        rows: [{ name: 'Gemeldet', value: num(s.actual, 2) }, { name: 'Erwartet', value: num(s.estimated, 2) }],
      }
    },
  }
  return (
    <section className="st-card st-mcard">
      {title}
      <div className="st-mval">
        <b className={`st-num ${growthTone(lastPct)}`}><span className="st-pre">Zuletzt</span>{pct(lastPct, 1, true)}</b>
        <span className="st-delta st-num">{num(last.actual, 2)} statt {num(last.estimated, 2)}</span>
      </div>
      <div className="st-mcap">
        <span>{above} von {surprises.length} Quartalen darüber</span>
        <Key mark="ring">Erwartet</Key>
        <Key mark="dot">Gemeldet</Key>
      </div>
      <SeriesChart config={config} />
    </section>
  )
}

/** Anteile Kaufen, Halten, Verkaufen je Monat */
function RecHistoryCard({ recs, isPremium }: { recs: RecMonth[]; isPremium: boolean }) {
  const title = <h3 className="st-mtitle">Empfehlungen im Verlauf</h3>
  if (!isPremium || recs.length === 0) {
    return (
      <section className="st-card st-mcard">
        {title}
        <div className="st-mcap mt-2 flex-col gap-2">
          {isPremium
            ? <span>Für diese Aktie liegen keine Empfehlungen der Analysten vor.</span>
            : <>
                <span>Wie sich Kaufen, Halten und Verkaufen über zwölf Monate verschoben haben, siehst du mit Premium.</span>
                <span><PremiumLink>Premium freischalten →</PremiumLink></span>
              </>}
        </div>
        <div style={{ height: 150 }} />
      </section>
    )
  }
  const months = recs.slice(-12)
  const latest = recs[recs.length - 1]
  const yearAgo = recs.length >= 13 ? recs[recs.length - 13] : null
  const share = (r: RecMonth, part: 'buy' | 'hold' | 'sell') => (r[part] / r.total) * 100
  const config: ChartConfig = {
    labels: months.map(r => monthLabel(r.date)),
    series: [
      { name: 'Kaufen', tone: 'a', values: months.map(r => share(r, 'buy')) },
      { name: 'Halten', tone: 'b', values: months.map(r => share(r, 'hold')) },
      { name: 'Verkaufen', tone: 'c', values: months.map(r => share(r, 'sell')) },
    ],
    kind: 'stacked',
    unit: 'pct',
    symbol: '',
    estimates: [],
    minEvery: 1,
    aria: `Empfehlungen der Analysten je Monat, ${monthLabel(months[0].date)} bis ${monthLabel(latest.date)}`,
    ariaFor: index => {
      const r = months[index]
      return `${monthLong(r.date)}: ${r.buy} Kaufen, ${r.hold} Halten, ${r.sell} Verkaufen`
    },
    tipFor: index => {
      const r = months[index]
      return {
        title: `Stand ${monthLong(r.date)}, ${r.total} Analysten`,
        rows: [
          { name: 'Kaufen', tone: 'a', value: `${r.buy} · ${pct(share(r, 'buy'), 0)}` },
          { name: 'Halten', tone: 'b', value: `${r.hold} · ${pct(share(r, 'hold'), 0)}` },
          { name: 'Verkaufen', tone: 'c', value: `${r.sell} · ${pct(share(r, 'sell'), 0)}` },
        ],
      }
    },
  }
  const diff = yearAgo ? share(latest, 'buy') - share(yearAgo, 'buy') : null
  return (
    <section className="st-card st-mcard">
      {title}
      <div className="st-mval">
        <b className="st-num"><span className="st-pre">Kaufen</span>{pct(share(latest, 'buy'), 0)}</b>
        {diff != null && yearAgo && <span className="st-delta st-num">{num(diff, 0, true)} PP ggü. {monthLabel(yearAgo.date)}</span>}
      </div>
      <div className="st-mcap">
        <Key mark="bar">Kaufen</Key>
        <Key mark="b">Halten</Key>
        <Key mark="c">Verkaufen</Key>
      </div>
      <SeriesChart config={config} />
    </section>
  )
}

export default function StockEstimatesClient({ ticker }: { ticker: string }) {
  const { isPremium, loading: premiumLoading } = usePremium()
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setData(null)
    load(ticker)
      .then(result => { if (!cancelled) setData(result) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [ticker])

  const rows = useMemo(() => {
    if (!data) return []
    return buildEstimateRows(
      data.estimates.map(e => ({
        date: e.date,
        revenue: isNum(e.estimatedRevenueAvg) ? e.estimatedRevenueAvg : null,
        eps: isNum(e.estimatedEpsAvg) ? e.estimatedEpsAvg : null,
        revenueAnalysts: isNum(e.numberAnalystEstimatedRevenue) ? e.numberAnalystEstimatedRevenue : null,
        epsAnalysts: isNum(e.numberAnalystsEstimatedEps) ? e.numberAnalystsEstimatedEps : null,
      })),
      data.actuals,
      { historyYears: HISTORY_YEARS },
    )
  }, [data])
  const raw = useMemo(() => new Map((data?.estimates ?? []).map(e => [e.date.slice(0, 10), e])), [data])

  const currency = data?.estimates[0]?.currency ?? data?.actualsCurrency ?? detectTickerCurrency(ticker)
  const convertedFrom = data?.estimates[0]?.convertedFrom ?? null
  const symbol = currencySymbol(currency)

  const head = (
    <div className="st-sechead">
      <h2>Prognosen</h2>
      <span className="text-xs text-theme-muted">
        Erwartungen der Analysten, Angaben in {currencyName(currency)}
        {convertedFrom ? `, Schätzungen umgerechnet aus ${convertedFrom} zum heutigen Wechselkurs` : ''}
      </span>
    </div>
  )

  if (loading || premiumLoading || !data) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <section className="st-card flex h-64 items-center justify-center px-4 text-center text-[13px] text-theme-muted">
          {loading || premiumLoading ? 'Schätzungen laden' : `Für ${ticker} liegen keine Schätzungen vor.`}
        </section>
      </div>
    )
  }

  const { consensus, targets, surprises, recs, price, history } = data
  if (!consensus && !targets.length && !rows.some(row => row.kind === 'estimate') && !surprises.length) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <section className="st-card flex h-40 items-center justify-center px-4 text-center text-[13px] text-theme-muted">
          Für {ticker} liegen keine Kursziele und keine Schätzungen der Analysten vor.
        </section>
      </div>
    )
  }

  const locked = new Set(
    isPremium ? [] : rows.filter(row => row.kind === 'estimate').slice(FREE_ESTIMATE_YEARS).map(row => row.date),
  )
  const potential = consensus && price ? ((consensus.mean - price) / price) * 100 : null
  const latestRec = recs[recs.length - 1] ?? null
  const above = surprises.filter(s => s.actual > s.estimated).length
  const nowDay = today()
  const recent = targets.filter(t => isoToDay(t.date) >= nowDay - 365)
  const quarter = targets.filter(t => isoToDay(t.date) >= nowDay - 91)
  const quarterAvg = quarter.length ? quarter.reduce((sum, t) => sum + t.target, 0) / quarter.length : null

  const tiles: Array<{ label: string; value: React.ReactNode; sub: string; tone?: string }> = [
    {
      label: 'Kursziel',
      value: consensus ? money(consensus.mean, symbol) : '–',
      sub: consensus ? (consensus.median != null ? `Konsens, Median ${money(consensus.median, symbol)}` : 'Konsens der Analysten') : 'keine Kursziele',
    },
    {
      label: 'Potenzial',
      value: potential != null ? pct(potential, 1, true) : '–',
      tone: growthTone(potential),
      sub: potential != null ? `zum Kurs von ${money(price, symbol)}` : consensus ? 'ohne aktuellen Kurs' : 'ohne Kursziel',
    },
    isPremium
      ? {
          label: 'Empfehlungen',
          value: latestRec ? `${pct((latestRec.buy / latestRec.total) * 100, 0)} Kaufen` : '–',
          sub: latestRec ? `${latestRec.buy} von ${latestRec.total} Analysten` : 'keine Empfehlungen',
        }
      : { label: 'Empfehlungen', value: <PremiumLink>Premium</PremiumLink>, sub: 'Kaufen, Halten, Verkaufen' },
    {
      label: 'Über der Schätzung',
      value: surprises.length ? `${above} von ${surprises.length}` : '–',
      sub: surprises.length ? 'Quartale, Gewinn je Aktie' : 'keine Quartalsmeldungen',
    },
  ]

  const estimateRows = rows.filter(row => row.kind === 'estimate')
  const firstEstimate = estimateRows[0]?.date
  const lockedCell = (
    <Link href="/pricing" title="Mit Premium verfügbar" aria-label="Mit Premium verfügbar" className="inline-flex text-theme-muted transition-colors hover:text-theme-primary">
      <LockClosedIcon className="h-3 w-3" />
    </Link>
  )
  const cells = (render: (row: EstimateRow) => React.ReactNode, onlyEstimates = false) =>
    rows.map(row => (
      <td key={row.date} className={row.date === firstEstimate ? 'st-est-start' : undefined}>
        {locked.has(row.date) ? lockedCell : onlyEstimates && row.kind !== 'estimate' ? '' : render(row)}
      </td>
    ))
  const growthCell = (value: number | null) =>
    value == null ? <span className="text-theme-muted">–</span> : <span className={growthTone(value)}>{pct(value, 1, true)}</span>

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}

      <section className="st-card st-kpis st-gkpis" aria-label="Prognosen in Kürze">
        {tiles.map(tile => (
          <div key={tile.label} className="st-kpi">
            <div className="st-kpi-l">{tile.label}</div>
            <div className={`st-kpi-v st-num ${tile.tone ?? ''}`}>{tile.value}</div>
            <div className="st-kpi-s">{tile.sub}</div>
          </div>
        ))}
      </section>

      {(consensus || targets.length > 0) && price != null && (
        <section className="st-card st-sig" aria-label="Kursziele der Analysten">
          <div className="st-tcol">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="st-rail-title">Kursziele</h2>
              <span className="text-[11.5px] text-theme-muted">
                {recent.length > 0 ? `${recent.length} ${recent.length === 1 ? 'Kursziel' : 'Kursziele'} in den letzten 12 Monaten` : 'keine Kursziele in den letzten 12 Monaten'}
              </span>
            </div>
            <StockTargetChart history={history} price={price} consensus={consensus} targets={targets} symbol={symbol} />
            <div className="st-mcap">
              <Key mark="line">Kurs</Key>
              {recent.length > 0 && <Key mark="pt">Kursziel eines Hauses</Key>}
              {consensus && <Key mark="dash">Konsens</Key>}
              {consensus && <Key mark="thin">Höchstes und tiefstes Ziel</Key>}
            </div>
          </div>

          <aside className="st-rail" aria-label="Empfehlungen und neueste Kursziele">
            <div className="st-rail-in">
              <section className="st-rail-sec">
                <div className="flex min-h-[20px] items-center gap-2">
                  <h3 className="whitespace-nowrap text-[13px] font-semibold text-theme-primary">Empfehlungen</h3>
                  {isPremium && latestRec && (
                    <span className="ml-auto whitespace-nowrap text-[11.5px] text-theme-muted"><span className="st-num">{latestRec.total}</span> Analysten</span>
                  )}
                </div>
                {isPremium ? (
                  latestRec ? (
                    <>
                      <div className="st-cons mt-2" role="img" aria-label={`${latestRec.buy} Kaufen, ${latestRec.hold} Halten, ${latestRec.sell} Verkaufen`}>
                        {latestRec.buy > 0 && <div className="st-num" style={{ flex: `${latestRec.buy} 1 0`, background: 'var(--st-a)', color: 'var(--color-bg-card)' }}>{latestRec.buy}</div>}
                        {latestRec.hold > 0 && <div className="st-num" style={{ flex: `${latestRec.hold} 1 0`, background: 'var(--st-b)', color: 'var(--color-bg-card)' }}>{latestRec.hold}</div>}
                        {latestRec.sell > 0 && <div className="st-num" style={{ flex: `${latestRec.sell} 1 0`, background: 'var(--st-c)', color: 'var(--color-bg-card)' }}>{latestRec.sell}</div>}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-[11.5px] text-theme-secondary">
                        <Key mark="bar">Kaufen {pct((latestRec.buy / latestRec.total) * 100, 0)}</Key>
                        <Key mark="b">Halten {pct((latestRec.hold / latestRec.total) * 100, 0)}</Key>
                        <Key mark="c">Verkaufen {pct((latestRec.sell / latestRec.total) * 100, 0)}</Key>
                      </div>
                      <div className="st-rail-foot"><span>Stand {monthLong(latestRec.date)}</span></div>
                    </>
                  ) : (
                    <p className="mt-2 text-[11.5px] text-theme-muted">Für diese Aktie liegen keine Empfehlungen vor.</p>
                  )
                ) : (
                  <div className="mt-1.5 flex flex-col gap-1.5 text-[11.5px] text-theme-muted">
                    <span>Wie viele Analysten zum Kaufen, Halten oder Verkaufen raten, siehst du mit Premium.</span>
                    <span><PremiumLink>Premium freischalten →</PremiumLink></span>
                  </div>
                )}
              </section>

              <section className="st-rail-sec">
                <div className="flex min-h-[20px] items-center gap-2">
                  <h3 className="whitespace-nowrap text-[13px] font-semibold text-theme-primary">Neueste Kursziele</h3>
                </div>
                {targets.length ? (
                  <ul className="mt-1">
                    {targets.slice(0, RAIL_TARGETS).map((t, index) => {
                      const dir = t.previous == null || t.previous === t.target ? null : t.target > t.previous ? 'up' : 'down'
                      const sub = t.previous == null
                        ? t.priceThen != null ? `Kurs am Tag ${money(t.priceThen, symbol)}` : 'erstes Kursziel'
                        : t.previous === t.target ? 'bestätigt' : `${dir === 'up' ? 'angehoben' : 'gesenkt'} von ${money(t.previous, symbol)}`
                      return (
                        <li key={`${t.date}-${t.company}-${index}`} className="st-rail-row">
                          <span className="min-w-0 break-words font-medium text-theme-primary">{t.company}</span>
                          <span className={`st-num inline-flex items-center justify-end gap-1.5 whitespace-nowrap text-xs font-medium ${dir === 'up' ? 'st-up' : dir === 'down' ? 'st-down' : 'text-theme-primary'}`}>
                            {dir && <Tri dir={dir} />}{money(t.target, symbol)}
                          </span>
                          <span className="col-span-2 text-[11.5px] text-theme-muted">{dateDE(t.date)} · {sub}</span>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="mt-2 text-[11.5px] text-theme-muted">Keine einzelnen Kursziele gemeldet.</p>
                )}
                {quarterAvg != null && (
                  <div className="st-rail-foot">
                    <span>{quarter.length} in den letzten 3 Monaten, Mittel <span className="st-num">{money(quarterAvg, symbol)}</span></span>
                  </div>
                )}
              </section>
            </div>
          </aside>
        </section>
      )}

      <div className="st-mgrid st-ggrid">
        <EstimateCard title="Umsatz" metric="revenue" unit="money" rows={rows} raw={raw} locked={locked} symbol={symbol} />
        <EstimateCard title="Gewinn je Aktie" metric="eps" unit="share" rows={rows} raw={raw} locked={locked} symbol={symbol} />
        <SurpriseCard surprises={surprises} />
        <RecHistoryCard recs={recs} isPremium={isPremium} />
      </div>

      {rows.length > 0 && (
        <section className="st-card st-tablewrap">
          <table className="st-nums st-fin st-fin--est st-num text-theme-primary">
            <caption className="sr-only">Umsatz und Gewinn je Aktie je Geschäftsjahr, gemeldet und geschätzt</caption>
            <thead>
              <tr>
                <th>Geschäftsjahr</th>
                {rows.map(row => (
                  <th key={row.date} className={row.date === firstEstimate ? 'st-est-start' : undefined}>
                    <span className="block text-theme-secondary">{row.year}</span>
                    <span className="block text-[10.5px] font-normal">{row.kind === 'estimate' ? 'Schätzung' : 'Ist'}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="st-fin-major"><td>Umsatz</td>{cells(row => big(row.revenue, symbol))}</tr>
              <tr className="st-fin-sub"><td>ggü. Vorjahr</td>{cells(row => growthCell(row.revenueGrowth))}</tr>
              <tr className="st-fin-sub"><td>Analysten</td>{cells(row => row.revenueAnalysts ?? '–', true)}</tr>
              <tr className="st-fin-major"><td>Gewinn je Aktie</td>{cells(row => money(row.eps, symbol))}</tr>
              <tr className="st-fin-sub"><td>ggü. Vorjahr</td>{cells(row => growthCell(row.epsGrowth))}</tr>
              <tr className="st-fin-sub"><td>Analysten</td>{cells(row => row.epsAnalysts ?? '–', true)}</tr>
            </tbody>
          </table>
        </section>
      )}

      <p className="text-xs leading-relaxed text-theme-muted">
        Gemeldete Geschäftsjahre mit den ausgewiesenen Zahlen (Gewinn je Aktie verwässert), offene Jahre mit dem Mittel der Schätzungen; die feine Linie im Balken reicht von der tiefsten bis zur höchsten Schätzung. Das Jahr nennt den Stichtag des Geschäftsjahres.
        {' '}Beim Vergleich mit der Schätzung zählt der Gewinn je Aktie so, wie ihn die Analysten rechnen (teils bereinigt); er kann vom Ergebnis im Abschluss abweichen.
        {' '}Kursziele gelten für die nächsten zwölf Monate. Quelle: Analysten großer Banken und Research-Häuser, über Financial Modeling Prep.
        {locked.size > 0 && (
          <>
            {' '}Ohne Premium siehst du die nächsten {FREE_ESTIMATE_YEARS} Prognosejahre.{' '}
            <Link href="/pricing" className="text-theme-secondary transition-colors hover:text-theme-primary">Alle Jahre freischalten →</Link>
          </>
        )}
      </p>
    </div>
  )
}
