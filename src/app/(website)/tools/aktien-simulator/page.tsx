// Öffentlicher Aktien-Simulator zum Löweninvest-Video über die Vanguard-Studie
// "The power of diversification": 1.000 gleich gute Aktien, wenige Gewinner.
// Ohne Anmeldung, alles rechnet im Browser. Der Text steht im Server-HTML,
// die Video-Daten lädt Bereich A erst im Browser nach.

import type { Metadata } from 'next'
import VideoZahl from '@/components/aktien-simulator/VideoZahl'
import DepotWuerfel from '@/components/aktien-simulator/DepotWuerfel'
import SimulatorCta from '@/components/aktien-simulator/SimulatorCta'
import { landingFontVars } from '@/components/landing/landingFonts'

// Löweninvest-Video zur Studie. Bei null blendet die Seite den Link aus.
const VIDEO_URL: string | null = 'https://www.youtube.com/watch?v=7lRMkrEpIa0'

const VANGUARD_URL =
  'https://www.vanguard.co.uk/content/dam/intl/europe/documents/en/the-power-of-diversification-oct-2026.pdf'

const PFAD = '/tools/aktien-simulator'
const TITLE = 'Aktien-Simulator: Wie viele Aktien brauchst du?'
const DESCRIPTION =
  '1.000 Aktien, alle gleich gut, und trotzdem landen 60 % im Minus. Probier aus, wie wenige Gewinner den ganzen Ertrag machen und wie viele Aktien du brauchst.'

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PFAD },
  openGraph: {
    type: 'website',
    siteName: 'Finclue',
    locale: 'de_DE',
    url: PFAD,
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: '/laptop-finclue-preview.png', width: 1200, height: 630, alt: 'Finclue' }],
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
}

const linkKlasse = 'text-theme-secondary underline decoration-neutral-600 underline-offset-4 hover:text-theme-primary hover:decoration-neutral-400'

export default function AktienSimulatorPage() {
  return (
    <div className={landingFontVars}>
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
        <p className="text-sm text-theme-muted">Aktien-Simulator</p>
        <h1 className="mt-2 max-w-3xl text-2xl font-semibold tracking-tight text-theme-primary sm:text-3xl">
          1.000 Aktien, wenige Gewinner: Wie viele Aktien brauchst du wirklich?
        </h1>
        <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-theme-secondary">
          Alle 1.000 Aktien in dieser Simulation haben dieselbe erwartete Rendite von 8 % im Jahr und dasselbe Risiko. Trotzdem liegen nach 30 Jahren rund
          60 % im Minus, und nur 43 Aktien machen den gesamten Gewinn. Diese Schieflage entsteht allein durch Zinseszins und Schwankung.
        </p>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <span className="text-theme-muted">
            Quelle:{' '}
            <a href={VANGUARD_URL} target="_blank" rel="noopener noreferrer" className={linkKlasse}>
              Vanguard, „The power of diversification“ (Oktober 2026)
            </a>
          </span>
          {VIDEO_URL && (
            <a href={VIDEO_URL} target="_blank" rel="noopener noreferrer" className={linkKlasse}>
              Zum Video auf YouTube
            </a>
          )}
        </div>

        <div className="mt-8 space-y-6">
          <VideoZahl />
          <DepotWuerfel />
        </div>

        <p className="mt-6 text-xs leading-relaxed text-theme-muted">
          Modellrechnung, keine Anlageberatung. Echte Aktien unterscheiden sich, die Grundidee zeigen aber auch echte Marktdaten.
        </p>

        <div className="mt-8">
          <SimulatorCta />
        </div>
      </div>
    </div>
  )
}
