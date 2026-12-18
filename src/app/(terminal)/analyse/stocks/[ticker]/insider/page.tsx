// src/app/(terminal)/analyse/stocks/[ticker]/insider/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockInsiderClient from '@/components/stock/StockInsiderClient'

export const revalidate = 3600

export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)
  const name = stock ? `${stock.name} (${ticker})` : ticker
  return {
    title: `${name} - Insider`,
    description: `Käufe und Verkäufe von Vorstand, Aufsichtsrat und Großaktionären bei ${stock ? stock.name : ticker}, gemeldet bei der SEC.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function StockInsiderPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockInsiderClient ticker={ticker} />
      </main>
    </div>
  )
}
