// src/app/(terminal)/analyse/stocks/[ticker]/financials/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockFinancialsClient from '@/components/stock/StockFinancialsClient'

// ISR: jede Seite wird nach 3600 Sekunden neu gebaut
export const revalidate = 3600

// Metadata für SEO
export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)

  return {
    title: stock
      ? `${stock.name} (${ticker}) - Finanzen`
      : `${ticker} - Finanzen`,
    description: stock
      ? `Finanzen von ${stock.name} (${ticker}): Gewinn- und Verlustrechnung, Bilanz und Kapitalflussrechnung je Geschäftsjahr und Quartal.`
      : `Finanzen von ${ticker}: Gewinn- und Verlustrechnung, Bilanz und Kapitalflussrechnung je Geschäftsjahr und Quartal.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function FinancialsPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()

  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockFinancialsClient ticker={ticker} />
      </main>
    </div>
  )
}
