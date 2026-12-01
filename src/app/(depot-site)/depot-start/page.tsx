// Startseite von depot.finclue.de für Abgemeldete (die Middleware schreibt "/"
// dorthin um). Gleicher Inhalt wie finclue.de/depot, die Buttons führen aber
// direkt zur Registrierung mit Rücksprung ins Depot. Nicht indexieren: das
// Original steht unter finclue.de/depot.

import type { Metadata } from 'next'
import DepotLanding from '@/components/depot/DepotLanding'
import { mainSiteHref } from '@/lib/siteHosts'
import { WORKSPACE_PATH } from '@/lib/depotRoutes'

export const revalidate = 86400

const TITLE = 'Finclue Depot: Depot-Tracker mit Risikoanalyse'
const DESCRIPTION = 'Dein Depot wie ein Profi analysieren: echte Rendite, Durchblick, Stresstests, Monte Carlo und Faktoren.'
// Dasselbe Vorschaubild wie finclue.de/depot (liegt auf der Hauptseite, siehe scripts/buildDepotPreview.mjs)
const PREVIEW = {
  url: 'https://finclue.de/previews/depot-preview.jpg',
  width: 1200,
  height: 630,
  alt: 'Finclue Depot: das Musterdepot als Stadt, ein Stockwerk je Prozent des Depots',
}

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: 'https://finclue.de/depot' },
  robots: { index: false, follow: true },
  openGraph: {
    type: 'website',
    siteName: 'Finclue',
    locale: 'de_DE',
    url: 'https://finclue.de/depot',
    title: TITLE,
    description: DESCRIPTION,
    images: [PREVIEW],
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [PREVIEW.url] },
}

export default function DepotStartPage() {
  return (
    <DepotLanding
      signupHref={mainSiteHref(`/auth/signup?redirect=${encodeURIComponent(WORKSPACE_PATH)}`)}
      siteHref={mainSiteHref}
    />
  )
}
