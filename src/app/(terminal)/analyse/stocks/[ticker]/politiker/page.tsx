// src/app/(terminal)/analyse/stocks/[ticker]/politiker/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockCongressClient from '@/components/stock/StockCongressClient'

export const revalidate = 3600

export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)
  const name = stock ? `${stock.name} (${ticker})` : ticker
  return {
    title: `${name} - Kongress`,
    description: `Aktiengeschäfte von Mitgliedern des US-Kongresses mit ${stock ? stock.name : ticker}, gemeldet nach dem STOCK Act.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function StockCongressPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockCongressClient ticker={ticker} />
      </main>
    </div>
  )
}
