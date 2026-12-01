// src/components/stock/SmartMoneyRail.tsx
// "Wer kauft, wer verkauft": die drei Spuren des Kurscharts als lesbarer Text.
// Ohne Auswahl zeigt die Spalte das jüngste gemeldete Quartal der
// Superinvestoren und die letzten Meldungen von Insidern und Kongress; ein
// Klick auf eine Marke im Chart stellt sie auf dieses Quartal bzw. diese Tage.
'use client'

import React from 'react'
import Link from 'next/link'
import { FourMark, Tri } from './Marks'
import { amountRangeDE, big, dateDE, daySpanDE, integer, investorPerson, money, pct } from './format'
import { quarterLabel, type SmartMoneyModel, type SmartSelection } from './smartMoneyModel'

interface Props {
  ticker: string
  model: SmartMoneyModel
  selection: SmartSelection
  onSelect: (next: SmartSelection) => void
  /** Letzter Kurstag als Tagesnummer: "letzte 12 Monate" zählt von dort */
  lastDay: number
  innerRef?: React.Ref<HTMLDivElement>
}

function Counts({ buys, sells }: { buys: number; sells: number }) {
  return (
    <span className="st-num ml-auto inline-flex items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-theme-secondary">
      <Tri dir="up" />{buys}<span className="w-1" /><Tri dir="down" />{sells}
    </span>
  )
}

function Row({ name, action, tone, sub }: { name: string; action: React.ReactNode; tone: 'up' | 'down'; sub: string }) {
  return (
    <li className="st-rail-row">
      <span className="min-w-0 break-words font-medium text-theme-primary">{name}</span>
      <span className={`st-num inline-flex items-center justify-end gap-1.5 whitespace-nowrap text-xs font-medium ${tone === 'up' ? 'st-up' : 'st-down'}`}>
        <Tri dir={tone} />{action}
      </span>
      <span className="col-span-2 text-[11.5px] text-theme-muted">{sub}</span>
    </li>
  )
}

function More({ href, count }: { href: string; count: number }) {
  if (count <= 0) return null
  return (
    <Link href={href} className="text-theme-secondary transition-colors hover:text-theme-primary">
      {count} weitere →
    </Link>
  )
}

