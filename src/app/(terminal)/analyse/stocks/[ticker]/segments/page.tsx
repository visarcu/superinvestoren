// src/app/(terminal)/analyse/stocks/[ticker]/segments/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockSegmentsClient from '@/components/stock/StockSegmentsClient'

export const revalidate = 3600

export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)
  return {
    title: stock ? `${stock.name} (${ticker}) - Segmente und Kennzahlen` : `${ticker} - Segmente und Kennzahlen`,
    description: `Umsatz nach Produkten und Regionen, operative Kennzahlen und Effizienz für ${stock ? stock.name : ticker}.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function StockSegmentsPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockSegmentsClient ticker={ticker} />
      </main>
    </div>
  )
}
