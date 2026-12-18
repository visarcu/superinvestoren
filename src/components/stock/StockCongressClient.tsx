// src/components/stock/StockCongressClient.tsx
// Ansicht "Kongress" im Tab Investoren: Aktiengeschäfte von Mitgliedern des
// US-Kongresses (Meldungen nach dem STOCK Act).
//
// Oben vier Werte für zwölf Monate (wie die Spalte im Überblick), darunter der
// Kurs der letzten zwei Jahre mit jedem Kauf und Verkauf als Marke am
// Schlusskurs des Tages, rechts die neuesten Meldungen und die aktivsten
// Abgeordneten. Dann Käufe und Verkäufe je Quartal, die Beträge nach Stufe und
// alle Meldungen als Tabelle.
//
// Beträge gibt es nur als Spanne ("15.001 bis 50.000 $"); die Größe der Marken
// richtet sich nach der Mitte der Spanne. Tausch und Erhalt zählen nicht als
// Kauf oder Verkauf. Daten: /api/politicians (eigene Dateien bis März 2026
// plus laufende Ergänzung aus FMP). Wie bisher ohne Premium-Sperre.
'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import SeriesChart, { type ChartConfig } from './SeriesChart'
import EventPriceChart, { type PriceEvent } from './EventPriceChart'
import { Key } from './Legend'
import { Tri } from './Marks'
import { dateDE, integer, isoToDay, num } from './format'
import { Avatar, fetchJson, KpiStrip, loadHistory, NoticeCard, RailHead, RailRow, SectionHead, todayNumber, type Tile } from './InvestorParts'
import type { PricePoint } from './StockTargetChart'
import './stock.css'

const CHART_DAYS = 730
const QUARTERS = 8
const PAGE = 30

type Kind = 'buy' | 'sell' | 'exchange' | 'receive' | 'other'
const KIND_LABEL: Record<Kind, string> = { buy: 'Kauf', sell: 'Verkauf', exchange: 'Tausch', receive: 'Erhalten', other: 'Sonstige' }

interface Trade {
  id: string
  date: string
  disclosed: string | null
  name: string
  slug: string
  party: 'D' | 'R' | 'I' | null
  state: string | null
  chamber: 'house' | 'senate' | null
  kind: Kind
  min: number
  max: number
  owner: string | null
  link: string | null
  photo: string | null
}

const BRACKETS: Array<{ max: number; label: string }> = [
  { max: 15_000, label: 'bis 15 Tsd. $' },
  { max: 50_000, label: '15 bis 50 Tsd. $' },
  { max: 100_000, label: '50 bis 100 Tsd. $' },
  { max: 250_000, label: '100 bis 250 Tsd. $' },
  { max: 1_000_000, label: '250 Tsd. bis 1 Mio. $' },
  { max: Infinity, label: 'über 1 Mio. $' },
]

/** "$1,001 - $15,000" wird { min: 1001, max: 15000 }, "Over $50,000,000" { min: 50 Mio., max: 50 Mio. } */
function parseRange(amount: string | null | undefined): { min: number; max: number } {
  const clean = String(amount ?? '').replace(/[$,\s]/g, '')
  const pair = /(\d+)-(\d+)/.exec(clean)
  if (pair) return { min: Number(pair[1]), max: Number(pair[2]) }
  const over = /over(\d+)/i.exec(clean)
  if (over) return { min: Number(over[1]), max: Number(over[1]) }
  const single = Number(clean.replace(/\D/g, ''))
  return { min: single || 0, max: single || 0 }
}

