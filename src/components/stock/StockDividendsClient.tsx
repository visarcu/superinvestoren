// src/components/stock/StockDividendsClient.tsx
// Ansicht "Dividende" im Bereich Zahlen: was je Aktie ausgeschüttet wird, wie
// schnell es wächst und wie gut es gedeckt ist. Oben acht Werte, darunter vier
// Felder in der Chart-Sprache des Überblicks, dann Jahre und Zahlungen als
// Tabelle und die Aktiensplits.
//
// Die Zahlen kommen aus /api/dividends/[ticker]. Die Route sagt in status, was
// sie laden konnte: Ein Strich heißt hier "unbekannt", "keine" heißt, dass die
// Zahlungen geladen wurden und nichts kam. Ohne die Splits liefert die Route
// unbereinigte Jahreswerte (Apple 2019: 3,04 statt 0,76 $), dann bleiben alle
// Jahreswerte weg.
'use client'

import React, { useEffect, useState } from 'react'
import { currencySymbol } from '@/lib/displayFormat'
import SeriesChart, { DeltaTag, deltaOf, type ChartConfig } from './SeriesChart'
import { currencyName, dateDE, isoToDay, money, num, pct } from './format'
import { clipRange } from './growthMath'
import './stock.css'

interface YearValue { year: number; value: number }
interface Payment {
  /** Ex-Tag: ab diesem Tag wird die Aktie ohne die Dividende gehandelt */
  date: string
  /** Betrag, um spätere Splits bereinigt */
  adjusted: number
  /** Betrag, wie er damals gezahlt wurde */
  paid: number
  payDate: string | null
}
interface Pace { years: number; rate: number; start: number; end: number }
interface Split { date: string; numerator: number; denominator: number }

interface Dividends {
  currency: string
  /** Kalenderjahre mit Zahlung, aufsteigend, um Splits bereinigt */
  years: YearValue[]
  /** Einzelzahlungen, jüngste zuerst */
  payments: Payment[]
  /** Ausschüttungsquote je Jahr in Prozent, aufsteigend */
  payout: YearValue[]
  pace: Pace[]
  /** null, wenn die Route Rendite und Dividende der letzten zwölf Monate nicht berechnen konnte */
  current: { yield: number; ttm: number; payoutRatio: number; payoutNote: string | null } | null
  /** Freier Cashflow je ausgeschüttetem Betrag; null ohne Abschlussdaten */
  coverage: number | null
  failures: string[]
  historyLoaded: boolean
  priceAvailable: boolean
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isoDay = (value: unknown): string | null => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null)

function parse(json: any): Dividends {
  const failures: string[] = Array.isArray(json?.status?.temporaryFailures) ? json.status.temporaryFailures : []
  // Ohne die Splits sind die Jahreswerte der Route nicht bereinigt: lieber keine als falsche.
  // Die Einzelzahlungen und die Dividende der letzten zwölf Monate hängen nicht an diesem Abruf.
  const yearly = !failures.includes('splits')

  const years: YearValue[] = yearly
    ? Object.entries((json?.historical ?? {}) as Record<string, unknown>)
        .map(([year, value]) => ({ year: Number(year), value }))
        .filter((row): row is YearValue => Number.isInteger(row.year) && finite(row.value) && row.value > 0)
        .sort((a, b) => a.year - b.year)
    : []

  const payments: Payment[] = (Array.isArray(json?.quarterlyHistory) ? (json.quarterlyHistory as any[]) : [])
    .map(row => {
      const date = isoDay(row?.date)
      const adjusted = finite(row?.adjAmount) && row.adjAmount > 0 ? row.adjAmount : finite(row?.amount) ? row.amount : 0
      const paid = finite(row?.amount) && row.amount > 0 ? row.amount : adjusted
      return date && adjusted > 0 ? { date, adjusted, paid, payDate: isoDay(row?.paymentDate) } : null
    })
    .filter((row): row is Payment => row != null)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))

  const payout: YearValue[] = yearly
    ? (Array.isArray(json?.payoutRatioHistory) ? (json.payoutRatioHistory as any[]) : [])
        .filter(row => Number.isInteger(row?.year) && finite(row?.payoutRatio) && row.payoutRatio > 0)
        .map(row => ({ year: row.year as number, value: (row.payoutRatio as number) * 100 }))
        .sort((a, b) => a.year - b.year)
    : []

  const pace: Pace[] = yearly
    ? (Array.isArray(json?.cagrAnalysis) ? (json.cagrAnalysis as any[]) : [])
        .filter(row => finite(row?.years) && finite(row?.cagr) && finite(row?.startValue) && finite(row?.endValue))
        .map(row => ({ years: row.years as number, rate: row.cagr as number, start: row.startValue as number, end: row.endValue as number }))
        .sort((a, b) => a.years - b.years)
    : []

  const info = json?.currentInfo
  const payoutText: unknown = info?.payoutSafety?.text
  return {
    currency: typeof json?.currency === 'string' && json.currency ? json.currency : 'USD',
    years,
    payments,
    payout,
    pace,
    current: info
      ? {
          yield: finite(info.currentYield) && info.currentYield > 0 ? info.currentYield : 0,
          ttm: finite(info.dividendPerShareTTM) && info.dividendPerShareTTM > 0 ? info.dividendPerShareTTM : 0,
          payoutRatio: finite(info.payoutRatio) && info.payoutRatio > 0 ? info.payoutRatio : 0,
          payoutNote: typeof payoutText === 'string' && payoutText && payoutText !== 'Keine Daten' ? payoutText : null,
        }
      : null,
    coverage: finite(json?.financialHealth?.freeCashFlowCoverage) ? json.financialHealth.freeCashFlowCoverage : null,
    failures,
    // Ältere Antworten aus dem Zwischenspeicher tragen die Kennzeichen noch nicht: dann gilt der Teil als geladen
    historyLoaded: json?.status?.historyLoaded !== false,
    priceAvailable: json?.status?.priceAvailable !== false,
  }
}

