// src/components/stock/EtfOverviewClient.tsx
// ETF-Seite im Terminal, im Aussehen der Aktienseite: Kennzahlen-Leiste,
// Kurschart, Zusammensetzung (größte Positionen, Länder, Sektoren),
// Ausschüttungen und Fondsdaten. Ein ETF hat keine Bilanz und keine Analysten,
// deshalb eine eigene Seite statt der Tabs der Aktienseite.
//
// Stammdaten und Zusammensetzung kommen aus /api/etf-overview (mit Anmeldung),
// Kurs, Verlauf und Ausschüttungen aus den Routen der Aktienseite.
'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { authHeaders } from '@/lib/clientAuth'
import { useCurrency } from '@/lib/CurrencyContext'
import { detectTickerCurrency, fmpPriceToTickerCurrency } from '@/lib/fmp'
import { currencySymbol } from '@/lib/displayFormat'
import { translateSector } from '@/utils/sectorUtils'
import type { EtfOverview, EtfSlice } from '@/lib/etfOverview'
import LoadingSpinner from '@/components/LoadingSpinner'
import StockKpiStrip, { type KpiCell } from './StockKpiStrip'
import StockPriceChart from './StockPriceChart'
import { buildSmartMoneyModel, EMPTY_SELECTION } from './smartMoneyModel'
import { big, dateDE, integer, isoToDay, money, num, pct } from './format'
import './stock.css'

// ── Daten ───────────────────────────────────────────────────────────────────
interface Quote {
  name: string | null
  price: number | null
  previousClose: number | null
  yearLow: number | null
  yearHigh: number | null
}

interface Payment {
  /** Ex-Tag */
  date: string
  payDate: string | null
  amount: number
}

interface Distributions {
  currency: string
  /** Rendite der letzten zwölf Monate in Prozent; null, wenn sie sich nicht rechnen ließ */
  yieldPct: number | null
  /** Summe der letzten zwölf Monate je Anteil */
  ttm: number | null
  /** Jüngste zuerst */
  payments: Payment[]
  years: Array<{ year: number; value: number }>
}

type Phase<T> = { state: 'loading' } | { state: 'ready'; data: T } | { state: 'missing' } | { state: 'failed' }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isoDay = (value: unknown): string | null => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null)

function parseDistributions(json: any): Distributions | null {
  // Ohne geladene Historie stehen Nullen für fehlende Daten, nicht für "zahlt nichts"
  if (!json || json.status?.historyLoaded === false) return null
  const payments: Payment[] = (Array.isArray(json.quarterlyHistory) ? (json.quarterlyHistory as any[]) : [])
    .map(row => ({ date: isoDay(row?.exDividendDate) ?? isoDay(row?.date), payDate: isoDay(row?.paymentDate), amount: row?.adjAmount ?? row?.amount }))
    .filter((row): row is Payment => row.date != null && finite(row.amount) && row.amount > 0)
    .sort((a, b) => (a.date < b.date ? 1 : -1))
  const years = Object.entries((json.historical ?? {}) as Record<string, unknown>)
    .map(([year, value]) => ({ year: Number(year), value: value as number }))
    .filter(row => Number.isInteger(row.year) && finite(row.value) && row.value > 0)
    .sort((a, b) => a.year - b.year)
  const info = json.currentInfo ?? {}
  return {
    currency: typeof json.currency === 'string' ? json.currency : 'USD',
    yieldPct: json.status?.priceAvailable !== false && finite(info.currentYield) && info.currentYield > 0 ? info.currentYield * 100 : null,
    ttm: finite(info.dividendPerShareTTM) && info.dividendPerShareTTM > 0 ? info.dividendPerShareTTM : null,
    payments,
    years,
  }
}

// ── Rechnen ─────────────────────────────────────────────────────────────────
interface Point { date: string; close: number }

/**
 * Rechnet wie der Kurschart darunter, damit beide dieselbe Zahl zeigen: Der letzte Punkt trägt den
 * Kurs der Kopfzeile, wenn er von heute oder gestern stammt, und ein Zeitraum beginnt am ersten
 * Handelstag im Fenster (366 und 1827 Tage, siehe RANGE_DAYS in StockPriceChart).
 */
