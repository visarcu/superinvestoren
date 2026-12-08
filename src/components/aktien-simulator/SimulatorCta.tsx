// Abschluss des Aktien-Simulators: vom Gedankenexperiment zum echten Depot.
// Der Hauptknopf ist derselbe wie auf /depot (abgemeldet zur Registrierung,
// angemeldet direkt ins Depot). Klicks zählen als "CTA geklickt".
// Dunkler Abschnitt in voller Breite, linksbündig wie der Kopf der Seite.
'use client'

import Link from 'next/link'
import { track } from '@vercel/analytics'
import DepotCta from '@/components/depot/DepotCta'
import { WORKSPACE_PATH } from '@/lib/depotRoutes'

const SIGNUP_HREF = `/auth/signup?redirect=${encodeURIComponent(WORKSPACE_PATH)}`

export default function SimulatorCta() {
  return (
    <section
      className="border-t border-[#1F211D]"
      aria-labelledby="simulator-cta"
      onClickCapture={event => {
        const link = (event.target as HTMLElement).closest('a')
        if (link) track('CTA geklickt', { ziel: link.getAttribute('href') ?? '', seite: 'aktien-simulator' })
      }}
    >
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-24 lg:px-8">
        <div className="max-w-2xl">
          <h2
            id="simulator-cta"
            className="font-[family-name:var(--font-display)] text-3xl font-semibold leading-[1.05] tracking-[-0.025em] text-[#ECEDE8] md:text-[2.75rem]"
          >
            Und wie schlägt sich <span className="block text-[#7C7F76]">dein echtes Depot?</span>
          </h2>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-[#B4B6AE]">
            Lade dein Depot aus dem Broker hoch und sieh, ob deine Auswahl mit dem S&amp;P 500 und dem FTSE All-World mithält. Gerechnet mit echten Kursen, ohne
            Zugangsdaten zum Broker.
          </p>
        </div>
        <div className="mt-9 flex flex-wrap items-center gap-3">
          <DepotCta signupHref={SIGNUP_HREF} className="inline-flex items-center gap-2 rounded-xl bg-[#ECEDE8] px-6 py-3 font-medium text-[#0D0E0C] transition-colors hover:bg-white" />
          <Link href="/depot" className="rounded-xl border border-[#3A3D36] px-6 py-3 text-[#ECEDE8] transition-colors hover:bg-[#161814]">
            So funktioniert der Depot-Tracker
          </Link>
        </div>
      </div>
    </section>
  )
}
