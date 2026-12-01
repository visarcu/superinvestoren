// src/components/portfolio/PortfolioAllocation.tsx
// Allokation des Depots: oben das Depot als Stadt (ein Turm je Position, in der Regel ein
// Stockwerk je Prozent), darunter die Liste mit einem Balken je Position. Optional mit Cash.
'use client'

import React, { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import type { DepotCityTower } from '@/components/portfolio/DepotCity'
import type { Holding } from '@/hooks/usePortfolio'
import { formatDecimal } from '@/lib/displayFormat'

interface PortfolioAllocationProps {
  holdings: Holding[]
  cashPosition: number
  totalValue: number
  formatCurrency: (amount: number) => string
  includeCash: boolean
}

/** So viele Positionen stehen einzeln in der Liste, der Rest wird zu "Andere" gebündelt */
const TOP_N = 11
/** Ab diesem Anteil (in Prozent) steht eine Position als Turm in der Stadt */
const MIN_TOWER_PERCENT = 0.5
const MAX_TOWERS = 40

// Die Szene (WebGL) kommt erst im Browser dazu. Bis dahin hält ein Platzhalter die Höhe.
const DepotCity = dynamic(() => import('@/components/portfolio/DepotCity'), {
  ssr: false,
  loading: () => <div aria-hidden className="h-[250px] sm:h-[300px]" />,
})

/** Legende zum Maßstab der Stadt (Prozent je Stockwerk, siehe floorScale in DepotCity) */
const floorLegend = (scale: number) => (scale >= 1 ? `1 Stockwerk = ${scale} %` : `${Math.round(1 / scale)} Stockwerke = 1 %`)

interface Row {
  name: string
  symbol: string
  value: number
  percent: number
  isCash?: boolean
  isOther?: boolean
}

export default function PortfolioAllocation({ holdings, cashPosition, formatCurrency, includeCash }: PortfolioAllocationProps) {
  // Position unter dem Zeiger in der Stadt: die Zeile in der Liste wird hervorgehoben
  const [hoveredSymbol, setHoveredSymbol] = useState<string | null>(null)
  // "Alle anzeigen" klappt die gebündelten Positionen in der Liste auf
  const [showAll, setShowAll] = useState(false)
  // Maßstab, den die Stadt gewählt hat. null, solange sie nicht gezeichnet ist.
  const [scale, setScale] = useState<number | null>(null)
  const positionCount = holdings.filter(h => h.value > 0).length

  const { rows, restRows, towers, total } = useMemo(() => {
    const stockValue = holdings.reduce((s, h) => s + h.value, 0)
    const denominator = includeCash ? stockValue + Math.max(0, cashPosition) : stockValue
    if (denominator <= 0) return { rows: [] as Row[], restRows: [] as Row[], towers: [] as DepotCityTower[], total: 0 }

    const sorted = [...holdings].filter(h => h.value > 0).sort((a, b) => b.value - a.value)
    const toRow = (h: Holding): Row => ({ name: h.name || h.symbol, symbol: h.symbol, value: h.value, percent: (h.value / denominator) * 100 })

    const top = sorted.slice(0, TOP_N).map(toRow)
    const rest = sorted.slice(TOP_N).map(toRow)
    const restValue = rest.reduce((s, r) => s + r.value, 0)

    const rows: Row[] = [...top]
    if (restValue > 0) {
      rows.push({ name: `${rest.length} weitere Positionen`, symbol: '...', value: restValue, percent: (restValue / denominator) * 100, isOther: true })
    }
    const cash = includeCash && cashPosition > 0 ? cashPosition : 0
    if (cash > 0) rows.push({ name: 'Cash', symbol: 'CASH', value: cash, percent: (cash / denominator) * 100, isCash: true })

    // Die Stadt zeigt jede Position einzeln, auch die in der Liste gebündelten
    const towers: DepotCityTower[] = sorted
      .map(toRow)
      .filter(r => r.percent >= MIN_TOWER_PERCENT)
      .slice(0, MAX_TOWERS)
      .map(({ symbol, name, percent, value }) => ({ symbol, name, percent, value }))

    return { rows, restRows: rest, towers, total: stockValue + cash }
  }, [holdings, cashPosition, includeCash])

  // Liste: aufgeklappt statt "Andere" jede Einzelposition
  const listRows = useMemo(() => rows.flatMap(row => (row.isOther && showAll ? restRows : [row])), [rows, restRows, showAll])

  if (rows.length === 0) {
    return <div className="flex items-center justify-center py-12 text-sm text-neutral-500">Noch keine Positionen für die Allokation vorhanden.</div>
  }

  const maxPercent = Math.max(...rows.filter(r => !r.isOther).map(r => r.percent), 1)

  return (
    <div>
      {towers.length > 0 && (
        <DepotCity
          towers={towers}
          formatCurrency={formatCurrency}
          onHover={index => setHoveredSymbol(index === null ? null : (towers[index]?.symbol ?? null))}
          onScale={setScale}
        />
      )}

      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-2 text-[11px] text-theme-muted">
        <span>
          {includeCash ? 'Gesamtwert' : 'Wertpapiere'}{' '}
          <span className="font-medium tabular-nums text-theme-primary">{formatCurrency(total)}</span>
          {' · '}
          {positionCount} {positionCount === 1 ? 'Position' : 'Positionen'}
        </span>
        {towers.length > 0 && scale !== null && <span>{floorLegend(scale)}</span>}
      </div>

      <div className="mt-3 min-w-0">
        <div className={showAll ? 'max-h-[420px] overflow-y-auto pr-1' : ''}>
          {listRows.map((row, i) => {
            const single = !row.isCash && !row.isOther
            return (
              <div
                key={row.symbol + i}
                className={`flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors ${
                  single && hoveredSymbol === row.symbol ? 'bg-theme-hover' : 'hover:bg-theme-hover'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="w-4 shrink-0 text-right text-[10px] tabular-nums text-theme-muted">{single ? i + 1 : ''}</span>
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-medium text-theme-primary">
                      {row.isCash ? 'Cash' : row.isOther ? `Andere (${restRows.length})` : row.symbol}
                    </p>
                    {single && <p className="truncate text-[10px] text-theme-muted">{row.name}</p>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {/* Balken im Verhältnis zur größten Position */}
                  <span aria-hidden className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-white/[0.06] sm:block lg:w-20">
                    <span
                      className={`block h-full rounded-full ${single ? (i < 3 ? '' : 'bg-white/35') : 'bg-white/20'}`}
                      // Die drei größten in der Textfarbe (wie die drei Felder des Logos in der Stadt)
                      style={{ width: `${Math.max(3, Math.min(100, (row.percent / maxPercent) * 100))}%`, backgroundColor: single && i < 3 ? 'var(--color-text-primary)' : undefined }}
                    />
                  </span>
                  <div className="w-[84px] text-right">
                    <p className="text-[12px] font-medium tabular-nums text-theme-primary">{formatDecimal(row.percent, 1)} %</p>
                    <p className="text-[10px] tabular-nums text-theme-muted">{formatCurrency(row.value)}</p>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        {restRows.length > 0 && (
          <button
            onClick={() => setShowAll(v => !v)}
            className="mt-1 w-full rounded-lg px-2 py-1.5 text-left text-[11px] text-theme-muted transition-colors hover:bg-theme-hover hover:text-theme-primary focus:outline-none"
          >
            {showAll ? 'Weniger anzeigen' : `Alle ${positionCount} Positionen anzeigen`}
          </button>
        )}
      </div>
    </div>
  )
}
