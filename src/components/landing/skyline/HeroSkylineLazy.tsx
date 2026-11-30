'use client'

// Lädt die Skyline erst im Browser und erst, wenn er Luft hat: Text und Suche
// des Hero stehen sofort im HTML, die Szene kommt danach. Bis dahin hält ein
// Platzhalter auf dem Handy denselben Platz frei, damit beim Nachladen nichts
// springt (ab lg liegt die Szene hinter dem Text und braucht keinen Platz).

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'

function Placeholder() {
  return (
    <>
      <div aria-hidden className="h-[min(104vw,540px)] lg:hidden" />
      <div aria-hidden className="h-[276px] lg:hidden" />
    </>
  )
}

const HeroSkyline = dynamic(() => import('./HeroSkyline'), { ssr: false, loading: Placeholder })

export default function HeroSkylineLazy() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(() => setReady(true), { timeout: 1500 })
      return () => window.cancelIdleCallback(id)
    }
    // Safari kennt requestIdleCallback nicht
    const id = setTimeout(() => setReady(true), 250)
    return () => clearTimeout(id)
  }, [])

  return ready ? <HeroSkyline /> : <Placeholder />
}
