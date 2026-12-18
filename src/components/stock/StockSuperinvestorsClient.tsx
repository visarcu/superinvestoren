// src/components/stock/StockSuperinvestorsClient.tsx
// Ansicht "Superinvestoren" im Tab Investoren: welche der beobachteten
// Investoren die Aktie laut ihrer letzten 13F-Meldung halten.
//
// Oben vier Werte zum letzten Meldequartal. Darunter Käufe und Verkäufe je
// Quartal als Balken nach oben und unten; ein Klick wählt das Quartal, und
// rechts stehen die Investoren, die darin gekauft oder verkauft haben. Dann
// alle Halter als Tabelle: Wert, Gewicht im Depot, Platz im Depot, Veränderung,
// seit wann gehalten und wie sich der Kurs seitdem entwickelt hat.
//
// Als Kauf oder Verkauf zählt eine Änderung ab 1 % und 1.000 Stück, wie im
// Kurschart des Überblicks (lib/smartMoney). Daten: /api/stocks/[ticker]/super-investors.
// Ohne Premium: Halter-Zahl, Quartale und je drei Einträge, Wert und Kurs seitdem gesperrt.
'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import SeriesChart, { type ChartConfig } from './SeriesChart'
import { Key, LockedCell, PremiumLink } from './Legend'
import { Tri } from './Marks'
import { big, integer, investorPerson, isoToDay, pct } from './format'
import { Avatar, closeOn, fetchJson, KpiStrip, loadHistory, NoticeCard, RailHead, RailRow, SectionHead, type Tile } from './InvestorParts'
import type { PricePoint } from './StockTargetChart'
import { usePremium } from './usePremium'
import './stock.css'

/** So viele Einträge je Liste ohne Premium */
const FREE_ROWS = 3
/** So viele Einträge je Liste in der rechten Spalte, bevor sie aufgeklappt wird */
const RAIL_ROWS = 5

type Action = 'new' | 'add' | 'trim' | 'exit'
type Change = 'new' | 'increased' | 'reduced' | 'unchanged'

interface Holder {
  slug: string
  name: string
  firm: string | null
  imageUrl: string | null
  periodLabel: string
  filingDate: string
  shares: number
  value: number
  portfolioShare: number
  change: Change
  pctChange: number | null
  rank: number | null
  positions: number | null
  since: { label: string; end: string; fromStart: boolean } | null
}

interface SoldOut { slug: string; name: string; firm: string | null; imageUrl: string | null; periodLabel: string; filingDate: string; previousValue: number | null }

interface QuarterEvent {
  action: Action
  slug: string
  name: string
  imageUrl: string | null
  shares: number
  sharesChange: number
  changePct: number | null
  valueUsd: number
  pctOfPortfolio: number | null
  filedDate: string
  sourceUrl: string | null
}

interface Quarter { key: string; label: string; end: string; events: QuarterEvent[] }

interface Payload {
  ticker: string
  filingName: string | null
  trackedInvestors: number
  totalValue: number
  holders: Holder[]
  soldOut: SoldOut[]
  quarters: Quarter[]
}

interface Loaded { data: Payload | null; history: PricePoint[] }

/** Gewicht im Depot: "25 %", "5,6 %", "< 0,1 %" */
const weight = (share: number) => (share >= 0.1 ? pct(share * 100, 0) : share >= 0.001 ? pct(share * 100, 1) : '< 0,1 %')

const isBuy = (e: QuarterEvent) => e.action === 'new' || e.action === 'add'

function actionText(e: QuarterEvent): string {
  if (e.action === 'new') return 'neu'
  if (e.action === 'exit') return 'ausgestiegen'
  return e.changePct != null ? pct(e.changePct, 0, true) : e.action === 'add' ? 'aufgestockt' : 'reduziert'
}

function changeCell(h: Holder) {
  if (h.change === 'new') return <span className="st-up inline-flex items-center gap-1.5"><Tri dir="up" />neu</span>
  if (h.change === 'increased') return <span className="st-up inline-flex items-center gap-1.5"><Tri dir="up" />{pct(h.pctChange, 0, true)}</span>
  if (h.change === 'reduced') return <span className="st-down inline-flex items-center gap-1.5"><Tri dir="down" />{pct(h.pctChange, 0, true)}</span>
  return <span className="text-theme-muted">unverändert</span>
}

async function load(ticker: string): Promise<Loaded> {
  const json = await fetchJson(`/api/stocks/${encodeURIComponent(ticker)}/super-investors`)
  const data: Payload | null = json && Array.isArray(json.holders) ? json : null
  // Kurs seit dem frühesten "gehalten seit", für die Spalte Kurs seitdem
  const ends = (data?.holders ?? []).map(h => h.since?.end).filter((d): d is string => !!d).sort()
  const history = ends.length ? await loadHistory(ticker, isoToDay(ends[0]) - 12) : []
  return { data, history }
}

