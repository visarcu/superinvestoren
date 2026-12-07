'use client'

// Skyline im Hero eines geteilten Depots (/depot/<token>): das Depot als Stadt bei Tag,
// wie auf der Depot-Landingpage. Jede Position ist ein Turm, die drei größten stehen auf
// den Feldern des Logos. Auf dem freien vierten Feld wächst ein Turm aus Umrissen mit dem
// Schild "+ Dein Depot": der Platz für das Depot des Besuchers.
//
// Anders als beim Musterdepot sind die Gewichte beliebig (eine einzige Position, vierzig
// gleich kleine), deshalb wählt floorScale den Maßstab wie im Workspace.
//
// Gezeichnet wird in components/landing/skyline/engine.

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useDepotEntry } from '@/components/depot/DepotCta'
import { MONO } from '@/components/landing/landingFonts'
import { Skyline, type SkylineHit } from '@/components/landing/skyline/engine'
import { PLAN, cityFromWeights, floorScale } from '@/components/landing/skyline/plan'
import { SkylineTip, de, labelFactory, placeTip, type TipContent } from '@/components/landing/skyline/shared'

export interface SharedDepotTower {
  symbol: string
  name: string
  /** Anteil in Prozent */
  percent: number
  /** Aktienseite, falls es eine gibt */
  href: string | null
}

export interface SharedDepotSkylineProps {
  /** Positionen, größte zuerst */
  towers: SharedDepotTower[]
  /** Alle Positionen des Depots, auch die ohne eigenen Turm */
  positionCount: number
  signupHref: string
}

const createLabel = labelFactory('light')

const scaleLegend = (scale: number) => (scale >= 1 ? `1 Stockwerk = ${scale} % des Depots` : `${Math.round(1 / scale)} Stockwerke = 1 % des Depots`)
const scaleInWords = (scale: number) =>
  scale >= 1 ? `ein Stockwerk steht für ${scale === 1 ? 'ein' : scale} Prozent` : `${Math.round(1 / scale)} Stockwerke stehen für ein Prozent`

