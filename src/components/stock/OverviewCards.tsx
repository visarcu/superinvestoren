// src/components/stock/OverviewCards.tsx
// Kleine Karten des Überblicks: Analysten in Kürze, Unternehmen und die
// aufklappbare Liste der übrigen Kennzahlen.
'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { ChevronDownIcon } from '@heroicons/react/24/outline'
import { LockClosedIcon } from '@heroicons/react/24/solid'
import { big, dateDE, integer, money, pct } from './format'
import './stock.css'

// ── Analysten ───────────────────────────────────────────────────────────────
export interface Recommendations {
  strongBuy: number
  buy: number
  hold: number
  sell: number
  strongSell: number
}

interface EstimateRow {
  date: string
  estimatedRevenueAvg?: number
  estimatedEpsAvg?: number
}

export function AnalystCard({
  ticker, recs, estimates, lastYear, lastRevenue, lastEps, symbol, isPremium,
}: {
  ticker: string
  recs: Recommendations | null
  /** Schätzungen je Geschäftsjahr, in Kurswährung */
  estimates: EstimateRow[]
  /** Letztes berichtetes Geschäftsjahr mit Umsatz und Gewinn je Aktie, für den Vergleich */
  lastYear: number | null
  lastRevenue: number | null
  lastEps: number | null
  symbol: string
  isPremium: boolean
}) {
  const href = `/analyse/stocks/${ticker.toLowerCase()}/estimates`
  const title = <h3 className="text-[13px] font-semibold text-theme-primary">Analysten</h3>

  if (!isPremium) {
    return (
      <section className="st-card p-4">
        <div className="mb-2 flex items-baseline gap-2">{title}</div>
        <p className="text-[13px] leading-relaxed text-theme-secondary">
          Empfehlungen und Schätzungen der Analysten sind mit Premium sichtbar.
        </p>
        <Link href="/pricing" className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-theme-secondary transition-colors hover:text-theme-primary">
          <LockClosedIcon className="h-3 w-3" />Premium freischalten →
        </Link>
      </section>
    )
  }

  const buy = recs ? recs.strongBuy + recs.buy : 0
  const hold = recs ? recs.hold : 0
  const sell = recs ? recs.sell + recs.strongSell : 0
  const total = buy + hold + sell
  const future = [...estimates]
    .filter(e => typeof e?.date === 'string' && (lastYear == null || Number(e.date.slice(0, 4)) > lastYear))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 2)

  if (total === 0 && future.length === 0) return null

  const change = (current: number | undefined, previous: number | null | undefined) =>
    typeof current === 'number' && typeof previous === 'number' && previous !== 0 ? (current / previous - 1) * 100 : null
  const part = (count: number, background: string, color: string) =>
    count > 0 ? <div style={{ flex: `${count} 1 0`, background, color }} className="st-num">{count}</div> : null
  const share = (count: number) => pct((count / total) * 100, 0)

  return (
    <section className="st-card p-4">
      <div className="mb-2 flex items-baseline gap-2">
        {title}
        {total > 0 && <span className="text-[11.5px] text-theme-muted">{total} Empfehlungen</span>}
      </div>

      {total > 0 && (
        <>
          <div className="st-cons" role="img" aria-label={`${buy} Kaufen, ${hold} Halten, ${sell} Verkaufen`}>
            {part(buy, 'var(--st-a)', 'var(--color-bg-card)')}
            {part(hold, 'var(--st-b)', 'var(--color-bg-card)')}
            {part(sell, 'var(--st-c)', 'var(--color-bg-card)')}
          </div>
          <div className="mb-3 mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-[11.5px] text-theme-secondary">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><i className="h-2 w-2 rounded-sm" style={{ background: 'var(--st-a)' }} />Kaufen {share(buy)}</span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><i className="h-2 w-2 rounded-sm" style={{ background: 'var(--st-b)' }} />Halten {share(hold)}</span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><i className="h-2 w-2 rounded-sm" style={{ background: 'var(--st-c)' }} />Verkaufen {share(sell)}</span>
          </div>
        </>
      )}

      {future.length > 0 && (
        <div className="st-est">
          <div className="st-hd">Schätzung</div>
          <div className="st-hd">Umsatz</div>
          <div className="st-hd">Gewinn je Aktie</div>
          {future.map((e, index) => {
            const revenueChange = change(e.estimatedRevenueAvg, index === 0 ? lastRevenue : future[index - 1].estimatedRevenueAvg)
            const epsChange = change(e.estimatedEpsAvg, index === 0 ? lastEps : future[index - 1].estimatedEpsAvg)
            return (
              <React.Fragment key={e.date}>
                <div className="whitespace-nowrap font-medium text-theme-secondary">GJ {e.date.slice(0, 4)}</div>
                <div>
                  <b className="st-num block whitespace-nowrap text-[12.5px] font-medium text-theme-primary">{big(e.estimatedRevenueAvg, symbol)}</b>
                  {revenueChange != null && <small className={`st-num block whitespace-nowrap text-[11.5px] font-medium ${revenueChange >= 0 ? 'st-up' : 'st-down'}`}>{pct(revenueChange, 1, true)}</small>}
                </div>
                <div>
                  <b className="st-num block whitespace-nowrap text-[12.5px] font-medium text-theme-primary">{money(e.estimatedEpsAvg, symbol)}</b>
                  {epsChange != null && <small className={`st-num block whitespace-nowrap text-[11.5px] font-medium ${epsChange >= 0 ? 'st-up' : 'st-down'}`}>{pct(epsChange, 1, true)}</small>}
                </div>
              </React.Fragment>
            )
          })}
        </div>
      )}

      <Link href={href} className="mt-3 inline-block text-xs font-medium text-theme-secondary transition-colors hover:text-theme-primary">
        Schätzungen und Kursziele →
      </Link>
    </section>
  )
}

