// Verlauf des Altersvorsorgedepots gegen den freien ETF-Sparplan als schlichtes
// SVG (wie die Charts des Aktien-Simulators). Werte vor Steuern, je Jahresende.
'use client'

import React, { useRef, useState } from 'react'
import type { AvJahr } from '@/lib/avDepot'
import { useBreite } from '@/components/aktien-simulator/shared'
import { AV_FARBE, ETF_FARBE, euro } from './format'

const ACHSE = 'fill-neutral-500 text-[11px]'
const RASTER = 'stroke-neutral-800'

/** Runde Obergrenze und Schrittweite für vier bis fünf Rasterlinien */
function achse(max: number): { oben: number; schritt: number } {
  const roh = Math.max(max, 1) / 4
  const potenz = 10 ** Math.floor(Math.log10(roh))
  const schritt = [1, 2, 2.5, 5, 10].map(f => f * potenz).find(s => s >= roh) ?? roh
  return { oben: Math.ceil(max / schritt) * schritt, schritt }
}

function kurz(wert: number): string {
  if (wert >= 1_000_000) return `${(wert / 1_000_000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio. €`
  if (wert >= 1000) return `${(wert / 1000).toLocaleString('de-DE', { maximumFractionDigits: 0 })} Tsd. €`
  return `${Math.round(wert)} €`
}

export default function AvVerlaufChart({ verlauf, startAlter }: { verlauf: AvJahr[]; startAlter: number }) {
  const box = useRef<HTMLDivElement>(null)
  const breite = useBreite(box)
  const hoehe = breite < 520 ? 230 : 280
  const [hover, setHover] = useState<number | null>(null)

  const pad = { l: 64, r: 14, t: 12, b: 28 }
  const plotB = breite - pad.l - pad.r
  const plotH = hoehe - pad.t - pad.b
  const jahre = verlauf.length

  // Punkt 0 ist der Start mit leerem Depot
  const punkte = [{ jahr: 0, alter: startAlter, av: 0, neben: 0, etf: 0, eingezahlt: 0 }, ...verlauf]
  const max = Math.max(...punkte.map(p => Math.max(p.av + p.neben, p.etf)))
  const { oben, schritt } = achse(max)

  const x = (jahr: number) => pad.l + (jahr / jahre) * plotB
  const y = (wert: number) => pad.t + (1 - wert / oben) * plotH
  const pfad = (wert: (p: AvJahr) => number) => punkte.map((p, i) => `${i ? 'L' : 'M'}${x(p.jahr).toFixed(1)},${y(wert(p)).toFixed(1)}`).join('')

  const linien = Array.from({ length: Math.round(oben / schritt) + 1 }, (_, i) => i * schritt)
  const tickSchritt = jahre <= 12 ? 2 : jahre <= 25 ? 5 : 10
  const ticks = punkte.filter(p => p.jahr === 0 || p.jahr === jahre || (p.jahr % tickSchritt === 0 && jahre - p.jahr >= tickSchritt / 2))

  function zeiger(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const jahr = Math.round(((event.clientX - rect.left - pad.l) / plotB) * jahre)
    setHover(Math.min(jahre, Math.max(0, jahr)))
  }

  const punkt = hover === null ? null : punkte[hover]
  const tooltipLinks = punkt !== null && x(punkt.jahr) > breite / 2
  const ende = punkte[jahre]

  return (
    <div ref={box} className="relative w-full select-none">
      <svg
        width={breite}
        height={hoehe}
        className="block touch-pan-y"
        role="img"
        aria-label={`Depotwert vor Steuern über ${jahre} Jahre: Altersvorsorgedepot ${euro(ende.av + ende.neben)}, freier ETF-Sparplan ${euro(ende.etf)}, eingezahlt ${euro(ende.eingezahlt)}`}
        onPointerMove={zeiger}
        onPointerDown={zeiger}
        onPointerLeave={() => setHover(null)}
      >
        {linien.map(wert => (
          <g key={wert}>
            <line x1={pad.l} x2={breite - pad.r} y1={y(wert)} y2={y(wert)} className={RASTER} strokeWidth={1} />
            <text x={pad.l - 8} y={y(wert) + 4} textAnchor="end" className={ACHSE}>
              {kurz(wert)}
            </text>
          </g>
        ))}
        {ticks.map(p => (
          <text key={p.jahr} x={x(p.jahr)} y={hoehe - 8} textAnchor={p.jahr === 0 ? 'start' : p.jahr === jahre ? 'end' : 'middle'} className={ACHSE}>
            {p.alter} J.
          </text>
        ))}

        <path d={pfad(p => p.eingezahlt)} fill="none" stroke="#6b6b6b" strokeWidth={1.5} strokeDasharray="4 4" />
        <path d={pfad(p => p.etf)} fill="none" stroke={ETF_FARBE} strokeWidth={2} />
        <path d={pfad(p => p.av + p.neben)} fill="none" stroke={AV_FARBE} strokeWidth={2.5} />

        {punkt && (
          <g>
            <line x1={x(punkt.jahr)} x2={x(punkt.jahr)} y1={pad.t} y2={pad.t + plotH} stroke="rgba(255,255,255,0.25)" strokeWidth={1} />
            <circle cx={x(punkt.jahr)} cy={y(punkt.etf)} r={3.5} fill={ETF_FARBE} />
            <circle cx={x(punkt.jahr)} cy={y(punkt.av + punkt.neben)} r={3.5} fill={AV_FARBE} />
          </g>
        )}
      </svg>

      {punkt && (
        <div
          className="pointer-events-none absolute top-2 rounded-lg border border-neutral-700 bg-neutral-900/95 px-3 py-2 text-xs text-neutral-200 shadow-lg"
          style={tooltipLinks ? { right: breite - x(punkt.jahr) + 10 } : { left: x(punkt.jahr) + 10 }}
        >
          <div className="font-medium text-white">Mit {punkt.alter} Jahren</div>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: AV_FARBE }} />
            Altersvorsorgedepot <span className="ml-auto pl-3 font-[family-name:var(--font-mono)] tabular-nums">{euro(punkt.av + punkt.neben)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ETF_FARBE }} />
            Freier Sparplan <span className="ml-auto pl-3 font-[family-name:var(--font-mono)] tabular-nums">{euro(punkt.etf)}</span>
          </div>
          <div className="flex items-center gap-1.5 text-neutral-400">
            <span className="h-2 w-2 rounded-full bg-neutral-500" />
            Eingezahlt <span className="ml-auto pl-3 font-[family-name:var(--font-mono)] tabular-nums">{euro(punkt.eingezahlt)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
