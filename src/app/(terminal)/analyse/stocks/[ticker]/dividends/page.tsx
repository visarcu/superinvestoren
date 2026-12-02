// src/app/(terminal)/analyse/stocks/[ticker]/dividends/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockDividendsClient from '@/components/stock/StockDividendsClient'

// ISR: jede Seite wird nach 3600 Sekunden neu gebaut
export const revalidate = 3600

// Metadata für SEO
export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)

  return {
    title: stock
      ? `${stock.name} (${ticker}) - Dividende`
      : `${ticker} - Dividende`,
    description: stock
      ? `Dividende von ${stock.name} (${ticker}): Rendite, Dividende je Aktie, Wachstum über 1, 3, 5 und 10 Jahre, Ausschüttungsquote, alle Zahlungen und Aktiensplits.`
      : `Dividende von ${ticker}: Rendite, Dividende je Aktie, Wachstum, Ausschüttungsquote, alle Zahlungen und Aktiensplits.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function DividendsPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)

  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockDividendsClient ticker={ticker} name={stock?.name} />
      </main>
    </div>
  )
}