/** Betrag gerundet wie die Meldestufen: 1.001 $ wird "1 Tsd.", 1.000.000 $ "1 Mio." */
function amountParts(value: number): { text: string; unit: string } {
  if (value >= 1_000_000) return { text: num(value / 1_000_000, value % 1_000_000 ? 1 : 0), unit: 'Mio.' }
  return { text: num(Math.round(value / 1000), 0), unit: 'Tsd.' }
}
function rangeLabel(min: number, max: number): string {
  if (max <= 0) return 'Betrag unbekannt'
  const a = amountParts(min)
  const b = amountParts(max)
  if (min === max) return `über ${b.text} ${b.unit} $`
  return a.unit === b.unit ? `${a.text}–${b.text} ${b.unit} $` : `${a.text} ${a.unit} bis ${b.text} ${b.unit} $`
}
function sumLabel(trades: Trade[]): string {
  const min = trades.reduce((s, t) => s + t.min, 0)
  const max = trades.reduce((s, t) => s + t.max, 0)
  const fmt = (v: number) => (v >= 1_000_000 ? `${num(v / 1_000_000, 1)} Mio.` : `${num(Math.round(v / 1000), 0)} Tsd.`)
  return max > 0 ? `zusammen ${fmt(min)} bis ${fmt(max)} $` : 'Beträge unbekannt'
}

const partyOf = (party: string | undefined | null): Trade['party'] => {
  const p = String(party ?? '').toLowerCase()
  return p.startsWith('dem') ? 'D' : p.startsWith('rep') ? 'R' : p.startsWith('ind') ? 'I' : null
}
const PARTY_LONG = { D: 'Demokrat', R: 'Republikaner', I: 'Unabhängig' } as const
const ownerLabel = (owner: string | null) =>
  !owner || owner === 'Self' ? 'Eigenes Depot' : owner === 'Spouse' ? 'Ehepartner' : owner === 'Joint' ? 'Gemeinsames Depot' : owner === 'Dependent Child' || owner === 'Dependent' || owner === 'Child' ? 'Kind' : owner
const chamberLabel = (c: Trade['chamber']) => (c === 'senate' ? 'Senat' : c === 'house' ? 'Repräsentantenhaus' : null)
const who = (t: Trade) => [t.party, t.state].filter(Boolean).join('-')
const delay = (t: Trade) => (t.disclosed ? isoToDay(t.disclosed) - isoToDay(t.date) : null)
const quarterOf = (iso: string) => `${iso.slice(0, 4)}-Q${Math.ceil(Number(iso.slice(5, 7)) / 3)}`

interface Loaded { trades: Trade[]; complete: boolean; history: PricePoint[] }

