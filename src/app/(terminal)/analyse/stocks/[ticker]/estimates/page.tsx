// src/app/(terminal)/analyse/stocks/[ticker]/estimates/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockEstimatesClient from '@/components/stock/StockEstimatesClient'

// ISR: jede Seite wird nach 3600 Sekunden neu gebaut
export const revalidate = 3600

// Ohne "| Finclue": Die Vorlage im Root-Layout hängt die Marke selbst an
export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)

  return {
    title: stock
      ? `${stock.name} (${ticker}) - Prognosen`
      : `${ticker} - Prognosen`,
    description: stock
      ? `Prognosen für ${stock.name} (${ticker}): Kursziele der Analysten, Empfehlungen, erwarteter Umsatz und Gewinn je Aktie je Geschäftsjahr und Quartalszahlen gegen die Schätzung.`
      : `Prognosen für ${ticker}: Kursziele der Analysten, Empfehlungen, erwarteter Umsatz und Gewinn je Aktie und Quartalszahlen gegen die Schätzung.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function EstimatesPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()

  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockEstimatesClient ticker={ticker} />
      </main>
    </div>
  )
}
