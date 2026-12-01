'use client'

// Lädt die Skyline einer Investor-Seite erst im Browser und erst, wenn er Luft hat.
// Bis dahin hält ein Platzhalter unterhalb von xl denselben Platz frei, damit beim
// Nachladen nichts springt (ab xl liegt die Szene hinter dem Text).

import dynamic from 'next/dynamic'
import type { InvestorSkylineProps } from './InvestorSkyline'
import { HUD_HEIGHT, useIdleReady } from './shared'

function Placeholder() {
  return (
    <>
      <div aria-hidden className="h-[min(104vw,540px)] xl:hidden" />
      <div aria-hidden className={`${HUD_HEIGHT.single} xl:hidden`} />
    </>
  )
}

const InvestorSkyline = dynamic(() => import('./InvestorSkyline'), { ssr: false, loading: Placeholder })

export default function InvestorSkylineLazy(props: InvestorSkylineProps) {
  return useIdleReady() ? <InvestorSkyline {...props} /> : <Placeholder />
}
