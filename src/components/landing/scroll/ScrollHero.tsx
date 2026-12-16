'use client'

// Scroll-Hero (Entwurf): Der Hero der Startseite haftet am Bildrand, während die Seite
// weiterläuft. Der Scroll-Weg führt die Skyline durch die 13F-Historie (siehe ScrollFilm).
// Die Hülle ist klein und steht sofort im HTML: Text und Suche kommen als children vom Server,
// der Film mit Engine und Daten wird erst im Browser nachgeladen.
//
// Wer weniger Bewegung eingestellt hat, bekommt den Hero in normaler Höhe mit der Stadt
// von heute, ohne Fahrt.

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useIdleReady } from '@/components/landing/skyline/shared'
import { PHASE, stageVars } from './phases'
import { clamp01, useScrollProgress } from './useScrollProgress'

const ScrollFilm = dynamic(() => import('./ScrollFilm'), { ssr: false })

const START_VARS = { ...stageVars('night'), '--sf-night': 1, '--sf-hud': 0, '--sf-out': 0, '--sf-hint': 1, '--sf-drift': '0px' } as CSSProperties

export default function ScrollHero({
  children,
  skipHref,
}: {
  children: React.ReactNode
  /** Anker des nächsten Abschnitts: Ziel von "Überspringen" im Film */
  skipHref?: string
}) {
  const wrapRef = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const introRef = useRef<HTMLDivElement>(null)
  const progress = useRef(0)
  const ready = useIdleReady()
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    setReduced(matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [])

  useScrollProgress(wrapRef, p => {
    progress.current = p
    const intro = introRef.current
    if (!intro) return
    // Der Text der Startseite steigt langsamer als die Seite scrollt und blendet dabei aus
    const out = clamp01(p / PHASE.introOut)
    intro.style.opacity = (1 - out).toFixed(3)
    intro.style.transform = `translate3d(0, ${(-out * 110).toFixed(1)}px, 0)`
    intro.style.visibility = out >= 1 ? 'hidden' : 'visible'
  })

  return (
    <section ref={wrapRef} className={`relative bg-[#0D0E0C] ${reduced ? '' : 'h-[290vh]'}`}>
      <div ref={stageRef} className="sticky top-16 h-[calc(100svh-4rem)] overflow-hidden" style={START_VARS}>
        {ready && <ScrollFilm progress={progress} stage={stageRef} reduced={reduced} skipHref={skipHref} />}
        <div ref={introRef} className="relative z-[5] will-change-transform">
          {children}
        </div>
      </div>
    </section>
  )
}
