// src/components/stock/StockGrowthClient.tsx
// Ansicht "Wachstum" im Bereich Zahlen: wie schnell Umsatz, Gewinn und
// Cashflow wachsen. Oben vier Werte, darunter vier Felder in der Chart-Sprache
// des Überblicks, am Ende alle Raten als Tabelle.
//
// Die Raten entstehen aus denselben Jahreszahlen wie die Kennzahlen-Felder im
// Überblick (/api/financial-data über metricData), die Erwartung aus denselben
// Schätzungen. So steht hier nie eine andere Zahl als dort.
//
// Ohne Premium wie bisher: die letzten fünf Geschäftsjahre, die Raten über
// fünf und zehn Jahre sind gesperrt.
'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronDownIcon } from '@heroicons/react/24/outline'
import { LockClosedIcon } from '@heroicons/react/24/solid'
import { currencySymbol } from '@/lib/displayFormat'
import SeriesChart, { TONE, formatUnit, type ChartConfig, type Tone, type Unit } from './SeriesChart'
import { currencyName, MONTHS_LONG, num, pct } from './format'
import { cagr, cagrBack, clipRange, expectedGrowth, indexed, yoyRates, type ExpectedGrowth } from './growthMath'
import { buildFrame, type FrameKey, type MetricFrame } from './metricData'
import { usePremium } from './usePremium'
import './stock.css'

interface GrowthMetric {
  key: FrameKey
  name: string
  unit: Unit
  /** Mehr ist besser: nur dann tragen die Raten Grün oder Rot */
  good: boolean
  estimate?: 'revenue' | 'eps'
}

// Namen wie in den Kennzahlen-Feldern des Überblicks
const METRICS: GrowthMetric[] = [
  { key: 'revenue', name: 'Umsatz', unit: 'money', good: true, estimate: 'revenue' },
  { key: 'ebitda', name: 'EBITDA', unit: 'money', good: true },
  { key: 'operatingIncome', name: 'EBIT', unit: 'money', good: true },
  { key: 'netIncome', name: 'Nettogewinn', unit: 'money', good: true },
  { key: 'eps', name: 'Gewinn je Aktie', unit: 'share', good: true, estimate: 'eps' },
  { key: 'fcf', name: 'Free Cash Flow', unit: 'money', good: true },
  { key: 'dps', name: 'Dividende je Aktie', unit: 'share', good: true },
  { key: 'shares', name: 'Aktien im Umlauf', unit: 'shares', good: false },
  { key: 'capex', name: 'Investitionen (CapEx)', unit: 'money', good: false },
  { key: 'rd', name: 'Forschung und Entwicklung', unit: 'money', good: false },
]

// Die drei Reihen, die Verlauf und Zeiträume vergleichen
const COMPARE: Array<{ key: FrameKey; name: string; short: string; tone: Tone }> = [
  { key: 'eps', name: 'Gewinn je Aktie', short: 'Gewinn', tone: 'a' },
  { key: 'fcf', name: 'Free Cash Flow', short: 'Cashflow', tone: 'b' },
  { key: 'revenue', name: 'Umsatz', short: 'Umsatz', tone: 'c' },
]

const PERIODS = [1, 3, 5, 10] as const
type PeriodYears = (typeof PERIODS)[number]
/** Ohne Premium sichtbar: Vorjahr und drei Jahre */
const FREE_PERIODS: PeriodYears[] = [1, 3]
const FREE_YEARS = 5
/** Elf Geschäftsjahre ergeben zehn Jahresraten und die Rate über zehn Jahre */
const FULL_YEARS = 11

interface Estimate { year: number; revenue: number | null; eps: number | null }

interface GrowthRow {
  metric: GrowthMetric
  values: Array<number | null>
  yoy: Array<number | null>
  latest: number | null
  rates: Record<PeriodYears, number | null>
  expected: ExpectedGrowth | null
}

/** Rate mit Vorzeichen. Jenseits von 1.000 % zählt die genaue Zahl nicht mehr (Sprung von fast null). */
const signed = (rate: number | null | undefined): string => {
  if (rate != null && Number.isFinite(rate) && Math.abs(rate) >= 1000) return rate > 0 ? `> ${pct(1000, 0, true)}` : `< ${pct(-1000, 0)}`
  return pct(rate, 1, true)
}
const toneOf = (rate: number | null, good: boolean) => (!good || rate == null || rate === 0 ? '' : rate > 0 ? 'st-up' : 'st-down')