function performance(history: Point[], livePrice: number | null): { year1: number | null; year5: number | null; drawdown: number | null; drawdownSince: string | null } {
  if (history.length < 2) return { year1: null, year5: null, drawdown: null, drawdownSince: null }
  const last = history[history.length - 1]
  const lastDay = isoToDay(last.date)
  const firstDay = isoToDay(history[0].date)
  const today = Math.floor(Date.now() / 86_400_000)
  const lastClose = livePrice != null && livePrice > 0 && lastDay >= today - 1 ? livePrice : last.close
  // null, wenn die Reihe nicht so weit zurückreicht (eine Woche Spiel für Feiertage)
  const back = (days: number) => (firstDay <= lastDay - days + 7 ? history.find(point => isoToDay(point.date) >= lastDay - days)?.close ?? null : null)
  const base1 = back(366)
  const base5 = back(1827)
  // Größter Rückgang vom Hoch, in den letzten fünf Jahren oder der ganzen Reihe, wenn sie kürzer ist
  const from = Math.max(firstDay, lastDay - 1826)
  let peak = 0
  let drawdown = 0
  for (const point of history) {
    if (isoToDay(point.date) < from) continue
    if (point.close > peak) peak = point.close
    else if (peak > 0) drawdown = Math.max(drawdown, (peak - point.close) / peak)
  }
  return {
    year1: base1 ? (lastClose / base1 - 1) * 100 : null,
    year5: base5 ? (Math.pow(lastClose / base5, 1 / 5) - 1) * 100 : null,
    drawdown: drawdown > 0 ? drawdown * 100 : null,
    drawdownSince: from === firstDay ? history[0].date.slice(0, 4) : null,
  }
}

const ASSET_CLASSES: Array<[RegExp, string]> = [
  [/equity|stock/i, 'Aktien'],
  [/fixed income|bond/i, 'Anleihen'],
  [/commodit/i, 'Rohstoffe'],
  [/money market/i, 'Geldmarkt'],
  [/real estate/i, 'Immobilien'],
  [/multi|mixed|allocation/i, 'Mischfonds'],
]
const assetClassDE = (raw: string | null): string | null => (raw ? ASSET_CLASSES.find(([pattern]) => pattern.test(raw))?.[1] ?? raw : null)

// ── Bausteine ───────────────────────────────────────────────────────────────
function Notice({ title, lines, onRetry }: { title: string; lines?: string[]; onRetry?: () => void }) {
  return (
    <section role="status" className="st-card flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3.5 py-3">
      <div className="min-w-0">
        <div className="text-[13px] font-semibold text-theme-primary">{title}</div>
        {(lines ?? []).map(line => (
          <p key={line} className="mt-0.5 text-[12.5px] leading-relaxed text-theme-muted">{line}</p>
        ))}
      </div>
      {onRetry && <button type="button" className="st-chip" onClick={onRetry}>Erneut versuchen</button>}
    </section>
  )
}

interface WeightRow { key: string; name: string; note?: string | null; href?: string | null; weight: number }

/** Liste mit Anteil und Balken; die Balken messen sich am größten Eintrag */
function WeightList({ rows }: { rows: WeightRow[] }) {
  const max = Math.max(...rows.map(row => row.weight), 0.0001)
  return (
    <div className="st-wlist">
      {rows.map(row => (
        <div key={row.key} className="st-wrow">
          <span className="st-wn">
            {row.href
              ? <Link href={row.href} className="transition-colors hover:text-theme-primary hover:underline hover:decoration-[var(--color-border)] hover:underline-offset-[3px]">{row.name}</Link>
              : row.name}
            {row.note ? <small className="st-num">{row.note}</small> : null}
          </span>
          <span className="st-wv st-num">{pct(row.weight, row.weight < 10 ? 2 : 1)}</span>
          <i style={{ width: `${((row.weight / max) * 100).toFixed(1)}%` }} />
        </div>
      ))}
    </div>
  )
}

