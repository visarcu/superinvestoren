// Öffentliche Seite eines geteilten Depots: finclue.de/depot/<token>.
// Der Inhaber schaltet den Link im Depot ein ("Depot teilen"). Die Seite zeigt nur
// Prozentwerte, siehe lib/depotShareServer. Auf depot.finclue.de leitet die Middleware
// /depot/… zur Hauptseite um.
//
// Immer frisch gerechnet: Ein abgeschalteter Link soll sofort tot sein, und die
// Gewichte folgen dem aktuellen Kurs. Nicht im Suchindex, der Link ist nur zum Weitergeben.

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import SharedDepotView from '@/components/depot/SharedDepotView'
import { SHARE_DEFAULT_TITLE, SHARE_TOKEN_PATTERN, encodeOgTowers, sharedDepotPath } from '@/lib/depotShare'
import { loadSharedDepotOnce } from '@/lib/depotShareServer'
import { formatDecimal, joinGerman } from '@/lib/displayFormat'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

interface Props {
  params: { token: string }
}

const NOT_FOUND: Metadata = { title: 'Depot nicht gefunden', robots: { index: false, follow: false } }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  if (!SHARE_TOKEN_PATTERN.test(params.token)) return NOT_FOUND
  const depot = await loadSharedDepotOnce(params.token).catch(() => null)
  if (!depot) return NOT_FOUND

  const top = depot.positions.slice(0, 3)
  const count = depot.positions.length
  // Ein leeres Depot hat keine Stadt; ohne eigenen Titel reicht "Ein Depot als Stadt"
  const title = count === 0 ? depot.title : depot.title === SHARE_DEFAULT_TITLE ? 'Ein Depot als Stadt' : `${depot.title}: Depot als Stadt`
  const description =
    count === 0
      ? 'Ein geteiltes Depot auf Finclue.'
      : `${count === 1 ? 'Eine Position' : `${count} Positionen`}, die größten: ${joinGerman(top.map(p => `${p.name} (${formatDecimal(p.percent, 0)} %)`))}. Jede Position ein Turm, zu sehen sind nur Prozentwerte.`

  // Das Vorschaubild bekommt die größten Positionen in der Adresse mit (siehe lib/depotShare)
  const image = {
    url: `/api/og/depot?n=${count}&p=${encodeURIComponent(encodeOgTowers(depot.positions.map(p => ({ symbol: p.symbol, percent: p.percent }))))}`,
    width: 1200,
    height: 630,
    alt: 'Ein Depot als Stadt: jede Position ein Turm',
  }
  const url = sharedDepotPath(depot.token)

  return {
    title,
    description,
    alternates: { canonical: url },
    robots: { index: false, follow: true },
    openGraph: { type: 'website', siteName: 'Finclue', locale: 'de_DE', url, title, description, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  }
}

export default async function SharedDepotPage({ params }: Props) {
  if (!SHARE_TOKEN_PATTERN.test(params.token)) notFound()
  const depot = await loadSharedDepotOnce(params.token)
  if (!depot) notFound()
  return <SharedDepotView depot={depot} />
}
