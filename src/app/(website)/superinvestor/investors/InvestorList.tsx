'use client'
// Alle Investoren als Liste: Auswahl Personen/Fonds, Suche, Sortierung.
// Die Zeilen kommen fertig vom Server (lib/superinvestorQuarterData), damit alle Links im HTML stehen.

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import type { InvestorRow } from '@/lib/superinvestorQuarterData'
import { Face, MiniSkyline, MONO, nf, usd } from '@/components/superinvestor/parts'
import { formatIsoDate } from '@/lib/displayFormat'

type Kind = 'all' | 'investor' | 'fund'
type Sort = 'total' | 'filed' | 'name' | 'positions'

const COLS = 'lg:grid-cols-[minmax(220px,1.25fr)_minmax(0,1.6fr)_100px_120px_110px]'

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

export default function InvestorList({ rows }: { rows: InvestorRow[] }) {
  const [kind, setKind] = useState<Kind>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('total')

  const counts = useMemo(
    () => ({ all: rows.length, investor: rows.filter(r => r.type === 'investor').length, fund: rows.filter(r => r.type === 'fund').length }),
    [rows],
  )

  const shown = useMemo(() => {
    const q = norm(query.trim())
    const list = rows.filter(r => (kind === 'all' || r.type === kind) && (!q || norm(`${r.name} ${r.firm ?? ''} ${r.slug}`).includes(q)))
    const by: Record<Sort, (a: InvestorRow, b: InvestorRow) => number> = {
      total: (a, b) => b.total - a.total,
      filed: (a, b) => (b.filed ?? '').localeCompare(a.filed ?? '') || b.total - a.total,
      name: (a, b) => a.name.localeCompare(b.name, 'de'),
      positions: (a, b) => b.positions - a.positions,
    }
    return [...list].sort(by[sort])
  }, [rows, kind, query, sort])

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div role="group" aria-label="Auswahl" className="inline-flex gap-0.5 rounded-xl border border-[#262923] bg-[#131512] p-[3px]">
          {(
            [
              ['all', 'Alle'],
              ['investor', 'Personen'],
              ['fund', 'Fonds'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={kind === key}
              onClick={() => setKind(key)}
              className={`rounded-lg px-3.5 py-2 text-[13.5px] font-medium transition-colors ${
                kind === key ? 'bg-[#ECEDE8] text-[#0D0E0C]' : 'text-[#9A9C94] hover:text-[#ECEDE8]'
              }`}
            >
              {label}{' '}
              <span className="opacity-70" style={MONO}>
                {counts[key]}
              </span>
            </button>
          ))}
        </div>
        <label className="flex h-10 min-w-0 flex-[1_1_220px] items-center gap-2 rounded-[10px] border border-[#262923] bg-[#131512] px-3 text-[#8E9088] focus-within:border-[#7C7F76] sm:max-w-[300px]">
          <span className="sr-only">Investor suchen</span>
          <MagnifyingGlassIcon className="h-[18px] w-[18px] shrink-0" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Name oder Firma"
            autoComplete="off"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-[#ECEDE8] placeholder:text-[#8E9088] focus:outline-none focus:ring-0 sm:text-sm"
          />
        </label>
        <label className="flex items-center gap-2 text-[13.5px] text-[#9A9C94]">
          <span>Sortieren</span>
          <select
            value={sort}
            onChange={e => setSort(e.target.value as Sort)}
            className="h-10 rounded-[10px] border border-[#262923] bg-[#131512] py-0 pl-2.5 pr-8 text-base text-[#ECEDE8] focus:border-[#7C7F76] focus:outline-none focus:ring-0 sm:text-sm"
          >
            <option value="total">Depotwert</option>
            <option value="filed">Zuletzt gemeldet</option>
            <option value="name">Name</option>
            <option value="positions">Positionen</option>
          </select>
        </label>
      </div>

      <div aria-hidden className={`hidden gap-5 pb-2 text-[12.5px] text-[#8E9088] lg:grid ${COLS}`}>
        <span>Investor</span>
        <span>Größte Positionen</span>
        <span className="text-right">Positionen</span>
        <span className="text-right">Depotwert</span>
        <span className="text-right">Stand</span>
      </div>

      {shown.length === 0 ? (
        <p className="border-t border-[#1F211D] py-6 text-sm text-[#9A9C94]">Kein Investor passt zu "{query}".</p>
      ) : (
        <ol>
          {shown.map(r => (
            <li
              key={r.slug}
              className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 border-t border-[#1F211D] py-3.5 [grid-template-areas:'who_val'_'top_top'_'pos_q'] lg:items-center lg:gap-5 lg:[grid-template-areas:'who_top_pos_val_q'] ${COLS}`}
            >
              <Link href={`/superinvestor/${r.slug}`} className="group flex min-w-0 items-center gap-3 [grid-area:who]">
                <Face name={r.name} image={r.image} />
                <span className="min-w-0">
                  <span className="block truncate text-[14.5px] font-semibold text-[#ECEDE8] underline-offset-4 group-hover:underline">{r.name}</span>
                  {r.firm && <span className="block truncate text-[12.5px] text-[#9A9C94]">{r.firm}</span>}
                </span>
              </Link>
              <span className="flex min-w-0 items-center gap-3.5 [grid-area:top]">
                <MiniSkyline bars={r.bars} />
                <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-[12.5px] text-[#9A9C94]" style={MONO}>
                  {r.top.map(t => (
                    <span key={t.label} className="whitespace-nowrap">
                      <span className="font-medium text-[#ECEDE8]">{t.label.length > 12 ? `${t.label.slice(0, 11)}…` : t.label}</span> {nf(t.weight, 1)} %
                    </span>
                  ))}
                </span>
              </span>
              <span className="text-[13px] text-[#9A9C94] [grid-area:pos] lg:text-right" style={MONO}>
                {nf(r.positions)}
                <span className="lg:hidden"> Positionen</span>
              </span>
              <span className="self-center text-right text-[15px] font-medium text-[#ECEDE8] [grid-area:val]" style={MONO}>
                {usd(r.total)}
              </span>
              <span className="flex justify-end gap-2 text-[12.5px] [grid-area:q] lg:flex-col lg:items-end lg:gap-0" style={MONO}>
                <span className={r.current ? 'text-[#ECEDE8]' : 'text-[#7C7F76]'}>{r.quarterLabel ?? 'keine Meldung'}</span>
                {r.filed && <span className="text-xs text-[#8E9088]">{formatIsoDate(r.filed)}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
