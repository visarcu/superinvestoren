// src/app/(terminal)/analyse/stocks/[ticker]/news/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockNewsClient from '@/components/stock/StockNewsClient'

export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)
  const name = stock ? `${stock.name} (${ticker})` : ticker
  return {
    title: `${name} - Nachrichten`,
    description: `Neueste Nachrichten zu ${stock ? stock.name : ticker}, nach Tagen sortiert und mit der Kursveränderung des Tages.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function StockNewsPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockNewsClient ticker={ticker} />
      </main>
    </div>
  )
}
