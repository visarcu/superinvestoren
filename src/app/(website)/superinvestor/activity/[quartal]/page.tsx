// Käufe und Verkäufe der Superinvestoren in einem früheren Quartal, z. B. /superinvestor/activity/q2-2026.
// Das neueste Quartal steht unter /superinvestor/activity und wird hierher nicht doppelt ausgeliefert.

import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { moodHistory, quarterActivity, quarterOptions } from '@/lib/superinvestorQuarterData'
import ActivityView from '../ActivityView'

export const revalidate = 3600

export function generateStaticParams() {
  return quarterOptions()
    .slice(1)
    .map(o => ({ quartal: o.key }))
}

export function generateMetadata({ params }: { params: { quartal: string } }): Metadata {
  const option = quarterOptions().find(o => o.key === params.quartal)
  if (!option) return {}
  return {
    title: `Käufe und Verkäufe der Superinvestoren im ${option.label}`,
    description: `Welche Aktien haben Buffett, Ackman & Co. im ${option.label} gekauft und verkauft? Die meistgekauften Aktien, die größten Wetten und alle Änderungen je Investor laut 13F.`,
    alternates: { canonical: `/superinvestor/activity/${option.key}` },
  }
}

export default function ActivityQuarterPage({ params }: { params: { quartal: string } }) {
  const options = quarterOptions()
  if (options[0]?.key === params.quartal) redirect('/superinvestor/activity')
  const data = quarterActivity(params.quartal)
  if (!data) notFound()
  return <ActivityView data={data} options={options} mood={moodHistory()} />
}
