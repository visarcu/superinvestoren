// Abschluss des Aktien-Simulators: vom Gedankenexperiment zum echten Depot.
// Der Hauptknopf ist derselbe wie auf /depot (abgemeldet zur Registrierung,
// angemeldet direkt ins Depot). Klicks zählen als "CTA geklickt".
'use client'

import Link from 'next/link'
import { track } from '@vercel/analytics'
import DepotCta from '@/components/depot/DepotCta'
import { WORKSPACE_PATH } from '@/lib/depotRoutes'

const SIGNUP_HREF = `/auth/signup?redirect=${encodeURIComponent(WORKSPACE_PATH)}`

export default function SimulatorCta() {
  return (
    <section
      className="rounded-xl border border-theme bg-theme-card p-5 sm:p-6"
      aria-labelledby="simulator-cta"
      onClickCapture={event => {
        const link = (event.target as HTMLElement).closest('a')
        if (link) track('CTA geklickt', { ziel: link.getAttribute('href') ?? '' })
      }}
    >
      <h2 id="simulator-cta" className="text-lg font-semibold text-theme-primary">
        Vergleiche dein echtes Depot mit dem Markt
      </h2>
      <p className="mt-1 max-w-2xl text-sm text-theme-secondary">
        Lade dein Depot aus dem Broker hoch und sieh, ob deine Auswahl mit dem S&amp;P 500 und dem FTSE All-World mithält. Gerechnet mit echten Kursen,
        ohne Zugangsdaten zum Broker.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <DepotCta
          signupHref={SIGNUP_HREF}
          className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-black transition-colors hover:bg-neutral-200"
        />
        <Link href="/depot" className="text-sm text-theme-secondary underline-offset-4 hover:text-theme-primary hover:underline">
          So funktioniert der Depot-Tracker
        </Link>
      </div>
    </section>
  )
}