function Card({ title, note, children }: { title: string; note?: string | null; children: React.ReactNode }) {
  return (
    <section className="st-card p-4">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="text-[13px] font-semibold text-theme-primary">{title}</h3>
        {note ? <span className="text-[11.5px] text-theme-muted">{note}</span> : null}
      </div>
      {children}
    </section>
  )
}

/** Die größten Einträge einzeln, der Rest als eine Zeile "Übrige" */
function withRest(slices: EtfSlice[], shown: number, label: (count: number) => string): WeightRow[] {
  const head = slices.slice(0, shown)
  const tail = slices.slice(shown)
  const rows: WeightRow[] = head.map(slice => ({ key: slice.name, name: slice.name, weight: slice.weight }))
  const rest = tail.reduce((sum, slice) => sum + slice.weight, 0)
  if (tail.length > 0 && rest > 0) rows.push({ key: '__rest', name: label(tail.length), weight: rest })
  return rows
}

const HOLDINGS_SHORT = 10
const COUNTRIES_SHOWN = 9
const emptyModel = buildSmartMoneyModel([], [], [])
const ignoreSelection = () => {}

export default function EtfOverviewClient({ ticker }: { ticker: string }) {
  const { setCurrency, detectCurrencyFromTicker } = useCurrency()
  const [quote, setQuote] = useState<Phase<Quote>>({ state: 'loading' })
  const [history, setHistory] = useState<Point[] | null>(null)
  const [overview, setOverview] = useState<Phase<EtfOverview>>({ state: 'loading' })
  const [distributions, setDistributions] = useState<Phase<Distributions>>({ state: 'loading' })
  const [allHoldings, setAllHoldings] = useState(false)
  const [describeOpen, setDescribeOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    setCurrency(detectCurrencyFromTicker(ticker))
  }, [ticker, setCurrency, detectCurrencyFromTicker])

  // Kurs und Verlauf: dieselben Routen wie die Aktienseite, Londoner Fonds von Pence in Pfund
  useEffect(() => {
    let cancelled = false
    setQuote({ state: 'loading' })
    setHistory(null)
    const inUnit = (value: unknown): number | null => (finite(value) && value > 0 ? fmpPriceToTickerCurrency(ticker, value) : null)
    fetch(`/api/quote/${ticker}`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(json => {
        if (cancelled) return
        const row = Array.isArray(json) ? json[0] : null
        if (!row) { setQuote({ state: 'missing' }); return }
        setQuote({
          state: 'ready',
          data: {
            name: typeof row.name === 'string' ? row.name : null,
            price: inUnit(row.price),
            previousClose: inUnit(row.previousClose),
            yearLow: inUnit(row.yearLow),
            yearHigh: inUnit(row.yearHigh),
          },
        })
      })
      .catch(() => { if (!cancelled) setQuote({ state: 'failed' }) })
    fetch(`/api/historical/${ticker}`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(json => {
        if (cancelled) return
        const rows: Point[] = (Array.isArray(json?.historical) ? (json.historical as any[]) : [])
          .filter(row => isoDay(row?.date) && finite(row?.close) && row.close > 0)
          .map(row => ({ date: row.date.slice(0, 10), close: fmpPriceToTickerCurrency(ticker, row.close) }))
          .sort((a, b) => (a.date < b.date ? -1 : 1))
        setHistory(rows)
      })
      .catch(() => { if (!cancelled) setHistory([]) })
    return () => { cancelled = true }
  }, [ticker, reloadKey])

  useEffect(() => {
    let cancelled = false
    setOverview({ state: 'loading' })
    setAllHoldings(false)
    setDescribeOpen(false)
    authHeaders()
      .then(headers => fetch(`/api/etf-overview/${encodeURIComponent(ticker)}`, { headers }))
      .then(async res => {
        if (cancelled) return
        if (res.status === 404) { setOverview({ state: 'missing' }); return }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setOverview({ state: 'ready', data: (await res.json()) as EtfOverview })
      })
      .catch(() => { if (!cancelled) setOverview({ state: 'failed' }) })
    return () => { cancelled = true }
  }, [ticker, reloadKey])

  useEffect(() => {
    let cancelled = false
    setDistributions({ state: 'loading' })
    fetch(`/api/dividends/${ticker}`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(json => {
        if (cancelled) return
        const parsed = parseDistributions(json)
        setDistributions(parsed ? { state: 'ready', data: parsed } : { state: 'failed' })
      })
      .catch(() => { if (!cancelled) setDistributions({ state: 'failed' }) })
    return () => { cancelled = true }
  }, [ticker, reloadKey])

  const retry = () => setReloadKey(key => key + 1)

  const fund = overview.state === 'ready' ? overview.data : null
  const live = quote.state === 'ready' ? quote.data : null
  const livePrice = live?.price ?? null
  const stats = useMemo(() => performance(history ?? [], livePrice), [history, livePrice])
  const paid = distributions.state === 'ready' ? distributions.data : null

  // Weder Kurs noch Fondsdaten: das Symbol gibt es hier nicht
  if (quote.state === 'missing' && overview.state === 'missing' && history !== null && history.length === 0) {
    return (
      <div className="py-16 text-center">
        <h2 className="mb-2 text-2xl font-bold text-theme-primary">ETF nicht gefunden</h2>
        <p className="text-theme-secondary">Für das Symbol "{ticker}" sind keine Daten verfügbar.</p>
      </div>
    )
  }

  const symbol = currencySymbol(detectTickerCurrency(ticker))
  const fundSymbol = currencySymbol(fund?.currency ?? detectTickerCurrency(ticker))
  const name = fund?.name ?? live?.name ?? ticker

  // ── Ausschüttung in vier Zuständen: Rendite, thesaurierend, keine Zahlung, unbekannt ──
  const lastPayment = paid?.payments[0] ?? null
  const today = Math.floor(Date.now() / 86_400_000)
  // 15 Monate: ein Jahreszahler mit etwas Verzug gilt noch als laufend
  const paysNow = lastPayment != null && isoToDay(lastPayment.date) >= today - 456
  const accumulating = fund?.distribution === 'accumulating' && !paysNow
  const payoutCell: KpiCell = paysNow && paid
    ? {
      key: 'payout', label: 'Ausschüttung',
      value: paid.yieldPct != null ? pct(paid.yieldPct, 2) : paid.ttm != null ? money(paid.ttm, currencySymbol(paid.currency)) : null,
      sub: paid.yieldPct != null && paid.ttm != null ? `${money(paid.ttm, currencySymbol(paid.currency))} je Anteil` : 'in 12 Monaten',
      title: 'Summe der Ausschüttungen der letzten 12 Monate, bezogen auf den aktuellen Kurs',
    }
    : accumulating
      ? { key: 'payout', label: 'Ausschüttung', value: 'keine', sub: 'thesaurierend', title: 'Der Fonds legt seine Erträge wieder an, statt sie auszuzahlen' }
      : paid
        ? { key: 'payout', label: 'Ausschüttung', value: 'keine', sub: 'seit 12 Monaten' }
        : { key: 'payout', label: 'Ausschüttung', value: null }

  const rangePosition = live?.price != null && live.yearLow != null && live.yearHigh != null && live.yearHigh > live.yearLow
    ? (live.price - live.yearLow) / (live.yearHigh - live.yearLow)
    : null

  const kpiCells: KpiCell[] = [
    {
      key: 'aum', label: 'Fondsvolumen', value: fund?.aum != null ? big(fund.aum, fundSymbol) : null, sub: fund?.issuer ?? null,
      title: 'Angabe des Datenanbieters. Bei Fonds mit mehreren Anteilsklassen ist es meist das Vermögen des ganzen Fonds, nicht nur dieser Anteilsklasse.',
    },
    {
      key: 'ter', label: 'Laufende Kosten', wide: true,
      value: fund?.ter != null ? pct(fund.ter, 2) : null,
      sub: fund?.ter != null ? `${num(fund.ter * 100, 0)} € je 10.000 €` : null,
      title: 'Gesamtkostenquote (TER) pro Jahr, daneben in Euro je 10.000 € Anlage und Jahr. Sie wird dem Fondsvermögen entnommen und steckt schon im Kurs.',
    },
    {
      key: 'count', label: 'Positionen',
      value: fund?.holdingsCount != null ? integer(fund.holdingsCount) : null,
      sub: fund?.top10Weight != null ? `Top 10: ${pct(fund.top10Weight, 1)}` : null,
    },
    payoutCell,
    {
      key: 'y1', label: '1 Jahr',
      value: stats.year1 != null ? pct(stats.year1, 1, true) : null,
      sub: stats.year5 != null ? `5 J. ${pct(stats.year5, 1, true)} p. a.` : paysNow ? 'ohne Ausschüttung' : 'Kursentwicklung',
      title: paysNow ? 'Kursentwicklung ohne Ausschüttungen' : 'Kursentwicklung',
    },
    {
      key: 'dd', label: 'Größter Rückgang',
      value: stats.drawdown != null ? pct(-stats.drawdown, 1) : null,
      sub: stats.drawdown != null ? (stats.drawdownSince ? `seit ${stats.drawdownSince}` : 'in 5 Jahren') : null,
      title: 'Größter Kursrückgang von einem Hoch bis zum folgenden Tief',
    },
    {
      key: 'range', label: '52 Wochen',
      range: rangePosition != null
        ? { position: rangePosition, description: `Kurs bei ${num(rangePosition * 100, 0)} Prozent der Spanne von ${num(live?.yearLow)} bis ${num(live?.yearHigh)}` }
        : null,
      sub: live?.yearLow != null && live.yearHigh != null ? `${num(live.yearLow)} bis ${money(live.yearHigh, symbol)}` : null,
    },
    {
      key: 'since', label: 'Auflage',
      value: fund?.inceptionDate ? fund.inceptionDate.slice(0, 4) : null,
      sub: fund?.domicile ? `Domizil ${fund.domicile}` : null,
    },
  ]

  // ── Zusammensetzung ────────────────────────────────────────────────────────
  const holdings = fund?.holdings ?? []
  const shownHoldings = allHoldings ? holdings : holdings.slice(0, HOLDINGS_SHORT)
  const holdingRows: WeightRow[] = shownHoldings.map((row, index) => ({
    key: `${index}-${row.symbol ?? row.name}`,
    name: row.name,
    note: row.symbol,
    href: row.symbol ? `/analyse/stocks/${row.symbol.toLowerCase()}` : null,
    weight: row.weight,
  }))
  const countryRows = withRest(fund?.countries ?? [], COUNTRIES_SHOWN, count => `${count} weitere Länder`)
  // Eine einzige Zeile "Cash & Others" (Goldfonds) ist keine Sektoraufteilung
  const sectors = (fund?.sectors ?? []).length > 1 ? fund!.sectors : []
  const sectorRows: WeightRow[] = sectors.map(slice => ({ key: slice.name, name: translateSector(slice.name), weight: slice.weight }))
  const hasMix = holdingRows.length > 0 || countryRows.length > 0 || sectorRows.length > 0
  const mixNote = fund?.holdingsCount != null
    ? `${integer(fund.holdingsCount)} ${fund.holdingsCount === 1 ? 'Position' : 'Positionen'}${fund.top10Weight != null ? `, die zehn größten machen ${pct(fund.top10Weight, 1)} aus` : ''}`
    : null

  // ── Fondsdaten ─────────────────────────────────────────────────────────────
  const description = fund?.description ?? ''
  const cut = description.length > 330 ? description.lastIndexOf('. ', 330) : -1
  const shortDescription = cut > 80 ? description.slice(0, cut + 1) : description
  const facts: Array<[string, React.ReactNode]> = []
  if (fund?.issuer) facts.push(['Anbieter', fund.issuer])
  if (fund?.isin) facts.push(['ISIN', <span key="isin" className="st-num">{fund.isin}</span>])
  if (assetClassDE(fund?.assetClass ?? null)) facts.push(['Anlageklasse', assetClassDE(fund?.assetClass ?? null)])
  if (fund?.domicile) facts.push(['Fondsdomizil', fund.domicile])
  if (fund?.inceptionDate) facts.push(['Auflage', <span key="since" className="st-num">{dateDE(fund.inceptionDate)}</span>])
  if (fund?.ter != null) facts.push(['Laufende Kosten', <span key="ter" className="st-num">{pct(fund.ter, 2)} pro Jahr</span>])
  if (fund?.website) {
    facts.push(['Website', (
      <a key="web" href={fund.website} target="_blank" rel="noopener noreferrer" className="underline decoration-[var(--color-border)] underline-offset-[3px] hover:text-theme-primary">
        {fund.website.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}
      </a>
    )])
  }

  const payoutSymbol = currencySymbol(paid?.currency ?? detectTickerCurrency(ticker))
  const yearRows: WeightRow[] = (paid?.years ?? []).slice(-8).reverse().map(row => ({ key: String(row.year), name: String(row.year), weight: row.value }))
  const yearMax = Math.max(...yearRows.map(row => row.weight), 0.0001)

  return (
    <div className="stock-ui st-etf flex flex-col gap-3">
      <StockKpiStrip cells={kpiCells} />

      {history && history.length > 0 ? (
        <div className="st-cq">
          <section className="st-card" aria-label="Kursverlauf">
            <StockPriceChart
              ticker={ticker}
              companyName={name}
              data={history}
              livePrice={live?.price ?? null}
              previousClose={live?.previousClose ?? null}
              week52High={live?.yearHigh ?? null}
              week52Low={live?.yearLow ?? null}
              ipoYear={null}
              model={emptyModel}
              selection={EMPTY_SELECTION}
              onSelect={ignoreSelection}
              plain
            />
          </section>
        </div>
      ) : (
        <div className="st-card flex min-h-[420px] items-center justify-center">
          {history === null
            ? <LoadingSpinner />
            : <p className="text-sm text-theme-muted">Für diesen ETF liegt kein Kursverlauf vor.</p>}
        </div>
      )}

      {/* ── Zusammensetzung ── */}
      <div className="st-cq flex flex-col gap-3">
        <div className="st-sechead mt-3">
          <h2>Zusammensetzung</h2>
          {mixNote ? <span className="text-xs text-theme-muted">{mixNote}</span> : null}
        </div>
        {overview.state === 'loading' ? (
          <section className="st-card flex h-48 items-center justify-center text-[13px] text-theme-muted">Zusammensetzung lädt</section>
        ) : overview.state === 'failed' || (fund?.outage && !hasMix) ? (
          <Notice title="Fondsdaten gerade nicht abrufbar" lines={[`Die Zusammensetzung von ${name} konnte nicht geladen werden.`]} onRetry={retry} />
        ) : !hasMix ? (
          <Notice title="Keine Angaben zur Zusammensetzung" lines={['Für diesen Fonds liegen weder Positionen noch Länder oder Sektoren vor.']} />
        ) : (
          <div className="st-etf3">
            {holdingRows.length > 0 && (
              <Card title="Größte Positionen" note="Anteil am Fonds">
                <WeightList rows={holdingRows} />
                {holdings.length > HOLDINGS_SHORT && (
                  <button
                    type="button"
                    aria-expanded={allHoldings}
                    onClick={() => setAllHoldings(value => !value)}
                    className="mt-3 text-xs font-medium text-theme-secondary underline decoration-[var(--color-border)] underline-offset-[3px] transition-colors hover:text-theme-primary"
                  >
                    {allHoldings ? `Nur die ${HOLDINGS_SHORT} größten` : `Die ${holdings.length} größten zeigen`}
                  </button>
                )}
              </Card>
            )}
            {countryRows.length > 0 && (
              <Card title="Länder" note="nach Sitz der Unternehmen">
                <WeightList rows={countryRows} />
              </Card>
            )}
            {sectorRows.length > 0 && (
              <Card title="Sektoren">
                <WeightList rows={sectorRows} />
              </Card>
            )}
          </div>
        )}
      </div>

      {/* ── Ausschüttungen ── */}
      <div className="st-cq flex flex-col gap-3">
        <div className="st-sechead mt-3">
          <h2>Ausschüttungen</h2>
          {paysNow && paid ? <span className="text-xs text-theme-muted">Je Anteil in {paid.currency}, Jahre sind Kalenderjahre</span> : null}
        </div>
        {distributions.state === 'loading' ? (
          <section className="st-card flex h-24 items-center justify-center text-[13px] text-theme-muted">Ausschüttungen laden</section>
        ) : distributions.state !== 'ready' || !paid ? (
          <Notice title="Ausschüttungen gerade nicht abrufbar" lines={[`Die Zahlungen von ${name} konnten nicht geladen werden.`]} onRetry={retry} />
        ) : paysNow ? (
          <div className="st-pair">
            <Card title="Je Jahr" note={`Summe je Anteil in ${paid.currency}`}>
              <div className="st-wlist">
                {yearRows.map((row, index) => (
                  <div key={row.key} className="st-wrow">
                    <span className="st-wn st-num">
                      {row.name}
                      {index === 0 && Number(row.name) === new Date().getFullYear() ? <small style={{ fontFamily: 'inherit', wordSpacing: 'normal' }}>bisher</small> : null}
                    </span>
                    <span className="st-wv st-num">{money(row.weight, payoutSymbol, row.weight < 1 ? 4 : 2)}</span>
                    <i style={{ width: `${((row.weight / yearMax) * 100).toFixed(1)}%` }} />
                  </div>
                ))}
              </div>
            </Card>
            <Card title="Letzte Zahlungen">
              <div className="st-tablewrap -mx-4 -mb-2">
                <table className="st-nums st-num">
                  <thead>
                    <tr><th>Ex-Tag</th><th>Zahltag</th><th>Je Anteil</th></tr>
                  </thead>
                  <tbody>
                    {paid.payments.slice(0, 8).map(payment => (
                      <tr key={payment.date}>
                        <td>{dateDE(payment.date)}</td>
                        <td>{payment.payDate ? dateDE(payment.payDate) : '–'}</td>
                        <td>{money(payment.amount, payoutSymbol, payment.amount < 1 ? 4 : 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        ) : accumulating ? (
          <Notice title="Dieser Fonds schüttet nicht aus" lines={['Er legt seine Erträge wieder an (thesaurierend). Sie stecken im Kurs.']} />
        ) : lastPayment ? (
          <Notice title="Derzeit keine Ausschüttung" lines={[`Die letzte verzeichnete Zahlung war am ${dateDE(lastPayment.date)}.`]} />
        ) : (
          <Notice title="Keine Ausschüttungen verzeichnet" lines={['Für diesen Fonds liegen keine Zahlungen vor.']} />
        )}
      </div>

      {/* ── Fondsdaten ── */}
      {fund && (description || facts.length > 0) && (
        <section className="st-card mt-3 p-4">
          <h3 className="mb-2 text-[13px] font-semibold text-theme-primary">Über diesen Fonds</h3>
          <div className="grid grid-cols-1 gap-x-8 gap-y-3.5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            {description && (
              <div>
                <p className="max-w-[68ch] text-[13px] leading-relaxed text-theme-secondary">{describeOpen ? description : shortDescription}</p>
                {shortDescription.length < description.length && (
                  <button type="button" aria-expanded={describeOpen} onClick={() => setDescribeOpen(value => !value)} className="mt-2 text-xs font-medium text-theme-secondary underline decoration-[var(--color-border)] underline-offset-[3px] transition-colors hover:text-theme-primary">
                    {describeOpen ? 'Kürzen' : 'Ganze Beschreibung'}
                  </button>
                )}
              </div>
            )}
            <dl className="grid grid-cols-2 gap-x-5 gap-y-2.5 sm:grid-cols-4">
              {facts.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-[11px] text-theme-muted">{label}</dt>
                  <dd className="break-words text-[13px] font-medium text-theme-primary">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}
    </div>
  )
}