function MetricSelect({ value, slot, options, onChange }: {
  value: FrameKey
  slot: number
  options: GrowthMetric[]
  onChange: (slot: number, key: FrameKey) => void
}) {
  const name = options.find(option => option.key === value)?.name ?? ''
  // Die Auswahl ist so breit wie ihr Text, damit der Pfeil direkt dahinter steht
  const width = useMemo(() => {
    if (typeof document === 'undefined') return undefined
    const context = document.createElement('canvas').getContext('2d')
    if (!context) return undefined
    context.font = '600 13px Inter, system-ui, sans-serif'
    return Math.ceil(context.measureText(name).width) + 28
  }, [name])
  return (
    <label className="st-msel">
      <select
        id={`stock-growth-${slot}`}
        aria-label={`Kennzahl in Feld ${slot + 1}`}
        value={value}
        style={width ? { width } : undefined}
        onChange={event => onChange(slot, event.target.value as FrameKey)}
      >
        {options.map(option => <option key={option.key} value={option.key}>{option.name}</option>)}
      </select>
      <ChevronDownIcon />
    </label>
  )
}

/** Veränderung zum Vorjahr als Balken je Geschäftsjahr */
function YearlyCard({ row, frame, span, symbol, slot, options, onChange }: {
  row: GrowthRow | undefined
  frame: MetricFrame
  span: number
  symbol: string
  slot: number
  options: GrowthMetric[]
  onChange: (slot: number, key: FrameKey) => void
}) {
  if (!row) return null
  const { metric, values, yoy } = row
  const last = frame.labels.length - 1
  // Jahresraten gibt es ab dem zweiten Geschäftsjahr
  const from = Math.max(1, frame.labels.length - span)
  const labels = frame.labels.slice(from)
  const rates = yoy.slice(from)
  const latest = yoy[last] ?? null
  const startYear = frame.labels[from - 1]
  const average = cagr(values[from - 1], values[last], Number(frame.labels[last]) - Number(startYear))

  const config: ChartConfig = {
    labels: labels.map(label => label.slice(2)),
    series: [{ name: metric.name, tone: 'a', values: rates }],
    kind: 'bars',
    unit: 'pct',
    symbol,
    estimates: [],
    minEvery: labels.length > 6 ? 2 : 1,
    aria: `${metric.name}: Veränderung zum Vorjahr, ${labels[0]} bis ${labels[labels.length - 1]}`,
    ariaFor: index => `Geschäftsjahr ${labels[index]}: ${signed(rates[index])}`,
    tipFor: index => ({
      title: `Geschäftsjahr ${labels[index]}`,
      value: rates[index] == null ? 'nicht berechenbar' : signed(rates[index]),
      note: `${formatUnit(values[from + index], metric.unit, symbol)} nach ${formatUnit(values[from + index - 1], metric.unit, symbol)}`,
    }),
    clip: clipRange(rates),
    // Reichen Jahre ins Minus, braucht die Achse eine Stufe mehr, sonst bleibt die halbe Fläche leer
    steps: rates.some(rate => rate != null && rate < 0) ? 4 : 3,
    emptyText: values.some(value => value != null && value < 0)
      ? 'Nach einem Verlust gibt es keine Wachstumsrate. Die Werte selbst stehen im Überblick und unter Finanzen.'
      : 'Für eine Rate braucht es zwei Geschäftsjahre in Folge.',
  }

  return (
    <section className="st-card st-mcard">
      <MetricSelect value={metric.key} slot={slot} options={options} onChange={onChange} />
      <div className="st-mval">
        <b className="st-num">{signed(latest)}</b>
        <span className="st-delta st-num">{formatUnit(row.latest, metric.unit, symbol)}</span>
      </div>
      <div className="st-mcap">
        <span>ggü. Vorjahr{average != null ? ` · Ø ${signed(average)} pro Jahr seit ${startYear}` : ''}</span>
      </div>
      <SeriesChart config={config} />
    </section>
  )
}

