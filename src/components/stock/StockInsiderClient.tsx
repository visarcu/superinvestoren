// src/components/stock/StockInsiderClient.tsx
// Ansicht "Insider" im Tab Investoren: was Vorstände, Aufsichtsräte und
// Großaktionäre mit eigenen Aktien machen (Form 4 bei der SEC).
//
// Oben vier Werte für zwölf Monate, darunter der Kurs der letzten zwei Jahre
// mit jedem Kauf und Verkauf als Marke und rechts die neuesten Geschäfte und
// die Insider mit dem größten Umsatz. Dann Käufe und Verkäufe je Monat, die
// Meldungen nach Art und alle Meldungen als Tabelle.
//
// Als Signal zählen nur Käufe und Verkäufe am Markt (P und S) ab 10.000 $,
// wie im Kurschart des Überblicks (lib/smartMoney). Zuteilungen,
// Optionsausübungen und Steuereinbehalte gehören zur Vergütung und stehen nur
// in der Tabelle unter "Alle Meldungen". Daten: /api/insider-trading (FMP,
// fünf Seiten zu je 100 Meldungen). Wie bisher ohne Premium-Sperre.
'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { currencySymbol } from '@/lib/displayFormat'
import { detectTickerCurrency } from '@/lib/fmp'
import SeriesChart, { type ChartConfig } from './SeriesChart'
import EventPriceChart, { type PriceEvent } from './EventPriceChart'
import { Key } from './Legend'
import { Tri } from './Marks'
import { big, dateDE, insiderDisplayName, integer, isoToDay, money, MONTHS_LONG, MONTHS_SHORT, pct } from './format'
import { fetchJson, KpiStrip, loadHistory, NoticeCard, RailHead, RailRow, SectionHead, todayNumber, type Tile } from './InvestorParts'
import type { PricePoint } from './StockTargetChart'
import './stock.css'

/** Kleinere Geschäfte zählen nicht als Signal, wie im Überblick */
const MIN_SIGNAL_USD = 10_000
const CHART_DAYS = 730
const MONTHS = 24
const PAGE = 30

type Kind = 'buy' | 'sell' | 'award' | 'option' | 'tax' | 'gift' | 'initial' | 'other'

const KIND_LABEL: Record<Kind, string> = {
  buy: 'Kauf',
  sell: 'Verkauf',
  award: 'Zuteilung',
  option: 'Optionsausübung',
  tax: 'Steuereinbehalt',
  gift: 'Schenkung',
  initial: 'Erstmeldung',
  other: 'Sonstige',
}

interface Row {
  id: string
  date: string
  name: string
  role: string | null
  kind: Kind
  /** Ausführliche Art laut Meldung, falls sie vom Oberbegriff abweicht */
  detail: string | null
  shares: number
  price: number | null
  value: number
  owned: number | null
  link: string | null
  form: string
  security: string
}

function kindOf(type: string): { kind: Kind; detail: string | null } {
  const code = (type || '').toUpperCase().split('-')[0]
  switch (code) {
    case 'P': return { kind: 'buy', detail: null }
    case 'S': return { kind: 'sell', detail: null }
    case 'A': return { kind: 'award', detail: null }
    case 'M': return { kind: 'option', detail: null }
    case 'X': return { kind: 'option', detail: null }
    case 'C': return { kind: 'option', detail: 'Umwandlung' }
    case 'F': return { kind: 'tax', detail: null }
    case 'G': return { kind: 'gift', detail: null }
    case 'D': return { kind: 'other', detail: 'Rückgabe an das Unternehmen' }
    case 'E': return { kind: 'other', detail: 'Verfall' }
    case 'J': return { kind: 'other', detail: null }
    case '': return { kind: 'initial', detail: null }
    default: return { kind: 'other', detail: type || null }
  }
}

/** "director, officer: CEO" wird "CEO", "officer: SVP, GC" bleibt "SVP, GC" */
function roleOf(typeOfOwner: string | null | undefined): string | null {
  if (!typeOfOwner) return null
  const t = typeOfOwner.toLowerCase()
  if (t.includes('chief executive') || /\bceo\b/.test(t)) return 'CEO'
  if (t.includes('chief financial') || /\bcfo\b/.test(t)) return 'CFO'
  if (t.includes('chief operating') || /\bcoo\b/.test(t)) return 'COO'
  if (t.includes('10 percent')) return '10%-Eigner'
  const officer = /officer:\s*([^]+)$/i.exec(typeOfOwner)
  if (officer) return officer[1].trim().slice(0, 40)
  if (t.includes('director')) return 'Director'
  if (t.startsWith('officer')) return 'Officer'
  return typeOfOwner.slice(0, 40)
}

