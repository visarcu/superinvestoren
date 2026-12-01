'use client'

// Skyline im Hero der Startseite: die Depots von sechs Superinvestoren als Stadt, mit
// Auswahl, Wechsel ohne Eingabe, Zeitleiste und Zeitraffer.
// Daten: src/data/skylineData.json (aus den 13F-Dateien, scripts/buildSkylineData.ts).
//
// Die Bühne selbst liegt in ./SkylineStage (dieselbe wie auf den Investor-Seiten). Diese
// Hülle bringt nur die Daten mit und wird erst im Browser nachgeladen (HeroSkylineLazy).

import rawData from '@/data/skylineData.json'
import type { SkylineData } from './plan'
import SkylineStage from './SkylineStage'

const DATA = rawData as unknown as SkylineData

export default function HeroSkyline() {
  return <SkylineStage investors={DATA.investors} intro="logo" />
}