/** Gewinn, Cashflow und Umsatz auf denselben Startwert gesetzt: Was wächst schneller? */
function IndexCard({ frame, span, symbol }: { frame: MetricFrame; span: number; symbol: string }) {
  const last = frame.labels.length - 1
  const earliest = Math.max(0, last - span)
  // Eine Reihe zählt mit, wenn sie im Startjahr und im letzten Jahr positiv ist: Nur dann sagt
  // "x-fach" etwas. Ein Verlustjahr dazwischen bleibt als Delle sichtbar.
  const usable = (key: FrameKey, index: number) => (frame[key][index] ?? 0) > 0 && (frame[key][last] ?? 0) > 0
  const usableAt = (index: number) => COMPARE.filter(item => usable(item.key, index)).length
  // Startjahr: das früheste, in dem alle drei mitzählen und danach noch drei Jahre folgen.
  // Gibt es das nicht (Verluste, junge Firma), das früheste mit wenigstens einer Reihe.
  let from = -1
  for (let index = earliest; index <= last - 3 && from < 0; index++) if (usableAt(index) === COMPARE.length) from = index
  for (let index = earliest; index < last && from < 0; index++) if (usableAt(index) > 0) from = index
  const labels = from < 0 ? [] : frame.labels.slice(from)
  const all = COMPARE.map(item => ({ ...item, values: from >= 0 && usable(item.key, from) ? indexed(frame[item.key].slice(from)) : null }))
  const lines = all.filter((item): item is typeof item & { values: Array<number | null> } => item.values != null)
  const missing = all.filter(item => item.values == null)
  const lead = lines[0]
  const title = <h3 className="st-mtitle">Verlauf im Vergleich</h3>

  if (!lead || labels.length < 2) {
    return (
      <section className="st-card st-mcard">
        {title}
        <div className="st-mcap mt-2">Umsatz, Gewinn und Cashflow waren in diesen Jahren nicht durchgehend positiv, ein Vergleich ist so nicht möglich.</div>
        <div style={{ height: 168 }} />
      </section>
    )
  }

  const end = lead.values[lead.values.length - 1]
  const config: ChartConfig = {
    labels: labels.map(label => label.slice(2)),
    series: lines.map(line => ({ name: line.name, tone: line.tone, values: line.values })),
    kind: 'lines',
    unit: 'x',
    unitLabel: 'Index',
    endDigits: 0,
    symbol,
    estimates: [],
    minEvery: labels.length > 6 ? 2 : 1,
    aria: `${lines.map(line => line.name).join(', ')} im Vergleich, ${labels[0]} gleich 100`,
    ariaFor: index => `Geschäftsjahr ${labels[index]}: ${lines.map(line => `${line.name} ${num(line.values[index], 0)}`).join(', ')}`,
    tipFor: index => ({
      title: `Geschäftsjahr ${labels[index]}, ${labels[0]} = 100`,
      rows: lines.map(line => ({ name: line.name, tone: line.tone, value: num(line.values[index], 0) })),
    }),
  }

  return (
    <section className="st-card st-mcard">
      {title}
      <div className="st-mval">
        <b className="st-num"><span className="st-pre">{lead.name}</span>{end == null ? '–' : `${num(end / 100, 1)}-fach`}</b>
      </div>
      <div className="st-mcap">
        {lines.map(line => <span key={line.key} className="st-key"><i style={{ background: TONE[line.tone] }} />{line.short}</span>)}
        <span>{labels[0]} = 100</span>
        {missing.length > 0 && <span>ohne {missing.map(item => item.short).join(' und ')} (am Anfang oder Ende nicht positiv)</span>}
      </div>
      <SeriesChart config={config} />
    </section>
  )
}

