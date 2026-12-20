// src/components/chart-builder/CompareTable.tsx
// Werte unter dem Chart: je Reihe Start, letzter Wert, Veränderung und
// Wachstumsrate über den Zeitraum, oder alle Werte je Periode. Zugleich die
// Tabellenansicht des Charts (Farbe trägt hier keine Bedeutung allein).
'use client'

import React, { useEffect, useRef, useState } from 'react'
import { formatChange, formatValue, seriesStats, type ChartView } from './dataProcessing'
import { Swatch } from './CompareChart'
import { pct } from '@/components/stock/format'
import type { SeriesView } from './dataProcessing'

/** Grün und Rot nur, wo mehr auch besser ist: nicht bei Bewertung, Schulden, Investitionen, Aktienzahl */
const NEUTRAL = new Set(['capex', 'totalDebt', 'cash', 'sharesOutstanding'])
const goodWhenUp = (s: SeriesView) => !NEUTRAL.has(s.metricKey) && (s.def.category !== 'valuation' || s.metricKey === 'marketCap')

function SeriesName({ ticker, label, slot, styleIndex, mark }: { ticker: string; label: string; slot: number; styleIndex: number; mark: 'bar' | 'line' }) {
  return (
    <span className="cmp-sname">
      <Swatch slot={slot} styleIndex={styleIndex} mark={mark} />
      <b>{ticker}</b>
      <span>{label}</span>
    </span>
  )
}

export default function CompareTable({ view }: { view: ChartView }) {
  const [tab, setTab] = useState<'summary' | 'all'>('summary')
  const wrapRef = useRef<HTMLDivElement>(null)
  const showAll = tab === 'all' && !view.daily

  // Alle Werte: an den rechten Rand, dort steht die jüngste Periode
  useEffect(() => {
    if (showAll && wrapRef.current) wrapRef.current.scrollLeft = wrapRef.current.scrollWidth
  }, [showAll, view])

  if (view.series.length === 0 || view.axis.length === 0) return null
  const first = view.axis[0]?.label
  const last = view.axis[view.axis.length - 1]?.label

  return (
    <section className="st-card" aria-label="Werte">
      <div className="cmp-thead">
        <h2>Werte</h2>
        <span>{first} bis {last}</span>
        {!view.daily && (
          <div className="st-seg" role="group" aria-label="Tabelle">
            <button type="button" aria-pressed={tab === 'summary'} onClick={() => setTab('summary')}>Übersicht</button>
            <button type="button" aria-pressed={tab === 'all'} onClick={() => setTab('all')}>Alle Werte</button>
          </div>
        )}
      </div>
      <div className="st-tablewrap" ref={wrapRef}>
        {showAll ? (
          <table className="st-nums">
            <thead>
              <tr>
                <th scope="col">Reihe</th>
                {view.axis.map(p => <th key={p.key} scope="col">{p.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {view.series.map(s => (
                <tr key={s.id}>
                  <th scope="row" style={{ fontWeight: 400 }}>
                    <SeriesName ticker={s.ticker} label={s.def.label} slot={s.colorSlot} styleIndex={s.styleIndex} mark={s.mark} />
                  </th>
                  {s.raw.map((v, i) => (
                    <td key={view.axis[i].key} className="st-num">{formatValue(v, s.def.unit, s.symbol)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="st-nums cmp-stats">
            <thead>
              <tr>
                <th scope="col">Reihe</th>
                <th scope="col">Start</th>
                <th scope="col">Zuletzt</th>
                <th scope="col">Veränderung</th>
                <th scope="col" title="Durchschnittliches Wachstum je Jahr">je Jahr</th>
                <th scope="col">Tief</th>
                <th scope="col">Hoch</th>
                <th scope="col">Schnitt</th>
              </tr>
            </thead>
            <tbody>
              {view.series.map(s => {
                const stats = seriesStats(view, s)
                const unit = s.def.unit
                const tone = (value: number | null) =>
                  !goodWhenUp(s) || value == null || value === 0 ? '' : value > 0 ? 'st-up' : 'st-down'
                return (
                  <tr key={s.id}>
                    <th scope="row" style={{ fontWeight: 400 }}>
                      <SeriesName ticker={s.ticker} label={s.def.label} slot={s.colorSlot} styleIndex={s.styleIndex} mark={s.mark} />
                    </th>
                    {stats ? (
                      <>
                        <td className="st-num">
                          {formatValue(stats.first, unit, s.symbol)}
                          <div className="text-[11px] text-theme-muted" style={{ fontFamily: 'var(--font-sans, inherit)', wordSpacing: 'normal' }}>{view.axis[stats.firstIndex]?.label}</div>
                        </td>
                        <td className="st-num" style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>
                          {formatValue(stats.last, unit, s.symbol)}
                          <div className="text-[11px] text-theme-muted" style={{ fontFamily: 'var(--font-sans, inherit)', fontWeight: 400, wordSpacing: 'normal' }}>{view.axis[stats.lastIndex]?.label}</div>
                        </td>
                        <td className={`st-num ${tone(stats.change)}`}>{formatChange(stats.change, unit)}</td>
                        <td className={`st-num ${tone(stats.cagr)}`}>{stats.cagr == null ? '–' : pct(stats.cagr, 1, true)}</td>
                        <td className="st-num">{formatValue(stats.min, unit, s.symbol)}</td>
                        <td className="st-num">{formatValue(stats.max, unit, s.symbol)}</td>
                        <td className="st-num cmp-muted">{formatValue(stats.avg, unit, s.symbol)}</td>
                      </>
                    ) : (
                      <td colSpan={7} className="cmp-muted" style={{ textAlign: 'left', fontFamily: 'var(--font-sans, inherit)' }}>{s.missing ?? 'keine Daten'}</td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
