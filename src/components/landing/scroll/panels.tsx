// Die beiden Daten-Karten aus den Schritten der Startseite (Aktien-Steckbrief und
// Musterdepot), für den Scroll-Entwurf hier als eigene Bausteine. Inhalt und Aussehen
// entsprechen den Karten in src/app/(website)/page.tsx. Wird der Entwurf übernommen,
// gehören beide an eine Stelle zusammengelegt.

import Link from 'next/link'
import { ArrowRightIcon } from '@heroicons/react/24/outline'
import FinancialBars from '@/components/landing/FinancialBars'
import { MONO } from '@/components/landing/landingFonts'
import Logo from '@/components/Logo'
import type { DepotShowcase } from '@/lib/depotShowcase'
import { brandName, formatCompactAmount, formatMoney, formatSignedPercent } from '@/lib/displayFormat'
import type { FinancialYear, PublicStockData } from '@/lib/publicStockData'

export const card = 'rounded-2xl bg-[#161814] text-[#ECEDE8] shadow-[0_24px_48px_-24px_rgba(17,18,16,0.45)]'
const pct = (v: number, digits = 1) => `${v.toLocaleString('de-DE', { maximumFractionDigits: digits })} %`

export interface PanelStock {
  ticker: string
  name: string
  investorCount: number
}

/** Echter Kurz-Steckbrief einer Aktie mit 10 Jahren Umsatz und Gewinn */
export function StockPanel({
  stock,
  logo,
  market,
  financials,
  reportQuarter,
}: {
  stock: PanelStock
  logo: string | undefined
  market: PublicStockData
  financials: FinancialYear[]
  reportQuarter: string
}) {
  const { profile: p, quote: q } = market
  const currency = p?.currency ?? 'USD'
  const name = brandName(stock.name)
  const last = financials[financials.length - 1]
  const fiveBack = financials.length >= 6 ? financials[financials.length - 6] : null
  const growth = last && fiveBack && fiveBack.revenue > 0 ? ((last.revenue / fiveBack.revenue) ** (1 / 5) - 1) * 100 : null
  const facts = [
    q?.marketCap ? { label: 'Börsenwert', value: formatCompactAmount(q.marketCap, currency) } : null,
    q?.pe && q.pe > 0 ? { label: 'KGV', value: q.pe.toLocaleString('de-DE', { maximumFractionDigits: 1 }) } : null,
    last ? { label: 'Nettomarge', value: pct((last.netIncome / last.revenue) * 100) } : null,
    growth !== null ? { label: 'Umsatz p. a. (5 J.)', value: formatSignedPercent(growth) } : null,
  ].filter((f): f is { label: string; value: string } => !!f)

  return (
    <div className={`${card} p-6`}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Logo ticker={stock.ticker} src={logo} alt={stock.name} className="h-10 w-10 rounded-xl bg-white" />
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold">{name}</div>
            <div className="text-xs text-[#9A9C94]" style={MONO}>
              {stock.ticker}
            </div>
          </div>
        </div>
        {q && (
          <div className="shrink-0 text-right">
            <div className="text-lg tabular-nums" style={MONO}>
              {formatMoney(q.price, currency)}
            </div>
            <div className={`text-xs tabular-nums ${q.changePercent >= 0 ? 'text-emerald-400' : 'text-red-400'}`} style={MONO}>
              {formatSignedPercent(q.changePercent)}
            </div>
          </div>
        )}
      </div>
      {facts.length > 0 && (
        <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {facts.map(f => (
            <div key={f.label} className="min-w-0">
              <dt className="text-xs text-[#9A9C94]">{f.label}</dt>
              <dd className="mt-1 text-base tabular-nums" style={MONO}>
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {financials.length >= 3 && (
        <div className="mt-6 border-t border-[#23261F] pt-5">
          <FinancialBars years={financials} />
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#23261F] pt-4 text-sm">
        <span className="text-[#9A9C94]">
          {stock.investorCount} Superinvestoren haben im {reportQuarter} gekauft
        </span>
        <Link href={`/aktie/${stock.ticker.toLowerCase()}`} className="inline-flex items-center gap-1 text-[#ECEDE8] underline-offset-4 hover:underline">
          Zur {name}-Analyse <ArrowRightIcon className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  )
}

/** Die echte Beispielanalyse der Depot-Seite in Kurzform */
export function DepotPanel({ s }: { s: DepotShowcase }) {
  const r = s.risk
  const b = s.benchmarkRisk
  const tiles = r
    ? [
        { label: 'Rendite p. a.', value: pct(r.annualizedReturnPct), market: b ? pct(b.annualizedReturnPct) : null },
        { label: 'Sharpe Ratio', value: r.sharpe?.toLocaleString('de-DE', { maximumFractionDigits: 2 }) ?? 'k. A.', market: b?.sharpe?.toLocaleString('de-DE', { maximumFractionDigits: 2 }) ?? null },
        { label: 'Max Drawdown', value: formatSignedPercent(r.maxDrawdownPct), market: b ? formatSignedPercent(b.maxDrawdownPct) : null },
      ]
    : []
  const width = (v: number) => `${Math.min(100, Math.round((Math.abs(v) / 55) * 100))}%`

  return (
    <div className={`${card} p-6`}>
      <div className="flex items-baseline justify-between gap-4">
        <div className="text-lg font-semibold">Musterdepot: {s.investorName}s Top 10</div>
        <span className="text-xs text-[#9A9C94]">in Klammern: S&amp;P 500</span>
      </div>
      {tiles.length > 0 && (
        <dl className="mt-5 grid grid-cols-3 gap-4">
          {tiles.map(t => (
            <div key={t.label}>
              <dt className="text-xs text-[#9A9C94]">{t.label}</dt>
              <dd className="mt-1 text-xl tabular-nums" style={MONO}>
                {t.value}
              </dd>
              {t.market && (
                <dd className="text-xs tabular-nums text-[#9A9C94]" style={MONO}>
                  ({t.market})
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
      {s.stressTests.length > 0 && (
        <div className="mt-6 border-t border-[#23261F] pt-5">
          <div className="text-sm text-[#C9CBC3]">Stresstest: das heutige Depot in vergangenen Krisen</div>
          {s.stressTests.map(t => (
            <div key={t.key} className="mt-4">
              <div className="flex justify-between gap-3 text-sm">
                <span>{t.label}</span>
                <span className="tabular-nums" style={MONO}>
                  {formatSignedPercent(t.portfolioReturnPct)} <span className="text-[#9A9C94]">({formatSignedPercent(t.marketReturnPct)})</span>
                </span>
              </div>
              <div className="mt-2 h-1.5 rounded bg-[#23261F]">
                <div className="h-1.5 rounded bg-[#ECEDE8]" style={{ width: width(t.portfolioReturnPct) }} />
              </div>
              <div className="mt-1 h-1.5 rounded bg-[#23261F]">
                <div className="h-1.5 rounded bg-[#5A5D55]" style={{ width: width(t.marketReturnPct) }} />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="mt-5 border-t border-[#23261F] pt-4 text-sm">
        <Link href="/depot#beispiel" className="inline-flex items-center gap-1 text-[#ECEDE8] underline-offset-4 hover:underline">
          Ganze Beispielanalyse mit Monte Carlo <ArrowRightIcon className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  )
}