// ── Unternehmen ─────────────────────────────────────────────────────────────
export interface CompanyProfile {
  companyName?: string
  description?: string
  sector?: string
  industry?: string
  ceo?: string
  fullTimeEmployees?: number | string
  ipoDate?: string
  city?: string
  state?: string
  country?: string
  website?: string
  isin?: string
}

export function CompanyCard({ profile }: { profile: CompanyProfile }) {
  const [open, setOpen] = useState(false)
  const full = profile.description?.trim() || ''
  const cut = full.length > 330 ? full.lastIndexOf('. ', 330) : -1
  const short = cut > 80 ? full.slice(0, cut + 1) : full
  const employees = Number(profile.fullTimeEmployees)
  const seat = [profile.city, profile.state, profile.country].filter(Boolean).join(', ')
  const facts: Array<[string, React.ReactNode]> = []
  if (profile.sector) facts.push(['Sektor', profile.sector])
  if (profile.industry) facts.push(['Branche', profile.industry])
  if (profile.ceo) facts.push(['CEO', profile.ceo])
  if (Number.isFinite(employees) && employees > 0) facts.push(['Mitarbeiter', integer(employees)])
  if (profile.ipoDate) facts.push(['Börsengang', dateDE(profile.ipoDate)])
  if (seat) facts.push(['Sitz', seat])
  if (profile.isin) facts.push(['ISIN', <span key="isin" className="st-num">{profile.isin}</span>])
  if (profile.website) {
    facts.push(['Website', (
      <a key="web" href={profile.website} target="_blank" rel="noopener noreferrer" className="underline decoration-[var(--color-border)] underline-offset-[3px] hover:text-theme-primary">
        {profile.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
      </a>
    )])
  }
  if (!full && facts.length === 0) return null

  return (
    <section className="st-card p-4">
      <h3 className="mb-2 text-[13px] font-semibold text-theme-primary">Unternehmen</h3>
      <div className="grid grid-cols-1 gap-x-8 gap-y-3.5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {full && (
          <div>
            <p className="max-w-[68ch] text-[13px] leading-relaxed text-theme-secondary">{open ? full : short}</p>
            {short.length < full.length && (
              <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className="mt-2 text-xs font-medium text-theme-secondary underline decoration-[var(--color-border)] underline-offset-[3px] transition-colors hover:text-theme-primary">
                {open ? 'Kürzen' : 'Ganze Beschreibung'}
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
  )
}

// ── Weitere Kennzahlen ──────────────────────────────────────────────────────
export interface FigureGroup {
  title: string
  /** Verweis auf den Tab mit den Einzelheiten */
  href?: string
  locked?: boolean
  rows: Array<{ label: string; value: string; tone?: 'up' | 'down' }>
}

/** Die Werte der früheren Karte "Übersicht", die nicht in der Leiste stehen. Zugeklappt eine Zeile. */
export function MoreFigures({ groups }: { groups: FigureGroup[] }) {
  const [open, setOpen] = useState(false)
  const shown = groups.filter(group => group.locked || group.rows.length > 0)
  if (shown.length === 0) return null
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        className="ml-auto flex items-center gap-1 text-xs font-medium text-theme-muted transition-colors hover:text-theme-primary"
      >
        Weitere Kennzahlen
        <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <section className="st-card mt-2 grid grid-cols-1 gap-x-8 gap-y-4 p-4 sm:grid-cols-2 xl:grid-cols-4">
          {shown.map(group => (
            <div key={group.title} className="min-w-0">
              <div className="mb-1.5 flex items-center justify-between">
                <h3 className="text-xs font-medium text-theme-muted">{group.title}</h3>
                {group.href && <Link href={group.href} className="text-xs text-theme-muted transition-colors hover:text-theme-primary">Details →</Link>}
              </div>
              {group.locked ? (
                <Link href="/pricing" className="inline-flex items-center gap-1.5 py-1.5 text-xs font-medium text-theme-muted transition-colors hover:text-theme-primary">
                  <LockClosedIcon className="h-3 w-3" />Mit Premium sichtbar
                </Link>
              ) : (
                <dl>
                  {group.rows.map(row => (
                    <div key={row.label} className="flex items-baseline justify-between gap-3 border-t border-theme py-1.5 first:border-t-0">
                      <dt className="text-[13px] text-theme-secondary">{row.label}</dt>
                      <dd className={`st-num whitespace-nowrap text-[13px] font-medium ${row.tone === 'down' ? 'st-down' : row.tone === 'up' ? 'st-up' : 'text-theme-primary'}`}>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