function InvestorName({ slug, children }: { slug: string; children: React.ReactNode }) {
  return <Link href={`/superinvestor/${slug}`} className="transition-colors hover:text-theme-secondary">{children}</Link>
}

export default function StockSuperinvestorsClient({ ticker }: { ticker: string }) {
  const { isPremium, loading: premiumLoading } = usePremium()
  const [state, setState] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(true)
  const [picked, setPicked] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setState(null)
    setPicked(null)
    setExpanded(false)
    load(ticker)
      .then(result => { if (!cancelled) setState(result) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [ticker])

  const data = state?.data ?? null
  const quarters = useMemo(() => data?.quarters ?? [], [data])
  const selected = picked ?? (quarters.length ? quarters.length - 1 : null)

  const head = (
    <SectionHead
      title="Superinvestoren"
      caption={data ? `Positionen aus den 13F-Meldungen von ${data.trackedInvestors} beobachteten Investoren` : 'Positionen aus den 13F-Meldungen der beobachteten Investoren'}
    />
  )

  if (loading || premiumLoading) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>Superinvestoren laden</NoticeCard>
      </div>
    )
  }
  if (!data) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard>Die Daten der Superinvestoren konnten nicht geladen werden. Bitte versuche es später noch einmal.</NoticeCard>
      </div>
    )
  }
  if (!data.holders.length && !quarters.some(q => q.events.length) && !data.soldOut.length) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard>
          Keiner der {data.trackedInvestors} beobachteten Superinvestoren hält {ticker} laut seiner letzten 13F-Meldung. Die Meldungen nennen nur Aktien, die an US-Börsen gehandelt werden.
        </NoticeCard>
      </div>
    )
  }

  const { holders, soldOut } = data
  const latest = quarters[quarters.length - 1] ?? null
  const latestBuys = latest ? latest.events.filter(isBuy) : []
  const latestSells = latest ? latest.events.filter(e => !isBuy(e)) : []
  const period = holders[0]?.periodLabel ?? latest?.label ?? ''
  const lastClose = state?.history.length ? state.history[state.history.length - 1].close : null

  const tiles: Tile[] = [
    { label: 'Superinvestoren', value: integer(holders.length), sub: `von ${data.trackedInvestors} beobachteten halten die Aktie` },
    {
      label: 'Gesamtwert',
      value: isPremium ? big(data.totalValue, '$') : <PremiumLink>Premium</PremiumLink>,
      sub: isPremium && holders.length ? `im Schnitt ${big(data.totalValue / holders.length, '$')} je Investor` : `Stand ${period}`,
    },
    {
      label: latest ? `Gekauft, ${latest.label}` : 'Gekauft',
      value: integer(latestBuys.length),
      tone: latestBuys.length ? 'st-up' : '',
      sub: !latestBuys.length ? 'kein Kauf ab 1 %' : latestBuys.some(e => e.action === 'new') ? `davon ${latestBuys.filter(e => e.action === 'new').length} neu eingestiegen` : 'nur aufgestockt, keiner neu',
    },
    {
      label: latest ? `Verkauft, ${latest.label}` : 'Verkauft',
      value: integer(latestSells.length),
      tone: latestSells.length ? 'st-down' : '',
      sub: !latestSells.length ? 'kein Verkauf ab 1 %' : latestSells.some(e => e.action === 'exit') ? `davon ${latestSells.filter(e => e.action === 'exit').length} ganz ausgestiegen` : 'nur reduziert, keiner ganz raus',
    },
  ]

  const buys = quarters.map(q => q.events.filter(isBuy).length)
  const sells = quarters.map(q => q.events.filter(e => !isBuy(e)).length)
  const config: ChartConfig = {
    labels: quarters.map(q => `${q.label.slice(0, 2)} ${q.label.slice(5)}`),
    series: [
      { name: 'Käufe', tone: 'up', values: buys },
      { name: 'Verkäufe', tone: 'down', values: sells },
    ],
    kind: 'diverging',
    unit: 'count',
    unitLabel: 'Investoren',
    symbol: '',
    estimates: [],
    minEvery: 1,
    steps: 5,
    height: 300,
    selected,
    onSelect: index => { setPicked(index); setExpanded(false) },
    aria: quarters.length ? `Superinvestoren, die ${ticker} gekauft oder verkauft haben, je Quartal von ${quarters[0].label} bis ${quarters[quarters.length - 1].label}` : 'Keine Quartale',
    ariaFor: index => `${quarters[index].label}: ${buys[index]} gekauft, ${sells[index]} verkauft`,
    tipFor: index => {
      const events = quarters[index].events
      return {
        title: quarters[index].label,
        rows: [
          { name: 'neu eingestiegen', tone: 'up', value: String(events.filter(e => e.action === 'new').length) },
          { name: 'aufgestockt', tone: 'up', value: String(events.filter(e => e.action === 'add').length) },
          { name: 'reduziert', tone: 'down', value: String(events.filter(e => e.action === 'trim').length) },
          { name: 'ausgestiegen', tone: 'down', value: String(events.filter(e => e.action === 'exit').length) },
        ],
        note: 'Klick zeigt die Investoren',
      }
    },
    emptyText: 'In den gemeldeten Quartalen hat kein Superinvestor gekauft oder verkauft.',
  }

  const quarter = selected != null ? quarters[selected] : null
  const railList = (events: QuarterEvent[], tone: 'up' | 'down') => {
    const visible = events.slice(0, isPremium ? (expanded ? events.length : RAIL_ROWS) : FREE_ROWS)
    const rest = events.length - visible.length
    return (
      <>
        <ul className="mt-1">
          {visible.map(e => (
            <RailRow
              key={`${e.slug}-${e.action}`}
              name={<InvestorName slug={e.slug}>{investorPerson(e.name)}</InvestorName>}
              action={actionText(e)}
              tone={tone}
              sub={<>{e.action === 'exit' ? 'alle Aktien verkauft' : <><span className="st-num">{big(e.valueUsd, '$')}</span>{e.pctOfPortfolio != null ? <>, <span className="st-num">{pct(e.pctOfPortfolio, 1)}</span> des Depots</> : null}</>}</>}
            />
          ))}
        </ul>
        {rest > 0 && (
          <p className="mt-1.5 text-[11.5px] text-theme-muted">
            {isPremium
              ? <button type="button" onClick={() => setExpanded(true)} className="transition-colors hover:text-theme-primary">und {rest} weitere anzeigen</button>
              : <PremiumLink>{rest} weitere mit Premium</PremiumLink>}
          </p>
        )}
      </>
    )
  }

  const tableRows = isPremium ? holders : holders.slice(0, FREE_ROWS)
  const maxShare = Math.max(0.0001, ...holders.map(h => h.portfolioShare))

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}
      <KpiStrip tiles={tiles} label="Superinvestoren in Kürze" />

      {quarters.length > 0 && (
        <section className="st-card st-sig" aria-label="Käufe und Verkäufe der Superinvestoren je Quartal">
          <div className="st-tcol">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="st-rail-title">Käufe und Verkäufe je Quartal</h2>
              <span className="text-[11.5px] text-theme-muted">Zahl der Investoren, nach Quartal der Meldung</span>
            </div>
            <SeriesChart config={config} />
            <div className="st-mcap">
              <Key mark="barUp">neu oder aufgestockt</Key>
              <Key mark="barDown">reduziert oder ausgestiegen</Key>
              <span>Klick auf ein Quartal zeigt die Investoren</span>
            </div>
          </div>

          <aside className="st-rail" aria-label={quarter ? `Käufe und Verkäufe im ${quarter.label}` : 'Käufe und Verkäufe'}>
            <div className="st-rail-in">
              {quarter && (
                <>
                  <section className="st-rail-sec">
                    <RailHead title={`Gekauft im ${quarter.label}`} />
                    {quarter.events.some(isBuy)
                      ? railList(quarter.events.filter(isBuy), 'up')
                      : <p className="mt-2 text-[11.5px] text-theme-muted">Kein Superinvestor hat gekauft.</p>}
                  </section>
                  <section className="st-rail-sec">
                    <RailHead title={`Verkauft im ${quarter.label}`} />
                    {quarter.events.some(e => !isBuy(e))
                      ? railList(quarter.events.filter(e => !isBuy(e)), 'down')
                      : <p className="mt-2 text-[11.5px] text-theme-muted">Kein Superinvestor hat verkauft.</p>}
                    <div className="st-rail-foot"><span>Änderungen ab 1 % der Stückzahl</span></div>
                  </section>
                </>
              )}
            </div>
          </aside>
        </section>
      )}

      {holders.length > 0 && (
        <section className="st-card">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3.5 pb-1 pt-3">
            <h3 className="text-[13px] font-semibold text-theme-primary">Wer {ticker} hält</h3>
            <span className="text-[11.5px] text-theme-muted">{holders.length} {holders.length === 1 ? 'Investor' : 'Investoren'}, nach Wert der Position, Stand {period}</span>
          </div>
          <div className="st-tablewrap">
            <table className="st-nums st-num text-theme-primary">
              <caption className="sr-only">Superinvestoren mit {ticker}, nach Wert der Position</caption>
              <thead>
                <tr>
                  <th>Investor</th>
                  <th>Wert</th>
                  <th className="!text-left">Anteil am Depot</th>
                  <th>Platz im Depot</th>
                  <th>Stück</th>
                  <th>Veränderung</th>
                  <th>Gehalten seit</th>
                  <th>Kurs seitdem</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map(h => {
                  const then = h.since ? closeOn(state?.history ?? [], h.since.end) : null
                  const move = then && lastClose ? (lastClose / then - 1) * 100 : null
                  return (
                    <tr key={h.slug}>
                      <td>
                        <span className="flex items-center gap-2.5">
                          <Avatar src={h.imageUrl} name={investorPerson(h.name)} size={26} />
                          <span className="min-w-0">
                            <span className="block font-medium text-theme-primary"><InvestorName slug={h.slug}>{investorPerson(h.name)}</InvestorName></span>
                            {h.firm && <span className="block text-[11px] text-theme-muted">{h.firm}</span>}
                          </span>
                        </span>
                      </td>
                      <td>{isPremium ? big(h.value, '$') : <LockedCell />}</td>
                      <td className="!text-left">
                        <span className="flex min-w-[120px] items-center gap-2">
                          <span className="h-[5px] flex-1 overflow-hidden rounded-sm bg-[var(--st-grid)]">
                            <span className="block h-full rounded-sm bg-[var(--st-a)]" style={{ width: `${Math.max(2, (h.portfolioShare / maxShare) * 100)}%` }} />
                          </span>
                          <span className="w-[52px] text-right">{weight(h.portfolioShare)}</span>
                        </span>
                      </td>
                      <td>{h.rank != null ? <>{h.rank}<span className="text-theme-muted"> von {h.positions}</span></> : '–'}</td>
                      <td>{integer(h.shares)}</td>
                      <td style={{ fontFamily: 'var(--font-sans, inherit)', wordSpacing: 'normal' }}>{changeCell(h)}</td>
                      <td>
                        {h.since ? (
                          <>
                            <span className="block">{h.since.label}</span>
                            {h.since.fromStart && <span className="block text-[11px] text-theme-muted">oder früher</span>}
                          </>
                        ) : '–'}
                      </td>
                      <td>
                        {!isPremium
                          ? <LockedCell />
                          : move != null ? <span className={move >= 0 ? 'st-up' : 'st-down'}>{pct(move, 0, true)}</span> : '–'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {!isPremium && holders.length > FREE_ROWS && (
            <div className="border-t border-[var(--color-border)] px-3.5 py-2.5 text-center text-xs text-theme-secondary">
              <PremiumLink>{holders.length - FREE_ROWS} weitere Investoren, Werte und Kurs seitdem mit Premium</PremiumLink>
            </div>
          )}
        </section>
      )}

      {soldOut.length > 0 && (
        <section className="st-card px-3.5 pb-3 pt-3">
          <h3 className="text-[13px] font-semibold text-theme-primary">Komplett verkauft, {soldOut[0].periodLabel}</h3>
          <ul className="mt-1.5 flex flex-wrap gap-x-6 gap-y-2">
            {soldOut.map(s => (
              <li key={s.slug} className="flex items-center gap-2 text-[13px]">
                <Avatar src={s.imageUrl} name={investorPerson(s.name)} size={22} />
                <span>
                  <span className="font-medium text-theme-primary"><InvestorName slug={s.slug}>{investorPerson(s.name)}</InvestorName></span>
                  <span className="text-[11.5px] text-theme-muted">
                    {s.firm ? ` · ${s.firm}` : ''}
                    {s.previousValue != null && isPremium ? <> · vorher <span className="st-num">{big(s.previousValue, '$')}</span></> : null}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs leading-relaxed text-theme-muted">
        Große Investoren melden ihre US-Aktien vierteljährlich bis 45 Tage nach Quartalsende bei der SEC (Formular 13F). Die Meldungen zeigen den Bestand am Quartalsende, keine Leerverkäufe und keine Aktien außerhalb der USA.
        {' '}Als Kauf oder Verkauf zählt eine Änderung ab 1 % der Stückzahl. Gehalten seit nennt das erste Quartal ohne Unterbrechung; „oder früher“ heißt, dass die Position schon in der ältesten vorliegenden Meldung stand. Kurs seitdem misst ab dem Quartalsende.
        {' '}<Link href="/superinvestor" className="text-theme-secondary transition-colors hover:text-theme-primary">Alle Superinvestoren →</Link>
      </p>
    </div>
  )
}