/** Dieselben drei Reihen als Durchschnitt pro Jahr über ein, drei, fünf und zehn Jahre */
function PaceCard({ rows, periods, isPremium, symbol }: {
  rows: GrowthRow[]
  periods: PeriodYears[]
  isPremium: boolean
  symbol: string
}) {
  const candidates = COMPARE
    .map(item => ({ ...item, row: rows.find(row => row.metric.key === item.key) }))
    .filter((item): item is typeof item & { row: GrowthRow } => !!item.row)
  const shown = periods.filter(years => candidates.some(line => line.row.rates[years] != null))
  // Reihen ohne eine einzige Rate (Verluste) bleiben weg, statt nur in der Legende zu stehen
  const lines = candidates.filter(line => shown.some(years => line.row.rates[years] != null))
  const without = candidates.filter(line => !lines.includes(line))
  const title = <h3 className="st-mtitle">Tempo nach Zeitraum</h3>
  const leadPeriod: PeriodYears | undefined = shown.includes(3) ? 3 : shown[shown.length - 1]
  const lead = leadPeriod == null ? undefined : lines.find(line => line.row.rates[leadPeriod] != null) ?? lines[0]

  if (!lead || leadPeriod == null) {
    return (
      <section className="st-card st-mcard">
        {title}
        <div className="st-mcap mt-2">Für einen Vergleich der Zeiträume fehlen die Raten: zu wenige Jahre oder Verluste.</div>
        <div style={{ height: 168 }} />
      </section>
    )
  }

  const periodName = (years: PeriodYears) => (years === 1 ? 'Letztes Geschäftsjahr' : `${years} Jahre, Durchschnitt pro Jahr`)
  const config: ChartConfig = {
    labels: shown.map(years => `${years} J.`),
    series: lines.map(line => ({ name: line.name, tone: line.tone, values: shown.map(years => line.row.rates[years]) })),
    kind: 'grouped',
    unit: 'pct',
    symbol,
    estimates: [],
    minEvery: 1,
    aria: `Wachstum pro Jahr über ${shown.join(', ')} Jahre: ${lines.map(line => line.name).join(', ')}`,
    ariaFor: index => `${periodName(shown[index])}: ${lines.map(line => `${line.name} ${signed(line.row.rates[shown[index]])}`).join(', ')}`,
    tipFor: index => ({
      title: periodName(shown[index]),
      rows: lines.map(line => ({ name: line.name, tone: line.tone, value: signed(line.row.rates[shown[index]]) })),
    }),
    clip: clipRange(lines.flatMap(line => shown.map(years => line.row.rates[years]))),
  }

  return (
    <section className="st-card st-mcard">
      {title}
      <div className="st-mval">
        <b className="st-num">
          <span className="st-pre">{lead.name}, {leadPeriod === 1 ? 'Vorjahr' : `${leadPeriod} J.`}</span>{signed(lead.row.rates[leadPeriod])}
        </b>
      </div>
      <div className="st-mcap">
        {lines.map(line => <span key={line.key} className="st-key"><i className="st-box" style={{ background: TONE[line.tone] }} />{line.short}</span>)}
        {without.length > 0 && <span>ohne {without.map(line => line.short).join(' und ')}</span>}
        {!isPremium && (
          <Link href="/pricing" className="inline-flex items-center gap-1 transition-colors hover:text-theme-primary">
            <LockClosedIcon className="h-2.5 w-2.5" />5 und 10 J.
          </Link>
        )}
      </div>
      <SeriesChart config={config} />
    </section>
  )
}

