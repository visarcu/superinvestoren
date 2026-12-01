'use client'

// Das eigene Depot als Stadt: dieselbe Szene wie auf Startseite und Depot-Landingpage
// (dort verspricht der freie Bauplatz "Importiere dein Depot und es wächst hier").
// Jede Position ist ein Turm, ein Stockwerk steht in der Regel für ein Prozent der gezeigten
// Summe (Ausnahmen siehe floorScale). Die drei größten Positionen stehen auf den Feldern des Logos.
//
// Gezeichnet wird in components/landing/skyline/engine. Die Komponente wird von
// PortfolioAllocation erst im Browser nachgeladen.

import { useEffect, useRef, useState } from 'react'
import { Skyline, type SkylineHit } from '@/components/landing/skyline/engine'
import { FOOT, PLAN, cityFromWeights } from '@/components/landing/skyline/plan'
import { SkylineTip, de, labelFactory, placeTip, type TipContent } from '@/components/landing/skyline/shared'

export interface DepotCityTower {
  symbol: string
  name: string
  /** Anteil in Prozent */
  percent: number
  value: number
}

interface DepotCityProps {
  /** Positionen, größte zuerst */
  towers: DepotCityTower[]
  formatCurrency: (amount: number) => string
  /** Position unter dem Zeiger (Stelle in `towers`) oder null */
  onHover?: (index: number | null) => void
  /** Maßstab der gezeichneten Stadt in Prozent je Stockwerk, für die Legende */
  onScale?: (percentPerFloor: number) => void
}

const createLabel = labelFactory('dark')

/**
 * Prozent je Stockwerk. Üblich ist 1. Zwei Sonderfälle bekommen einen anderen Maßstab,
 * damit die Stadt in die Karte passt:
 * - wenige, sehr große Positionen: eine einzige Position wäre sonst eine Nadel aus 100 Stockwerken
 * - viele gleich kleine Positionen: sonst ein flaches Feld aus zwei, drei Stockwerken
 */
function floorScale(percents: number[]): number {
  const max = percents[0] ?? 0
  if (max <= 0) return 1
  if (max < 4) return 0.25
  if (max < 8) return 0.5
  // Breite der Stadt: der äußerste bebaute Platz, so wie die Kamera in der Engine rechnet
  const city = cityFromWeights(percents)
  let radius = 2.2
  city.symAt.forEach((sym, plot) => {
    if (sym >= 0) radius = Math.max(radius, PLAN.plots[plot].r + FOOT * 0.75)
  })
  // Der höchste Turm soll höchstens etwas höher sein, als die Stadt breit ist
  return Math.max(1, Math.ceil(max / (11 * radius)))
}

const scaleInWords = (scale: number) =>
  scale >= 1 ? `ein Stockwerk steht für ${scale === 1 ? 'ein' : scale} Prozent` : `${Math.round(1 / scale)} Stockwerke stehen für ein Prozent`

export default function DepotCity({ towers, formatCurrency, onHover, onScale }: DepotCityProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<Skyline | null>(null)
  const [tip, setTip] = useState<TipContent | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const scale = floorScale(towers.map(t => t.percent))
  // Aktuelle Werte für die Rückrufe der Szene, ohne sie neu aufzubauen
  const live = useRef({ towers, formatCurrency, onHover, onScale, scale })
  live.current = { towers, formatCurrency, onHover, onScale, scale }

  useEffect(() => {
    const box = boxRef.current
    const canvas = canvasRef.current
    const labels = labelsRef.current
    if (!box || !canvas || !labels) return

    const towerAt = (hit: SkylineHit | null) => (!hit || hit.yours || hit.ground ? -1 : engine.city.symAt[hit.plot])

    const engine = new Skyline(box, canvas, labels, {
      // Die Karte ist schmal: immer die mittige Ansicht, nie die breite mit Platz für Text daneben
      wideQuery: '(min-width: 100000px)',
      // Engerer Bildwinkel als auf den Landingpages: in der kleinen Karte soll die Stadt das Bild füllen
      fov: 24,
      // Die Kamera richtet sich nach dem Kasten. Über dem höchsten Turm bleibt Platz für sein Schild:
      // ohne das verschwand bei einer dominanten Position genau das Schild der größten.
      fitBox: { labelRoom: 46 },
      // Beschriftet sind die drei größten, dieselben, deren Balken in der Liste hervorgehoben sind
      labels: 3,
      yoursAmt: 0,
      createLabel,
      labelText: (city, plot) => {
        const t = live.current.towers[city.symAt[plot]]
        return [t?.symbol ?? '', t ? `${de(t.percent)} %` : '']
      },
      onHover: (hit, pointer, changed) => {
        if (changed) {
          const index = towerAt(hit)
          const t = index >= 0 ? live.current.towers[index] : null
          setTip(t ? { title: t.name, tag: t.symbol, lines: [{ mono: `${de(t.percent)} %`, text: `, ${live.current.formatCurrency(t.value)}` }] } : null)
          live.current.onHover?.(t ? index : null)
        }
        placeTip(tipRef.current, box.parentElement, pointer)
      },
    })
    if (!engine.ok) {
      setUnsupported(true)
      return
    }
    engineRef.current = engine
    engine.setCity(cityFromWeights(live.current.towers.map(t => t.percent / live.current.scale)), { instant: true })
    engine.grow()
    engine.start()
    live.current.onScale?.(live.current.scale)
    return () => {
      engine.destroy()
      engineRef.current = null
    }
  }, [])

  // Anderes Depot oder andere Gewichte (Cash dazu/weg): die Stadt baut um
  const signature = towers.map(t => `${t.symbol}:${t.percent.toFixed(2)}`).join('|')
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (!engineRef.current) return
    engineRef.current.setCity(cityFromWeights(live.current.towers.map(t => t.percent / live.current.scale)), { fast: true })
    live.current.onScale?.(live.current.scale)
  }, [signature])

  if (unsupported) return null

  const top = towers[0]

  return (
    <div className="relative">
      <div ref={boxRef} className="relative h-[250px] overflow-hidden rounded-lg sm:h-[300px]">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={
            top
              ? `Dein Depot als Stadt: jede Position ist ein Turm, ${scaleInWords(scale)}. Größte Position: ${top.name} mit ${de(top.percent)} Prozent.`
              : 'Dein Depot als Stadt'
          }
          className="absolute inset-0 block h-full w-full touch-pan-y"
        />
        <div ref={labelsRef} className="pointer-events-none absolute inset-0 z-[1] overflow-hidden" />
        {/* Ränder der Szene laufen in die Farbe der Karte aus */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, var(--color-bg-card) 0%, transparent 14%, transparent 80%, var(--color-bg-card) 100%), linear-gradient(90deg, var(--color-bg-card) 0%, transparent 16%, transparent 84%, var(--color-bg-card) 100%)',
          }}
        />
      </div>
      <SkylineTip ref={tipRef} tip={tip} theme="dark" />
    </div>
  )
}
