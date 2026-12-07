// src/lib/investorOverlap.ts
//
// Überschneidung eines Depots mit den Portfolios der Superinvestoren.
//
// Maß: je gemeinsamer Aktie das kleinere der beiden Gewichte, darüber die Summe.
// 100 % hieße, beide Depots sind gleich gewichtet; 0 %, sie haben keine Aktie
// gemeinsam. Grundlage ist die jeweils letzte 13F-Meldung (nur Aktien, keine
// Optionen). ETFs im Depot werden nicht zerlegt, sie zählen als "keine Aktie".
//
// Nur serverseitig verwenden: holdingsHistory ist ein großer statischer Import.

import holdingsHistory from '@/data/holdings'
import { investors } from '@/data/investors'
import { investorNames, splitInvestorName } from '@/data/investorNames'
import { US_LISTING_BY_LOCAL } from '@/data/crossListings'
import { getPositionTicker } from '@/lib/holdingsTicker'

interface InvestorWeights {
  slug: string
  name: string
  /** Stichtag der Meldung (ISO) */
  filingDate: string
  /** Ticker → Gewicht in Prozent des gemeldeten Aktienbestands */
  weights: Map<string, number>
  /** Ticker mit mindestens 100.000 $ Positionswert (Kleinstpositionen zählen nicht als "hält") */
  held: Set<string>
}

export interface InvestorOverlap {
  slug: string
  name: string
  /** 0 bis 100 */
  percent: number
  filingDate: string
  /** Gemeinsame Aktien, größter Beitrag zuerst */
  shared: { ticker: string; depotPercent: number; investorPercent: number }[]
}

/** Wie lib/superinvestorMatch: Positionen unter 100.000 $ gelten nicht als Beteiligung */
const MIN_HELD_VALUE = 100_000

let cached: InvestorWeights[] | null = null

function investorWeights(): InvestorWeights[] {
  if (cached) return cached
  const known = new Set(investors.map(i => i.slug))
  const out: InvestorWeights[] = []
  for (const [slug, snapshots] of Object.entries(holdingsHistory)) {
    if (!known.has(slug) || !snapshots?.length) continue
    const latest = snapshots[snapshots.length - 1]?.data
    if (!latest?.positions?.length) continue

    const byTicker = new Map<string, number>()
    let total = 0
    for (const p of latest.positions) {
      // Puts und Calls sind keine Aktienpositionen (gleiche Regel wie lib/skylineInvestor)
      if (p.putCall || (p.optionType && p.optionType !== 'STOCK')) continue
      const value = Number(p.value) || 0
      if (value <= 0 || (Number(p.shares) || 0) <= 0) continue
      total += value
      const ticker = getPositionTicker(p)
      if (ticker) byTicker.set(ticker, (byTicker.get(ticker) ?? 0) + value)
    }
    if (total <= 0 || byTicker.size === 0) continue

    const weights = new Map<string, number>()
    const held = new Set<string>()
    for (const [ticker, value] of byTicker) {
      weights.set(ticker, (value / total) * 100)
      if (value >= MIN_HELD_VALUE) held.add(ticker)
    }
    const inv = investors.find(i => i.slug === slug)
    out.push({
      slug,
      name: splitInvestorName(investorNames[slug] ?? inv?.name ?? slug).name.trim(),
      filingDate: latest.period || latest.date,
      weights,
      held,
    })
  }
  cached = out
  return out
}

/** Lokales Listing (BATS.L, 2330.TW …) aufs US-Listing, unter dem die 13F-Daten laufen */
export function toUsTicker(symbol: string): string {
  const upper = symbol.trim().toUpperCase()
  return US_LISTING_BY_LOCAL[upper] || upper
}

/**
 * @param depot Positionen mit Gewicht in Prozent des Depots (alle Wertpapiere, auch ETFs)
 * @param limit so viele Investoren höchstens, größte Überschneidung zuerst
 */
export function overlapWithInvestors(depot: { symbol: string; percent: number }[], limit = 5): InvestorOverlap[] {
  const mine = new Map<string, number>()
  for (const p of depot) {
    if (!(p.percent > 0)) continue
    const ticker = toUsTicker(p.symbol)
    mine.set(ticker, (mine.get(ticker) ?? 0) + p.percent)
  }
  if (mine.size === 0) return []

  const result: InvestorOverlap[] = []
  for (const inv of investorWeights()) {
    let percent = 0
    const shared: InvestorOverlap['shared'] = []
    for (const [ticker, depotPercent] of mine) {
      const investorPercent = inv.weights.get(ticker)
      if (!investorPercent) continue
      percent += Math.min(depotPercent, investorPercent)
      shared.push({ ticker, depotPercent, investorPercent })
    }
    if (percent < 0.5) continue
    shared.sort((a, b) => Math.min(b.depotPercent, b.investorPercent) - Math.min(a.depotPercent, a.investorPercent))
    result.push({ slug: inv.slug, name: inv.name, percent: Math.min(100, percent), filingDate: inv.filingDate, shared })
  }
  return result.sort((a, b) => b.percent - a.percent).slice(0, limit)
}

/** So viele Superinvestoren halten die Aktie laut letzter Meldung (0, wenn keiner oder kein Treffer) */
export function investorCountFor(symbols: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  const all = investorWeights()
  for (const symbol of symbols) {
    const ticker = toUsTicker(symbol)
    let count = 0
    for (const inv of all) if (inv.held.has(ticker)) count++
    counts.set(symbol, count)
  }
  return counts
}
