// src/app/(terminal)/analyse/stocks/[ticker]/ownership/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockOwnershipClient from '@/components/stock/StockOwnershipClient'

export const revalidate = 3600

export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)
  return {
    title: stock ? `${stock.name} (${ticker}) - Eigentümerstruktur` : `${ticker} - Eigentümerstruktur`,
    description: `Wem ${stock ? stock.name : ticker} gehört: Institutionen, Insider und Streubesitz.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function StockOwnershipPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockOwnershipClient ticker={ticker} />
      </main>
    </div>
  )
}
