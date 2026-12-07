'use client'

// Lädt die Skyline des geteilten Depots erst im Browser und erst, wenn er Luft hat.
// Bis dahin hält ein Platzhalter auf dem Handy denselben Platz frei, damit beim
// Nachladen nichts springt (ab lg liegt die Szene hinter dem Text).

import dynamic from 'next/dynamic'
import { useIdleReady } from '@/components/landing/skyline/shared'
import type { SharedDepotSkylineProps } from './SharedDepotSkyline'

function Placeholder() {
  return (
    <>
      <div aria-hidden className="h-[min(104vw,540px)] lg:hidden" />
      <div aria-hidden className="h-[130px] lg:hidden" />
    </>
  )
}

const SharedDepotSkyline = dynamic(() => import('./SharedDepotSkyline'), { ssr: false, loading: Placeholder })

export default function SharedDepotSkylineLazy(props: SharedDepotSkylineProps) {
  return useIdleReady() ? <SharedDepotSkyline {...props} /> : <Placeholder />
}