const isSignal = (row: Row) => (row.kind === 'buy' || row.kind === 'sell') && row.value >= MIN_SIGNAL_USD
const monthKey = (iso: string) => iso.slice(0, 7)

interface Loaded { rows: Row[]; history: PricePoint[] }

async function load(ticker: string): Promise<Loaded> {
  const [json, history] = await Promise.all([
    fetchJson(`/api/insider-trading?symbol=${encodeURIComponent(ticker)}&limit=500&pages=5`),
    loadHistory(ticker, todayNumber() - CHART_DAYS - 10),
  ])
  const raw: any[] = Array.isArray(json?.data) ? json.data : []
  const rows: Row[] = raw
    .filter(t => t?.reportingName && /^\d{4}-\d{2}-\d{2}/.test(String(t?.transactionDate ?? '')))
    .map((t, index) => {
      const { kind, detail } = kindOf(String(t.transactionType ?? ''))
      const shares = Number(t.securitiesTransacted) || 0
      const price = Number(t.price) > 0 ? Number(t.price) : null
      const owned = Number(t.securitiesOwned)
      return {
        id: `${t.link ?? ''}-${index}`,
        date: String(t.transactionDate).slice(0, 10),
        name: insiderDisplayName(String(t.reportingName)),
        role: roleOf(t.typeOfOwner),
        kind,
        detail,
        shares,
        price,
        value: price ? shares * price : 0,
        owned: Number.isFinite(owned) && owned > 0 ? owned : null,
        link: typeof t.link === 'string' && t.link.startsWith('https://') ? t.link : null,
        form: String(t.formType || '4'),
        security: String(t.securityName || ''),
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date))
  return { rows, history }
}

/** Käufe nach oben, Verkäufe nach unten, je Monat in US-Dollar */
function MonthlyCard({ signal, symbol }: { signal: Row[]; symbol: string }) {
  const now = new Date()
  const months: string[] = []
  for (let i = MONTHS - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    months.push(d.toISOString().slice(0, 7))
  }
  const sum = (key: string, kind: Kind) => signal.filter(r => r.kind === kind && monthKey(r.date) === key).reduce((s, r) => s + r.value, 0)
  const count = (key: string, kind: Kind) => signal.filter(r => r.kind === kind && monthKey(r.date) === key).length
  const buys = months.map(m => sum(m, 'buy'))
  const sells = months.map(m => sum(m, 'sell'))
  const label = (key: string) => `${MONTHS_SHORT[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`
  const last12 = months.slice(-12)
  const buy12 = last12.reduce((s, m) => s + sum(m, 'buy'), 0)
  const sell12 = last12.reduce((s, m) => s + sum(m, 'sell'), 0)
  const config: ChartConfig = {
    labels: months.map(label),
    series: [
      { name: 'Käufe', tone: 'up', values: buys },
      { name: 'Verkäufe', tone: 'down', values: sells },
    ],
    kind: 'diverging',
    unit: 'money',
    symbol,
    estimates: [],
    minEvery: 3,
    steps: 4,
    aria: `Käufe und Verkäufe von Insidern je Monat, ${label(months[0])} bis ${label(months[months.length - 1])}`,
    ariaFor: index => `${label(months[index])}: Käufe ${big(buys[index], symbol)}, Verkäufe ${big(sells[index], symbol)}`,
    tipFor: index => {
      const key = months[index]
      return {
        title: `${MONTHS_LONG[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`,
        rows: [
          { name: `Käufe (${count(key, 'buy')})`, tone: 'up', value: big(buys[index], symbol) },
          { name: `Verkäufe (${count(key, 'sell')})`, tone: 'down', value: big(sells[index], symbol) },
        ],
      }
    },
    emptyText: 'Keine Käufe oder Verkäufe in den letzten zwei Jahren.',
  }
  return (
    <section className="st-card st-mcard">
      <h3 className="st-mtitle">Käufe und Verkäufe je Monat</h3>
      <div className="st-mval">
        <b className="st-num"><span className="st-pre">12 Monate verkauft</span>{big(sell12, symbol)}</b>
        <span className="st-delta st-num">gekauft {big(buy12, symbol)}</span>
      </div>
      <div className="st-mcap">
        <Key mark="barUp">Käufe</Key>
        <Key mark="barDown">Verkäufe</Key>
        <span>Wert in {symbol === '$' ? 'US-Dollar' : symbol}</span>
      </div>
      <SeriesChart config={config} />
    </section>
  )
}

/** Meldungen der letzten zwölf Monate nach Art, als Liste mit Balken */
function KindsCard({ rows }: { rows: Row[] }) {
  const cutoff = todayNumber() - 365
  const recent = rows.filter(r => isoToDay(r.date) >= cutoff)
  const counts = new Map<Kind, number>()
  for (const row of recent) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1)
  const list = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...list.map(([, n]) => n))
  return (
    <section className="st-card st-mcard">
      <h3 className="st-mtitle">Meldungen nach Art, 12 Monate</h3>
      <div className="st-mval">
        <b className="st-num"><span className="st-pre">Meldungen</span>{integer(recent.length)}</b>
        <span className="st-delta">davon {recent.filter(r => r.kind === 'buy' || r.kind === 'sell').length} am Markt</span>
      </div>
      <div className="st-mcap"><span>Nur Käufe und Verkäufe am Markt sagen etwas über die Einschätzung der Insider.</span></div>
      {list.length ? (
        <div className="st-wlist mt-1.5">
          {list.map(([kind, n]) => (
            <div key={kind} className="st-wrow">
              <span className="st-wn">
                {KIND_LABEL[kind]}
                <small>{kind === 'award' ? 'Vergütung in Aktien' : kind === 'option' ? 'Teil der Vergütung' : kind === 'tax' ? 'Aktien für die Steuer abgegeben' : kind === 'gift' ? 'ohne Gegenwert' : ''}</small>
              </span>
              <span className="st-wv st-num">{integer(n)}</span>
              <i style={{ width: `${(n / max) * 100}%`, background: kind === 'buy' ? 'var(--st-up)' : kind === 'sell' ? 'var(--st-down)' : 'var(--st-c)' }} />
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-theme-muted">Keine Meldungen in den letzten zwölf Monaten.</p>
      )}
    </section>
  )
}

export default function StockInsiderClient({ ticker }: { ticker: string }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(true)
  const [scope, setScope] = useState<'market' | 'all'>('market')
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

  const symbol = currencySymbol(detectTickerCurrency(ticker))
  const rows = data?.rows ?? []
  const signal = useMemo(() => rows.filter(isSignal), [rows])
  const byId = useMemo(() => new Map(rows.map(r => [r.id, r])), [rows])

  const head = <SectionHead title="Insider" caption="Käufe und Verkäufe von Vorstand, Aufsichtsrat und Großaktionären, gemeldet bei der SEC (Form 4)" />

  if (loading || !data) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>{loading ? 'Insider-Meldungen laden' : 'Die Insider-Meldungen konnten nicht geladen werden.'}</NoticeCard>
      </div>
    )
  }
  if (!rows.length) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard>
          Für {ticker} liegen keine Insider-Meldungen vor. Meldungen nach Form 4 gibt es nur für Unternehmen, die bei der US-Börsenaufsicht berichten.
        </NoticeCard>
      </div>
    )
  }

  const cutoff = todayNumber() - 365
  const year = signal.filter(r => isoToDay(r.date) >= cutoff)
  const buys = year.filter(r => r.kind === 'buy')
  const sells = year.filter(r => r.kind === 'sell')
  const buyValue = buys.reduce((s, r) => s + r.value, 0)
  const sellValue = sells.reduce((s, r) => s + r.value, 0)
  const net = buyValue - sellValue
  const people = new Set(year.map(r => r.name)).size
  const latest = signal[0] ?? null

  const tiles: Tile[] = [
    { label: 'Käufe, 12 Monate', value: integer(buys.length), tone: buys.length ? 'st-up' : '', sub: buys.length ? `zusammen ${big(buyValue, symbol)}` : 'keine Käufe am Markt' },
    { label: 'Verkäufe, 12 Monate', value: integer(sells.length), tone: sells.length ? 'st-down' : '', sub: sells.length ? `zusammen ${big(sellValue, symbol)}` : 'keine Verkäufe am Markt' },
    { label: 'Saldo', value: year.length ? big(net, symbol, true) : '–', tone: net > 0 ? 'st-up' : net < 0 ? 'st-down' : '', sub: year.length ? `${people} Insider beteiligt` : 'keine Geschäfte' },
    { label: 'Letztes Geschäft', value: latest ? dateDE(latest.date) : '–', sub: latest ? `${latest.name}, ${KIND_LABEL[latest.kind]}` : 'kein Kauf oder Verkauf gemeldet' },
  ]

  // Insider mit dem größten Umsatz in zwölf Monaten
  const byPerson = new Map<string, { name: string; role: string | null; buy: number; sell: number; nBuy: number; nSell: number; owned: number | null; last: string }>()
  for (const row of year) {
    const entry = byPerson.get(row.name) ?? { name: row.name, role: row.role, buy: 0, sell: 0, nBuy: 0, nSell: 0, owned: null, last: '' }
    if (row.kind === 'buy') { entry.buy += row.value; entry.nBuy++ } else { entry.sell += row.value; entry.nSell++ }
    if (row.date > entry.last) { entry.last = row.date; entry.owned = row.owned }
    byPerson.set(row.name, entry)
  }
  const topPeople = Array.from(byPerson.values()).sort((a, b) => (b.buy + b.sell) - (a.buy + a.sell)).slice(0, 4)

  const events: PriceEvent[] = signal.map(r => ({ id: r.id, date: r.date, price: r.price, dir: r.kind === 'buy' ? 'up' : 'down', weight: r.value }))
  const chartCount = signal.filter(r => isoToDay(r.date) >= todayNumber() - CHART_DAYS).length

  const tableRows = scope === 'market' ? rows.filter(r => r.kind === 'buy' || r.kind === 'sell') : rows
  const visible = tableRows.slice(0, shown)

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}
      <KpiStrip tiles={tiles} label="Insider in Kürze" />

      <section className="st-card st-sig" aria-label="Käufe und Verkäufe der Insider am Kursverlauf">
        <div className="st-tcol">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="st-rail-title">Am Kursverlauf</h2>
            <span className="text-[11.5px] text-theme-muted">
              {chartCount ? `${chartCount} ${chartCount === 1 ? 'Kauf oder Verkauf' : 'Käufe und Verkäufe'} in den letzten zwei Jahren` : 'keine Käufe oder Verkäufe in den letzten zwei Jahren'}
            </span>
          </div>
          <EventPriceChart
            history={data.history}
            events={events}
            symbol={symbol}
            days={CHART_DAYS}
            ariaLabel={`Kurs von ${ticker} der letzten zwei Jahre mit ${chartCount} Käufen und Verkäufen von Insidern`}
            renderTip={ids => {
              const list = ids.map(id => byId.get(id)).filter((r): r is Row => !!r)
              const head = list[0]
              return (
                <>
                  <div className="text-[11px] text-theme-muted">{dateDE(head.date)}{list.length > 1 ? ` · ${list.length} Geschäfte` : ''}</div>
                  {list.slice(0, 4).map(r => (
                    <div key={r.id} className="mt-0.5">
                      <div className="whitespace-nowrap text-[13px] font-semibold text-theme-primary">{r.name}</div>
                      <div className="flex justify-between gap-3.5 whitespace-nowrap">
                        <span>{KIND_LABEL[r.kind]}{r.role ? ` · ${r.role}` : ''}</span>
                        <span className={`st-num ${r.kind === 'buy' ? 'st-up' : 'st-down'}`}>{big(r.value, symbol)}</span>
                      </div>
                      <div className="st-num text-[11px] text-theme-muted">{integer(r.shares)} Stück zu {money(r.price, symbol)}</div>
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
            <span>Größe nach Betrag, ab 10 Tsd. $</span>
          </div>
        </div>

        <aside className="st-rail" aria-label="Neueste Geschäfte und größte Umsätze">
          <div className="st-rail-in">
            <section className="st-rail-sec">
              <RailHead title="Neueste Geschäfte" />
              {signal.length ? (
                <ul className="mt-1">
                  {signal.slice(0, 4).map(r => (
                    <RailRow
                      key={r.id}
                      name={r.name}
                      action={big(r.value, symbol)}
                      tone={r.kind === 'buy' ? 'up' : 'down'}
                      sub={<>{dateDE(r.date)}{r.role ? ` · ${r.role}` : ''} · <span className="st-num">{integer(r.shares)}</span> Stück zu <span className="st-num">{money(r.price, symbol)}</span></>}
                    />
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[11.5px] text-theme-muted">Kein Kauf oder Verkauf am Markt gemeldet.</p>
              )}
              <div className="st-rail-foot"><span>Form 4, binnen zwei Werktagen gemeldet</span></div>
            </section>
            <section className="st-rail-sec">
              <RailHead title="Größte Umsätze, 12 Monate" />
              {topPeople.length ? (
                <ul className="mt-1">
                  {topPeople.map(p => {
                    const value = p.buy - p.sell
                    const deals = [p.nBuy ? `${p.nBuy} ${p.nBuy === 1 ? 'Kauf' : 'Käufe'}` : null, p.nSell ? `${p.nSell} ${p.nSell === 1 ? 'Verkauf' : 'Verkäufe'}` : null].filter(Boolean).join(', ')
                    return (
                      <RailRow
                        key={p.name}
                        name={p.name}
                        action={big(Math.abs(value), symbol)}
                        tone={value > 0 ? 'up' : value < 0 ? 'down' : null}
                        sub={<>{p.role ? `${p.role} · ` : ''}{deals}{p.owned != null ? <> · hält <span className="st-num">{integer(p.owned)}</span> Stück</> : null}</>}
                      />
                    )
                  })}
                </ul>
              ) : (
                <p className="mt-2 text-[11.5px] text-theme-muted">Keine Käufe oder Verkäufe in den letzten zwölf Monaten.</p>
              )}
              <div className="st-rail-foot"><span>Saldo aus Käufen und Verkäufen je Person</span></div>
            </section>
          </div>
        </aside>
      </section>

      <div className="st-pair">
        <MonthlyCard signal={signal} symbol={symbol} />
        <KindsCard rows={rows} />
      </div>

      <section className="st-card">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 pb-1 pt-3">
          <h3 className="text-[13px] font-semibold text-theme-primary">Alle Meldungen</h3>
          <span className="text-[11.5px] text-theme-muted">{integer(tableRows.length)} {scope === 'market' ? 'Käufe und Verkäufe' : 'Meldungen'} seit {dateDE(rows[rows.length - 1].date)}</span>
          <div className="st-seg ml-auto" role="group" aria-label="Welche Meldungen">
            <button type="button" aria-pressed={scope === 'market'} onClick={() => { setScope('market'); setShown(PAGE) }}>Käufe und Verkäufe</button>
            <button type="button" aria-pressed={scope === 'all'} onClick={() => { setScope('all'); setShown(PAGE) }}>Alle</button>
          </div>
        </div>
        {visible.length ? (
          <div className="st-tablewrap">
            <table className="st-nums st-num text-theme-primary">
              <caption className="sr-only">Insider-Meldungen zu {ticker}, neueste zuerst</caption>
              <thead>
                <tr>
                  <th>Insider</th>
                  <th>Datum</th>
                  <th className="!text-left">Art</th>
                  <th>Stück</th>
                  <th>Kurs</th>
                  <th>Wert</th>
                  <th>Bestand danach</th>
                  <th>Beleg</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(r => {
                  const tone = r.kind === 'buy' ? 'up' : r.kind === 'sell' ? 'down' : null
                  return (
                    <tr key={r.id}>
                      <td>
                        <span className="block font-medium text-theme-primary">{r.name}</span>
                        {r.role && <span className="block text-[11px] text-theme-muted">{r.role}</span>}
                      </td>
                      <td>{dateDE(r.date)}</td>
                      <td className="!text-left" style={{ fontFamily: 'var(--font-sans, inherit)', wordSpacing: 'normal' }}>
                        <span className={`inline-flex items-center gap-1.5 ${tone === 'up' ? 'st-up' : tone === 'down' ? 'st-down' : 'text-theme-secondary'}`}>
                          {tone && <Tri dir={tone} />}{r.detail ?? KIND_LABEL[r.kind]}
                        </span>
                        {r.security && !/^common/i.test(r.security) && <span className="block text-[11px] text-theme-muted">{r.security}</span>}
                      </td>
                      <td>{r.shares ? integer(r.shares) : '–'}</td>
                      <td>{r.price ? money(r.price, symbol) : '–'}</td>
                      <td>{r.value ? big(r.value, symbol) : '–'}</td>
                      <td>{r.owned != null ? integer(r.owned) : '–'}</td>
                      <td>
                        {r.link
                          ? <a href={r.link} target="_blank" rel="noopener noreferrer" className="text-theme-secondary underline decoration-[var(--color-border)] underline-offset-[3px] transition-colors hover:text-theme-primary">Form {r.form}</a>
                          : <span className="text-theme-muted">Form {r.form}</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-3.5 pb-4 pt-2 text-[13px] text-theme-muted">Keine Käufe oder Verkäufe am Markt gemeldet. Unter „Alle“ stehen Zuteilungen und Optionsausübungen.</p>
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
        Insider müssen Geschäfte mit Aktien des eigenen Unternehmens binnen zwei Werktagen bei der US-Börsenaufsicht melden (Form 4). Als Kauf und Verkauf zählen nur Geschäfte am Markt ab 10.000 $; viele Verkäufe sind lange vorher geplant (Handelspläne nach Regel 10b5-1) oder dienen der Steuer auf zugeteilte Aktien.
        {' '}Bestand danach nennt die Aktien, die der Insider nach dem Geschäft direkt hält. Quelle: SEC über Financial Modeling Prep.
        {' '}<Link href="/analyse/insider" className="text-theme-secondary transition-colors hover:text-theme-primary">Insider-Käufe aller Aktien →</Link>
      </p>
    </div>
  )
}
