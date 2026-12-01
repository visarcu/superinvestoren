// src/app/(terminal)/analyse/stocks/[ticker]/growth/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockGrowthClient from '@/components/stock/StockGrowthClient'

// ISR: jede Seite wird nach 3600 Sekunden neu gebaut
export const revalidate = 3600

// Nur diese wenigen Ticker werden beim Build bereits statisch erzeugt:
const FEATURED_TICKERS = ['NVDA', 'AAPL', 'AMZN', 'GOOGL', 'MSFT', 'TSLA']

export async function generateStaticParams() {
  return FEATURED_TICKERS.map((t) => ({
    ticker: t.toLowerCase(),
  }))
}

// Metadata für SEO
export async function generateMetadata({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)

  return {
    title: stock
      ? `${stock.name} (${ticker}) - Wachstum | Finclue`
      : `${ticker} - Wachstum | Finclue`,
    description: stock
      ? `Wachstum von ${stock.name} (${ticker}): Umsatz, Gewinn je Aktie und Free Cash Flow pro Jahr, im Durchschnitt über 3, 5 und 10 Jahre und laut Schätzungen der Analysten.`
      : `Wachstum von ${ticker}: Umsatz, Gewinn je Aktie und Free Cash Flow pro Jahr und im Durchschnitt über mehrere Jahre.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function GrowthAnalysisPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()

  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockGrowthClient ticker={ticker} />
      </main>
    </div>
  )
}
