// src/app/(terminal)/analyse/heatmap/page.tsx
// Heatmap des S&P 500. Die Sektoren kommen aus dem Stammsatz (src/data/stocks)
// und gehen als Eigenschaft an die Client-Komponente, damit der Stammsatz nicht
// im Browser-Paket landet.
import { stocks } from '@/data/stocks'
import HeatmapClient from './HeatmapClient'
import { SP500_STOCKS } from './sp500'

export const metadata = {
  title: 'Heatmap S&P 500 | Finclue',
  description: 'Tagesveränderung der Aktien des S&P 500 nach Marktkapitalisierung und Sektor.',
}

export default function HeatmapPage() {
  // Der Stammsatz schreibt Aktienklassen mit Punkt (BRK.B), die Kursdaten mit Bindestrich (BRK-B)
  const bySymbol = new Map(stocks.map(stock => [stock.ticker.replace('.', '-'), stock.sector]))
  const sectors: Record<string, string> = {}
  for (const symbol of SP500_STOCKS) {
    const sector = bySymbol.get(symbol)
    if (sector) sectors[symbol] = sector
  }
  return <HeatmapClient sectors={sectors} />
}
