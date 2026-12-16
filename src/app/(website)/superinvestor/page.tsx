// Superinvestoren-Übersicht (Server): Metadaten + vorberechnete Daten, damit
// Inhalt und Links direkt im HTML stehen. Interaktiver Teil: OverviewClient.tsx.

import type { Metadata } from 'next'
import highlights from '@/data/homepageHighlights.json'
import { investors } from '@/data/investors'
import { isAiOpen } from '@/lib/ai/config'
import { buildOverviewData } from '@/lib/superinvestorOverview'
import SuperinvestorOverviewClient, { type SeasonHighlights } from './OverviewClient'

export const revalidate = 3600

const quarter = highlights.reportQuarter ?? 'dem letzten Quartal'

export const metadata: Metadata = {
  title: `Superinvestoren: Portfolios von Buffett, Ackman & Co. (${quarter})`,
  description: `Was kaufen und verkaufen Warren Buffett, Bill Ackman, Michael Burry & Co.? Die 13F-Portfolios von ${investors.length} Superinvestoren mit Käufen, Verkäufen und Trends im ${quarter}.`,
  alternates: { canonical: '/superinvestor' },
}

// Die laufende 13F-Saison, dieselben Auswertungen wie auf der Startseite. Nur die Felder,
// die die Seite zeigt (die Datei enthält je Aktie auch die Liste der Investoren).
const season: SeasonHighlights = {
  reportQuarter: highlights.reportQuarter ?? '',
  reportedInvestors: highlights.reportedInvestors,
  latestFilingDate: highlights.latestFilingDate ?? null,
  mostBought: highlights.mostBought.slice(0, 5).map(({ ticker, name, logo, investorCount }) => ({ ticker, name, logo, investorCount })),
  mostSold: highlights.mostSold.slice(0, 5).map(({ ticker, name, logo, investorCount }) => ({ ticker, name, logo, investorCount })),
  biggestNewPositions: highlights.biggestNewPositions.slice(0, 5).map(({ ticker, name, logo, value, investor }) => ({ ticker, name, logo, value, investor })),
}

export default function SuperinvestorOverviewPage() {
  return <SuperinvestorOverviewClient data={buildOverviewData()} season={season} aiOffen={isAiOpen()} />
}
