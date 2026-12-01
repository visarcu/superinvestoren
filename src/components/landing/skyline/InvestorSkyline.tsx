'use client'

// Skyline im Hero einer Investor-Seite (/superinvestor/[slug]): das Depot dieses einen
// Investors als Stadt, über seine ganze 13F-Historie, mit Zeitleiste und Zeitraffer.
// Die Daten rechnet die Server-Seite mit lib/skylineInvestor aus den Meldungen.
//
// Der Superinvestor-Bereich hat links eine Seitenleiste, deshalb liegt die Szene erst
// ab xl hinter dem Text (darunter fehlt daneben der Platz).

import type { SkylineInvestor } from './plan'
import SkylineStage from './SkylineStage'

export interface InvestorSkylineProps {
  investor: SkylineInvestor
}

export default function InvestorSkyline({ investor }: InvestorSkylineProps) {
  return <SkylineStage investors={[investor]} wide="xl" container="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8" />
}
