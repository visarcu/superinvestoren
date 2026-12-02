// src/app/(terminal)/analyse/stocks/[ticker]/valuation/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockValuationClient from '@/components/stock/StockValuationClient'

// ISR: jede Seite wird nach 3600 Sekunden neu gebaut
export const revalidate = 3600

// Metadata für SEO
export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)

  return {
    title: stock
      ? `${stock.name} (${ticker}) - Bewertung`
      : `${ticker} - Bewertung`,
    description: stock
      ? `Bewertung von ${stock.name} (${ticker}): KGV, erwartetes KGV, PEG, EV-Kennzahlen, KUV, KBV und Cashflow-Kennzahlen im Vergleich mit den letzten fünf Jahren, dazu Owner Earnings.`
      : `Bewertung von ${ticker}: KGV, erwartetes KGV, PEG, EV-Kennzahlen, KUV, KBV und Cashflow-Kennzahlen im Vergleich mit den letzten fünf Jahren, dazu Owner Earnings.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function ValuationPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()

  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockValuationClient ticker={ticker} />
      </main>
    </div>
  )
}
