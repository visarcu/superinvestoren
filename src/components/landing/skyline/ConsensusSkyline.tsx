'use client'

// Skyline im Hero der Superinvestoren-Übersicht: die Aktien, die die meisten
// Superinvestoren halten, als Stadt. Anders als auf Startseite und Investor-Seiten
// steht ein Stockwerk hier nicht für ein Prozent, sondern für zwei Investoren, die die
// Aktie halten. Die drei meistgehaltenen Aktien stehen auf den Feldern des Logos.
//
// Gezeichnet wird in ./engine. Der Superinvestor-Bereich hat links eine Seitenleiste,
// deshalb liegt die Szene erst ab xl hinter dem Text des Hero, darunter als Block.

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MONO } from '@/components/landing/landingFonts'
import { Skyline, type SkylineHit } from './engine'
import { cityFromWeights } from './plan'
import { SkylineTip, labelFactory, placeTip, type TipContent } from './shared'

export interface ConsensusSkylineProps {
  /** Meistgehaltene Aktien, größte Halterzahl zuerst */
  stocks: { ticker: string; name: string; holders: number; buying: number; selling: number }[]
  /** Investoren mit aktuellem Filing: die Basis für "x von y" */
  tracked: number
  /** Berichtsquartal, z. B. "Q3 2026" */
  quarter: string
}

/** Höhe der Legende unter der Szene auf schmalen Bildschirmen (wie der Platzhalter in ConsensusSkylineLazy) */
export const CONSENSUS_CAPTION_HEIGHT = 'h-[150px]'

/** So viele Investoren stehen für ein Stockwerk. Bei einem je Investor würde der höchste Turm
 *  (rund 50 Halter) auf dem Handy oben aus dem Bild ragen. */
const INVESTORS_PER_FLOOR = 2

const createLabel = labelFactory('dark')

export default function ConsensusSkyline({ stocks, tracked, quarter }: ConsensusSkylineProps) {
  const router = useRouter()
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<TipContent | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  // Aktuelle Werte für die Rückrufe der Szene, ohne sie neu aufzubauen
  const live = useRef({ stocks, tracked, router })
  live.current = { stocks, tracked, router }

  useEffect(() => {
    const box = boxRef.current
    const canvas = canvasRef.current
    const labels = labelsRef.current
    if (!box || !canvas || !labels) return

    const stockAt = (hit: SkylineHit) => (hit.yours || hit.ground ? null : (live.current.stocks[engine.city.symAt[hit.plot]] ?? null))

    const engine = new Skyline(box, canvas, labels, {
      wideQuery: '(min-width: 1280px)',
      createLabel,
      labelText: (city, plot) => {
        const s = live.current.stocks[city.symAt[plot]]
        return [s?.ticker ?? '', s ? String(s.holders) : '']
      },
      onHover: (hit, pointer, changed) => {
        if (changed) {
          const s = hit ? stockAt(hit) : null
          if (hit?.yours) {
            setTip({ title: 'Der vierte Platz ist frei', lines: [{ text: 'Hier ist Raum für deine eigene Entscheidung. Und für dein Depot.' }] })
          } else if (s) {
            const lines: TipContent['lines'] = [{ mono: `${s.holders} von ${live.current.tracked}`, text: ' Superinvestoren halten die Aktie' }]
            if (s.buying > 0 || s.selling > 0) lines.push({ text: `Zuletzt: ${s.buying} haben zugekauft, ${s.selling} reduziert` })
            if (pointer?.mouse) lines.push({ text: 'Klick öffnet die Aktienseite', tone: 'muted' })
            setTip({ title: s.name, tag: s.ticker, lines })
          } else setTip(null)
          canvas.style.cursor = hit?.yours || s ? 'pointer' : ''
        }
        placeTip(tipRef.current, box.parentElement, pointer)
      },
      // Mit der Maus führt ein Turm zur Aktienseite; ein Fingertipp zeigt nur den Hinweis
      onClick: (hit, pointer) => {
        if (!pointer.mouse) return
        if (hit.yours) return live.current.router.push('/depot')
        const s = stockAt(hit)
        if (s) live.current.router.push(`/aktie/${s.ticker.toLowerCase()}`)
      },
    })
    if (!engine.ok) {
      setUnsupported(true)
      return
    }
    // Höhe eines Turms nach der Zahl der Investoren, die die Aktie halten
    engine.setCity(cityFromWeights(live.current.stocks.map(s => s.holders / INVESTORS_PER_FLOOR)), { instant: true })
    engine.grow()
    engine.start()
    return () => engine.destroy()
  }, [])

  if (unsupported || stocks.length === 0) return null

  const top = stocks[0]

  return (
    <>
      {/* Szene: schmal ein Block unter dem Text, ab xl hinter dem ganzen Hero */}
      <div ref={boxRef} className="relative h-[min(104vw,540px)] xl:absolute xl:inset-0 xl:h-auto">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Die Aktien, die die meisten Superinvestoren halten, als Stadt: jede Aktie ist ein Turm, je mehr Investoren sie halten, desto höher. Am höchsten: ${top.name} mit ${top.holders} von ${tracked} Investoren.`}
          className="absolute inset-0 block h-full w-full touch-pan-y"
        />
        <div ref={labelsRef} className="pointer-events-none absolute inset-0 z-[1] overflow-hidden" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 xl:hidden"
          style={{ background: 'linear-gradient(180deg, #0D0E0C 0%, rgba(13,14,12,0) 14%, rgba(13,14,12,0) 86%, #0D0E0C 100%)' }}
        />
      </div>
      {/* Verlauf zum Text hin und zu den Rändern des Hero */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[1] hidden xl:block"
        style={{
          background:
            'linear-gradient(90deg, #0D0E0C 0%, rgba(13,14,12,0.86) 26%, rgba(13,14,12,0) 52%), linear-gradient(0deg, #0D0E0C 0%, rgba(13,14,12,0) 22%), linear-gradient(180deg, #0D0E0C 0%, rgba(13,14,12,0) 10%)',
        }}
      />

      {/* Legende. Schmal mit fester Höhe (wie der Platzhalter in ConsensusSkylineLazy). */}
      <div className={`relative z-[4] ${CONSENSUS_CAPTION_HEIGHT} xl:pointer-events-none xl:absolute xl:inset-x-0 xl:bottom-0 xl:h-auto`}>
        <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] items-end gap-x-6 gap-y-2 px-4 pb-6 pt-4 sm:px-6 lg:px-8 xl:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <div className="text-[11px] uppercase leading-[1.4] tracking-[0.08em] text-[#9A9C94]" style={MONO}>
              Die Stadt der Superinvestoren · {quarter}
            </div>
            <p className="mt-0.5 max-w-xl text-sm text-[#B4B6AE]">
              Je höher der Turm, desto mehr der {tracked} Investoren mit aktueller Meldung halten die Aktie. Am höchsten steht {top.name} mit {top.holders}.
            </p>
          </div>
          <div className="flex items-center gap-2 whitespace-nowrap text-xs text-[#9A9C94]" style={MONO}>
            <span className="h-[5px] w-3.5 rounded-[1px] bg-[#ECEDE8]" />1 Stockwerk = {INVESTORS_PER_FLOOR} Investoren
          </div>
        </div>
      </div>

      <SkylineTip ref={tipRef} tip={tip} theme="dark" />
    </>
  )
}
