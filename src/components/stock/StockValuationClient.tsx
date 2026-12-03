// src/components/stock/StockValuationClient.tsx
// Ansicht "Multiples" im Bereich Bewertung: Wie teuer ist die Aktie gemessen an
// Gewinn, Umsatz, Buchwert und Cashflow, heute und verglichen mit den letzten
// fünf Jahren? Oben acht Werte, darunter der Verlauf je Geschäftsjahr, alle
// Kennzahlen als Tabelle, die Gewinnerwartung der Analysten und die Owner
// Earnings nach Buffett.
//
// Quellen wie im Überblick, damit hier nie eine andere Zahl steht als dort:
// KGV und die übrigen Kurs-Kennzahlen der letzten zwölf Monate aus
// /api/company-outlook, das erwartete KGV aus /api/analyst-estimates (liefert
// Kurswährung), die EV-Kennzahlen aus der einen Rechnung für Seite und Finclue
// AI (useValuationMultiples), die Dividendenrendite aus /api/dividends, Owner
// Earnings aus lib/ownerEarningsData.
//
// Ohne Premium wie bisher: KGV, Gewinnerwartung, Dividendenrendite und Owner
// Earnings sind frei, die übrigen Kennzahlen und der Fünfjahresvergleich gesperrt.
'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { LockClosedIcon } from '@heroicons/react/24/solid'
import { useEarningsQuality } from '@/hooks/useEarningsQuality'
import { useValuationMultiples, type EvMultiple } from '@/hooks/useValuationMultiples'
import { currencySymbol } from '@/lib/displayFormat'
import { cleanPeFor, describeEarnings, isSolid } from '@/lib/earningsQualityRules'
import { detectTickerCurrency, fmpPriceToTickerCurrency } from '@/lib/fmp'
import { loadOwnerEarnings, type OwnerEarningsData, type OwnerEarningsLoad } from '@/lib/ownerEarningsData'
import SeriesChart, { TONE, type ChartConfig, type Tone } from './SeriesChart'
import { big, dateDE, money, num, pct } from './format'
import { usePremium } from './usePremium'
import './stock.css'

// ── Kennzahlen ──────────────────────────────────────────────────────────────
type MetricKey = 'pe' | 'ps' | 'pb' | 'pcf' | 'pfcf' | 'dy'
type TtmKey = Exclude<MetricKey, 'dy'>

interface MetricDef {
  key: MetricKey
  name: string
  /** Felder der Zwölfmonatswerte in /api/company-outlook (ratios); die Rendite kommt aus /api/dividends */
  ttm: string[]
  /** Feld der Jahreswerte in /api/ratios */
  yearly: string
  /** Rendite in Prozent statt Vielfaches: mehr ist dann günstiger */
  percent?: boolean
  /** Steht statt einer Zahl, wenn die Bezugsgröße negativ ist */
  negative: string
}

const METRICS: Record<MetricKey, MetricDef> = {
  pe: { key: 'pe', name: 'KGV', ttm: ['peRatioTTM', 'priceEarningsRatioTTM'], yearly: 'priceEarningsRatio', negative: 'Verlust' },
  ps: { key: 'ps', name: 'KUV', ttm: ['priceToSalesRatioTTM', 'priceSalesRatioTTM'], yearly: 'priceToSalesRatio', negative: 'negativ' },
  pb: { key: 'pb', name: 'KBV', ttm: ['priceToBookRatioTTM', 'priceBookValueRatioTTM'], yearly: 'priceToBookRatio', negative: 'negativ' },
  pcf: { key: 'pcf', name: 'Kurs/Cashflow', ttm: ['priceCashFlowRatioTTM', 'priceToOperatingCashFlowsRatioTTM'], yearly: 'priceCashFlowRatio', negative: 'negativ' },
  pfcf: { key: 'pfcf', name: 'Kurs/Free Cashflow', ttm: ['priceToFreeCashFlowsRatioTTM'], yearly: 'priceToFreeCashFlowsRatio', negative: 'negativ' },
  dy: { key: 'dy', name: 'Dividendenrendite', ttm: [], yearly: 'dividendYield', percent: true, negative: 'keine' },
}
const TTM_KEYS: TtmKey[] = ['pe', 'ps', 'pb', 'pcf', 'pfcf']
const ALL_KEYS: MetricKey[] = ['pe', 'ps', 'pb', 'pcf', 'pfcf', 'dy']

/** Geschäftsjahre im Vergleich */
const YEARS = 5
/** Ab so vielen Jahren mit positivem Wert gibt es einen Vergleichswert */
const MIN_YEARS = 3
/** Verlauf: das KGV steht immer, dazu die ersten drei der Reihe, für die es Werte gibt */
const CHART_ORDER: MetricKey[] = ['pfcf', 'ps', 'pb', 'pcf', 'dy']
/** Bei Banken und Versicherern sagt der Cashflow wenig, dort zählen Buchwert und Dividende */
const CHART_ORDER_LENDER: MetricKey[] = ['pb', 'ps', 'dy']
const CHART_CARDS = 4
/** Erwartete Geschäftsjahre im KGV-Chart. Gerade Zahl: so bleibt "heute" auch dann beschriftet, wenn nur jedes zweite Feld Platz hat. */
const CHART_ESTIMATES = 2
const FORWARD_ROWS = 4

interface YearRow {
  label: string
  date: string
  /** Wie geliefert: negativ bei Verlust oder negativem Cashflow, 0 oder null ohne Angabe */
  raw: Record<MetricKey, number | null>
}

interface Estimate {
  /** Ende des Geschäftsjahres */
  date: string
  year: number
  eps: number | null
  low: number | null
  high: number | null
  analysts: number | null
}

interface Core {
  /** Zwölfmonatswerte wie geliefert, negativ bei Verlust oder negativem Cashflow */
  ttm: Record<TtmKey, number | null>
  price: number | null
  estimates: Estimate[]
  estimatesFailed: boolean
  currency: string
  convertedFrom: string | null
  /** Geschäftsjahre, ältestes zuerst. Leer ohne Premium und wenn der Abruf scheitert. */
  years: YearRow[]
  yearsFailed: boolean
}

interface Dividend {
  /** Rendite in Prozent */
  yieldPct: number | null
  perShare: number | null
  historyLoaded: boolean
}

interface Compare {
  value: number
  /** Median statt Durchschnitt, weil einzelne Jahre stark ausreißen */
  median: boolean
}

