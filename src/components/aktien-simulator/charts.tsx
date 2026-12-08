// Charts des Aktien-Simulators als schlichtes SVG (wie MonteCarloFanChart):
// Verlauf einer Aktie auf logarithmischer Skala vor einem blassen Fächer und
// ein Histogramm der Depot-Renditen. Breite wird gemessen, damit die Schrift
// auf dem Handy lesbar bleibt.
// Gezeichnet für helles Papier wie auf /depot (helle Karte), der Hinweis beim
// Zeigen ist eine dunkle Karte.
'use client'

import React, { useMemo, useRef, useState } from 'react'
import { GRUEN, ROT, formatEuro, formatEuroAchse, formatGanzzahl, formatRendite, useBreite } from './shared'

const ACHSE = 'fill-[#5A5C55] text-[11px]'
const RASTER = 'stroke-[#D9DBD2]'
const TINTE = '#111210'
const TOOLTIP = 'pointer-events-none absolute rounded-lg bg-[#161814] px-3 py-2 text-xs shadow-[0_12px_24px_-12px_rgba(17,18,16,0.5)]'

// — Verlauf (log) —

export function VerlaufChart({
  faecher,
  auswahl,
}: {
  /** Blasse Hintergrund-Verläufe, je ein Wert pro Jahr ab Jahr 0 */
  faecher: number[][]
  /** farbe: Linie auf hellem Grund, farbeDunkel: Strich im dunklen Hinweis */
  auswahl: { verlauf: number[]; farbe: string; farbeDunkel?: string; titel: string } | null
}) {
  const box = useRef<HTMLDivElement>(null)
  const breite = useBreite(box)
  const hoehe = breite < 520 ? 230 : 270
  const [jahrHover, setJahrHover] = useState<number | null>(null)

  const jahre = (faecher[0]?.length ?? 31) - 1
  const pad = { l: 62, r: 14, t: 12, b: 28 }
  const plotB = breite - pad.l - pad.r
  const plotH = hoehe - pad.t - pad.b

  const median = useMemo(
    () =>
      Array.from({ length: jahre + 1 }, (_, j) => {
        const werte = faecher.map(v => v[j]).sort((a, b) => a - b)
        const m = werte.length / 2
        return werte.length % 2 ? werte[Math.floor(m)] : (werte[m - 1] + werte[m]) / 2
      }),
    [faecher, jahre],
  )

  // Zehnerpotenzen, die alle Werte und die 1-€-Linie enthalten
  const [lo, hi] = useMemo(() => {
    let min = 1
    let max = 1
    for (const verlauf of auswahl ? [...faecher, auswahl.verlauf] : faecher) {
      for (const v of verlauf) {
        if (v > 0 && v < min) min = v
        if (v > max) max = v
      }
    }
    return [Math.min(-1, Math.floor(Math.log10(min))), Math.max(1, Math.ceil(Math.log10(max)))]
  }, [faecher, auswahl])

  const x = (jahr: number) => pad.l + (jahr / jahre) * plotB
  const y = (wert: number) => pad.t + ((hi - Math.log10(Math.max(wert, 10 ** lo))) / (hi - lo)) * plotH
  const pfad = (verlauf: number[]) =>
    verlauf.map((v, j) => `${j ? 'L' : 'M'}${x(j).toFixed(1)},${y(v).toFixed(1)}`).join('')

  const faecherPfade = useMemo(
    () => faecher.map(pfad),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [faecher, breite, hoehe, lo, hi],
  )

  const dekaden = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
  const jahrTicks = Array.from({ length: Math.floor(jahre / 5) + 1 }, (_, i) => i * 5)

  function zeiger(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const jahr = Math.round(((event.clientX - rect.left - pad.l) / plotB) * jahre)
    setJahrHover(Math.min(jahre, Math.max(0, jahr)))
  }

  const tooltipLinks = jahrHover !== null && x(jahrHover) > breite / 2

  return (
    <div ref={box} className="relative w-full select-none">
      <svg
        width={breite}
        height={hoehe}
        className="block touch-pan-y"
        role="img"
        aria-label={
          auswahl
            ? `${auswahl.titel}: Verlauf von 1 € über ${jahre} Jahre, endet bei ${formatEuro(auswahl.verlauf[jahre])}`
            : `Verläufe von ${faecher.length} Aktien über ${jahre} Jahre`
        }
        onPointerMove={zeiger}
        onPointerDown={zeiger}
        onPointerLeave={() => setJahrHover(null)}
      >
        {dekaden.map(k => (
          <g key={k}>
            <line x1={pad.l} x2={breite - pad.r} y1={y(10 ** k)} y2={y(10 ** k)} className={RASTER} strokeWidth={1} />
            <text x={pad.l - 8} y={y(10 ** k) + 4} textAnchor="end" className={k === 0 ? 'fill-[#111210] text-[11px] font-medium' : ACHSE}>
              {formatEuroAchse(10 ** k)}
            </text>
          </g>
        ))}
        {jahrTicks.map(j => (
          <text key={j} x={x(j)} y={hoehe - 8} textAnchor="middle" className={ACHSE}>
            {j === 0 ? 'Start' : `${j} J.`}
          </text>
        ))}

        {faecherPfade.map((d, i) => (
          <path key={i} d={d} fill="none" stroke="rgba(17,18,16,0.10)" strokeWidth={1} />
        ))}

        <line x1={pad.l} x2={breite - pad.r} y1={y(1)} y2={y(1)} stroke="#8A8C84" strokeDasharray="5 4" strokeWidth={1.25} />

        {auswahl && (
          <path d={pfad(auswahl.verlauf)} fill="none" stroke={auswahl.farbe} strokeWidth={2.25} strokeLinejoin="round" />
        )}

        {jahrHover !== null && (
          <g pointerEvents="none">
            <line x1={x(jahrHover)} x2={x(jahrHover)} y1={pad.t} y2={pad.t + plotH} stroke="rgba(17,18,16,0.25)" strokeWidth={1} />
            {auswahl && (
              <circle cx={x(jahrHover)} cy={y(auswahl.verlauf[jahrHover])} r={4.5} fill={auswahl.farbe} stroke="#F6F7F2" strokeWidth={2} />
            )}
          </g>
        )}
      </svg>

      {jahrHover !== null && (
        <div
          className={`top-2 ${TOOLTIP}`}
          style={tooltipLinks ? { right: breite - x(jahrHover) + 10 } : { left: x(jahrHover) + 10 }}
        >
          <div className="text-[#9A9C94]">{jahrHover === 0 ? 'Start' : `Nach ${jahrHover} ${jahrHover === 1 ? 'Jahr' : 'Jahren'}`}</div>
          {auswahl && (
            <div className="mt-1 flex items-center gap-2">
              <span className="inline-block h-0.5 w-3 rounded-full" style={{ backgroundColor: auswahl.farbeDunkel ?? auswahl.farbe }} />
              <span className="font-[family-name:var(--font-mono)] tabular-nums font-semibold text-[#ECEDE8]">{formatEuro(auswahl.verlauf[jahrHover])}</span>
              <span className="text-[#9A9C94]">{auswahl.titel}</span>
            </div>
          )}
          <div className="mt-1 flex items-center gap-2">
            <span className="inline-block h-0.5 w-3 rounded-full bg-[#5A5C55]" />
            <span className="font-[family-name:var(--font-mono)] tabular-nums text-[#C9CBC3]">{formatEuro(median[jahrHover])}</span>
            <span className="text-[#9A9C94]">Median der {faecher.length} blassen Linien</span>
          </div>
        </div>
      )}
    </div>
  )
}

