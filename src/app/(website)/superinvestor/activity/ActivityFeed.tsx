'use client'
// "Wer was geändert hat": je Investor die fünf größten Käufe und Verkäufe des Quartals.
// Suche und "alle zeigen"; die ersten zwölf stehen schon im HTML der Server-Seite.

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import type { InvestorMoves, MoveChip } from '@/lib/superinvestorQuarterData'
import { Face, MONO, SectionLead, SectionTitle, dayMonth, nf, stockHref } from '@/components/superinvestor/parts'

const FIRST = 12

function chipLabel(m: MoveChip): string {
  if (m.type === 'neu') return 'neu'
  if (m.type === 'raus') return 'raus'
  const pct = m.sharePct ?? 0
  if (pct <= -99.5) return 'fast raus'
  return `${pct > 0 ? '+' : '−'}${nf(Math.abs(pct))} %`
}

function Chips({ moves, kind }: { moves: MoveChip[]; kind: 'buy' | 'sell' }) {
  if (moves.length === 0) return <span className="text-[12.5px] text-[#7C7F76]">keine</span>
  return (
    <>
      {moves.map(m => {
        const label = m.ticker ?? m.name.split(' ')[0]
        const inner = (
          <>
            <span className="text-xs font-medium text-[#ECEDE8]" style={MONO}>
              {label}
            </span>
            <span className={`text-[11px] ${kind === 'buy' ? 'text-[#34D399]' : 'text-[#F87171]'}`} style={MONO}>
              {chipLabel(m)}
            </span>
          </>
        )
        const cls = 'inline-flex h-[26px] items-baseline gap-1.5 whitespace-nowrap rounded-md border border-[#262923] bg-[#131512] px-2 leading-6'
        return m.ticker ? (
          <Link key={`${kind}-${label}`} href={stockHref(m.ticker)} title={m.name} className={`${cls} hover:border-[#4B4E46]`}>
            {inner}
          </Link>
        ) : (
          <span key={`${kind}-${label}`} title={m.name} className={cls}>
            {inner}
          </span>
        )
      })}
    </>
  )
}

export default function ActivityFeed({ quarter, investors }: { quarter: string; investors: InvestorMoves[] }) {
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const q = query.trim().toLowerCase()
  const shown = useMemo(
    () => (q ? investors.filter(i => `${i.name} ${i.firm}`.toLowerCase().includes(q)) : all ? investors : investors.slice(0, FIRST)),
    [investors, q, all],
  )

  return (
    <div>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <SectionTitle>Wer was geändert hat.</SectionTitle>
          <SectionLead>
            {investors.length} Investoren mit Meldung für {quarter}, die neuesten zuerst. Je Investor die fünf größten Käufe und Verkäufe.
          </SectionLead>
        </div>
        <label className="flex h-10 w-full max-w-[280px] items-center gap-2 rounded-[10px] border border-[#262923] bg-[#131512] px-3 text-[#8E9088] focus-within:border-[#7C7F76]">
          <span className="sr-only">Investor suchen</span>
          <MagnifyingGlassIcon className="h-[18px] w-[18px] shrink-0" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Investor suchen"
            autoComplete="off"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-[#ECEDE8] placeholder:text-[#8E9088] focus:outline-none focus:ring-0 sm:text-sm"
          />
        </label>
      </div>

      <div aria-hidden className="hidden gap-5 pb-2 text-[12.5px] text-[#8E9088] lg:grid lg:grid-cols-[250px_minmax(0,1fr)_minmax(0,1fr)_190px]">
        <span>Investor</span>
        <span>Käufe</span>
        <span>Verkäufe</span>
      </div>
      <ol>
        {shown.map(inv => (
          <li key={inv.slug} className="grid gap-2.5 border-t border-[#1F211D] py-4 lg:grid-cols-[250px_minmax(0,1fr)_minmax(0,1fr)_190px] lg:items-center lg:gap-5">
            <Link href={`/superinvestor/${inv.slug}`} className="group flex min-w-0 items-center gap-3">
              <Face name={inv.name} image={inv.image} />
              <span className="min-w-0">
                <span className="block truncate text-[14.5px] font-semibold text-[#ECEDE8] underline-offset-4 group-hover:underline">{inv.name}</span>
                {inv.firm && <span className="block truncate text-[12.5px] text-[#9A9C94]">{inv.firm}</span>}
              </span>
            </Link>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-[70px] text-xs text-[#8E9088] lg:hidden">Käufe</span>
              <Chips moves={inv.buys} kind="buy" />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-[70px] text-xs text-[#8E9088] lg:hidden">Verkäufe</span>
              <Chips moves={inv.sells} kind="sell" />
            </div>
            <p className="whitespace-nowrap text-xs text-[#8E9088] lg:text-right" style={MONO}>
              {dayMonth(inv.filed)} · {inv.counts.neu} neu · {inv.counts.raus} raus
            </p>
          </li>
        ))}
      </ol>
      {q && shown.length === 0 && <p className="border-t border-[#1F211D] py-6 text-sm text-[#9A9C94]">Kein Investor mit Meldung für {quarter} passt zu „{query}“.</p>}
      {!q && !all && investors.length > FIRST && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-5 h-[42px] rounded-[10px] border border-[#3A3D36] px-[18px] text-sm font-medium text-[#ECEDE8] transition-colors hover:bg-[#1A1C18]"
        >
          Alle {investors.length} Investoren zeigen
        </button>
      )}
      <p className="mt-6 flex flex-wrap items-center gap-x-2.5 gap-y-2 text-[13px] text-[#8E9088]">
        <span style={MONO} className="text-[#34D399]">neu</span> neue Position
        <span style={MONO} className="ml-2 text-[#34D399]">+40 %</span> mehr Aktien als im Vorquartal
        <span style={MONO} className="ml-2 text-[#F87171]">raus</span> ganz verkauft
      </p>
    </div>
  )
}