// ── Zahlenhelfer ────────────────────────────────────────────────────────────
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const positive = (value: number | null | undefined): number | null => (value != null && value > 0 ? value : null)
/**
 * Nachkommastellen für Vielfache, die nebeneinander stehen (Wert und Vergleich, Balken eines
 * Charts): eine wie im Überblick ("39,0"), zwei, sobald eines unter 10 liegt ("0,87").
 */
const digitsFor = (...values: Array<number | null | undefined>): number =>
  values.some(value => value != null && value > 0 && value < 9.995) ? 2 : 1
/** In der Tabelle stehen alle Vielfachen mit zwei Stellen, damit die Kommas untereinander stehen */
const TABLE_DIGITS = 2
const formatOf = (def: MetricDef, digits: number) => (value: number): string => (def.percent ? pct(value, 2) : num(value, digits))
const distanceTo = (current: number, compare: number): number => (current / compare - 1) * 100
/** Über dem eigenen Schnitt heißt teurer, bei einer Rendite umgekehrt */
const distanceTone = (distance: number, percent?: boolean): string =>
  distance === 0 ? '' : (distance > 0) === !!percent ? 'st-up' : 'st-down'
const fiscalEnd = (date: string): string => `${date.slice(5, 7)}/${date.slice(0, 4)}`
/** "8,33–10,49"; mit Minuszeichen wäre der Strich dazwischen nicht mehr lesbar */
const rangeText = (low: number, high: number): string =>
  low < 0 || high < 0 ? `${num(low, 2)} bis ${num(high, 2)}` : `${num(low, 2)}–${num(high, 2)}`

/**
 * Vergleichswert aus den Jahren mit positivem Wert. Verzerrt ein Ausreißer den
 * Durchschnitt (Gewinn in einem Jahr nahe null), gilt der Median: dieselbe Regel
 * wie bei den EV-Kennzahlen (hasOutliers in lib/ai/data/valuation).
 */
function compareOf(values: Array<number | null>): Compare | null {
  const list = values.filter((value): value is number => value != null && value > 0)
  if (list.length < MIN_YEARS) return null
  const sorted = [...list].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
  const mean = list.reduce((sum, value) => sum + value, 0) / list.length
  const outliers = sorted[sorted.length - 1] > 5 * median || mean > 1.6 * median
  return { value: outliers ? median : mean, median: outliers }
}

/** Ein Ausreißer würde die übrigen Balken zu Strichen drücken: Er endet beim Dreifachen des Medians. */
function clipFor(values: Array<number | null>): { min: number; max: number } | undefined {
  const sorted = values.filter((value): value is number => value != null && value > 0).sort((a, b) => a - b)
  if (sorted.length < 3) return undefined
  const middle = sorted.length >> 1
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
  const cap = median * 3
  return sorted[sorted.length - 1] > cap * 1.5 ? { min: 0, max: cap } : undefined
}

