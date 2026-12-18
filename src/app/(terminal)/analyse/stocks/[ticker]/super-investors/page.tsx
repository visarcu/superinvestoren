// src/app/(terminal)/analyse/stocks/[ticker]/super-investors/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockSuperinvestorsClient from '@/components/stock/StockSuperinvestorsClient'

export const revalidate = 3600

export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)
  const name = stock ? `${stock.name} (${ticker})` : ticker
  return {
    title: `${name} - Superinvestoren`,
    description: `Welche Superinvestoren ${stock ? stock.name : ticker} halten, wer zuletzt gekauft und verkauft hat, laut 13F-Meldungen.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function StockSuperinvestorsPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockSuperinvestorsClient ticker={ticker} />
      </main>
    </div>
  )
}
