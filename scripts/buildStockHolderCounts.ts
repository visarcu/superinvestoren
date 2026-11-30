// scripts/buildStockHolderCounts.ts
// Zählt je Kürzel, wie viele Superinvestoren die Aktie laut ihrem jüngsten
// 13F-Filing halten, und schreibt das als kleine JSON-Datei für die
// Suchvorschläge (src/lib/searchSuggestions.ts). Dort entscheidet die Zahl bei
// gleich gutem Texttreffer über die Reihenfolge: "apple" zeigt Apple vor
// Apple Hospitality, "micro" zeigt Microsoft vor MicroAlgo.
//
// Warum vorberechnet: Die Suche läuft im Browser, die Holdings-Historie ist
// dafür viel zu groß. Die Zahlen ändern sich nur mit neuen 13F-Filings, deshalb
// läuft das Skript automatisch im Anschluss an `npm run update-holdings`.
//
// Zählweise wie auf den Aktienseiten (lib/stockSuperinvestors): nur
// Aktienpositionen, nur Investoren mit aktuellem Filing.
//
// Manuell: npx tsx scripts/buildStockHolderCounts.ts

import fs from 'fs'
import path from 'path'
import { stocks } from '@/data/stocks'
import { getStockSuperinvestors } from '@/lib/stockSuperinvestors'

const counts: Record<string, number> = {}
let trackedInvestors = 0

// Alphabetisch, damit sich die Datei bei neuen Filings nur dort ändert, wo sich
// eine Zahl ändert.
const tickers = Array.from(new Set(stocks.map(s => s.ticker))).sort()

for (const ticker of tickers) {
  const data = getStockSuperinvestors(ticker)
  trackedInvestors = data.trackedInvestors
  if (data.holders.length > 0) counts[ticker] = data.holders.length
}

if (Object.keys(counts).length === 0) {
  console.error('Keine gehaltenen Aktien gefunden, Datei bleibt unverändert.')
  process.exit(1)
}

const outFile = path.join(process.cwd(), 'src/data/stockHolderCounts.json')
fs.writeFileSync(outFile, JSON.stringify(counts, null, 2) + '\n')
console.log(
  `✅ Halterzahlen geschrieben: ${Object.keys(counts).length} von ${tickers.length} Kürzeln werden von mindestens einem der ${trackedInvestors} Superinvestoren gehalten → ${path.relative(process.cwd(), outFile)}`
)
