// src/app/(terminal)/analyse/stocks/[ticker]/dcf/page.tsx
import React from 'react'
import { stocks } from '@/data/stocks'
import StockFairValueClient from '@/components/stock/StockFairValueClient'
import type { CalculatorMode } from '@/lib/fairValueModel'

interface PageProps {
  params: { ticker: string }
  searchParams?: { basis?: string }
}

// Direktlink mit ?basis=owner-earnings öffnet den Rechner mit dieser Grundlage
const BASIS_TO_MODE: Record<string, CalculatorMode> = {
  'gewinn': 'earnings',
  'free-cashflow': 'cashflow',
  'operativer-cashflow': 'opcashflow',
  'owner-earnings': 'ownerearnings',
}

export async function generateMetadata({ params }: PageProps) {
  const ticker = params.ticker.toUpperCase()
  const stock = stocks.find((s) => s.ticker === ticker)
  return {
    // Ohne "| Finclue": Die Vorlage im Root-Layout hängt die Marke selbst an
    title: stock ? `${stock.name} (${ticker}) - DCF-Rechner` : `${ticker} - DCF-Rechner`,
    description: `Fairen Wert von ${stock ? stock.name : ticker} mit eigenen Annahmen berechnen: Wachstum, Bewertung am Ende und gewünschte Rendite.`,
  }
}

// Kein Gate gegen die statische stocks-Liste: der Client lädt live per Ticker.
export default function DCFPage({ params, searchParams }: PageProps) {
  const ticker = params.ticker.toUpperCase()
  const initialMode = searchParams?.basis ? BASIS_TO_MODE[searchParams.basis] : undefined

  return (
    <div className="min-h-screen bg-theme-primary">
      <main className="w-full px-4 py-4 sm:px-6">
        <StockFairValueClient ticker={ticker} initialMode={initialMode} />
      </main>
    </div>
  )
}
