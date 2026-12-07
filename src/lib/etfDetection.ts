// src/lib/etfDetection.ts
// ETFs laufen über dieselbe Adresse wie Aktien (/analyse/stocks/<kürzel>: so verlinken Depot,
// Watchlist und Suche), bekommen dort aber eine eigene Ansicht und eine Kopfzeile ohne die
// Aktien-Tabs. Hier fällt die Entscheidung ohne Abruf, damit beim Laden nichts umspringt:
// kuratierte ETF-Liste oder ein Name aus der Aktienliste, der das Wort ETF trägt.
// Alles andere erkennen Seite und Kopfzeile am Profil (isEtf).
import { stocks } from '@/data/stocks'
import { getETFBySymbol, isListedFund } from '@/lib/etfUtils'

export function knownEtfName(ticker: string): string | null {
  const upper = ticker.toUpperCase()
  if (isListedFund(upper)) return getETFBySymbol(upper)?.name ?? upper
  const stock = stocks.find((s) => s.ticker === upper)
  return stock && /\bETF\b/.test(stock.name) ? stock.name : null
}
