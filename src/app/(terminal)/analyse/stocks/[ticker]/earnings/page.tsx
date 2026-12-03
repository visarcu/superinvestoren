// src/app/(terminal)/analyse/stocks/[ticker]/earnings/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockEarningsCallsClient from '@/components/stock/StockEarningsCallsClient'

// ISR: jede Seite wird nach 3600 Sekunden neu gebaut
export const revalidate = 3600

// Ohne "| Finclue": Die Vorlage im Root-Layout hängt die Marke selbst an
export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)

  return {
    title: stock
      ? `${stock.name} (${ticker}) - Quartalszahlen`
      : `${ticker} - Quartalszahlen`,
    description: stock
      ? `Earnings Calls von ${stock.name} (${ticker}): Transkripte der Telefonkonferenzen zu den Quartalszahlen und KI-Zusammenfassung mit Kennzahlen, Highlights, Herausforderungen und Ausblick.`
      : `Earnings Calls von ${ticker}: Transkripte der Telefonkonferenzen zu den Quartalszahlen und KI-Zusammenfassung mit Kennzahlen, Highlights, Herausforderungen und Ausblick.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
// Kein Rahmen mit min-h-screen wie in den anderen Tabs: Der Baustein füllt die Höhe
// unter dem Kopf und scrollt selbst, breit sogar jede Spalte für sich.
export default function EarningsPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)

  return <StockEarningsCallsClient ticker={ticker} name={stock?.name} />
}