async function load(ticker: string): Promise<Loaded> {
  const [json, history] = await Promise.all([
    fetchJson(`/api/politicians?ticker=${encodeURIComponent(ticker)}&limit=500`),
    loadHistory(ticker, todayNumber() - CHART_DAYS - 10),
  ])
  const raw: any[] = Array.isArray(json?.trades) ? json.trades : []
  const trades: Trade[] = raw
    .filter(t => /^\d{4}-\d{2}-\d{2}$/.test(String(t?.transactionDate ?? '')))
    .map((t, index) => {
      const type = String(t.type ?? '').toLowerCase()
      const kind: Kind = type === 'purchase' ? 'buy' : type === 'sale' ? 'sell' : type === 'exchange' ? 'exchange' : type === 'receive' ? 'receive' : 'other'
      const { min, max } = parseRange(t.amount)
      return {
        id: `${t.slug}-${t.transactionDate}-${index}`,
        date: t.transactionDate,
        disclosed: /^\d{4}-\d{2}-\d{2}$/.test(String(t.disclosureDate ?? '')) ? t.disclosureDate : null,
        name: String(t.politicianName || t.representative || 'Unbekannt'),
        slug: String(t.slug ?? ''),
        party: partyOf(t.party),
        state: t.state ? String(t.state) : null,
        chamber: t.chamber === 'senate' || t.chamber === 'house' ? t.chamber : null,
        kind,
        min,
        max,
        owner: t.owner ? String(t.owner) : null,
        link: typeof t.link === 'string' && t.link.startsWith('https://') ? t.link : null,
        photo: typeof t.photoUrl === 'string' ? t.photoUrl : null,
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date) || (b.disclosed ?? '').localeCompare(a.disclosed ?? ''))
  return { trades, complete: json?.complete !== false, history }
}

function NameLink({ trade }: { trade: Trade }) {
  return trade.slug
    ? <Link href={`/politiker/${trade.slug}`} className="transition-colors hover:text-theme-secondary">{trade.name}</Link>
    : <>{trade.name}</>
}

/** Anzahl Käufe nach oben, Verkäufe nach unten je Kalenderquartal */
function QuarterCard({ signal }: { signal: Trade[] }) {
  const now = new Date()
  let year = now.getUTCFullYear()
  let q = Math.ceil((now.getUTCMonth() + 1) / 3)
  const keys: string[] = []
  for (let i = 0; i < QUARTERS; i++) {
    keys.unshift(`${year}-Q${q}`)
    q -= 1
    if (q === 0) { q = 4; year -= 1 }
  }
  const count = (key: string, kind: Kind) => signal.filter(t => t.kind === kind && quarterOf(t.date) === key).length
  const buys = keys.map(k => count(k, 'buy'))
  const sells = keys.map(k => count(k, 'sell'))
  const label = (key: string) => `Q${key.slice(6)} ${key.slice(2, 4)}`
  const longLabel = (key: string) => `Q${key.slice(6)} ${key.slice(0, 4)}`
  const totalBuys = buys.reduce((s, n) => s + n, 0)
  const totalSells = sells.reduce((s, n) => s + n, 0)
  const config: ChartConfig = {
    labels: keys.map(label),
    series: [
      { name: 'Käufe', tone: 'up', values: buys },
      { name: 'Verkäufe', tone: 'down', values: sells },
    ],
    kind: 'diverging',
    unit: 'count',
    unitLabel: 'Meldungen',
    symbol: '',
    estimates: [],
    minEvery: 1,
    steps: 4,
    aria: `Käufe und Verkäufe von Abgeordneten je Quartal, ${longLabel(keys[0])} bis ${longLabel(keys[keys.length - 1])}`,
    ariaFor: index => `${longLabel(keys[index])}: ${buys[index]} Käufe, ${sells[index]} Verkäufe`,
    tipFor: index => ({
      title: `${longLabel(keys[index])}${index === keys.length - 1 ? ', laufend' : ''}`,
      rows: [
        { name: 'Käufe', tone: 'up', value: String(buys[index]) },
        { name: 'Verkäufe', tone: 'down', value: String(sells[index]) },
      ],
    }),
    emptyText: 'Keine Käufe oder Verkäufe in den letzten zwei Jahren.',
  }
  return (
    <section className="st-card st-mcard">
      <h3 className="st-mtitle">Käufe und Verkäufe je Quartal</h3>
      <div className="st-mval">
        <b className="st-num"><span className="st-pre">2 Jahre</span>{totalBuys} zu {totalSells}</b>
        <span className="st-delta">Käufe zu Verkäufen</span>
      </div>
      <div className="st-mcap">
        <Key mark="barUp">Käufe</Key>
        <Key mark="barDown">Verkäufe</Key>
        <span>nach Tag des Geschäfts</span>
      </div>
      <SeriesChart config={config} />
    </section>
  )
}

/** Meldungen nach Betragsstufe, Käufe und Verkäufe getrennt gezählt */
function BracketCard({ signal }: { signal: Trade[] }) {
  const rows = BRACKETS.map((bracket, index) => {
    const lower = index === 0 ? 0 : BRACKETS[index - 1].max
    const inside = signal.filter(t => t.max > lower && t.max <= bracket.max)
    return { label: bracket.label, buys: inside.filter(t => t.kind === 'buy').length, sells: inside.filter(t => t.kind === 'sell').length }
  }).filter(row => row.buys + row.sells > 0)
  const max = Math.max(1, ...rows.map(r => r.buys + r.sells))
  const small = signal.filter(t => t.max <= 15_000).length
  return (
    <section className="st-card st-mcard">
      <h3 className="st-mtitle">Beträge, 2 Jahre</h3>
      <div className="st-mval">
        <b className="st-num"><span className="st-pre">Bis 15 Tsd. $</span>{signal.length ? `${Math.round((small / signal.length) * 100)} %` : '–'}</b>
        <span className="st-delta">der Käufe und Verkäufe</span>
      </div>
      <div className="st-mcap"><span>Die Meldungen nennen nur eine Spanne, keinen genauen Betrag.</span></div>
      {rows.length ? (
        <div className="st-wlist mt-1.5">
          {rows.map(row => (
            <div key={row.label} className="st-wrow">
              <span className="st-wn">{row.label}</span>
              <span className="st-wv st-num inline-flex items-center gap-1">
                <Tri dir="up" />{row.buys}<span className="w-1.5" /><Tri dir="down" />{row.sells}
              </span>
              <i className="flex overflow-hidden !bg-transparent" style={{ width: `${((row.buys + row.sells) / max) * 100}%` }}>
                {row.buys > 0 && <span style={{ flex: `${row.buys} 1 0`, background: 'var(--st-up)' }} />}
                {row.sells > 0 && <span style={{ flex: `${row.sells} 1 0`, background: 'var(--st-down)', marginLeft: row.buys > 0 ? 2 : 0 }} />}
              </i>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-theme-muted">Keine Käufe oder Verkäufe in den letzten zwei Jahren.</p>
      )}
    </section>
  )
}

export default function StockCongressClient({ ticker }: { ticker: string }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(true)
  const [range, setRange] = useState<'1' | '2' | 'all'>('all')
  const [shown, setShown] = useState(PAGE)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setData(null)
    setShown(PAGE)
    load(ticker)
      .then(result => { if (!cancelled) setData(result) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [ticker])

  const trades = data?.trades ?? []
  const byId = useMemo(() => new Map(trades.map(t => [t.id, t])), [trades])

  const head = <SectionHead title="Kongress" caption="Aktiengeschäfte von Mitgliedern des US-Kongresses und ihren Familien, gemeldet nach dem STOCK Act" />

  if (loading || !data) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>{loading ? 'Kongress-Meldungen laden' : 'Die Kongress-Meldungen konnten nicht geladen werden.'}</NoticeCard>
      </div>
    )
  }
  if (!trades.length) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard>
          {data.complete
            ? `Kein Mitglied des US-Kongresses hat ein Geschäft mit ${ticker} gemeldet.`
            : 'Die Kongress-Meldungen konnten gerade nicht vollständig geladen werden. Bitte versuche es später noch einmal.'}
        </NoticeCard>
      </div>
    )
  }

  const today = todayNumber()
  const signal = trades.filter(t => t.kind === 'buy' || t.kind === 'sell')
  const year = signal.filter(t => isoToDay(t.date) >= today - 365)
  const twoYears = signal.filter(t => isoToDay(t.date) >= today - CHART_DAYS)
  const buys = year.filter(t => t.kind === 'buy')
  const sells = year.filter(t => t.kind === 'sell')
  const people = new Map<string, Trade>()
  for (const t of year) if (!people.has(t.slug || t.name)) people.set(t.slug || t.name, t)
  const dem = Array.from(people.values()).filter(t => t.party === 'D').length
  const rep = Array.from(people.values()).filter(t => t.party === 'R').length
  const delays = (year.length ? year : signal).map(delay).filter((d): d is number => d != null && d >= 0).sort((a, b) => a - b)
  const medianDelay = delays.length ? delays[Math.floor(delays.length / 2)] : null

  const tiles: Tile[] = [
    { label: 'Käufe, 12 Monate', value: integer(buys.length), tone: buys.length ? 'st-up' : '', sub: buys.length ? sumLabel(buys) : 'keine Käufe' },
    { label: 'Verkäufe, 12 Monate', value: integer(sells.length), tone: sells.length ? 'st-down' : '', sub: sells.length ? sumLabel(sells) : 'keine Verkäufe' },
    {
      label: 'Abgeordnete',
      value: integer(people.size),
      sub: people.size ? [dem ? `${dem} ${dem === 1 ? 'Demokrat' : 'Demokraten'}` : null, rep ? `${rep} Republikaner` : null].filter(Boolean).join(', ') || 'in zwölf Monaten' : 'keine in zwölf Monaten',
    },
    {
      label: 'Meldeverzug',
      value: medianDelay != null ? `${medianDelay} ${medianDelay === 1 ? 'Tag' : 'Tage'}` : '–',
      sub: medianDelay != null ? `im Median nach dem Geschäft${year.length ? '' : ', alle Jahre'}` : 'ohne Meldedatum',
    },
  ]

  // Aktivste Abgeordnete im Zeitraum des Charts
  const active = new Map<string, { trade: Trade; buys: number; sells: number }>()
  for (const t of twoYears) {
    const key = t.slug || t.name
    const entry = active.get(key) ?? { trade: t, buys: 0, sells: 0 }
    if (t.kind === 'buy') entry.buys++
    else entry.sells++
    active.set(key, entry)
  }
  const topPeople = Array.from(active.values()).sort((a, b) => (b.buys + b.sells) - (a.buys + a.sells) || b.trade.date.localeCompare(a.trade.date)).slice(0, 4)

  const events: PriceEvent[] = signal.map(t => ({ id: t.id, date: t.date, price: null, dir: t.kind === 'buy' ? 'up' : 'down', weight: Math.max(1, (t.min + t.max) / 2) }))

  const cutoff = range === 'all' ? -Infinity : today - (range === '1' ? 365 : CHART_DAYS)
  const tableRows = trades.filter(t => isoToDay(t.date) >= cutoff)
  const visible = tableRows.slice(0, shown)

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}
      {!data.complete && (
        <p className="rounded-lg border border-[var(--color-border)] px-3.5 py-2.5 text-xs text-theme-secondary">
          Die jüngsten Meldungen konnten gerade nicht geladen werden. Die Liste endet deshalb im März 2026.
        </p>
      )}
      <KpiStrip tiles={tiles} label="Kongress in Kürze" />

      <section className="st-card st-sig" aria-label="Käufe und Verkäufe von Abgeordneten am Kursverlauf">
        <div className="st-tcol">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="st-rail-title">Am Kursverlauf</h2>
            <span className="text-[11.5px] text-theme-muted">
              {twoYears.length ? `${twoYears.length} ${twoYears.length === 1 ? 'Kauf oder Verkauf' : 'Käufe und Verkäufe'} in den letzten zwei Jahren` : 'keine Käufe oder Verkäufe in den letzten zwei Jahren'}
            </span>
          </div>
          <EventPriceChart
            history={data.history}
            events={events}
            symbol="$"
            days={CHART_DAYS}
            ariaLabel={`Kurs von ${ticker} der letzten zwei Jahre mit ${twoYears.length} Käufen und Verkäufen von Abgeordneten`}
            renderTip={ids => {
              const list = ids.map(id => byId.get(id)).filter((t): t is Trade => !!t)
              const first = list[0]
              return (
                <>
                  <div className="text-[11px] text-theme-muted">{dateDE(first.date)}{list.length > 1 ? ` · ${list.length} Geschäfte` : ''}</div>
                  {list.slice(0, 4).map(t => (
                    <div key={t.id} className="mt-0.5">
                      <div className="whitespace-nowrap text-[13px] font-semibold text-theme-primary">{t.name} <span className="font-normal text-theme-muted">{who(t)}</span></div>
                      <div className="flex justify-between gap-3.5 whitespace-nowrap">
                        <span>{KIND_LABEL[t.kind]} · {ownerLabel(t.owner)}</span>
                        <span className={`st-num ${t.kind === 'buy' ? 'st-up' : 'st-down'}`}>{rangeLabel(t.min, t.max)}</span>
                      </div>
                      {t.disclosed && <div className="text-[11px] text-theme-muted">gemeldet am {dateDE(t.disclosed)}{delay(t) != null ? `, nach ${delay(t)} Tagen` : ''}</div>}
                    </div>
                  ))}
                  {list.length > 4 && <div className="text-[11px] text-theme-muted">und {list.length - 4} weitere</div>}
                </>
              )
            }}
          />
          <div className="st-mcap">
            <Key mark="line">Kurs</Key>
            <Key mark="up">Kauf</Key>
            <Key mark="down">Verkauf</Key>
            <span>am Schlusskurs des Tages, Größe nach Betrag</span>
          </div>
        </div>

        <aside className="st-rail" aria-label="Neueste Meldungen und aktivste Abgeordnete">
          <div className="st-rail-in">
            <section className="st-rail-sec">
              <RailHead title="Neueste Meldungen" />
              {signal.length ? (
                <ul className="mt-1">
                  {signal.slice(0, 4).map(t => (
                    <RailRow
                      key={t.id}
                      name={<><NameLink trade={t} /> <span className="font-normal text-theme-muted">{who(t)}</span></>}
                      action={rangeLabel(t.min, t.max)}
                      tone={t.kind === 'buy' ? 'up' : 'down'}
                      sub={`${dateDE(t.date)}${t.disclosed ? ` · gemeldet ${dateDE(t.disclosed)}` : ''}${t.owner && t.owner !== 'Self' ? ` · ${ownerLabel(t.owner)}` : ''}`}
                    />
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[11.5px] text-theme-muted">Kein Kauf oder Verkauf gemeldet.</p>
              )}
              <div className="st-rail-foot"><span>Beträge nur als Spanne</span></div>
            </section>
            <section className="st-rail-sec">
              <RailHead title="Aktivste Abgeordnete, 2 Jahre" />
              {topPeople.length ? (
                <ul className="mt-1">
                  {topPeople.map(({ trade, buys: b, sells: s }) => (
                    <li key={trade.slug || trade.name} className="st-rail-row">
                      <span className="flex min-w-0 items-center gap-2 font-medium text-theme-primary">
                        <Avatar src={trade.photo} name={trade.name} size={22} />
                        <span className="min-w-0 break-words"><NameLink trade={trade} /></span>
                      </span>
                      <span className="st-num inline-flex items-center justify-end gap-1 whitespace-nowrap text-xs font-medium text-theme-secondary">
                        <Tri dir="up" />{b}<span className="w-1" /><Tri dir="down" />{s}
                      </span>
                      <span className="col-span-2 pl-[30px] text-[11.5px] text-theme-muted">
                        {[trade.party ? PARTY_LONG[trade.party] : null, chamberLabel(trade.chamber), trade.state].filter(Boolean).join(' · ')}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[11.5px] text-theme-muted">Keine Käufe oder Verkäufe in den letzten zwei Jahren.</p>
              )}
              <div className="st-rail-foot">
                <Link href="/politiker" className="text-theme-secondary transition-colors hover:text-theme-primary">Alle Abgeordneten →</Link>
              </div>
            </section>
          </div>
        </aside>
      </section>

      <div className="st-pair">
        <QuarterCard signal={twoYears} />
        <BracketCard signal={twoYears} />
      </div>

      <section className="st-card">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 pb-1 pt-3">
          <h3 className="text-[13px] font-semibold text-theme-primary">Alle Meldungen</h3>
          <span className="text-[11.5px] text-theme-muted">{integer(tableRows.length)} {tableRows.length === 1 ? 'Meldung' : 'Meldungen'}{range === 'all' ? ` seit ${dateDE(trades[trades.length - 1].date)}` : ''}</span>
          <div className="st-seg ml-auto" role="group" aria-label="Zeitraum">
            {([['1', '1 Jahr'], ['2', '2 Jahre'], ['all', 'Alle']] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={range === key} onClick={() => { setRange(key); setShown(PAGE) }}>{label}</button>
            ))}
          </div>
        </div>
        {visible.length ? (
          <div className="st-tablewrap">
            <table className="st-nums st-num text-theme-primary">
              <caption className="sr-only">Kongress-Meldungen zu {ticker}, neueste zuerst</caption>
              <thead>
                <tr>
                  <th>Abgeordnete</th>
                  <th>Geschäft</th>
                  <th className="!text-left">Art</th>
                  <th>Betrag</th>
                  <th>Gemeldet</th>
                  <th className="!text-left">Depot</th>
                  <th>Beleg</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(t => {
                  const tone = t.kind === 'buy' ? 'up' : t.kind === 'sell' ? 'down' : null
                  const d = delay(t)
                  return (
                    <tr key={t.id}>
                      <td>
                        <span className="flex items-center gap-2.5">
                          <Avatar src={t.photo} name={t.name} size={26} />
                          <span className="min-w-0">
                            <span className="block font-medium text-theme-primary"><NameLink trade={t} /></span>
                            <span className="block text-[11px] text-theme-muted">{[who(t), chamberLabel(t.chamber)].filter(Boolean).join(' · ')}</span>
                          </span>
                        </span>
                      </td>
                      <td>{dateDE(t.date)}</td>
                      <td className="!text-left" style={{ fontFamily: 'var(--font-sans, inherit)', wordSpacing: 'normal' }}>
                        <span className={`inline-flex items-center gap-1.5 ${tone === 'up' ? 'st-up' : tone === 'down' ? 'st-down' : 'text-theme-secondary'}`}>
                          {tone && <Tri dir={tone} />}{KIND_LABEL[t.kind]}
                        </span>
                      </td>
                      <td>{rangeLabel(t.min, t.max)}</td>
                      <td>
                        <span className="block">{t.disclosed ? dateDE(t.disclosed) : '–'}</span>
                        {d != null && d >= 0 && <span className={`block text-[11px] ${d > 45 ? 'st-down' : 'text-theme-muted'}`}>nach {d} {d === 1 ? 'Tag' : 'Tagen'}</span>}
                      </td>
                      <td className="!text-left text-theme-secondary" style={{ fontFamily: 'var(--font-sans, inherit)', wordSpacing: 'normal' }}>{ownerLabel(t.owner)}</td>
                      <td>
                        {t.link
                          ? <a href={t.link} target="_blank" rel="noopener noreferrer" className="text-theme-secondary underline decoration-[var(--color-border)] underline-offset-[3px] transition-colors hover:text-theme-primary">Meldung</a>
                          : <span className="text-theme-muted">–</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-3.5 pb-4 pt-2 text-[13px] text-theme-muted">Keine Meldungen in diesem Zeitraum.</p>
        )}
        {tableRows.length > shown && (
          <div className="border-t border-[var(--color-border)] px-3.5 py-2.5 text-center">
            <button type="button" onClick={() => setShown(n => n + PAGE)} className="text-xs font-medium text-theme-secondary transition-colors hover:text-theme-primary">
              Weitere {Math.min(PAGE, tableRows.length - shown)} anzeigen
            </button>
          </div>
        )}
      </section>

      <p className="text-xs leading-relaxed text-theme-muted">
        Mitglieder des US-Kongresses müssen Aktiengeschäfte nach dem STOCK Act spätestens 45 Tage nach dem Geschäft offenlegen, auch die ihrer Ehepartner und Kinder; rot markiert sind spätere Meldungen.
        {' '}Die Meldungen nennen den Betrag nur als Spanne. Tausch und Erhalt zählen nicht als Kauf oder Verkauf. Quelle: Repräsentantenhaus und Senat, ergänzt über Financial Modeling Prep.
      </p>
    </div>
  )
}
