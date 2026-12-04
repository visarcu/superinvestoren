// Käufe und Verkäufe der Superinvestoren im neuesten Quartal (Server).
// Frühere Quartale: activity/[quartal]. Momentum und Market Insights leiten hierher um (middleware).

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { moodHistory, quarterActivity, quarterOptions } from '@/lib/superinvestorQuarterData'
import ActivityView from './ActivityView'

export const revalidate = 3600

export function generateMetadata(): Metadata {
  const quarter = quarterOptions()[0]?.label
  return {
    title: `Käufe und Verkäufe der Superinvestoren${quarter ? ` im ${quarter}` : ''}`,
    description: `Welche Aktien haben Buffett, Ackman & Co.${quarter ? ` im ${quarter}` : ''} gekauft und verkauft? Die meistgekauften Aktien, die größten Wetten und alle Änderungen je Investor laut 13F.`,
    alternates: { canonical: '/superinvestor/activity' },
  }
}

export default function ActivityPage() {
  const data = quarterActivity()
  if (!data) notFound()
  return <ActivityView data={data} options={quarterOptions()} mood={moodHistory()} />
}
