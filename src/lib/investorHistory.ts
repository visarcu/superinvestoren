// src/lib/investorHistory.ts
// Server-only: bereinigte 13F-Historie für Finclue AI.
//
// Die Rohdaten (src/data/holdings) haben drei Fehler, die jede Auswertung über
// mehrere Quartale oder Investoren verfälschen:
//   - Werte um den Faktor 1.000 daneben (Chou, Triple Frond Q3 2026), erkannt am
//     Preis je Aktie der anderen Investoren im selben Quartal
//   - vermutlich unvollständige Meldungen (Cantillon Q2 2026: 0,7 statt 15 Mrd. $), nur markiert
//   - Stückzahlen vor Aktiensplits, siehe changesBetween() und splitFactor()
// Die Rohdaten sind rund 38 MB groß: nur über dynamischen Import laden.

import holdingsHistory, { type Snapshot } from '@/data/holdings'
import { investorNames, splitInvestorName } from '@/data/investorNames'
import { stocks } from '@/data/stocks'
import { fmp } from '@/lib/ai/data/fmp'
import { shortCompanyName } from '@/lib/displayFormat'
import { getPositionTicker } from '@/lib/holdingsTicker'
import { reportQuarter } from '@/lib/investorQuarterSummary'

type Position = Snapshot['data']['positions'][number]

export interface Holding {
  /** Kürzel, sonst CUSIP */
  key: string
  ticker: string | null
  name: string
  shares: number
  value: number
}

export interface InvestorQuarter {
  /** Jahr * 4 + Quartal, fortlaufend */
  index: number
  /** Berichtsquartal, z. B. "Q3 2026" */
  label: string
  /** letzter Tag des Berichtsquartals */
  end: string
  filingDate: string
  total: number
  holdings: Map<string, Holding>
  /** gemeldete Optionen, zählen nicht als Aktien; value ist der Nennwert der zugrunde liegenden Aktien */
  options: Array<{ name: string; ticker: string | null; kind: 'Put' | 'Call' | 'Option'; value: number }>
}

export interface InvestorHistory {
  slug: string
  name: string
  firm: string | null
  /** ältestes zuerst */
  quarters: InvestorQuarter[]
  /** Meldungen, deren Wert gegenüber dem Vorquartal auf unter 15 % fällt: Auflösung oder unvollständig eingelesen */
  suspicious: string[]
}

const history = holdingsHistory as Record<string, Snapshot[]>
const isOption = (p: Position) => !!p.putCall || (!!p.optionType && p.optionType !== 'STOCK')

const stockByTicker = new Map(stocks.map(s => [s.ticker.toUpperCase(), s]))

/** Gattungen mit nahezu gleichem Kurs: in Verläufen und Ranglisten eine Aktie, auf der Investor-Seite getrennt */
const SAME_COMPANY: Record<string, string> = { GOOG: 'GOOGL' }
export function canonicalTicker(ticker: string): string {
  return SAME_COMPANY[ticker] ?? ticker
}

/** Alle Gattungen, die zu einem Kürzel gehören */
export function shareClasses(ticker: string): string[] {
  const main = canonicalTicker(ticker)
  return [main, ...Object.keys(SAME_COMPANY).filter(t => SAME_COMPANY[t] === main)]
}

function displayName(ticker: string | null, raw: string): string {
  const known = ticker ? stockByTicker.get(ticker) : undefined
  return known?.name ? shortCompanyName(known.name) : raw.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  return s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2
}

/** Üblicher Preis je Aktie laut allen Investoren, je Meldequartal und CUSIP */
let reference: Map<string, number> | null = null
function referencePrices(): Map<string, number> {
  if (reference) return reference
  const seen = new Map<string, number[]>()
  for (const snaps of Object.values(history)) {
    for (const snap of snaps ?? []) {
      for (const p of snap.data?.positions ?? []) {
        if (isOption(p) || !(p.shares > 0) || !(p.value > 0)) continue
        const key = `${snap.quarter}|${p.cusip}`
        const list = seen.get(key)
        if (list) list.push(p.value / p.shares)
        else seen.set(key, [p.value / p.shares])
      }
    }
  }
  reference = new Map()
  for (const [key, list] of seen) if (list.length >= 3) reference.set(key, median(list))
  return reference
}

