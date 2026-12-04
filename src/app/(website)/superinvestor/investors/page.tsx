// Alle Investoren (Server): eine Liste statt großer Karten, mit der kleinen Skyline der Übersicht.
// Die Zeilen rechnet lib/superinvestorQuarterData; Auswahl, Suche und Sortierung: InvestorList.tsx.

import type { Metadata } from 'next'
import { investorRows, quarterOptions } from '@/lib/superinvestorQuarterData'
import { CONTAINER, Eyebrow, PageTitle } from '@/components/superinvestor/parts'
import InvestorList from './InvestorList'

export const revalidate = 3600

export function generateMetadata(): Metadata {
  const count = investorRows().length
  return {
    title: 'Alle Superinvestoren und Fonds im Überblick',
    description: `Alle ${count} Superinvestoren und Fonds auf Finclue, von Warren Buffett bis Bill Ackman: Depotwert, größte Positionen und letzte 13F-Meldung.`,
    alternates: { canonical: '/superinvestor/investors' },
  }
}

export default function InvestorsPage() {
  const rows = investorRows()
  const latest = quarterOptions()[0]
  const current = rows.filter(r => r.current).length
  const quarterNumber = latest ? Number(latest.label.slice(1, 2)) : undefined

  return (
    <div className="bg-[#0D0E0C] text-[#ECEDE8]">
      <section className={`${CONTAINER} pb-2 pt-10 md:pt-16`}>
        <Eyebrow mark={{ only: quarterNumber }}>
          {latest ? `${current} von ${rows.length} Depots schon mit ${latest.label}` : `${rows.length} Depots`}
        </Eyebrow>
        <PageTitle first="Alle Investoren." second={`${rows.length} Depots, jedes Quartal neu.`} compact />
      </section>
      <section className={`${CONTAINER} pb-20 pt-10`}>
        <InvestorList rows={rows} />
      </section>
    </div>
  )
}
