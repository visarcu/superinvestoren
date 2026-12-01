// src/components/stock/StockKpiStrip.tsx
// Die wichtigsten Kennzahlen in einer flachen Leiste direkt unter den Tabs.
// Jede Zelle ist gleich gebaut: Bezeichnung, Wert, eine Zeile Einordnung.
// Ohne Premium zeigen gesperrte Zellen ein Schloss mit Verweis auf die Preise.
'use client'

import React from 'react'
import Link from 'next/link'
import { LockClosedIcon } from '@heroicons/react/24/solid'
import { FourMark } from './Marks'
import './stock.css'

export interface KpiCell {
  key: string
  label: string
  /** Fertig formatierter Wert */
  value?: string | null
  /** Eine Zeile Einordnung unter dem Wert */
  sub?: string | null
  /** Lage in einer Spanne von 0 bis 1 statt eines Werts (52 Wochen) */
  range?: { position: number; description: string } | null
  /** Nur mit Premium sichtbar */
  locked?: boolean
  /** Am Handy doppelt breit */
  wide?: boolean
  /** Längere Erklärung, erscheint beim Überfahren */
  title?: string
  /** Vierfeld-Zeichen vor dem Wert, Zahl der gefüllten Felder (Score in Vierteln) */
  mark?: number
  /** Nur in der schmalen Ansicht; auf breiten Schirmen steht der Wert im Kopf */
  narrowOnly?: boolean
}

export default function StockKpiStrip({ cells }: { cells: KpiCell[] }) {
  return (
    <div className="st-cq">
      <section className="st-card st-kpis" aria-label="Wichtigste Kennzahlen">
        {cells.map(cell => (
          <div key={cell.key} className={`st-kpi ${cell.wide ? 'st-kpi--wide' : ''} ${cell.narrowOnly ? 'st-kpi--narrow' : ''}`} title={cell.title}>
            <div className="st-kpi-l">{cell.label}</div>
            {cell.locked ? (
              <Link
                href="/pricing"
                className="st-kpi-v inline-flex items-center gap-1.5 !font-medium text-theme-muted transition-colors hover:text-theme-primary"
                title="Mit Premium sichtbar"
              >
                <LockClosedIcon className="h-3 w-3" />
                <span className="text-xs">Premium</span>
              </Link>
            ) : cell.range ? (
              <div className="st-rangebar" role="img" aria-label={cell.range.description}>
                <i style={{ left: `${(Math.max(0, Math.min(1, cell.range.position)) * 100).toFixed(1)}%` }} />
              </div>
            ) : (
              <div className="st-kpi-v st-num">
                {cell.mark != null && cell.value ? <span className="mr-1.5 inline-block align-[-1px]"><FourMark filled={cell.mark} size={11} on="var(--color-text-primary)" /></span> : null}
                {cell.value ?? '–'}
              </div>
            )}
            {!cell.locked && cell.sub ? <div className="st-kpi-s">{cell.sub}</div> : null}
          </div>
        ))}
      </section>
    </div>
  )
}