/** Einzelzahlung: zwei Stellen, bei krummen Beträgen (0,205 $) bis zu vier, damit kleine Erhöhungen sichtbar bleiben */
function amount(value: number, symbol: string): string {
  const digits = [2, 3].find(d => Math.abs(value * 10 ** d - Math.round(value * 10 ** d)) < 1e-6) ?? 4
  return money(value, symbol, digits)
}

const signed = (rate: number | null | undefined): string => pct(rate, 1, true)
const toneOf = (rate: number | null) => (rate == null || rate === 0 ? '' : rate > 0 ? 'st-up' : 'st-down')
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1)

/** Jahre lückenlos bis zum letzten, fehlende als null, höchstens `max`: So bleibt ein ausgesetztes Jahr als Lücke sichtbar */
function fillYears(rows: YearValue[], max: number): Array<{ year: number; value: number | null }> {
  if (rows.length === 0) return []
  const byYear = new Map(rows.map(row => [row.year, row.value]))
  const last = rows[rows.length - 1].year
  const first = Math.max(rows[0].year, last - max + 1)
  const filled: Array<{ year: number; value: number | null }> = []
  for (let year = first; year <= last; year++) filled.push({ year, value: byYear.get(year) ?? null })
  return filled
}

/** Rhythmus aus dem mittleren Abstand der letzten Zahlungen; null, wenn er sich nicht einordnen lässt */
function rhythmOf(payments: Payment[]): string | null {
  if (payments.length < 2) return null
  const gaps: number[] = []
  for (let index = 0; index < Math.min(payments.length - 1, 6); index++) {
    gaps.push(isoToDay(payments[index].date) - isoToDay(payments[index + 1].date))
  }
  gaps.sort((a, b) => a - b)
  const median = gaps[Math.floor(gaps.length / 2)]
  if (median <= 45) return 'Monatlich'
  if (median <= 135) return 'Quartalsweise'
  if (median <= 270) return 'Halbjährlich'
  if (median <= 540) return 'Jährlich'
  return null
}

/** Deckung der Dividende durch den freien Cashflow. Die Route liefert 0 ohne Ausschüttung und einen negativen Wert bei negativem Cashflow. */
function coverageNote(coverage: number | null): string {
  if (coverage == null) return 'keine Abschlussdaten'
  if (coverage < 0) return 'freier Cashflow negativ'
  if (coverage === 0) return 'keine Ausschüttung im letzten Jahr'
  if (coverage >= 2) return 'gut abgesichert'
  if (coverage >= 1.5) return 'solide gedeckt'
  if (coverage >= 1) return 'knapp gedeckt'
  return 'nicht vollständig gedeckt'
}