/** 1, 1000 oder 1/1000: womit die Werte einer Meldung zu multiplizieren sind */
function valueScale(snap: Snapshot): number {
  const prices = referencePrices()
  const ratios: number[] = []
  for (const p of snap.data.positions) {
    if (isOption(p) || !(p.shares > 0) || !(p.value > 0)) continue
    const usual = prices.get(`${snap.quarter}|${p.cusip}`)
    if (usual) ratios.push(p.value / p.shares / usual)
  }
  if (ratios.length < 3) return 1
  const m = median(ratios)
  if (m > 300 && m < 3000) return 1 / 1000
  if (m < 1 / 300 && m > 1 / 3000) return 1000
  return 1
}

function quarterEnd(q: number, year: number): string {
  return `${year}-${['03-31', '06-30', '09-30', '12-31'][q - 1]}`
}

function toQuarter(snap: Snapshot): InvestorQuarter | null {
  const { date, positions } = snap.data
  if (!date) return null
  const { q, year } = reportQuarter(date)
  const scale = valueScale(snap)
  const holdings = new Map<string, Holding>()
  const options: InvestorQuarter['options'] = []
  for (const p of positions) {
    const ticker = getPositionTicker(p)?.toUpperCase() ?? null
    if (isOption(p)) {
      const kind = /put/i.test(p.putCall ?? p.optionType ?? '') ? 'Put' : /call/i.test(p.putCall ?? p.optionType ?? '') ? 'Call' : 'Option'
      options.push({ name: displayName(ticker, p.name), ticker, kind, value: (p.value || 0) * scale })
      continue
    }
    const key = ticker ?? p.cusip
    const entry = holdings.get(key)
    if (entry) {
      entry.shares += p.shares || 0
      entry.value += (p.value || 0) * scale
    } else {
      holdings.set(key, { key, ticker, name: displayName(ticker, p.name), shares: p.shares || 0, value: (p.value || 0) * scale })
    }
  }
  let total = 0
  const names = new Map<string, number>()
  for (const h of holdings.values()) {
    total += h.value
    names.set(h.name, (names.get(h.name) ?? 0) + 1)
  }
  // Mehrere Gattungen derselben Firma (Alphabet, Lennar) unterscheidbar machen
  for (const h of holdings.values()) if (h.ticker && (names.get(h.name) ?? 0) > 1) h.name = `${h.name} (${h.ticker})`
  return { index: year * 4 + q, label: `Q${q} ${year}`, end: quarterEnd(q, year), filingDate: date, total, holdings, options }
}

const cache = new Map<string, InvestorHistory | null>()

export function investorSlugs(): string[] {
  return Object.keys(history).filter(s => history[s]?.length > 0)
}

export function getInvestorHistory(slug: string): InvestorHistory | null {
  const cached = cache.get(slug)
  if (cached !== undefined) return cached
  const snaps = history[slug]
  if (!snaps?.length) {
    cache.set(slug, null)
    return null
  }
  const quarters: InvestorQuarter[] = []
  const suspicious: string[] = []
  for (const q of snaps.map(toQuarter).filter((x): x is InvestorQuarter => x !== null).sort((a, b) => a.index - b.index || a.filingDate.localeCompare(b.filingDate))) {
    const before = quarters[quarters.length - 1]
    if (before && before.holdings.size >= 5 && q.total < before.total * 0.15) suspicious.push(q.label)
    // Zwei Meldungen für dasselbe Quartal: die spätere gilt
    if (before && before.index === q.index) quarters[quarters.length - 1] = q
    else quarters.push(q)
  }
  const { name, subtitle } = splitInvestorName(investorNames[slug] ?? slug)
  const result: InvestorHistory | null = quarters.length > 0 ? { slug, name, firm: subtitle ?? null, quarters, suspicious } : null
  cache.set(slug, result)
  return result
}

/** Neuestes Berichtsquartal über alle Investoren */
let newest = 0
export function newestQuarter(): number {
  if (newest === 0) {
    for (const slug of investorSlugs()) {
      const h = getInvestorHistory(slug)
      if (h) newest = Math.max(newest, h.quarters[h.quarters.length - 1].index)
    }
  }
  return newest
}

export function quarterLabel(index: number): string {
  const q = index % 4 === 0 ? 4 : index % 4
  return `Q${q} ${(index - q) / 4}`
}

