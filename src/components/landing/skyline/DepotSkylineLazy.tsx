'use client'

// Lädt die Skyline der Depot-Seite erst im Browser und erst, wenn er Luft hat.
// Bis dahin hält ein Platzhalter auf dem Handy denselben Platz frei, damit beim
// Nachladen nichts springt (ab lg liegt die Szene hinter dem Text).

import dynamic from 'next/dynamic'
import type { DepotSkylineProps } from './DepotSkyline'
import { useIdleReady } from './shared'

function Placeholder() {
  return (
    <>
      <div aria-hidden className="h-[min(104vw,540px)] lg:hidden" />
      <div aria-hidden className="h-[150px] lg:hidden" />
    </>
  )
}

const DepotSkyline = dynamic(() => import('./DepotSkyline'), { ssr: false, loading: Placeholder })

export default function DepotSkylineLazy(props: DepotSkylineProps) {
  return useIdleReady() ? <DepotSkyline {...props} /> : <Placeholder />
}