function parseYears(json: unknown): YearRow[] {
  if (!Array.isArray(json)) return []
  return json
    .filter(row => row && typeof row.date === 'string')
    .map(row => {
      const raw = {} as Record<MetricKey, number | null>
      for (const key of ALL_KEYS) {
        const value = finite(row[METRICS[key].yearly])
        raw[key] = value != null && METRICS[key].percent ? value * 100 : value
      }
      return { label: String(row.calendarYear || row.date.slice(0, 4)), date: row.date.slice(0, 10), raw }
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-YEARS)
}

function parseEstimates(json: unknown): Estimate[] {
  if (!Array.isArray(json)) return []
  return json
    .filter(row => row && typeof row.date === 'string')
    .map(row => ({
      date: row.date.slice(0, 10),
      year: Number(row.date.slice(0, 4)),
      eps: finite(row.estimatedEpsAvg),
      low: finite(row.estimatedEpsLow),
      high: finite(row.estimatedEpsHigh),
      analysts: finite(row.numberAnalystsEstimatedEps),
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

// ── Bausteine ───────────────────────────────────────────────────────────────
const dash = <span className="text-theme-muted">–</span>
const word = (text: string) => <span className="font-sans text-theme-muted">{text}</span>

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

interface ForwardBar { date: string; year: number; eps: number; analysts: number | null; value: number }

/** Eine Kennzahl je Geschäftsjahr, daneben der heutige Wert; beim KGV zusätzlich die Erwartung als Umriss */
function HistoryCard({ def, years, current, compare, forward, symbol }: {
  def: MetricDef
  years: YearRow[]
  current: number | null
  compare: Compare | null
  forward: ForwardBar[]
  symbol: string
}) {
  const today = positive(current)
  const values = [...years.map(year => positive(year.raw[def.key])), today]
  const format = formatOf(def, digitsFor(...values, ...forward.map(bar => bar.value)))
  // Kopfzeile wie die Kachel oben: Wert und Vergleich mit denselben Stellen
  const headline = formatOf(def, digitsFor(today, compare?.value))
  const labels = [...years.map(year => year.label.slice(2)), 'heute']
  const distance = today != null && compare ? distanceTo(today, compare.value) : null
  const clip = clipFor([...values, ...forward.map(bar => bar.value)])
  const missing = (raw: number | null): string =>
    raw != null && raw < 0 ? (def.key === 'pe' ? 'Verlust, kein KGV' : 'negativ, kein Wert') : def.percent && raw === 0 ? 'keine Dividende' : 'kein Wert'

  const textFor = (index: number): { title: string; value: string; note?: string } => {
    if (index < years.length) {
      const year = years[index]
      const value = values[index]
      return {
        title: `Geschäftsjahr ${year.label}`,
        value: value != null ? format(value) : missing(year.raw[def.key]),
        note: value != null ? `zum Kurs am Ende des Geschäftsjahres, ${dateDE(year.date)}` : undefined,
      }
    }
    if (index === years.length) {
      return {
        title: 'Heute',
        value: today != null ? format(today) : missing(current),
        note: today != null ? 'letzte zwölf Monate, aktueller Kurs' : undefined,
      }
    }
    const bar = forward[index - years.length - 1]
    return {
      title: `Geschäftsjahr bis ${fiscalEnd(bar.date)}, erwartet`,
      value: format(bar.value),
      note: `bei ${money(bar.eps, symbol)} Gewinn je Aktie${bar.analysts ? ` laut ${num(bar.analysts, 0)} Analysten` : ''}`,
    }
  }

  const config: ChartConfig = {
    labels,
    series: [{ name: def.name, tone: 'a', values }],
    kind: 'bars',
    unit: def.percent ? 'pct' : 'x',
    symbol,
    // Der Umriss endet wie die Balken an der Grenze, der Hinweis am Zeiger nennt den echten Wert
    estimates: forward.map(bar => ({ label: String(bar.year).slice(2), value: clip ? Math.min(bar.value, clip.max) : bar.value })),
    minEvery: 1,
    aria: `${def.name} je Geschäftsjahr${years.length > 0 ? `, ${years[0].label} bis ${years[years.length - 1].label}` : ''}, und heute`,
    ariaFor: index => { const text = textFor(index); return `${text.title}: ${text.value}` },
    tipFor: index => textFor(index),
    clip,
    emptyText: def.key === 'pe' ? 'Bei Verlusten gibt es kein KGV.' : 'Für diese Kennzahl liegen keine positiven Werte vor.',
  }

  return (
    <section className="st-card st-mcard">
      <h3 className="st-mtitle">{def.name}</h3>
      <div className="st-mval">
        <b className="st-num"><span className="st-pre">heute</span>{today != null ? headline(today) : '–'}</b>
      </div>
      <div className="st-mcap">
        {compare ? (
          <span>
            {distance != null && <><span className={`st-num ${distanceTone(distance, def.percent)}`}>{pct(distance, 1, true)}</span> ggü. </>}
            5 J. {compare.median ? 'Median' : 'Ø'} <span className="st-num">{headline(compare.value)}</span>
          </span>
        ) : (
          <span>{today == null && current != null && current < 0 ? (def.key === 'pe' ? 'Verlust in den letzten zwölf Monaten' : 'derzeit negativ') : 'kein Fünfjahresvergleich'}</span>
        )}
        {forward.length > 0 && (
          <span className="st-key"><i className="st-box" style={{ background: 'none', border: '1px dashed var(--st-b)' }} />erwartet</span>
        )}
      </div>
      <SeriesChart config={config} />
    </section>
  )
}

const OWNER_SERIES: Array<{ key: 'netIncome' | 'ownerEarnings' | 'freeCashFlow'; name: string; tone: Tone }> = [
  { key: 'netIncome', name: 'Nettogewinn', tone: 'b' },
  { key: 'ownerEarnings', name: 'Owner Earnings', tone: 'a' },
  { key: 'freeCashFlow', name: 'Free Cashflow', tone: 'c' },
]

/** Herleitung und Rendite der Owner Earnings des jüngsten Geschäftsjahres */
function OwnerSteps({ owner }: { owner: OwnerEarningsData }) {
  const { latest, marketCap, convertedFrom } = owner
  const symbol = currencySymbol(owner.currency)
  const amount = (value: number | null) => (value == null ? '–' : big(value, symbol))
  const yieldOf = (value: number | null) => (value == null || marketCap == null ? '–' : pct((value / marketCap) * 100, 1))
  return (
    <section className="st-card p-4" aria-label="Owner Earnings nach Buffett">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="st-mtitle">Owner Earnings nach Buffett</h3>
        <span className="text-[11.5px] text-theme-muted">
          Schätzung, Geschäftsjahr {latest.period}{convertedFrom ? `, umgerechnet aus ${convertedFrom} zum aktuellen Kurs` : ''}
        </span>
      </div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-theme-secondary">
        Was ein Eigentümer jedes Jahr entnehmen könnte, ohne das Geschäft zu schwächen.
      </p>
      <dl className="st-steps st-steps--sum mt-3">
        <div><dt>Nettogewinn</dt><dd className="st-num">{amount(latest.netIncome)}</dd></div>
        <div><dt>+ Abschreibungen</dt><dd className="st-num">{amount(latest.depreciation)}</dd></div>
        <div><dt>− Erhaltungs-Capex, geschätzt</dt><dd className="st-num">{amount(latest.maintenanceCapex)}</dd></div>
        <div><dt>= Owner Earnings</dt><dd className="st-num">{amount(latest.ownerEarnings)}</dd></div>
      </dl>
      <h4 className="mt-4 text-[13px] font-semibold text-theme-primary">Rendite auf den Börsenwert</h4>
      {marketCap != null ? (
        <dl className="st-steps mt-2">
          <div><dt style={{ fontWeight: 500, color: 'var(--color-text-primary)' }}>Owner Earnings</dt><dd className="st-num !font-semibold">{yieldOf(latest.ownerEarnings)}</dd></div>
          <div><dt>Free Cashflow</dt><dd className="st-num">{yieldOf(latest.freeCashFlow)}</dd></div>
          <div><dt>Nettogewinn (1/KGV)</dt><dd className="st-num">{yieldOf(latest.netIncome)}</dd></div>
          <div><dt>Börsenwert</dt><dd className="st-num">{amount(marketCap)}</dd></div>
        </dl>
      ) : (
        <p className="mt-2 text-[12.5px] leading-relaxed text-theme-muted">
          Kurs und Abschluss liegen nicht sicher in derselben Währung vor. Deshalb steht hier keine Rendite.
        </p>
      )}
    </section>
  )
}

/** Owner Earnings neben Gewinn und Free Cashflow über die Jahre, darunter die Methode */
function OwnerHistory({ ticker, owner }: { ticker: string; owner: OwnerEarningsData }) {
  const { latest } = owner
  const symbol = currencySymbol(owner.currency)
  const amount = (value: number | null) => (value == null ? '–' : big(value, symbol))
  const years = owner.years.filter(year => year.ownerEarnings !== null)
  const series = OWNER_SERIES.map(item => ({ name: item.name, tone: item.tone, values: years.map(year => year[item.key]) }))
  const rawMaintenance = latest.capex !== null && latest.growthCapex !== null ? latest.capex - latest.growthCapex : null
  // Greenwald stößt bei Hyperwachstum an Grenzen (Nvidia: Erhaltungs-Capex 0)
  const allGrowth = latest.depreciation !== null && latest.maintenanceCapex < latest.depreciation * 0.25

  const config: ChartConfig = {
    labels: years.map(year => year.period.slice(2)),
    series,
    kind: 'grouped',
    unit: 'money',
    symbol,
    estimates: [],
    minEvery: years.length > 6 ? 2 : 1,
    aria: `Nettogewinn, Owner Earnings und Free Cashflow je Geschäftsjahr${years.length > 0 ? `, ${years[0].period} bis ${years[years.length - 1].period}` : ''}`,
    ariaFor: index => `Geschäftsjahr ${years[index].period}: ${series.map(line => `${line.name} ${amount(line.values[index])}`).join(', ')}`,
    tipFor: index => ({
      title: `Geschäftsjahr ${years[index].period}`,
      rows: series.map(line => ({ name: line.name, tone: line.tone, value: amount(line.values[index]) })),
    }),
    steps: series.some(line => line.values.some(value => value != null && value < 0)) ? 4 : 3,
  }

  return (
    <section className="st-card st-mcard" aria-label="Owner Earnings im Vergleich über die Jahre">
      <h3 className="st-mtitle">Owner Earnings neben Gewinn und Free Cashflow</h3>
      <div className="st-mcap mt-1">
        {OWNER_SERIES.map(item => <span key={item.key} className="st-key"><i className="st-box" style={{ background: TONE[item.tone] }} />{item.name}</span>)}
      </div>
      {years.length > 1 && <SeriesChart config={config} />}
      <p className="mt-3 text-xs leading-relaxed text-theme-muted">
        Den Erhaltungs-Capex weist kein Unternehmen aus. Nach der Methode von Bruce Greenwald wird vom gesamten Capex der Teil
        abgezogen, der in Wachstum floss: durchschnittliche Sachanlagen je Umsatz
        {latest.capitalIntensity !== null ? ` (${num(latest.capitalIntensity * 100, 0)} %)` : ''} mal Umsatzzuwachs.
        {rawMaintenance !== null && (
          <> Im Geschäftsjahr {latest.period}: {amount(latest.capex)} Capex minus {amount(latest.growthCapex)} Wachstum gleich {amount(rawMaintenance)}.</>
        )}
        {latest.smoothingYears > 1 && (
          <> Angesetzt ist der Durchschnitt der letzten {latest.smoothingYears} Jahre ({amount(latest.maintenanceCapex)}), weil Buffett vom durchschnittlich nötigen Capex spricht.</>
        )}
        {' '}Aktienvergütung bleibt als Kosten im Nettogewinn, Veränderungen im Working Capital bleiben außen vor.
        {allGrowth && <> Bei so starkem Wachstum zählt die Methode fast den gesamten Capex als Wachstum. Die Owner Earnings fallen hier eher zu hoch aus.</>}
        {' '}
        <Link
          href={`/analyse/stocks/${encodeURIComponent(ticker.toLowerCase())}/dcf?basis=owner-earnings`}
          className="whitespace-nowrap text-theme-secondary transition-colors hover:text-theme-primary"
        >
          Mit Owner Earnings im DCF-Rechner bewerten →
        </Link>
      </p>
    </section>
  )
}

// ── Ansicht ─────────────────────────────────────────────────────────────────
interface TableRow {
  key: string
  label: string
  title?: string
  current: React.ReactNode
  compare: React.ReactNode
  distance: React.ReactNode
}

function ValuationView({ ticker, onRetry }: { ticker: string; onRetry: () => void }) {
  const { isPremium, loading: premiumLoading } = usePremium()
  const [core, setCore] = useState<Core | null>(null)
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading')
  /** undefined = lädt noch, null = Abruf gescheitert */
  const [dividend, setDividend] = useState<Dividend | null | undefined>(undefined)
  const [owner, setOwner] = useState<OwnerEarningsLoad | null>(null)
  const quality = useEarningsQuality(ticker)
  const { data: ev, loading: evLoading } = useValuationMultiples(ticker, isPremium)

  useEffect(() => {
    if (premiumLoading) return
    let cancelled = false
    setPhase('loading')
    setCore(null)
    const json = (url: string): Promise<any> => fetch(url).then(res => (res.ok ? res.json() : null)).catch(() => null)
    Promise.all([
      json(`/api/company-outlook/${ticker}`),
      json(`/api/quotes?symbols=${ticker}`),
      json(`/api/analyst-estimates/${ticker}`),
      // Der Fünfjahresvergleich ist Premium, ohne ihn wird er gar nicht erst geladen
      isPremium ? json(`/api/ratios/${ticker}?period=annual&limit=${YEARS}`) : Promise.resolve(undefined),
    ]).then(([outlook, quotes, rawEstimates, rawYears]) => {
      if (cancelled) return
      // Ohne die Zwölfmonatswerte gibt es nichts zu zeigen; eine Fehlermeldung des Anbieters kommt als Objekt ohne ratios
      if (!outlook || typeof outlook !== 'object' || 'error' in outlook || 'Error Message' in outlook) {
        setPhase('failed')
        return
      }
      const ratios: Record<string, unknown> = Array.isArray(outlook.ratios) && outlook.ratios[0] ? outlook.ratios[0] : {}
      const ttm = {} as Record<TtmKey, number | null>
      for (const key of TTM_KEYS) {
        // 0 liefert der Anbieter auch für "keine Angabe"
        ttm[key] = METRICS[key].ttm.map(field => finite(ratios[field])).find(value => value != null && value !== 0) ?? null
      }
      const quote = Array.isArray(quotes) ? quotes[0] : null
      const quotePrice = positive(finite(quote?.price))
      const estimateRows = Array.isArray(rawEstimates) ? rawEstimates : []
      setCore({
        ttm,
        // /api/quotes liefert Londoner Kurse in Pence, die Schätzungen kommen in Pfund
        price: quotePrice != null ? fmpPriceToTickerCurrency(ticker, quotePrice) : null,
        estimates: parseEstimates(rawEstimates),
        estimatesFailed: !Array.isArray(rawEstimates),
        currency: typeof estimateRows[0]?.currency === 'string' ? estimateRows[0].currency : detectTickerCurrency(ticker),
        convertedFrom: typeof estimateRows[0]?.convertedFrom === 'string' ? estimateRows[0].convertedFrom : null,
        years: parseYears(rawYears),
        yearsFailed: isPremium && !Array.isArray(rawYears),
      })
      setPhase('ready')
    })
    return () => { cancelled = true }
  }, [ticker, isPremium, premiumLoading])

  // Dieselbe Route wie Überblick und Tab Dividende. Sie kennzeichnet, ob die
  // Historie geladen wurde: Nur dann heißt eine Rendite von null "zahlt nichts".
  useEffect(() => {
    let cancelled = false
    setDividend(undefined)
    fetch(`/api/dividends/${ticker}`)
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (cancelled) return
        const info = json?.currentInfo
        const fraction = finite(info?.currentYield)
        setDividend(info
          ? { yieldPct: fraction != null ? fraction * 100 : null, perShare: finite(info.dividendPerShareTTM), historyLoaded: json.status?.historyLoaded !== false }
          : null)
      })
      .catch(() => { if (!cancelled) setDividend(null) })
    return () => { cancelled = true }
  }, [ticker])

  useEffect(() => {
    let cancelled = false
    setOwner(null)
    loadOwnerEarnings(ticker).then(load => { if (!cancelled) setOwner(load) })
    return () => { cancelled = true }
  }, [ticker])

  const headWith = (sub: string) => (
    <div className="st-sechead">
      <h2>Multiples</h2>
      <span className="text-xs text-theme-muted">{sub}</span>
    </div>
  )

  if (phase !== 'ready' || premiumLoading || !core) {
    const loading = phase === 'loading' || premiumLoading
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {headWith('')}
        <section className="st-card flex h-64 flex-col items-center justify-center gap-3 px-4 text-center text-[13px] text-theme-muted">
          {loading ? 'Zahlen laden' : `Die Bewertungskennzahlen von ${ticker} konnten nicht geladen werden.`}
          {!loading && <button type="button" className="st-chip" onClick={onRetry}>Erneut versuchen</button>}
        </section>
      </div>
    )
  }

  const { price, estimates, years } = core
  if (TTM_KEYS.every(key => core.ttm[key] == null) && estimates.length === 0 && !core.estimatesFailed && years.length === 0) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {headWith('')}
        <section className="st-card flex h-64 items-center justify-center px-4 text-center text-[13px] text-theme-muted">
          Für {ticker} liegen keine Bewertungskennzahlen vor.
        </section>
      </div>
    )
  }

  const symbol = currencySymbol(core.currency)
  const lender = ev?.lender ?? false
  const evFailed = isPremium && !evLoading && ev == null

  // ── Gewinn: heute, bereinigt, erwartet ─────────────────────────────────────
  const pe = positive(core.ttm.pe)
  const cleanPe = cleanPeFor(quality, core.ttm.pe)
  const qualityText = quality ? describeEarnings(quality) : null

  // Erwartetes KGV wie im Überblick: Geschäftsjahr, das im nächsten Kalenderjahr endet, sonst das laufende
  const thisYear = new Date().getFullYear()
  const estimateOf = (year: number) => estimates.find(estimate => estimate.year === year)
  const nextEstimate = estimateOf(thisYear + 1)
  const currentEstimate = estimateOf(thisYear)
  const forwardEstimate = positive(nextEstimate?.eps) != null ? nextEstimate : positive(currentEstimate?.eps) != null ? currentEstimate : undefined
  const forwardPe = price != null && forwardEstimate?.eps ? price / forwardEstimate.eps : null
  // PEG: KGV geteilt durch das Gewinnwachstum, das Analysten für das Geschäftsjahr mit Ende im nächsten
  // Kalenderjahr gegenüber dem davor erwarten
  const baseEps = positive(currentEstimate?.eps)
  const expectedGrowth = baseEps != null && nextEstimate?.eps != null ? ((nextEstimate.eps - baseEps) / baseEps) * 100 : null
  const peg = pe != null && expectedGrowth != null && expectedGrowth > 0 ? pe / expectedGrowth : null
  const pegReason = peg != null ? `bei ${pct(expectedGrowth, 1)} erwartetem Gewinnwachstum`
    : core.ttm.pe != null && core.ttm.pe < 0 ? 'kein Gewinn'
      : core.estimatesFailed ? 'Schätzungen nicht abrufbar'
        : expectedGrowth != null ? (expectedGrowth <= 0 ? `erwartetes Gewinnwachstum ${pct(expectedGrowth, 1, true)}` : 'kein KGV')
          : currentEstimate?.eps != null && currentEstimate.eps <= 0 && nextEstimate?.eps != null ? 'nach Verlust kein Wachstum berechenbar'
            : 'keine Schätzungen für zwei Jahre'

  const today = new Date().toISOString().slice(0, 10)
  const forwardRows = estimates.filter(estimate => estimate.date >= today).slice(0, FORWARD_ROWS)
  const forwardBars: ForwardBar[] = forwardRows
    .filter(estimate => positive(estimate.eps) != null && price != null)
    .slice(0, CHART_ESTIMATES)
    .map(estimate => ({ date: estimate.date, year: estimate.year, eps: estimate.eps as number, analysts: estimate.analysts, value: (price as number) / (estimate.eps as number) }))

  // ── Dividende in drei Zuständen: Rendite bekannt, sicher keine, unbekannt ──
  const hasDividend = dividend?.yieldPct != null && dividend.yieldPct > 0
  const paysDividend = hasDividend || (dividend?.perShare != null && dividend.perShare > 0)
  const noDividend = dividend != null && !paysDividend && dividend.historyLoaded
  const dividendYield = hasDividend ? (dividend?.yieldPct as number) : null

  // ── Heute, Vergleich und Abstand je Kennzahl ───────────────────────────────
  const currentOf = (key: MetricKey): number | null => (key === 'dy' ? dividendYield : core.ttm[key])
  const compares = {} as Record<MetricKey, Compare | null>
  for (const key of ALL_KEYS) compares[key] = compareOf(years.map(year => year.raw[key]))
  const compareText = (key: MetricKey): string | null => {
    const compare = compares[key]
    return compare ? `5 J. ${compare.median ? 'Median' : 'Ø'} ${formatOf(METRICS[key], digitsFor(currentOf(key), compare.value))(compare.value)}` : null
  }

  const distanceCell = (current: number | null, compare: number | null, percent?: boolean): React.ReactNode => {
    if (current == null || current <= 0 || compare == null) return dash
    const distance = distanceTo(current, compare)
    return (
      <span className={distanceTone(distance, percent)} title={`${pct(Math.abs(distance), 1)} ${distance >= 0 ? 'über' : 'unter'} dem eigenen Vergleichswert`}>
        {pct(distance, 1, true)}
      </span>
    )
  }
  const compareCell = (compare: Compare | null, format: (value: number) => string): React.ReactNode =>
    compare ? <>{format(compare.value)}{compare.median ? <span title="Median statt Durchschnitt">*</span> : null}</> : dash

  const metricRow = (key: MetricKey): TableRow => {
    const def = METRICS[key]
    const format = formatOf(def, TABLE_DIGITS)
    const current = currentOf(key)
    const shown = key === 'dy'
      ? hasDividend ? format(dividendYield as number) : noDividend ? word('keine') : dividend === undefined ? '…' : dash
      : current == null ? dash : current < 0 ? word(def.negative) : format(current)
    return {
      key,
      label: def.name,
      current: shown,
      compare: compareCell(compares[key], format),
      distance: distanceCell(current, compares[key]?.value ?? null, def.percent),
    }
  }
  const evRow = (key: string, label: string, item: EvMultiple | undefined): TableRow => ({
    key,
    label,
    current: evLoading ? '…' : item?.current != null ? num(item.current, TABLE_DIGITS) : dash,
    compare: evLoading ? '…' : item?.compare != null ? <>{num(item.compare, TABLE_DIGITS)}{item.basis === 'median' ? <span title="Median statt Durchschnitt">*</span> : null}</> : dash,
    distance: evLoading ? '…' : distanceCell(item?.current ?? null, item?.compare ?? null),
  })

  const peRow = metricRow('pe')
  const sections: Array<{ title: string; rows: TableRow[] }> = [
    {
      title: 'Gewinn',
      rows: [
        peRow,
        ...(qualityText && cleanPe != null
          ? [{ key: 'clean', label: qualityText.label, title: qualityText.short, current: num(cleanPe, TABLE_DIGITS), compare: peRow.compare, distance: distanceCell(cleanPe, compares.pe?.value ?? null) }]
          : []),
        {
          key: 'forward',
          label: 'KGV erwartet',
          title: forwardEstimate ? `Geschäftsjahr bis ${fiscalEnd(forwardEstimate.date)}` : undefined,
          current: forwardPe != null ? num(forwardPe, TABLE_DIGITS) : dash,
          compare: dash,
          distance: dash,
        },
        { key: 'peg', label: 'PEG', title: pegReason, current: peg != null ? num(peg, 2) : dash, compare: dash, distance: dash },
      ],
    },
    // Bei Banken und Versicherern gehören Schulden und Einlagen zum Geschäft: Der Unternehmenswert sagt
    // dort nichts, und der Cashflow zeigt vor allem, wie sich Kredite und Einlagen bewegt haben
    ...(lender ? [] : [{
      title: 'Unternehmenswert',
      rows: [evRow('evSales', 'EV/Umsatz', ev?.evSales), evRow('evEbitda', 'EV/EBITDA', ev?.evEbitda), evRow('evEbit', 'EV/EBIT', ev?.evEbit)],
    }]),
    { title: 'Umsatz und Buchwert', rows: [metricRow('ps'), metricRow('pb')] },
    ...(lender ? [] : [{ title: 'Cashflow', rows: [metricRow('pcf'), metricRow('pfcf')] }]),
    { title: 'Dividende', rows: [metricRow('dy')] },
  ]
  // Der Satz zum Sternchen zählt nur Zeilen, die in der Tabelle stehen: Bei Banken fehlen EV und Cashflow,
  // dort rechnet der Vergleich oft mit dem Median, ein Sternchen ist aber nirgends zu sehen
  const tableKeys: MetricKey[] = lender ? ['pe', 'ps', 'pb', 'dy'] : ALL_KEYS
  const usesMedian = tableKeys.some(key => compares[key]?.median)
    || (!lender && [ev?.evSales, ev?.evEbitda, ev?.evEbit].some(item => item?.basis === 'median'))

  // ── Acht Werte in Kürze ────────────────────────────────────────────────────
  interface Tile { label: string; value: string; sub: string; locked?: boolean; words?: boolean; title?: string }
  const metricTile = (key: TtmKey, lossText: string): Tile => {
    const current = core.ttm[key]
    return {
      label: METRICS[key].name,
      value: current != null && current > 0 ? num(current, digitsFor(current, compares[key]?.value)) : '–',
      sub: current != null && current < 0 ? lossText : compareText(key) ?? (current != null ? 'letzte 12 Monate' : 'keine Angabe'),
      locked: !isPremium,
    }
  }
  const evDigits = digitsFor(ev?.evEbitda.current, ev?.evEbitda.compare)
  const tiles: Tile[] = [
    {
      label: 'KGV',
      value: pe != null ? num(pe, digitsFor(pe, compares.pe?.value)) : '–',
      sub: cleanPe != null ? `bereinigt rund ${num(cleanPe, 0)}`
        : core.ttm.pe != null && core.ttm.pe < 0 ? 'Verlust in den letzten 12 Monaten'
          : compareText('pe') ?? (pe != null ? 'letzte 12 Monate' : 'keine Angabe'),
      title: qualityText && cleanPe != null ? `${qualityText.label}: ${qualityText.short}` : undefined,
    },
    {
      label: 'KGV erwartet',
      value: forwardPe != null ? num(forwardPe, digitsFor(forwardPe)) : '–',
      sub: forwardPe != null && forwardEstimate ? `Geschäftsjahr bis ${fiscalEnd(forwardEstimate.date)}`
        : core.estimatesFailed ? 'Schätzungen nicht abrufbar'
          : price == null ? 'Kurs nicht abrufbar'
            : estimates.some(estimate => estimate.year >= thisYear) ? 'Analysten erwarten Verlust' : 'keine Schätzungen',
    },
    { label: 'PEG', value: peg != null ? num(peg, 2) : '–', sub: pegReason, locked: !isPremium },
    {
      label: 'EV/EBITDA',
      value: evLoading ? '…' : !lender && ev?.evEbitda.current != null ? num(ev.evEbitda.current, evDigits) : '–',
      sub: evLoading ? 'lädt'
        : lender ? 'entfällt bei Banken und Versicherern'
          : evFailed ? 'nicht abrufbar'
            : ev?.evEbitda.compare != null ? `5 J. ${ev.evEbitda.basis === 'median' ? 'Median' : 'Ø'} ${num(ev.evEbitda.compare, evDigits)}`
              : ev?.evEbitda.current == null ? 'derzeit kein Wert' : 'kein Fünfjahresvergleich',
      locked: !isPremium,
    },
    lender
      ? { label: METRICS.pfcf.name, value: '–', sub: 'entfällt bei Banken und Versicherern', locked: !isPremium }
      : metricTile('pfcf', 'Free Cashflow negativ'),
    metricTile('ps', 'negativ'),
    metricTile('pb', 'Eigenkapital negativ'),
    {
      label: 'Dividendenrendite',
      value: hasDividend ? pct(dividendYield, 2) : noDividend ? 'keine' : dividend === undefined ? '…' : '–',
      words: noDividend,
      sub: hasDividend ? compareText('dy') ?? (dividend?.perShare ? `${money(dividend.perShare, symbol)} je Aktie` : 'letzte 12 Monate')
        : noDividend ? 'zahlt keine Dividende'
          : dividend === undefined ? 'lädt' : 'nicht abrufbar',
    },
  ]

  // ── Was gerade fehlt ───────────────────────────────────────────────────────
  const problems: string[] = []
  if (core.yearsFailed) problems.push('Der Fünfjahresvergleich der Kurs-Kennzahlen ist gerade nicht abrufbar.')
  if (evFailed) problems.push('Die EV-Kennzahlen sind gerade nicht abrufbar.')
  if (core.estimatesFailed) problems.push('Die Schätzungen der Analysten sind gerade nicht abrufbar, deshalb fehlen erwartetes KGV und PEG.')
  else if (price == null) problems.push('Der aktuelle Kurs ist gerade nicht abrufbar, deshalb fehlt das erwartete KGV.')
  if (dividend === null) problems.push('Die Dividendenrendite ist gerade nicht abrufbar.')

  // ── Verlauf je Geschäftsjahr ───────────────────────────────────────────────
  const hasValues = (key: MetricKey) => positive(currentOf(key)) != null || years.some(year => positive(year.raw[key]) != null)
  const chartKeys: MetricKey[] = ['pe', ...(lender ? CHART_ORDER_LENDER : CHART_ORDER).filter(hasValues)].slice(0, CHART_CARDS) as MetricKey[]

  const ownerData = owner?.status === 'ok' ? owner : null

  // ── Bausteine der unteren Hälfte ───────────────────────────────────────────
  const multiplesTable = (
    <section key="multiples" className="st-card" aria-label="Kennzahlen im Vergleich">
      <div className="px-3 pb-1 pt-3">
        <h3 className="st-mtitle">Kennzahlen im Vergleich</h3>
        <p className="text-[11.5px] text-theme-muted">Letzte zwölf Monate zum aktuellen Kurs, daneben der eigene Schnitt aus fünf Jahren</p>
      </div>
      <div className="st-tablewrap">
        <table className="st-nums st-fin st-fin--slim st-num text-theme-primary">
          <caption className="sr-only">Bewertungskennzahlen von {ticker}: heutiger Wert, Vergleichswert der letzten fünf Jahre und Abstand dazu in Prozent</caption>
          <thead>
            <tr>
              <th scope="col">Kennzahl</th>
              <th scope="col">Aktuell</th>
              <th scope="col">5 J. Ø</th>
              <th scope="col">Abstand</th>
            </tr>
          </thead>
          <tbody>
            {sections.map(section => (
              <React.Fragment key={section.title}>
                <tr className="st-fin-sec">
                  <th scope="rowgroup">{section.title}</th>
                  <td colSpan={3} />
                </tr>
                {section.rows.map(row => (
                  <tr key={row.key}>
                    <td title={row.title}>{row.label}</td>
                    <td>{row.current}</td>
                    <td className="text-theme-secondary">{row.compare}</td>
                    <td>{row.distance}</td>
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )

  const lockedCard = (
    <section key="locked" className="st-card flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3.5 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-theme-primary">
          <LockClosedIcon className="h-3 w-3 text-theme-muted" />Alle Kennzahlen im Fünfjahresvergleich
        </div>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-theme-muted">
          Mit Premium: PEG, EV/Umsatz, EV/EBITDA, EV/EBIT, KUV, KBV und die Cashflow-Kennzahlen, jeweils neben dem eigenen Schnitt der
          letzten fünf Jahre und mit dem Verlauf je Geschäftsjahr.
        </p>
      </div>
      <Link href="/pricing" className="st-chip">Premium ansehen</Link>
    </section>
  )

  const forwardCard = (
    <section key="forward" className="st-card" aria-label="Gewinnerwartung der Analysten">
      <div className="px-3 pb-1 pt-3">
        <h3 className="st-mtitle">Gewinnerwartung der Analysten</h3>
        <p className="text-[11.5px] text-theme-muted">
          {forwardRows.length === 0
            ? ''
            : price != null
              ? <>KGV zum aktuellen Kurs von <span className="st-num">{money(price, symbol)}</span>{core.convertedFrom ? `, Schätzungen umgerechnet aus ${core.convertedFrom}` : ''}</>
              : 'Der aktuelle Kurs ist gerade nicht abrufbar, deshalb ohne KGV'}
        </p>
      </div>
      {forwardRows.length === 0 ? (
        <p className="px-3 pb-3 text-[12.5px] leading-relaxed text-theme-muted">
          {core.estimatesFailed ? 'Die Schätzungen der Analysten sind gerade nicht abrufbar.' : `Für ${ticker} liegen keine Schätzungen für kommende Geschäftsjahre vor.`}
        </p>
      ) : (
        <div className="st-tablewrap">
          <table className="st-nums st-num text-theme-primary">
            <caption className="sr-only">Erwarteter Gewinn je Aktie von {ticker} je Geschäftsjahr und das KGV, das sich daraus zum aktuellen Kurs ergibt</caption>
            <thead>
              <tr>
                <th scope="col">Geschäftsjahr</th>
                <th scope="col">Gewinn je Aktie</th>
                <th scope="col">KGV</th>
                <th scope="col">Spanne</th>
                <th scope="col">Analysten</th>
              </tr>
            </thead>
            <tbody>
              {forwardRows.map(row => (
                <tr key={row.date}>
                  <td>bis {fiscalEnd(row.date)}</td>
                  <td>{row.eps != null ? money(row.eps, symbol) : dash}</td>
                  <td>{row.eps == null || price == null ? dash : row.eps <= 0 ? word('Verlust') : num(price / row.eps, 1)}</td>
                  <td className="text-theme-secondary">{row.low != null && row.high != null ? rangeText(row.low, row.high) : dash}</td>
                  <td className="text-theme-secondary">{row.analysts ? num(row.analysts, 0) : dash}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )

  // Links die Kennzahlen, rechts die Owner Earnings. Solange die noch laden, hält ein Platzhalter die
  // Spalte, damit die Karten nicht springen. Gibt es keine (Banken, Versicherer, REITs), rückt die
  // Gewinnerwartung nach rechts.
  const ownerSteps = ownerData
    ? <OwnerSteps key="owner-steps" owner={ownerData} />
    : owner === null
      ? <section key="owner-steps" className="st-card flex h-40 items-center justify-center px-4 text-center text-[13px] text-theme-muted">Owner Earnings laden</section>
      : null
  const ownerHistory = ownerData ? <OwnerHistory key="owner-history" ticker={ticker} owner={ownerData} /> : null
  let left: React.ReactNode[]
  let right: React.ReactNode[]
  let below: React.ReactNode = null
  if (!isPremium) {
    left = [lockedCard, forwardCard]
    right = [ownerSteps]
    below = ownerHistory
  } else if (ownerSteps) {
    left = [multiplesTable, forwardCard]
    right = [ownerSteps, ownerHistory]
  } else {
    left = [multiplesTable]
    right = [forwardCard]
  }
  right = right.filter(Boolean)

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {headWith(`Kennzahlen zum aktuellen Kurs${isPremium ? ', verglichen mit den letzten fünf Jahren' : ''}`)}

      <section className="st-card st-kpis st-gkpis" aria-label="Bewertung in Kürze">
        {tiles.map(tile => (
          <div key={tile.label} className="st-kpi" title={tile.locked ? undefined : tile.title}>
            <div className="st-kpi-l">{tile.label}</div>
            {tile.locked ? (
              <Link href="/pricing" title="Mit Premium sichtbar" className="st-kpi-v inline-flex items-center gap-1.5 !font-medium text-theme-muted transition-colors hover:text-theme-primary">
                <LockClosedIcon className="h-3 w-3" />
                <span className="text-xs">Premium</span>
              </Link>
            ) : (
              <>
                <div className={tile.words ? 'st-kpi-v' : 'st-kpi-v st-num'}>{tile.value}</div>
                <div className="st-kpi-s">{tile.sub}</div>
              </>
            )}
          </div>
        ))}
      </section>

      {quality && qualityText && (
        <section className="st-card px-3.5 py-3" aria-label="Hinweis zum Gewinn">
          <div className="text-[13px] font-semibold text-theme-primary">
            {quality.amount > 0 ? 'Gewinn enthält hohe Sondererträge' : 'Gewinn durch Sonderbelastungen gedrückt'}
          </div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-theme-secondary">{qualityText.long}</p>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-theme-muted">
            {isSolid(quality) ? 'Das bereinigte KGV ist überschlägig, die Steuer ist anteilig herausgerechnet. ' : ''}
            Betroffen sind auch PEG, Nettomarge und Eigenkapitalrendite der letzten zwölf Monate. Nicht betroffen: KUV, Cashflow und EV/EBIT.
          </p>
        </section>
      )}

      {problems.length > 0 && <Notice title="Ein Teil der Daten fehlt gerade" lines={problems} onRetry={onRetry} />}

      {isPremium && years.length > 0 && (
        <div className="st-mgrid st-ggrid">
          {chartKeys.map(key => (
            <HistoryCard
              key={key}
              def={METRICS[key]}
              years={years}
              current={currentOf(key)}
              compare={compares[key]}
              forward={key === 'pe' ? forwardBars : []}
              symbol={symbol}
            />
          ))}
        </div>
      )}

      {right.length > 0 ? (
        <div className="st-pair">
          <div className="flex min-w-0 flex-col gap-3">{left}</div>
          <div className="flex min-w-0 flex-col gap-3">{right}</div>
        </div>
      ) : left}

      {below}

      <p className="text-xs leading-relaxed text-theme-muted">
        {lender ? 'KGV, KUV und KBV' : 'KGV, KUV, KBV und die Cashflow-Kennzahlen'} beziehen sich auf die letzten zwölf Monate und den aktuellen Kurs.
        {forwardPe != null && forwardEstimate?.eps != null && (
          <> KGV erwartet: Kurs geteilt durch {money(forwardEstimate.eps, symbol)} Gewinn je Aktie, den Analysten für das Geschäftsjahr bis {fiscalEnd(forwardEstimate.date)} erwarten.</>
        )}
        {isPremium && (
          <>
            {peg != null && nextEstimate && <> PEG: KGV geteilt durch das Gewinnwachstum von {pct(expectedGrowth, 1)}, das Analysten für das Geschäftsjahr bis {fiscalEnd(nextEstimate.date)} gegenüber dem Vorjahr erwarten.</>}
            {' '}5 J. Ø ist der Durchschnitt der Werte zum Ende der letzten fünf Geschäftsjahre. Jahre ohne positiven Wert zählen nicht mit, unter drei solchen Jahren steht ein Strich.
            {usesMedian ? ' Mit * markiert: Median statt Durchschnitt, weil einzelne Werte stark ausreißen.' : ''}
            {' '}Abstand in Rot heißt teurer als im eigenen Schnitt, in Grün günstiger.
            {' '}Für erwartetes KGV und PEG gibt es keinen Vergleichswert, weil frühere Erwartungen nicht vorliegen.
            {lender
              ? ' EV- und Cashflow-Kennzahlen entfallen bei Banken, Versicherern und Kreditgebern: Schulden und Einlagen gehören dort zum Geschäft, und der Cashflow zeigt vor allem deren Bewegung.'
              : ' EV ist der Börsenwert plus Finanzschulden und Minderheitsanteile, minus liquide Mittel samt kurzfristiger Anlagen, das EBITDA zählt ohne Beteiligungsgewinne. Der EV-Vergleich ist der Durchschnitt aller Tageswerte der letzten fünf Jahre.'}
          </>
        )}
        {!isPremium && (
          <>
            {' '}Ohne Premium siehst du KGV, Gewinnerwartung, Dividendenrendite und Owner Earnings.{' '}
            <Link href="/pricing" className="text-theme-secondary transition-colors hover:text-theme-primary">Alle Kennzahlen mit Fünfjahresvergleich freischalten →</Link>
          </>
        )}
      </p>
    </div>
  )
}

export default function StockValuationClient({ ticker }: { ticker: string }) {
  // "Erneut versuchen" setzt die Ansicht neu auf, damit auch die geteilten Abrufe (Sondereinflüsse, EV) noch einmal laufen
  const [attempt, setAttempt] = useState(0)
  return <ValuationView key={`${ticker}-${attempt}`} ticker={ticker} onRetry={() => setAttempt(count => count + 1)} />
}
