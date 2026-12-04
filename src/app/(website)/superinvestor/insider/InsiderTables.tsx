'use client'
// Tabellen der Insider-Seite: größte Käufe und die Umschaltung Käufe / Verkäufe.

import { useState } from 'react'
import Link from 'next/link'
import Logo from '@/components/Logo'
import type { InsiderTx } from '@/lib/insiderFeed'
import { MONO, dayMonth, nf, stockHref, usd } from '@/components/superinvestor/parts'

export function TxTable({ rows, kind }: { rows: InsiderTx[]; kind: 'buy' | 'sell' }) {
  if (rows.length === 0) return <p className="border-t border-[#1F211D] py-6 text-sm text-[#9A9C94]">Keine Meldungen in diesem Zeitraum.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13.5px] sm:text-sm">
        <thead>
          <tr className="text-left text-[12.5px] text-[#8E9088]">
            <th className="hidden pb-2.5 pr-3 font-medium md:table-cell">Datum</th>
            <th className="pb-2.5 pr-3 font-medium">Aktie</th>
            <th className="pb-2.5 pr-3 font-medium">Insider</th>
            <th className="hidden pb-2.5 pr-3 text-right font-medium md:table-cell">Stück</th>
            <th className="hidden pb-2.5 pr-3 text-right font-medium md:table-cell">Kurs</th>
            <th className="pb-2.5 text-right font-medium">Wert</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(t => (
            <tr key={`${t.cik}-${t.symbol}-${t.date}`} className="border-t border-[#1F211D] align-middle">
              <td className="hidden whitespace-nowrap py-3 pr-3 text-[#8E9088] md:table-cell" style={MONO}>
                {dayMonth(t.date)}
              </td>
              <td className="py-3 pr-3">
                <Link href={stockHref(t.symbol)} className="group flex min-w-0 items-center gap-2">
                  <Logo ticker={t.symbol} alt="" className="h-7 w-7 shrink-0 rounded-md" />
                  <span className="min-w-0">
                    <span className="block max-w-[92px] truncate min-[400px]:max-w-[120px] font-medium text-[#ECEDE8] underline-offset-4 group-hover:underline sm:max-w-[220px]">{t.company}</span>
                    <span className="block text-xs text-[#8E9088]" style={MONO}>
                      {t.symbol}
                      <span className="md:hidden"> · {dayMonth(t.date)}</span>
                    </span>
                  </span>
                </Link>
              </td>
              <td className="py-3 pr-3">
                <span className="block max-w-[92px] truncate min-[400px]:max-w-[120px] font-medium text-[#ECEDE8] sm:max-w-[220px]">{t.who}</span>
                <span className="block max-w-[92px] truncate text-xs text-[#8E9088] min-[400px]:max-w-[120px] sm:max-w-[220px]">{t.role}</span>
              </td>
              <td className="hidden whitespace-nowrap py-3 pr-3 text-right text-[#B4B6AE] md:table-cell" style={MONO}>
                {nf(t.shares)}
              </td>
              <td className="hidden whitespace-nowrap py-3 pr-3 text-right text-[#B4B6AE] md:table-cell" style={MONO}>
                {nf(t.price, 2)} $
              </td>
              <td className={`whitespace-nowrap py-3 text-right text-[13px] font-medium sm:text-sm ${kind === 'buy' ? 'text-[#34D399]' : 'text-[#F87171]'}`} style={MONO}>
                {kind === 'buy' ? '+' : '−'}
                {usd(t.value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function LatestTables({ buys, sells }: { buys: InsiderTx[]; sells: InsiderTx[] }) {
  const [show, setShow] = useState<'buy' | 'sell'>('buy')
  return (
    <div>
      <div role="group" aria-label="Käufe oder Verkäufe" className="mb-6 inline-flex gap-0.5 rounded-xl border border-[#262923] bg-[#131512] p-[3px]">
        {(
          [
            ['buy', 'Käufe', buys.length],
            ['sell', 'Verkäufe', sells.length],
          ] as const
        ).map(([key, label, n]) => (
          <button
            key={key}
            type="button"
            aria-pressed={show === key}
            onClick={() => setShow(key)}
            className={`rounded-lg px-3.5 py-2 text-[13.5px] font-medium transition-colors ${
              show === key ? 'bg-[#ECEDE8] text-[#0D0E0C]' : 'text-[#9A9C94] hover:text-[#ECEDE8]'
            }`}
          >
            {label} <span className="opacity-70">{n}</span>
          </button>
        ))}
      </div>
      {show === 'buy' ? <TxTable rows={buys} kind="buy" /> : <TxTable rows={sells} kind="sell" />}
    </div>
  )
}
