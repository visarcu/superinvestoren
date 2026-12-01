// Verdichtet die 13F-Historie eines Investors zu den Daten der Skyline (das Depot
// als Stadt): je Quartal die Gewichte der Positionen und ob aufgestockt, reduziert,
// neu gekauft oder verkauft wurde.
//
// Genutzt von scripts/buildSkylineData.ts (Startseite, sechs Investoren als JSON)
// und von der Investor-Seite /superinvestor/[slug] (ein Investor, auf dem Server).
// Die komplette Holdings-Historie gehört nicht in den Browser, gebraucht werden
// dort nur diese Gewichte in Prozent.

import { MIN_WEIGHT, type SkylineInvestor, type SkylinePosition } from '@/components/landing/skyline/plan'
import { investorNames, splitInvestorName } from '@/data/investorNames'
import { stocks } from '@/data/stocks'
import { brandName } from '@/lib/displayFormat'
import { getPositionTicker } from '@/lib/holdingsTicker'
import { reportQuarter } from '@/lib/investorQuarterSummary'

export interface SkylineSourcePosition {
  name: string
  cusip?: string
  shares: number
  value: number
  putCall?: string | null
  optionType?: string
  ticker?: string
}

/** Eine 13F-Meldung: Stichtag und Positionen */
export interface SkylineFiling {
  date: string
  positions?: SkylineSourcePosition[]
}

type Merged = { shares: number; value: number; name: string; ticker: string | null; weight: number }

const stockByTicker = new Map(stocks.map(s => [s.ticker, s]))

// Puts/Calls sind keine Aktienpositionen (gleiche Regel wie buildHomepageHighlights.ts)
function isStockPosition(p: SkylineSourcePosition): boolean {
  if (p.putCall) return false
  return !p.optionType || p.optionType === 'STOCK'
}

function titleCase(name: string): string {
  return name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
}

/** Aktiensplit oder Zusammenlegung: Stückzahl ×N bei Kurs etwa ÷N ist kein Kauf oder Verkauf */
function looksLikeSplit(prev: Merged, cur: Merged): boolean {
  const ratio = cur.shares / prev.shares
  const priceRatio = cur.value / cur.shares / (prev.value / prev.shares)
  const n = Math.round(ratio)
  if (n >= 2 && Math.abs(ratio - n) / n < 0.03 && Math.abs(priceRatio * n - 1) < 0.35) return true
  const inv = Math.round(1 / ratio)
  return inv >= 2 && Math.abs(1 / ratio - inv) / inv < 0.03 && Math.abs(priceRatio / inv - 1) < 0.35
}

/**
 * @param filings Meldungen in zeitlicher Reihenfolge, älteste zuerst
 * @param short Kurzname für die Investorenwahl der Startseite
 * @returns null, wenn keine Meldung Aktienpositionen mit Wert enthält
 */
export function buildSkylineInvestor(slug: string, filings: SkylineFiling[], short?: string): SkylineInvestor | null {
  const { name, subtitle } = splitInvestorName(investorNames[slug] ?? slug)

  // 1. Durchlauf: je Quartal Positionen nach Ticker zusammenführen und gewichten
  const quarters = filings.flatMap(d => {
    const merged = new Map<string, Merged>()
    for (const p of (d.positions ?? []).filter(isStockPosition)) {
      const ticker = getPositionTicker(p)
      const key = ticker ?? p.cusip ?? p.name
      const m = merged.get(key)
      if (m) {
        m.shares += p.shares
        m.value += p.value
      } else {
        merged.set(key, { shares: p.shares, value: p.value, name: p.name, ticker, weight: 0 })
      }
    }
    const total = [...merged.values()].reduce((sum, m) => sum + m.value, 0)
    if (!total) return []
    for (const m of merged.values()) m.weight = (m.value / total) * 100
    return [{ date: d.date, total, merged }]
  })
  if (quarters.length === 0) return null

  // Titel, die irgendwann als Turm stehen, bekommen eine feste Nummer
  const symIndex = new Map<string, number>()
  const syms: [string | null, string][] = []
  for (const q of quarters) {
    for (const [key, m] of q.merged) {
      if (m.weight < MIN_WEIGHT || symIndex.has(key)) continue
      const stock = m.ticker ? stockByTicker.get(m.ticker) : null
      symIndex.set(key, syms.length)
      syms.push([m.ticker, brandName(stock?.name ?? titleCase(m.name))])
    }
  }

  // 2. Durchlauf: Status gegenüber dem Vorquartal (0 unverändert, 1 neu, 2 aufgestockt, 3 reduziert)
  const q = quarters.map((cur, i) => {
    const prev = i > 0 ? quarters[i - 1].merged : null
    const p: SkylinePosition[] = []
    for (const [key, m] of cur.merged) {
      const sym = symIndex.get(key)
      if (sym === undefined) continue
      let status = 0
      let change: number | null = null
      if (prev) {
        const before = prev.get(key)
        if (!before || before.shares === 0) status = 1
        else if (!looksLikeSplit(before, m)) {
          const ratio = m.shares / before.shares
          if (ratio > 1.005) status = 2
          else if (ratio < 0.995) status = 3
          if (status) change = Math.round((ratio - 1) * 1000) / 10
        }
      }
      p.push([sym, Math.round(m.weight * 100) / 100, status, change])
    }
    p.sort((a, b) => b[1] - a[1])

    const sold: number[] = []
    if (prev) {
      for (const key of prev.keys()) {
        const sym = symIndex.get(key)
        if (sym !== undefined && !cur.merged.has(key)) sold.push(sym)
      }
    }

    const rq = reportQuarter(cur.date)
    return {
      l: `Q${rq.q} ${rq.year}`,
      d: cur.date,
      // Die Holdings-Dateien liegen durchgehend in US-Dollar vor, auch Meldungen vor 2023
      // (die SEC verlangte damals Tausend Dollar, fetch13f.js rechnet das je Meldung um).
      // Mrd. USD, auf eine Million genau (kleine Depots liegen weit unter einer Milliarde)
      tv: Math.round(cur.total / 1e6) / 1000,
      n: cur.merged.size,
      p,
      sold,
    }
  })

  return { slug, short: short ?? name, name, firm: subtitle || null, syms, q }
}