export type ChangeKind = 'neu gekauft' | 'aufgestockt' | 'reduziert' | 'ganz verkauft'

export interface Change {
  key: string
  ticker: string | null
  name: string
  kind: ChangeKind
  /** Veränderung der Stückzahl in Prozent, nur aufgestockt und reduziert */
  pct: number | null
  /** ungefährer Betrag der gekauften oder verkauften Stücke in USD */
  amount: number
  /** Anteil am Depot nach der Veränderung, 0..1 */
  share: number
}

/** Käufe und Verkäufe zwischen zwei Meldungen, Aktiensplits herausgerechnet */
export async function changesBetween(before: InvestorQuarter, after: InvestorQuarter): Promise<Change[]> {
  const list: Change[] = []
  await Promise.all([...after.holdings].map(async ([key, now]) => {
    const old = before.holdings.get(key)
    const price = now.shares > 0 ? now.value / now.shares : 0
    const share = after.total > 0 ? now.value / after.total : 0
    if (!old || old.shares <= 0) {
      if (now.shares > 0) list.push({ key, ticker: now.ticker, name: now.name, kind: 'neu gekauft', pct: null, amount: now.value, share })
      return
    }
    if (now.shares <= 0) {
      list.push({ key, ticker: now.ticker, name: now.name, kind: 'ganz verkauft', pct: null, amount: old.value, share: 0 })
      return
    }
    let factor = 1
    if (looksLikeSplit(old, now)) {
      const splits = now.ticker ? await loadSplits(now.ticker) : null
      // Ohne Splitliste ist offen, ob gekauft oder gesplittet wurde
      if (!splits) return
      factor = splits.filter(x => x.date > before.end && x.date <= after.end).reduce((f, x) => f * x.ratio, 1)
    }
    const delta = now.shares - old.shares * factor
    const pct = (delta / (old.shares * factor)) * 100
    if (Math.abs(pct) < 0.01) return
    list.push({ key, ticker: now.ticker, name: now.name, kind: delta > 0 ? 'aufgestockt' : 'reduziert', pct, amount: Math.abs(delta) * price, share })
  }))
  for (const [key, old] of before.holdings) {
    if (!after.holdings.has(key) && old.shares > 0) list.push({ key, ticker: old.ticker, name: old.name, kind: 'ganz verkauft', pct: null, amount: old.value, share: 0 })
  }
  return list.sort((a, b) => b.amount - a.amount)
}

/** Springt der Preis je Aktie stark, entscheidet die Splitliste, ob es ein Split war */
function looksLikeSplit(old: Holding, now: Holding): boolean {
  if (!(old.value > 0 && now.value > 0)) return false
  const price = old.value / old.shares / (now.value / now.shares)
  return price > 1.4 || price < 0.71
}

type Split = { date: string; ratio: number }
const splitCache = new Map<string, { at: number; value: Promise<Split[] | null> }>()

/** Aktiensplits eines Werts: Datum und Faktor, neuestes zuerst. null = nicht abrufbar */
export function loadSplits(symbol: string): Promise<Split[] | null> {
  const hit = splitCache.get(symbol)
  if (hit && Date.now() - hit.at < 6 * 3_600_000) return hit.value
  const value = fetchSplits(symbol)
  splitCache.set(symbol, { at: Date.now(), value })
  // Ausfall nicht merken
  void value.then(v => v === null && splitCache.delete(symbol))
  return value
}

async function fetchSplits(symbol: string): Promise<Split[] | null> {
  const data = await fmp<{ historical?: Array<{ date: string; numerator: number; denominator: number }> }>(
    `/api/v3/historical-price-full/stock_split/${encodeURIComponent(symbol)}`, {}, { revalidate: 24 * 3600 },
  )
  if (!data) return null
  return (data.historical ?? [])
    .map(s => ({ date: s.date, ratio: s.numerator / s.denominator }))
    .filter(s => Number.isFinite(s.ratio) && s.ratio > 0 && (s.ratio >= 1.4 || s.ratio <= 0.7))
}

/** Faktor, mit dem eine Stückzahl vom Quartalsende auf heutige Stücke kommt */
export function splitFactor(splits: Split[], end: string): number {
  return splits.filter(s => s.date > end).reduce((f, s) => f * s.ratio, 1)
}