/** Sagt, warum Werte fehlen oder dass nichts gezahlt wird, statt nur Striche zu zeigen */
function Notice({ title, lines, onRetry }: { title: string; lines: string[]; onRetry?: () => void }) {
  return (
    <section role="status" className="st-card flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3.5 py-3">
      <div className="min-w-0">
        <div className="text-[13px] font-semibold text-theme-primary">{title}</div>
        {lines.map(line => (
          <p key={line} className="mt-0.5 text-[12.5px] leading-relaxed text-theme-muted">{line}</p>
        ))}
      </div>
      {onRetry && <button type="button" className="st-chip" onClick={onRetry}>Erneut versuchen</button>}
    </section>
  )
}

const YEARS_IN_CHART = 15
const PAYMENTS_IN_CHART = 12
const PAYMENTS_IN_TABLE = 40

export default function StockDividendsClient({ ticker, name }: { ticker: string; name?: string }) {
  const [data, setData] = useState<Dividends | null>(null)
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [reloadKey, setReloadKey] = useState(0)
  const [view, setView] = useState<'years' | 'payments'>('years')
  // null: noch nicht geladen; 'failed': Abruf gescheitert
  const [splits, setSplits] = useState<Split[] | 'failed' | null>(null)

  useEffect(() => {
    let cancelled = false
    setPhase('loading')
    fetch(`/api/dividends/${ticker}`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(json => {
        if (cancelled) return
        const parsed = parse(json)
        setData(parsed)
        // Ohne Jahreswerte gleich die Einzelzahlungen zeigen statt einer leeren Tabelle
        setView(parsed.years.length === 0 && parsed.payments.length > 0 ? 'payments' : 'years')
        setPhase('ready')
      })
      .catch(() => { if (!cancelled) { setData(null); setPhase('failed') } })
    return () => { cancelled = true }
  }, [ticker, reloadKey])

  useEffect(() => {
    let cancelled = false
    setSplits(null)
    fetch(`/api/stock-splits/${ticker}`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(json => {
        if (cancelled) return
        const rows: Split[] = (Array.isArray(json?.splits) ? (json.splits as any[]) : [])
          .map(row => ({ date: isoDay(row?.date), numerator: row?.numerator, denominator: row?.denominator }))
          .filter((row): row is Split => row.date != null && finite(row.numerator) && finite(row.denominator) && row.numerator > 0 && row.denominator > 0)
          .sort((a, b) => (a.date < b.date ? 1 : -1))
        setSplits(rows)
      })
      .catch(() => { if (!cancelled) setSplits('failed') })
    return () => { cancelled = true }
  }, [ticker])

  const company = name || ticker
  const retry = () => setReloadKey(key => key + 1)
  const symbol = currencySymbol(data?.currency ?? 'USD')

  const head = (
    <div className="st-sechead">
      <h2>Dividende</h2>
      <span className="text-xs text-theme-muted">
        {data ? `Je Aktie in ${currencyName(data.currency)}, Jahre sind Kalenderjahre` : ''}
      </span>
    </div>
  )

  if (phase !== 'ready' || !data) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        {phase === 'failed' ? (
          <Notice
            title="Dividendendaten gerade nicht abrufbar"
            lines={[`Die Zahlen zu ${company} konnten nicht geladen werden.`]}
            onRetry={retry}
          />
        ) : (
          <section className="st-card flex h-64 items-center justify-center px-4 text-center text-[13px] text-theme-muted">
            Zahlen laden
          </section>
        )}
      </div>
    )
  }

  // ── Was die Route geladen hat ──────────────────────────────────────────────
  const historyMissing = !data.historyLoaded
  const splitsMissing = !historyMissing && data.failures.includes('splits')
  const ttm = data.current?.ttm ?? 0
  const currentYield = data.current?.yield ?? 0
  const paysNothing = !historyMissing && data.current != null && ttm === 0
  const priceMissing = !historyMissing && ttm > 0 && !data.priceAvailable
  const hasHistory = data.years.length > 0 || data.payments.length > 0
  const lastPayment = data.payments[0] ?? null
  // Ohne geladene Zahlungen und bei Firmen, die nie gezahlt haben, sagt der Hinweis alles: keine Leiste voller Striche
  const showFigures = !historyMissing && !(paysNothing && !hasHistory)

  const partial: string[] = []
  if (splitsMissing) partial.push('Die Aktiensplits konnten nicht geladen werden. Jahreswerte, Wachstum und Ausschüttungsquote je Jahr bleiben deshalb aus, sie wären sonst nicht bereinigt.')
  if (priceMissing) partial.push('Der Kurs ist nicht verfügbar, die Rendite lässt sich nicht berechnen.')
  if (!historyMissing && data.current == null) partial.push('Rendite und Dividende der letzten zwölf Monate konnten nicht berechnet werden.')
  if (data.failures.includes('statements') && data.coverage == null) partial.push('Die Deckung durch den freien Cashflow konnte nicht geladen werden.')

  // ── Jahre ──────────────────────────────────────────────────────────────────
  const byYear = new Map(data.years.map(row => [row.year, row.value]))
  const payoutByYear = new Map(data.payout.map(row => [row.year, row.value]))
  const firstYear = data.years[0]?.year ?? null
  const lastYear = data.years[data.years.length - 1]?.year ?? null
  const span = fillYears(data.years, YEARS_IN_CHART)
  const spanValues = span.map(row => row.value)
  const spanLast = span.length - 1

  // Ein Startjahr mit weniger Zahlungen als das folgende taugt nicht als Vergleich: Apple
  // zahlte 2012 erst ab August, 2013 stünde sonst mit +122,6 % da. Die Zahl der Zahlungen
  // ist nur bekannt, soweit die Einzelzahlungen zurückreichen; sonst bleibt die Rate stehen.
  const paymentsInYear = new Map<number, number>()
  for (const row of data.payments) {
    const year = Number(row.date.slice(0, 4))
    paymentsInYear.set(year, (paymentsInYear.get(year) ?? 0) + 1)
  }
  const startedLate = (year: number): boolean => {
    const own = paymentsInYear.get(year)
    const next = paymentsInYear.get(year + 1)
    return !byYear.has(year - 1) && own != null && next != null && own < next
  }
  const spanDelta = (index: number) => (index > 0 && startedLate(span[index - 1].year) ? null : deltaOf(spanValues, index, 1, 'share'))

  const yearsConfig: ChartConfig = {
    labels: span.map(row => String(row.year).slice(2)),
    series: [{ name: 'Dividende je Aktie', tone: 'a', values: spanValues }],
    kind: 'bars',
    unit: 'share',
    symbol,
    estimates: [],
    minEvery: span.length > 6 ? 2 : 1,
    aria: span.length > 0 ? `Dividende je Aktie nach Kalenderjahr, ${span[0].year} bis ${span[spanLast].year}` : 'Dividende je Aktie nach Kalenderjahr',
    ariaFor: index => `${span[index].year}: ${span[index].value == null ? 'keine Zahlung' : money(span[index].value, symbol)}`,
    tipFor: index => ({
      title: `Kalenderjahr ${span[index].year}`,
      value: span[index].value == null ? 'keine Zahlung' : money(span[index].value, symbol),
      delta: spanDelta(index),
      good: true,
    }),
    emptyText: splitsMissing
      ? 'Ohne die Aktiensplits gibt es keine bereinigten Jahreswerte.'
      : 'Noch kein volles Kalenderjahr mit Zahlung.',
  }

  // ── Wachstum nach Zeitraum ─────────────────────────────────────────────────
  // Raten, die bei einem angebrochenen Startjahr beginnen, bleiben weg
  const pace = data.pace.filter(row => lastYear == null || !startedLate(lastYear - row.years))
  const paceRates = pace.map(row => row.rate)
  const paceName = (years: number) => (years === 1 ? 'Zum Vorjahr' : `${years} Jahre, Durchschnitt pro Jahr`)
  const paceLead = pace.find(row => row.years === 5) ?? pace[pace.length - 1] ?? null
  const paceConfig: ChartConfig = {
    labels: pace.map(row => `${row.years} J.`),
    series: [{ name: 'Wachstum pro Jahr', tone: 'a', values: paceRates }],
    kind: 'bars',
    unit: 'pct',
    symbol,
    estimates: [],
    minEvery: 1,
    aria: `Wachstum der Dividende pro Jahr über ${pace.map(row => row.years).join(', ')} Jahre`,
    ariaFor: index => `${paceName(pace[index].years)}: ${signed(pace[index].rate)}`,
    tipFor: index => {
      const row = pace[index]
      return {
        title: paceName(row.years),
        value: signed(row.rate),
        note: lastYear != null ? `von ${money(row.start, symbol)} (${lastYear - row.years}) auf ${money(row.end, symbol)} (${lastYear})` : undefined,
      }
    },
    clip: clipRange(paceRates),
    steps: paceRates.some(rate => rate < 0) ? 4 : 3,
    emptyText: splitsMissing
      ? 'Ohne die Aktiensplits gibt es keine Wachstumsraten.'
      : 'Für eine Rate braucht es zwei volle Kalenderjahre mit Zahlung.',
  }

  // ── Ausschüttungsquote ─────────────────────────────────────────────────────
  const payoutSpan = fillYears(data.payout, 10)
  const payoutValues = payoutSpan.map(row => row.value)
  const payoutLast = payoutSpan.length - 1
  const payoutConfig: ChartConfig = {
    labels: payoutSpan.map(row => String(row.year).slice(2)),
    series: [{ name: 'Ausschüttungsquote', tone: 'a', values: payoutValues }],
    kind: 'bars',
    unit: 'pct',
    symbol,
    estimates: [],
    minEvery: payoutSpan.length > 6 ? 2 : 1,
    aria: payoutSpan.length > 0 ? `Ausschüttungsquote je Jahr, ${payoutSpan[0].year} bis ${payoutSpan[payoutLast].year}` : 'Ausschüttungsquote je Jahr',
    ariaFor: index => `${payoutSpan[index].year}: ${pct(payoutSpan[index].value, 1)}`,
    tipFor: index => ({
      title: `Jahr ${payoutSpan[index].year}`,
      value: payoutSpan[index].value == null ? 'nicht berechenbar' : pct(payoutSpan[index].value, 1),
      delta: deltaOf(payoutValues, index, 1, 'pct'),
      good: false,
      note: 'Dividende des Kalenderjahrs durch Gewinn je Aktie',
    }),
    clip: clipRange(payoutValues),
    emptyText: splitsMissing
      ? 'Ohne die Aktiensplits gibt es keine Quote je Jahr.'
      : 'Ohne Gewinn je Aktie gibt es keine Quote.',
  }

  // ── Einzelzahlungen ────────────────────────────────────────────────────────
  const recent = data.payments.slice(0, PAYMENTS_IN_CHART).reverse()
  const recentValues = recent.map(row => row.adjusted)
  const rhythm = rhythmOf(data.payments)
  const today = isoToDay(new Date().toISOString())
  const lastTwelveMonths = data.payments.filter(row => today - isoToDay(row.date) <= 365).length
  const showPaid = data.payments.slice(0, PAYMENTS_IN_TABLE).some(row => Math.abs(row.paid - row.adjusted) > 0.00005)
  const paymentsConfig: ChartConfig = {
    labels: recent.map(row => `${row.date.slice(5, 7)}/${row.date.slice(2, 4)}`),
    series: [{ name: 'Zahlung je Aktie', tone: 'a', values: recentValues }],
    kind: 'bars',
    unit: 'share',
    symbol,
    estimates: [],
    minEvery: recent.length > 6 ? 2 : 1,
    aria: `Die letzten ${recent.length} Zahlungen je Aktie`,
    ariaFor: index => `Ex-Tag ${dateDE(recent[index].date)}: ${amount(recent[index].adjusted, symbol)}`,
    tipFor: index => {
      const row = recent[index]
      const notes = [
        row.payDate ? `gezahlt am ${dateDE(row.payDate)}` : null,
        Math.abs(row.paid - row.adjusted) > 0.00005 ? `damals ${amount(row.paid, symbol)} je Aktie` : null,
      ].filter((note): note is string => note != null)
      return {
        title: `Ex-Tag ${dateDE(row.date)}`,
        value: amount(row.adjusted, symbol),
        delta: deltaOf(recentValues, index, 1, 'share'),
        good: true,
        note: notes.length > 0 ? notes.join(', ') : undefined,
      }
    },
    emptyText: historyMissing ? 'Die Zahlungen konnten nicht geladen werden.' : 'Keine Zahlungen verzeichnet.',
  }

  // ── Acht Werte in Kürze ────────────────────────────────────────────────────
  const noValue = paysNothing ? 'keine' : '–'
  const paceTile = pace.find(row => row.years === 5) ?? pace.find(row => row.years === 3) ?? pace.find(row => row.years === 1) ?? null
  const payoutRatio = data.current?.payoutRatio ?? 0
  // words: Der Wert ist ein Wort und steht in der Textschrift statt in der Zahlenschrift
  const tiles: Array<{ label: string; value: string; sub: string; words?: boolean }> = [
    {
      label: 'Dividendenrendite',
      value: currentYield > 0 ? pct(currentYield * 100, 2) : noValue,
      sub: priceMissing ? 'Kurs nicht verfügbar' : paysNothing ? 'keine Zahlung in 12 Monaten' : historyMissing ? 'nicht geladen' : 'beim aktuellen Kurs',
    },
    {
      label: 'Dividende je Aktie',
      value: ttm > 0 ? money(ttm, symbol) : noValue,
      sub: historyMissing ? 'nicht geladen' : 'letzte 12 Monate',
    },
    paceTile
      ? {
          label: 'Wachstum',
          value: signed(paceTile.rate),
          sub: paceTile.years === 1 ? `zum Vorjahr, ${lastYear}` : `pro Jahr, ${paceTile.years} Jahre bis ${lastYear}`,
        }
      : { label: 'Wachstum', value: '–', sub: splitsMissing || historyMissing ? 'nicht geladen' : 'zu wenige volle Jahre' },
    {
      label: 'Ausschüttungsquote',
      // Die Route deckelt die Quote bei 200 %
      value: payoutRatio >= 2 ? `> ${pct(200, 0)}` : payoutRatio > 0 ? pct(payoutRatio * 100, 1) : '–',
      sub: payoutRatio > 0
        ? `vom Gewinn, letzte 12 Monate${data.current?.payoutNote ? `, ${lowerFirst(data.current.payoutNote)}` : ''}`
        : paysNothing ? 'keine Ausschüttung' : 'nicht berechenbar',
    },
    {
      label: 'FCF-Deckung',
      value: data.coverage != null && data.coverage > 0 ? `${num(data.coverage, 1)}-fach` : '–',
      sub: coverageNote(data.coverage),
    },
    {
      label: 'Letzte Zahlung',
      value: lastPayment ? amount(lastPayment.adjusted, symbol) : '–',
      sub: lastPayment ? `Ex-Tag ${dateDE(lastPayment.date)}` : historyMissing ? 'nicht geladen' : 'keine verzeichnet',
    },
    {
      label: 'Rhythmus',
      value: paysNothing || !rhythm ? '–' : rhythm,
      words: !paysNothing && !!rhythm,
      sub: paysNothing
        ? 'derzeit keine Zahlungen'
        : historyMissing ? 'nicht geladen' : `${lastTwelveMonths} ${lastTwelveMonths === 1 ? 'Zahlung' : 'Zahlungen'} in 12 Monaten`,
    },
    {
      label: 'Jahre mit Zahlung',
      value: data.years.length > 0 ? String(data.years.length) : '–',
      sub: firstYear != null && lastYear != null
        ? `${firstYear} bis ${lastYear}${firstYear === 2005 ? ', Daten ab 2005' : ''}`
        : splitsMissing || historyMissing ? 'nicht geladen' : 'noch kein volles Jahr',
    },
  ]

  // ── Tabellen ───────────────────────────────────────────────────────────────
  const yearRows = data.years.slice().reverse().map(row => {
    const previous = byYear.get(row.year - 1)
    return {
      ...row,
      change: previous != null && previous > 0 && !startedLate(row.year - 1) ? ((row.value - previous) / previous) * 100 : null,
      payout: payoutByYear.get(row.year) ?? null,
    }
  })
  const paymentRows = data.payments.slice(0, PAYMENTS_IN_TABLE)

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}

      {historyMissing && data.failures.includes('history') && (
        <Notice
          title="Dividendendaten gerade nicht abrufbar"
          lines={[`Die Zahlungen von ${company} konnten gerade nicht geladen werden. Ob und wie viel ausgeschüttet wird, lässt sich im Moment nicht sagen.`]}
          onRetry={retry}
        />
      )}
      {historyMissing && !data.failures.includes('history') && (
        <Notice
          title="Keine Dividendendaten vorhanden"
          lines={[`Für ${ticker} liefert unsere Datenquelle keine Dividendenhistorie. Ob ${company} ausschüttet, lässt sich hier nicht sagen.`]}
          onRetry={data.failures.length > 0 ? retry : undefined}
        />
      )}
      {paysNothing && !hasHistory && (
        <Notice
          title="Keine Dividendenzahlungen verzeichnet"
          lines={[`Für ${company} sind bei unserer Datenquelle keine Ausschüttungen erfasst.`]}
        />
      )}
      {paysNothing && hasHistory && (
        <Notice
          title="Keine Dividende in den letzten zwölf Monaten"
          lines={[lastPayment
            ? lastPayment.payDate
              ? `Die letzte Zahlung von ${company} war am ${dateDE(lastPayment.payDate)}.`
              : `Der letzte Ex-Tag von ${company} war der ${dateDE(lastPayment.date)}.`
            : `${company} hat zuletzt nichts ausgeschüttet.`]}
        />
      )}
      {!historyMissing && partial.length > 0 && (
        <Notice title="Ein Teil der Daten fehlt" lines={partial} onRetry={data.failures.length > 0 ? retry : undefined} />
      )}

      {showFigures && (
        <section className="st-card st-kpis st-gkpis" aria-label="Dividende in Kürze">
          {tiles.map(tile => (
            <div key={tile.label} className="st-kpi">
              <div className="st-kpi-l">{tile.label}</div>
              <div className={tile.words ? 'st-kpi-v' : 'st-kpi-v st-num'}>{tile.value}</div>
              <div className="st-kpi-s">{tile.sub}</div>
            </div>
          ))}
        </section>
      )}

      {hasHistory && (
        <div className="st-mgrid st-ggrid">
          <section className="st-card st-mcard">
            <h3 className="st-mtitle">Dividende je Aktie</h3>
            <div className="st-mval">
              <b className="st-num">{spanLast >= 0 ? money(span[spanLast].value, symbol) : '–'}</b>
              {spanLast >= 0 && <DeltaTag delta={spanDelta(spanLast)} good />}
            </div>
            <div className="st-mcap">
              {lastYear != null && <span>Kalenderjahr {lastYear}</span>}
              {lastYear != null && <span>um Splits bereinigt</span>}
            </div>
            <SeriesChart config={yearsConfig} />
          </section>

          <section className="st-card st-mcard">
            <h3 className="st-mtitle">Wachstum nach Zeitraum</h3>
            <div className="st-mval">
              <b className="st-num">
                {paceLead ? <><span className="st-pre">{paceLead.years === 1 ? 'Vorjahr' : `${paceLead.years} J.`}</span>{signed(paceLead.rate)}</> : '–'}
              </b>
            </div>
            <div className="st-mcap">
              {paceLead && lastYear != null && <span>Durchschnitt pro Jahr bis {lastYear}</span>}
            </div>
            <SeriesChart config={paceConfig} />
          </section>

          <section className="st-card st-mcard">
            <h3 className="st-mtitle">Ausschüttungsquote</h3>
            <div className="st-mval">
              <b className="st-num">
                {payoutLast >= 0 ? <><span className="st-pre">{payoutSpan[payoutLast].year}</span>{pct(payoutSpan[payoutLast].value, 1)}</> : '–'}
              </b>
              {payoutLast >= 0 && <DeltaTag delta={deltaOf(payoutValues, payoutLast, 1, 'pct')} good={false} />}
            </div>
            <div className="st-mcap">
              {payoutLast >= 0 && <span>Dividende des Jahres durch Gewinn je Aktie</span>}
            </div>
            <SeriesChart config={payoutConfig} />
          </section>

          <section className="st-card st-mcard">
            <h3 className="st-mtitle">Zahlungen</h3>
            <div className="st-mval">
              <b className="st-num">{lastPayment ? amount(lastPayment.adjusted, symbol) : '–'}</b>
              {lastPayment && <span className="st-delta st-num">{dateDE(lastPayment.date)}</span>}
            </div>
            <div className="st-mcap">
              {recent.length > 0 && <span>die letzten {recent.length}, nach Ex-Tag</span>}
              {rhythm && !paysNothing && <span>{lowerFirst(rhythm)}</span>}
            </div>
            <SeriesChart config={paymentsConfig} />
          </section>
        </div>
      )}

      {hasHistory && (
        <section className="st-card">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-2.5">
            <h3 className="st-mtitle">{view === 'years' ? 'Kalenderjahre' : 'Einzelzahlungen'}</h3>
            <div className="st-seg" role="group" aria-label="Ansicht der Tabelle">
              <button type="button" aria-pressed={view === 'years'} onClick={() => setView('years')}>Jahre</button>
              <button type="button" aria-pressed={view === 'payments'} onClick={() => setView('payments')}>Zahlungen</button>
            </div>
          </div>
          {view === 'years' ? (
            yearRows.length > 0 ? (
              <div className="st-tablewrap">
                <table className="st-nums st-num text-theme-primary">
                  <caption className="sr-only">Dividende je Aktie nach Kalenderjahr mit Veränderung zum Vorjahr und Ausschüttungsquote</caption>
                  <thead>
                    <tr>
                      <th>Kalenderjahr</th>
                      <th>Dividende je Aktie</th>
                      <th>ggü. Vorjahr</th>
                      <th>Ausschüttungsquote</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearRows.map(row => (
                      <tr key={row.year}>
                        <td>{row.year}</td>
                        <td>{money(row.value, symbol)}</td>
                        <td>{row.change == null ? <span className="text-theme-muted">–</span> : <span className={toneOf(row.change)}>{signed(row.change)}</span>}</td>
                        <td>{row.payout == null ? <span className="text-theme-muted">–</span> : pct(row.payout, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-3 pb-3 text-[12.5px] text-theme-muted">
                {splitsMissing ? 'Ohne die Aktiensplits gibt es keine bereinigten Jahreswerte.' : 'Noch kein volles Kalenderjahr mit Zahlung.'}
              </p>
            )
          ) : paymentRows.length > 0 ? (
            <div className="st-tablewrap">
              <table className="st-nums st-num text-theme-primary">
                <caption className="sr-only">Einzelne Dividendenzahlungen mit Ex-Tag, Zahltag und Betrag je Aktie</caption>
                <thead>
                  <tr>
                    <th>Ex-Tag</th>
                    <th>Zahltag</th>
                    <th>Betrag je Aktie</th>
                    {showPaid && <th>Damals gezahlt</th>}
                  </tr>
                </thead>
                <tbody>
                  {paymentRows.map((row, index) => (
                    <tr key={`${row.date}-${index}`}>
                      <td>{dateDE(row.date)}</td>
                      <td>{row.payDate ? dateDE(row.payDate) : <span className="text-theme-muted">–</span>}</td>
                      <td>{amount(row.adjusted, symbol)}</td>
                      {showPaid && <td>{Math.abs(row.paid - row.adjusted) > 0.00005 ? amount(row.paid, symbol) : <span className="text-theme-muted">–</span>}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-3 pb-3 text-[12.5px] text-theme-muted">Keine Zahlungen verzeichnet.</p>
          )}
        </section>
      )}

      {splits != null && (
        <section className="st-card st-mcard">
          <h3 className="st-mtitle">Aktiensplits</h3>
          {splits === 'failed' ? (
            <p className="mt-1 text-[12.5px] text-theme-muted">Die Aktiensplits konnten nicht geladen werden.</p>
          ) : splits.length === 0 ? (
            <p className="mt-1 text-[12.5px] text-theme-muted">Für {company} sind keine Aktiensplits verzeichnet.</p>
          ) : (
            <dl className="st-steps mt-1.5">
              {splits.map(split => (
                <div key={split.date}>
                  <dt>
                    <span className="st-num">{dateDE(split.date)}</span>
                    <span className="ml-2.5 text-theme-muted">{split.numerator > split.denominator ? 'Aktiensplit' : 'Zusammenlegung'}</span>
                  </dt>
                  <dd className="st-num">{num(split.numerator, 0)}:{num(split.denominator, 0)}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      {showFigures && (
        <p className="text-xs leading-relaxed text-theme-muted">
          Jahre sind Kalenderjahre nach dem Ex-Tag, das laufende Jahr erscheint erst, wenn es zu Ende ist. Alle Beträge sind um Aktiensplits bereinigt.
          Die Ausschüttungsquote teilt die Dividende eines Kalenderjahrs durch den Gewinn je Aktie des Geschäftsjahrs, die FCF-Deckung den freien Cashflow durch die gezahlten Dividenden.
          {data.payments.length > PAYMENTS_IN_TABLE ? ` Unter "Zahlungen" stehen die letzten ${PAYMENTS_IN_TABLE}.` : ''}
          {' '}Dividenden können jederzeit gekürzt oder gestrichen werden, die Darstellung ist keine Anlageberatung.
        </p>
      )}
    </div>
  )
}