// — Histogramm der Depot-Renditen —

function schrittweite(spanne: number, ziel: number): number {
  const roh = spanne / ziel
  for (const s of [0.0025, 0.005, 0.01, 0.02, 0.025, 0.05, 0.1]) if (s >= roh) return s
  return 0.2
}

export function RenditeHistogramm({
  renditen,
  markt,
  wurf,
}: {
  /** Rendite p.a. je Depot (0,05 = 5 %) */
  renditen: Float64Array
  markt: number
  /** Rendite des zuletzt einzeln gewürfelten Depots */
  wurf: number | null
}) {
  const box = useRef<HTMLDivElement>(null)
  const breite = useBreite(box)
  const hoehe = breite < 520 ? 200 : 230
  const [hover, setHover] = useState<number | null>(null)
  const pad = { l: 40, r: 14, t: 26, b: 28 }
  const plotB = breite - pad.l - pad.r
  const plotH = hoehe - pad.t - pad.b

  const bins = useMemo(() => {
    let min = markt
    let max = markt
    for (const r of renditen) {
      if (r < min) min = r
      if (r > max) max = r
    }
    if (wurf !== null) {
      min = Math.min(min, wurf)
      max = Math.max(max, wurf)
    }
    const schritt = schrittweite(max - min || 0.01, breite < 520 ? 24 : 36)
    const start = Math.floor(min / schritt) * schritt
    const anzahl = Math.max(1, Math.ceil((max - start) / schritt + 1e-9))
    const zaehler = new Array<number>(anzahl).fill(0)
    for (const r of renditen) zaehler[Math.min(anzahl - 1, Math.floor((r - start) / schritt + 1e-9))]++
    return { start, schritt, zaehler, ende: start + anzahl * schritt }
  }, [renditen, markt, wurf, breite])

  const maxZahl = Math.max(...bins.zaehler)
  const x = (r: number) => pad.l + ((r - bins.start) / (bins.ende - bins.start)) * plotB
  const y = (n: number) => pad.t + plotH - (n / maxZahl) * plotH
  const balkenB = plotB / bins.zaehler.length

  const xSchritt = schrittweite(bins.ende - bins.start, breite < 520 ? 4 : 7)
  const xTicks: number[] = []
  for (let t = Math.ceil(bins.start / xSchritt) * xSchritt; t <= bins.ende + 1e-9; t += xSchritt) xTicks.push(t)
  const yTicks = [0, Math.round(maxZahl / 2), maxZahl].filter((v, i, a) => a.indexOf(v) === i)

  function zeiger(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const i = Math.floor((event.clientX - rect.left - pad.l) / balkenB)
    setHover(i >= 0 && i < bins.zaehler.length ? i : null)
  }

  const balken = (i: number, n: number) => {
    const links = pad.l + i * balkenB + 1
    const b = Math.max(1, balkenB - 2)
    const oben = y(n)
    const unten = pad.t + plotH
    const r = Math.min(4, b / 2, unten - oben)
    return `M${links},${unten}V${oben + r}Q${links},${oben} ${links + r},${oben}H${links + b - r}Q${links + b},${oben} ${links + b},${oben + r}V${unten}Z`
  }

  const hoverVon = hover !== null ? bins.start + hover * bins.schritt : 0
  const tooltipLinks = hover !== null && pad.l + hover * balkenB > breite / 2

  return (
    <div ref={box} className="relative w-full select-none">
      <svg
        width={breite}
        height={hoehe}
        className="block touch-pan-y"
        role="img"
        aria-label={`Verteilung der Rendite pro Jahr von ${formatGanzzahl(renditen.length)} gewürfelten Depots, Markt bei ${formatRendite(markt)}`}
        onPointerMove={zeiger}
        onPointerDown={zeiger}
        onPointerLeave={() => setHover(null)}
      >
        {yTicks.map(n => (
          <g key={n}>
            <line x1={pad.l} x2={breite - pad.r} y1={y(n)} y2={y(n)} className={RASTER} strokeWidth={1} />
            <text x={pad.l - 6} y={y(n) + 4} textAnchor="end" className={ACHSE}>
              {formatGanzzahl(n)}
            </text>
          </g>
        ))}
        {xTicks.map(t => (
          <text key={t} x={x(t)} y={hoehe - 8} textAnchor="middle" className={ACHSE}>
            {formatRendite(t, xSchritt < 0.01 ? 1 : 0)}
          </text>
        ))}

        {bins.zaehler.map((n, i) =>
          n > 0 ? (
            <path
              key={i}
              d={balken(i, n)}
              fill={bins.start + (i + 0.5) * bins.schritt < markt ? ROT : GRUEN}
              opacity={hover === null || hover === i ? 0.9 : 0.45}
            />
          ) : null,
        )}

        <line x1={x(markt)} x2={x(markt)} y1={pad.t - 6} y2={pad.t + plotH} stroke={TINTE} strokeDasharray="4 3" strokeWidth={1.5} />
        <text
          x={x(markt)}
          y={pad.t - 10}
          textAnchor={x(markt) > breite - 90 ? 'end' : x(markt) < pad.l + 60 ? 'start' : 'middle'}
          className="fill-[#111210] text-[11px] font-medium"
        >
          Markt {formatRendite(markt)}
        </text>

        {wurf !== null && (
          <g>
            <line x1={x(wurf)} x2={x(wurf)} y1={pad.t + plotH - 14} y2={pad.t + plotH + 4} stroke={TINTE} strokeWidth={2} />
            <circle cx={x(wurf)} cy={pad.t + plotH - 16} r={3.5} fill={TINTE} stroke="#F6F7F2" strokeWidth={1.5} />
          </g>
        )}
      </svg>

      {hover !== null && (
        <div
          className={`top-6 ${TOOLTIP}`}
          style={tooltipLinks ? { right: breite - (pad.l + hover * balkenB) + 6 } : { left: pad.l + (hover + 1) * balkenB + 6 }}
        >
          <div className="font-[family-name:var(--font-mono)] tabular-nums font-semibold text-[#ECEDE8]">{formatGanzzahl(bins.zaehler[hover])} Depots</div>
          <div className="mt-0.5 text-[#9A9C94]">
            {formatRendite(hoverVon)} bis {formatRendite(hoverVon + bins.schritt)} pro Jahr
          </div>
        </div>
      )}
    </div>
  )
}