export default function SmartMoneyRail({ ticker, model, selection, onSelect, lastDay, innerRef }: Props) {
  const base = `/analyse/stocks/${ticker.toLowerCase()}`
  const quarter = (selection.sup && model.quarterByKey[selection.sup]) || model.quarters[model.quarters.length - 1] || null

  const insiderPool = selection.ins
    ? model.insider.filter(e => e.day >= selection.ins!.from && e.day <= selection.ins!.to)
    : model.insider.filter(e => e.day >= lastDay - 365)
  const congressPool = selection.con
    ? model.congress.filter(e => e.day >= selection.con!.from && e.day <= selection.con!.to)
    : model.congress.filter(e => e.day >= lastDay - 365)
  const insiderRows = [...insiderPool].sort((a, b) => b.day - a.day || b.valueUsd - a.valueUsd).slice(0, 2)
  const congressRows = [...congressPool].sort((a, b) => b.day - a.day || b.amountMidUsd - a.amountMidUsd).slice(0, 2)

  const resetButton = (label: string, next: SmartSelection) => (
    <button type="button" onClick={() => onSelect(next)} className="text-theme-secondary underline decoration-[var(--color-border)] underline-offset-[3px] transition-colors hover:text-theme-primary">
      {label}
    </button>
  )

  return (
    <div ref={innerRef} className="st-rail-in">
      <h2 className="st-rail-title">Wer kauft, wer verkauft</h2>

      <section className="st-rail-sec">
        <div className="flex min-h-[20px] items-center gap-2">
          <h3 className="whitespace-nowrap text-[13px] font-semibold text-theme-primary">Superinvestoren</h3>
          {quarter && (
            <span className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[11.5px] text-theme-muted">
              <FourMark only={quarter.quarter} size={9} />{quarterLabel(quarter)}
            </span>
          )}
          {quarter && <Counts buys={quarter.buys} sells={quarter.sells} />}
        </div>
        {quarter ? (
          <>
            <ul className="mt-1">
              {quarter.events.slice(0, 3).map((event, index) => {
                const buy = event.action === 'new' || event.action === 'add'
                const text = event.action === 'new' ? 'neu gekauft' : event.action === 'exit' ? 'verkauft' : pct(event.changePct, 1, true)
                const sub = event.action === 'exit'
                  ? 'Position aufgelöst'
                  : `${event.pctOfPortfolio == null ? '' : `${pct(event.pctOfPortfolio, 1)} des Depots · `}Position ${big(event.valueUsd)}`
                return <Row key={`${event.actor.slug}-${index}`} name={investorPerson(event.actor.name)} action={text} tone={buy ? 'up' : 'down'} sub={sub} />
              })}
            </ul>
            <div className="st-rail-foot">
              <More href={`${base}/super-investors`} count={quarter.events.length - 3} />
              {selection.sup
                ? resetButton('Jüngstes Quartal', { ...selection, sup: null })
                : <span>13F, gemeldet bis {dateDE(quarter.filed)}</span>}
            </div>
          </>
        ) : (
          <p className="mt-2 text-[11.5px] text-theme-muted">Keiner der beobachteten Superinvestoren hat diese Aktie zuletzt gemeldet.</p>
        )}
      </section>

      <section className="st-rail-sec">
        <div className="flex min-h-[20px] items-center gap-2">
          <h3 className="whitespace-nowrap text-[13px] font-semibold text-theme-primary">Insider</h3>
          <span className="min-w-0 whitespace-nowrap text-[11.5px] text-theme-muted">{selection.ins ? daySpanDE(selection.ins.from, selection.ins.to) : 'letzte 12 Monate'}</span>
          <Counts buys={insiderPool.filter(e => e.action === 'buy').length} sells={insiderPool.filter(e => e.action === 'sell').length} />
        </div>
        {insiderRows.length ? (
          <ul className="mt-1">
            {insiderRows.map((event, index) => {
              const deal = `${integer(event.shares)} Stück${event.price ? ` zu ${money(event.price)}` : ''}`
              const sub = `${dateDE(event.date)}${event.role && event.role.length <= 12 ? ` · ${event.role}` : ''} · ${deal}`
              return <Row key={`${event.date}-${index}`} name={event.name} action={big(event.valueUsd)} tone={event.action === 'buy' ? 'up' : 'down'} sub={sub} />
            })}
          </ul>
        ) : (
          <p className="mt-2 text-[11.5px] text-theme-muted">Keine Meldung in den letzten 12 Monaten.</p>
        )}
        <div className="st-rail-foot">
          <More href={`${base}/insider`} count={insiderPool.length - insiderRows.length} />
          {selection.ins ? resetButton('Letzte 12 Monate', { ...selection, ins: null }) : <span>Form 4, mit Preis</span>}
        </div>
      </section>

      <section className="st-rail-sec">
        <div className="flex min-h-[20px] items-center gap-2">
          <h3 className="whitespace-nowrap text-[13px] font-semibold text-theme-primary">Kongress</h3>
          <span className="min-w-0 whitespace-nowrap text-[11.5px] text-theme-muted">{selection.con ? daySpanDE(selection.con.from, selection.con.to) : 'letzte 12 Monate'}</span>
          <Counts buys={congressPool.filter(e => e.action === 'buy').length} sells={congressPool.filter(e => e.action === 'sell').length} />
        </div>
        {congressRows.length ? (
          <ul className="mt-1">
            {congressRows.map((event, index) => {
              const owner = event.owner === 'Spouse' ? ' · Ehepartner' : event.owner === 'Joint' ? ' · gemeinsames Depot' : ''
              const sub = `${dateDE(event.date)}${event.disclosed ? ` · gemeldet ${dateDE(event.disclosed)}` : ''}${owner}`
              return <Row key={`${event.date}-${index}`} name={event.name} action={amountRangeDE(event.amountRange)} tone={event.action === 'buy' ? 'up' : 'down'} sub={sub} />
            })}
          </ul>
        ) : (
          <p className="mt-2 text-[11.5px] text-theme-muted">Keine Meldung in den letzten 12 Monaten.</p>
        )}
        <div className="st-rail-foot">
          <More href={`${base}/politiker`} count={congressPool.length - congressRows.length} />
          {selection.con ? resetButton('Letzte 12 Monate', { ...selection, con: null }) : <span>Beträge nur als Spanne</span>}
        </div>
      </section>
    </div>
  )
}
