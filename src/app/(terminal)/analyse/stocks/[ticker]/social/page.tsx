// src/app/(terminal)/analyse/stocks/[ticker]/social/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockSocialClient from '@/components/stock/StockSocialClient'

export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)
  const name = stock ? `${stock.name} (${ticker})` : ticker
  return {
    title: `${name} - Stimmung`,
    description: `Wie viel über ${stock ? stock.name : ticker} auf StockTwits und X geschrieben wird und wie die Stimmung ist.`,
  }
}

export default function StockSocialPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockSocialClient ticker={ticker} />
      </main>
    </div>
  )
}