export default function SharedDepotSkyline({ towers, positionCount, signupHref }: SharedDepotSkylineProps) {
  const router = useRouter()
  const entry = useDepotEntry(signupHref)
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const markerRef = useRef<HTMLAnchorElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<TipContent | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const scale = floorScale(towers.map(t => t.percent))
  // Aktuelle Werte für die Rückrufe der Szene, ohne sie neu aufzubauen
  const live = useRef({ towers, entryHref: entry.href, router, scale })
  live.current = { towers, entryHref: entry.href, router, scale }

  useEffect(() => {
    const box = boxRef.current
    const canvas = canvasRef.current
    const labels = labelsRef.current
    if (!box || !canvas || !labels) return

    const go = (href: string) => (/^https?:/.test(href) ? window.location.assign(href) : live.current.router.push(href))
    const towerAt = (hit: SkylineHit) => (hit.yours || hit.ground ? null : (live.current.towers[engine.city.symAt[hit.plot]] ?? null))

    const engine = new Skyline(box, canvas, labels, {
      yaw: 0.785,
      pitch: 0.44,
      fov: 24,
      shiftY: -0.12,
      ghost: true,
      yoursAmt: 0.7,
      createLabel,
      labelText: (city, plot) => {
        const t = live.current.towers[city.symAt[plot]]
        return [t?.symbol ?? '', t ? `${de(t.percent)} %` : '']
      },
      onHover: (hit, pointer, changed) => {
        if (changed) {
          const t = hit ? towerAt(hit) : null
          if (hit?.yours) {
            setTip({ title: 'Dein Bauplatz', lines: [{ text: 'Importiere dein Depot und es wächst hier, Stockwerk für Stockwerk.' }] })
          } else if (t) {
            const lines: TipContent['lines'] = [{ mono: `${de(t.percent)} %`, text: ' dieses Depots' }]
            if (t.href && pointer?.mouse) lines.push({ text: 'Klick öffnet die Aktienseite', tone: 'muted' })
            setTip({ title: t.name, tag: t.symbol, lines })
          } else setTip(null)
          canvas.style.cursor = hit?.yours || t?.href ? 'pointer' : ''
        }
        placeTip(tipRef.current, box.parentElement, pointer)
      },
      // Mit der Maus führt ein Turm zur Aktienseite und der freie Platz zur Anmeldung
      onClick: (hit, pointer) => {
        if (!pointer.mouse) return
        if (hit.yours) return go(live.current.entryHref)
        const t = towerAt(hit)
        if (t?.href) go(t.href)
      },
    })
    if (!engine.ok) {
      setUnsupported(true)
      return
    }
    engine.setNight(false, true)
    engine.setCity(cityFromWeights(live.current.towers.map(t => t.percent / live.current.scale)), { instant: true })
    engine.grow()
    // Das Schild "Dein Depot" sitzt auf dem wachsenden Turm; die Turm-Schilder weichen ihm aus
    engine.onFrame = () => {
      const el = markerRef.current
      if (!el) return
      const s = engine.project(PLAN.yours.x, engine.ghostTop + 0.05, PLAN.yours.z)
      const x = s.x - el.offsetWidth / 2
      const y = s.y - el.offsetHeight - 22
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
      el.style.opacity = '1'
      engine.obstacles = [{ x: x - 4, y: y - 4, w: el.offsetWidth + 8, h: el.offsetHeight + 30 }]
    }
    engine.start()
    return () => engine.destroy()
  }, [])

  if (unsupported || towers.length === 0) return null

  const top3 = towers.slice(0, 3).reduce((sum, t) => sum + t.percent, 0)
  const top = towers[0]

  return (
    <>
      {/* Szene: auf dem Handy ein Block unter dem Text, ab lg hinter dem ganzen Hero */}
      <div ref={boxRef} className="relative h-[min(104vw,540px)] lg:absolute lg:inset-0 lg:h-auto">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Das geteilte Depot als Stadt: jede Position ist ein Turm, ${scaleInWords(scale)}. Größte Position: ${top.name} mit ${de(top.percent)} Prozent. Ein Bauplatz in der Mitte ist frei.`}
          className="absolute inset-0 block h-full w-full touch-pan-y"
        />
        <div ref={labelsRef} className="pointer-events-none absolute inset-0 z-[1] overflow-hidden">
          <Link
            ref={markerRef}
            href={entry.href}
            style={{ opacity: 0 }}
            className="pointer-events-auto absolute left-0 top-0 z-[1] inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#111210] px-2.5 py-1.5 text-[13px] font-semibold text-[#EDEEE8] transition-colors will-change-transform hover:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111210]"
          >
            {entry.loggedIn ? 'Zu deinem Depot' : '+ Dein Depot'}
            <span aria-hidden className="absolute left-1/2 top-full h-[22px] w-px bg-[#111210]" />
          </Link>
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 lg:hidden"
          style={{ background: 'linear-gradient(180deg, #EDEEE8 0%, rgba(237,238,232,0) 12%, rgba(237,238,232,0) 88%, #EDEEE8 100%)' }}
        />
      </div>
      {/* Verlauf zum Text hin und zu den Rändern des Hero */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[1] hidden lg:block"
        style={{
          background:
            'linear-gradient(90deg, #EDEEE8 0%, rgba(237,238,232,0.86) 26%, rgba(237,238,232,0) 52%), linear-gradient(0deg, #EDEEE8 0%, rgba(237,238,232,0) 20%), linear-gradient(180deg, #EDEEE8 0%, rgba(237,238,232,0) 10%)',
        }}
      />

      {/* Legende. Auf dem Handy mit fester Höhe (wie der Platzhalter in SharedDepotSkylineLazy). */}
      <div className="relative z-[4] h-[130px] lg:pointer-events-none lg:absolute lg:inset-x-0 lg:bottom-0 lg:h-auto">
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-end gap-x-6 gap-y-2 px-4 pb-6 pt-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:px-8">
          <div className="min-w-0">
            <div className="text-[11px] uppercase leading-[1.4] tracking-[0.08em] text-[#4B4D46]" style={MONO}>
              {positionCount} {positionCount === 1 ? 'Position' : 'Positionen'} · Gewichte nach aktuellem Kurs
            </div>
            <p className="mt-0.5 text-sm text-[#3A3C36]">
              {towers.length >= 3
                ? `Drei Türme tragen ${de(top3, 0)} % dieses Depots.`
                : `Die größte Position trägt ${de(top.percent, 0)} % dieses Depots.`}
            </p>
          </div>
          <div className="flex items-center gap-2 whitespace-nowrap text-xs text-[#4B4D46]" style={MONO}>
            <span className="h-[5px] w-3.5 rounded-[1px] bg-[#111210]" />
            {scaleLegend(scale)}
          </div>
        </div>
      </div>

      <SkylineTip ref={tipRef} tip={tip} theme="light" />
    </>
  )
}
