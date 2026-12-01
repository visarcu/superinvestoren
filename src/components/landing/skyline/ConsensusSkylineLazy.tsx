'use client'

// Lädt die Skyline der Superinvestoren-Übersicht erst im Browser und erst, wenn er Luft
// hat. Bis dahin hält ein Platzhalter unterhalb von xl denselben Platz frei, damit beim
// Nachladen nichts springt (ab xl liegt die Szene hinter dem Text).

import dynamic from 'next/dynamic'
import type { ConsensusSkylineProps } from './ConsensusSkyline'
import { useIdleReady } from './shared'

function Placeholder() {
  return (
    <>
      <div aria-hidden className="h-[min(104vw,540px)] xl:hidden" />
      {/* gleiche Höhe wie CONSENSUS_CAPTION_HEIGHT in ConsensusSkyline */}
      <div aria-hidden className="h-[150px] xl:hidden" />
    </>
  )
}

const ConsensusSkyline = dynamic(() => import('./ConsensusSkyline'), { ssr: false, loading: Placeholder })

export default function ConsensusSkylineLazy(props: ConsensusSkylineProps) {
  return useIdleReady() ? <ConsensusSkyline {...props} /> : <Placeholder />
}
