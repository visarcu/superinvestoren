// Öffentliche Depot-Landingpage finclue.de/depot. Der Inhalt liegt in
// components/depot/DepotLanding, damit depot.finclue.de ihn als eigene
// Startseite (ohne Finclue-Navigation) nutzen kann.

import type { Metadata } from 'next'
import DepotLanding from '@/components/depot/DepotLanding'
import { IMPORT_BROKERS } from '@/lib/importBrokerConfig'

export const revalidate = 86400

const brokers = IMPORT_BROKERS.filter(b => b.id !== 'other').map(b => b.name)

const TITLE = 'Depot-Tracker mit Risikoanalyse: Monte Carlo, Stresstest & Faktoren'
const DESCRIPTION = `Importiere dein Depot von ${brokers.slice(0, 3).join(', ')} & Co. und analysiere es wie ein Profi: echte Rendite, ETF-Durchblick, Sharpe Ratio, Max Drawdown, Monte-Carlo-Simulation und Stresstests.`

// Vorschaubild beim Teilen des Links: eine Aufnahme der Skyline im Hero dieser Seite.
// Erzeugt von scripts/buildDepotPreview.mjs.
const DEPOT_PREVIEW = {
  url: '/previews/depot-preview.jpg',
  width: 1200,
  height: 630,
  alt: 'Finclue Depot: das Musterdepot als Stadt, ein Stockwerk je Prozent des Depots',
}

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/depot' },
  openGraph: {
    type: 'website',
    siteName: 'Finclue',
    locale: 'de_DE',
    url: '/depot',
    title: TITLE,
    description: DESCRIPTION,
    images: [DEPOT_PREVIEW],
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [DEPOT_PREVIEW.url] },
}

export default function DepotLandingPage() {
  return <DepotLanding />
}
