// src/app/(terminal)/analyse/etfs/[symbol]/page.tsx
// Frühere ETF-Seite. ETFs laufen jetzt über die Adresse der Aktienseite und bekommen dort
// eine eigene Ansicht (src/components/stock/EtfOverviewClient). Alte Lesezeichen leiten um.
import { notFound, redirect } from 'next/navigation'

export default function LegacyEtfPage({ params }: { params: { symbol: string } }) {
  const symbol = decodeURIComponent(params.symbol).trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9.-]{0,19}$/.test(symbol)) notFound()
  redirect(`/analyse/stocks/${symbol}`)
}
