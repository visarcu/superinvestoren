// Nur Metadaten für /superinvestor/insider.
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Insider-Käufe: Wenn Vorstände eigene Aktien kaufen',
  description:
    'Welche CEOs, Vorstände und Großaktionäre von US-Firmen kaufen gerade Aktien des eigenen Unternehmens? Bereinigte Form-4-Meldungen, Häufungen mehrerer Insider und die größten Käufe, jeden Werktag neu.',
  alternates: { canonical: '/superinvestor/insider' },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