export default function StockGrowthClient({ ticker }: { ticker: string }) {
  const { isPremium, loading: premiumLoading } = usePremium()
  const [frame, setFrame] = useState<MetricFrame | null>(null)
  const [currency, setCurrency] = useState('USD')
  const [convertedFrom, setConvertedFrom] = useState<string | null>(null)
  const [estimates, setEstimates] = useState<Estimate[]>([])
  const [loading, setLoading] = useState(true)
  const [span, setSpan] = useState(FREE_YEARS)
  const [slots, setSlots] = useState<FrameKey[]>(['revenue', 'eps'])

  useEffect(() => { setSpan(isPremium ? 10 : FREE_YEARS) }, [isPremium])

  useEffect(() => {
    if (premiumLoading) return
    let cancelled = false
    setLoading(true)
    setFrame(null)
    const years = isPremium ? FULL_YEARS : FREE_YEARS
    fetch(`/api/financial-data/${ticker}?years=${years}&period=annual`)
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (cancelled) return
        const built = json ? buildFrame(json, 'annual', years) : null
        setFrame(built && built.labels.length > 0 ? built : null)
        if (json?._currency?.currency) setCurrency(json._currency.currency)
        setConvertedFrom(json?._currency?.convertedFrom ?? null)
      })
      .catch(() => { if (!cancelled) setFrame(null) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [ticker, isPremium, premiumLoading])

  // Schätzungen der Analysten: kommen in Berichtswährung, die Ist-Zahlen bei
  // ADRs schon in Kurswährung. Ohne Wechselkurs lieber keine Erwartung zeigen.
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
            .map(e => ({
              year: e.year,
              revenue: typeof e?.revenue?.avg === 'number' ? e.revenue.avg * fx : null,
              eps: typeof e?.eps?.avg === 'number' ? e.eps.avg * fx : null,
            })),
        )
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [ticker])

  const rows = useMemo<GrowthRow[]>(() => {
    if (!frame) return []
    const last = frame.labels.length - 1
    const lastYear = Number(frame.labels[last])
    return METRICS
      .map(metric => {
        const values = frame[metric.key]
        const yoy = yoyRates(frame.labels, values)
        return {
          metric,
          values,
          yoy,
          latest: values[last] ?? null,
          rates: {
            1: yoy[last] ?? null,
            3: cagrBack(frame.labels, values, 3),
            5: cagrBack(frame.labels, values, 5),
            10: cagrBack(frame.labels, values, 10),
          },
          expected: metric.estimate
            ? expectedGrowth(lastYear, values[last], estimates.map(e => ({ year: e.year, value: metric.estimate === 'revenue' ? e.revenue : e.eps })))
            : null,
        }
      })
      // Kennzahlen ganz ohne Werte (keine Dividende, keine Forschung) bleiben weg
      .filter(row => row.values.some(value => value != null))
  }, [frame, estimates])

  const symbol = currencySymbol(currency)
  const periods = isPremium ? [...PERIODS] : FREE_PERIODS
  const options = rows.map(row => row.metric)
  const rowOf = (key: FrameKey) => rows.find(row => row.metric.key === key)
  const changeSlot = (slot: number, key: FrameKey) => setSlots(current => current.map((value, index) => (index === slot ? key : value)))
  // Fehlt die gewählte Kennzahl bei dieser Aktie, rückt die erste vorhandene nach
  const slotRows = slots.map(key => rowOf(key) ?? rows[0])

  const lastLabel = frame ? frame.labels[frame.labels.length - 1] : null
  const lastDate = frame?.dates[frame.dates.length - 1]
  const fiscalMonth = lastDate ? MONTHS_LONG[Number(lastDate.slice(5, 7)) - 1] : null
  const expectedRow = rowOf('eps')?.expected ? rowOf('eps') : rowOf('revenue')?.expected ? rowOf('revenue') : undefined
  const expectedYear = rows.map(row => row.expected?.toYear).find(year => year != null)

  const lockedLink = (label: string) => (
    <Link href="/pricing" title="Mit Premium verfügbar" className="inline-flex h-[26px] items-center gap-1 rounded-md px-2 text-xs font-medium text-theme-muted transition-colors hover:text-theme-primary">
      <LockClosedIcon className="h-3 w-3" />{label}
    </Link>
  )
  const lockedCell = (
    <Link href="/pricing" title="Mit Premium verfügbar" aria-label="Mit Premium verfügbar" className="inline-flex text-theme-muted transition-colors hover:text-theme-primary">
      <LockClosedIcon className="h-3 w-3" />
    </Link>
  )
  const rateCell = (row: GrowthRow, years: PeriodYears) => {
    if (!periods.includes(years)) return lockedCell
    const rate = row.rates[years]
    return rate == null ? <span className="text-theme-muted">–</span> : <span className={toneOf(rate, row.metric.good)}>{signed(rate)}</span>
  }

  const head = (
    <div className="st-sechead">
      <h2>Wachstum</h2>
      <span className="text-xs text-theme-muted">
        {fiscalMonth ? `Geschäftsjahr endet im ${fiscalMonth}, Angaben in ${currencyName(currency)}` : ''}
        {convertedFrom ? `, umgerechnet aus ${convertedFrom} zum heutigen Wechselkurs` : ''}
      </span>
      <div className="st-ctrls">
        <div className="st-seg" role="group" aria-label="Zeitraum der Charts">
          <button type="button" aria-pressed={span === 5} onClick={() => setSpan(5)}>5{' '}J.</button>
          {isPremium
            ? <button type="button" aria-pressed={span === 10} onClick={() => setSpan(10)}>10{' '}J.</button>
            : lockedLink('10 J.')}
        </div>
      </div>
    </div>
  )

  if (loading || premiumLoading || !frame || rows.length === 0) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <section className="st-card flex h-64 items-center justify-center px-4 text-center text-[13px] text-theme-muted">
          {loading || premiumLoading ? 'Zahlen laden' : `Für ${ticker} liegen keine Jahreszahlen vor.`}
        </section>
      </div>
    )
  }

  const tiles: Array<{ label: string; value: string; sub: string }> = COMPARE
    .slice()
    .sort((a, b) => METRICS.findIndex(m => m.key === a.key) - METRICS.findIndex(m => m.key === b.key))
    .map(item => {
      const row = rowOf(item.key)
      const three = row?.rates[3] ?? null
      const one = row?.rates[1] ?? null
      if (three != null) return { label: item.name, value: signed(three), sub: 'pro Jahr, letzte 3 Jahre' }
      if (one != null) return { label: item.name, value: signed(one), sub: `im Geschäftsjahr ${lastLabel}` }
      // Ohne Rate: sagen, woran es liegt
      const negative = row?.values.some(value => value != null && value < 0)
      return { label: item.name, value: '–', sub: negative ? 'bei Verlusten keine Wachstumsrate' : 'zu wenige Jahre für eine Rate' }
    })
  tiles.push(expectedRow?.expected
    ? {
        label: `Erwartet: ${expectedRow.metric.name}`,
        value: signed(expectedRow.expected.rate),
        sub: `${expectedRow.expected.years > 1 ? 'pro Jahr ' : ''}bis Geschäftsjahr ${expectedRow.expected.toYear}`,
      }
    : { label: 'Erwartet', value: '–', sub: 'keine Schätzungen der Analysten' })

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}

      <section className="st-card st-kpis st-gkpis" aria-label="Wachstum in Kürze">
        {tiles.map(tile => (
          <div key={tile.label} className="st-kpi">
            <div className="st-kpi-l">{tile.label}</div>
            <div className="st-kpi-v st-num">{tile.value}</div>
            <div className="st-kpi-s">{tile.sub}</div>
          </div>
        ))}
      </section>

      <div className="st-mgrid st-ggrid">
        {slotRows.map((row, slot) => (
          <YearlyCard key={slot} row={row} frame={frame} span={span} symbol={symbol} slot={slot} options={options} onChange={changeSlot} />
        ))}
        <IndexCard frame={frame} span={span} symbol={symbol} />
        <PaceCard rows={rows} periods={periods} isPremium={isPremium} symbol={symbol} />
      </div>

      <section className="st-card st-tablewrap">
        <table className="st-nums st-num text-theme-primary">
          <caption className="sr-only">Wachstumsraten je Kennzahl: letztes Geschäftsjahr, Durchschnitt pro Jahr über 3, 5 und 10 Jahre, Erwartung der Analysten</caption>
          <thead>
            <tr>
              <th>Kennzahl</th>
              <th>GJ {lastLabel}</th>
              <th>ggü. Vorjahr</th>
              <th>3 Jahre</th>
              <th>5 Jahre</th>
              <th>10 Jahre</th>
              <th>Erwartet</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.metric.key}>
                <td>{row.metric.name}</td>
                <td>{formatUnit(row.latest, row.metric.unit, symbol)}</td>
                {PERIODS.map(years => <td key={years}>{rateCell(row, years)}</td>)}
                <td>
                  {row.expected
                    ? <span className={toneOf(row.expected.rate, row.metric.good)}>{signed(row.expected.rate)}</span>
                    : <span className="text-theme-muted">–</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <p className="text-xs leading-relaxed text-theme-muted">
        3, 5 und 10 Jahre zeigen den Durchschnitt pro Jahr. Ein Strich steht, wo ein Wert fehlt oder der Anfangs- oder Endwert nicht positiv ist.
        {expectedYear != null ? ` Erwartet: laut Schätzungen der Analysten bis Geschäftsjahr ${expectedYear}, pro Jahr.` : ''}
        {!isPremium && (
          <>
            {' '}Ohne Premium siehst du die letzten fünf Geschäftsjahre.{' '}
            <Link href="/pricing" className="text-theme-secondary transition-colors hover:text-theme-primary">Ganze Historie freischalten →</Link>
          </>
        )}
      </p>
    </div>
  )
}
