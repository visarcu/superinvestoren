// src/lib/superinvestorQuarterData.ts
// Server-only: Käufe und Verkäufe der Superinvestoren je Quartal (/superinvestor/activity),
// die Stimmung der letzten acht Quartale und die Zeilen der Investorenliste
// (/superinvestor/investors). Ersetzt die getrennten Rechnungen von Aktivität,
// Momentum und Market Insights.
//
// Regeln wie scripts/buildHomepageHighlights.ts: nur Aktien (keine Puts/Calls), eine
// Änderung zählt ab 5 % der Stückzahl, Berichtsquartal = Einreichungsquartal − 1.
// Verglichen wird nur mit der Meldung des direkt vorangehenden Quartals.

import holdingsHistory, { type Snapshot } from '@/data/holdings'
import { investors } from '@/data/investors'
import { stocks } from '@/data/stocks'
import { investorNames, splitInvestorName } from '@/data/investorNames'
import { getPositionTicker } from '@/lib/holdingsTicker'
import { buildInvestorList } from '@/lib/investorListData'
import { cleanCompanyName } from '@/lib/displayFormat'

const MIN_CHANGE_RATIO = 0.05
/** Ab diesem Wert zählt eine Bewegung zu den "größten Wetten" (kleine Depots verzerren sonst) */
const MIN_BET_VALUE = 25e6
/** Wie viele Quartale die Quartalswahl anbietet */
const QUARTER_OPTIONS = 4
const MOOD_QUARTERS = 8

// Aktiengattungen derselben Firma zählen in den Ranglisten zusammen, jeder Investor einmal
const SAME_FIRM: Record<string, string> = { GOOG: 'GOOGL', 'BRK.A': 'BRK.B', 'BRK-A': 'BRK-B', FOX: 'FOXA', NWS: 'NWSA', 'LEN.B': 'LEN', 'LEN-B': 'LEN' }

export type MoveType = 'neu' | 'auf' | 'ab' | 'raus'

export interface QuarterOption {
  /** URL-Teil, z. B. "q3-2026" */
  key: string
  /** Berichtsquartal, z. B. "Q3 2026" */
  label: string
  /** Einreichungsquartal der Holdings-Dateien, z. B. "2026-Q4" */
  filingQuarter: string
}

export interface Person {
  slug: string
  name: string
  firm: string
  image: string | null
}

export interface StockRank {
  ticker: string | null
  name: string
  count: number
  /** Summe der Käufe bzw. Verkäufe in $ */
  value: number
  /** die drei Investoren mit der größten Bewegung */
  who: string[]
}

export interface Bet extends Person {
  ticker: string | null
  stock: string
  type: MoveType
  value: number
  /** Änderung der Stückzahl in Prozent (null bei neuer Position) */
  sharePct: number | null
  /** Änderung gemessen am Depot, in Prozentpunkten */
  weightDelta: number
}

export interface MoveChip {
  ticker: string | null
  name: string
  type: MoveType
  value: number
  sharePct: number | null
}

export interface InvestorMoves extends Person {
  filed: string | null
  total: number
  counts: Record<MoveType, number>
  buys: MoveChip[]
  sells: MoveChip[]
}

export interface QuarterActivity {
  quarter: QuarterOption
  /** Investoren mit Meldung für dieses Quartal */
  reported: number
  tracked: number
  latestFilingDate: string | null
  counts: Record<MoveType, number>
  mostBought: StockRank[]
  mostSold: StockRank[]
  newPicks: StockRank[]
  exits: StockRank[]
  betsBuy: Bet[]
  betsSell: Bet[]
  investors: InvestorMoves[]
}

export interface MoodPoint {
  label: string
  /** Investoren, die für mehr Geld gekauft als verkauft haben */
  buyers: number
  sellers: number
  total: number
}

export interface InvestorRow extends Person {
  type: 'investor' | 'fund'
  total: number
  positions: number
  top: { label: string; weight: number }[]
  /** Gewichte der zwölf größten Positionen in Prozent (für die kleine Skyline) */
  bars: number[]
  filed: string | null
  quarterLabel: string | null
  /** Meldung für das laufende Quartal liegt vor */
  current: boolean
}

type Position = Snapshot['data']['positions'][number]
type Aggregated = { ticker: string | null; name: string; shares: number; value: number }
type Move = {
  slug: string
  key: string
  ticker: string | null
  name: string
  type: MoveType
  value: number
  sharePct: number | null
  weightDelta: number
}

// ── Grundlagen ─────────────────────────────────────────────────────────────

const isStock = (p: Position) => !p.putCall && (!p.optionType || p.optionType === 'STOCK')
/** CUSIP-Reste, die getPositionTicker zurückgibt, wenn kein Kürzel bekannt ist */
const looksLikeCusip = (t: string) => /^[0-9A-Z]{9}$/.test(t) && /\d/.test(t)

const stockNames = new Map<string, string>()
for (const s of stocks) if (!stockNames.has(s.ticker)) stockNames.set(s.ticker, s.name)

/** "2026-Q4" → "Q3 2026" */
export function reportQuarterLabel(filingQuarter: string): string {
  const [y, q] = filingQuarter.split('-Q').map(Number)
  return q === 1 ? `Q4 ${y - 1}` : `Q${q - 1} ${y}`
}

function previousFilingQuarter(filingQuarter: string): string {
  const [y, q] = filingQuarter.split('-Q').map(Number)
  return q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`
}

function optionFor(filingQuarter: string): QuarterOption {
  const label = reportQuarterLabel(filingQuarter)
  return { key: label.toLowerCase().replace(' ', '-'), label, filingQuarter }
}

const meta = new Map(investors.map(i => [i.slug, i]))

function person(slug: string): Person {
  const full = investorNames[slug] ?? meta.get(slug)?.name ?? slug
  const { name, subtitle } = splitInvestorName(full)
  const image = meta.get(slug)?.imageUrl ?? null
  // Das allgemeine Platzhalterbild sähe überall gleich aus, dann lieber ruhige Initialen (Face)
  return { slug, name: name.trim(), firm: (subtitle ?? '').trim(), image: image && !/neuer-investor/.test(image) ? image : null }
}

/** Schlüssel je Position: Kürzel, sonst der Name aus der Meldung (nie eine CUSIP anzeigen) */
function keyOf(p: Position): { key: string; ticker: string | null; name: string } {
  const t = getPositionTicker(p)
  if (t && !looksLikeCusip(t)) return { key: t, ticker: t, name: cleanCompanyName(stockNames.get(t) ?? p.name ?? t) }
  const raw = (p.name ?? p.cusip ?? '?').trim()
  const nice = raw.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
  return { key: `name:${raw.toUpperCase()}`, ticker: null, name: cleanCompanyName(nice) }
}

function aggregate(positions: Position[] | undefined): Map<string, Aggregated> {
  const map = new Map<string, Aggregated>()
  for (const p of positions ?? []) {
    if (!isStock(p)) continue
    const k = keyOf(p)
    const prev = map.get(k.key)
    if (prev) {
      prev.shares += p.shares
      prev.value += p.value
    } else map.set(k.key, { ticker: k.ticker, name: k.name, shares: p.shares, value: p.value })
  }
  return map
}

function movesBetween(prevSnap: Snapshot, curSnap: Snapshot, slug: string): { moves: Move[]; totalNow: number } {
  const cur = aggregate(curSnap.data.positions)
  const prev = aggregate(prevSnap.data.positions)
  const totalNow = [...cur.values()].reduce((a, b) => a + b.value, 0)
  const totalPrev = [...prev.values()].reduce((a, b) => a + b.value, 0)
  // Gewicht einer Bewegung am größeren der beiden Depots gemessen, damit ein fast
  // leer verkauftes Depot keine Riesen-Wetten vortäuscht
  const base = Math.max(totalNow, totalPrev) || 1
  const moves: Move[] = []
  for (const [key, c] of cur) {
    const p = prev.get(key)
    if (!p || p.shares <= 0) {
      moves.push({ slug, key, ticker: c.ticker, name: c.name, type: 'neu', value: c.value, sharePct: null, weightDelta: c.value / base })
      continue
    }
    const diff = c.shares - p.shares
    if (Math.abs(diff) / p.shares < MIN_CHANGE_RATIO) continue
    const price = c.shares > 0 ? c.value / c.shares : 0
    const value = Math.abs(diff) * price
    moves.push({
      slug,
      key,
      ticker: c.ticker,
      name: c.name,
      type: diff > 0 ? 'auf' : 'ab',
      value,
      sharePct: (diff / p.shares) * 100,
      weightDelta: (diff > 0 ? value : -value) / base,
    })
  }
  for (const [key, p] of prev) {
    if (cur.has(key) || p.shares <= 0) continue
    moves.push({ slug, key, ticker: p.ticker, name: p.name, type: 'raus', value: p.value, sharePct: -100, weightDelta: -p.value / base })
  }
  return { moves, totalNow }
}

const isBuy = (m: { type: MoveType }) => m.type === 'neu' || m.type === 'auf'

// Je Investor die letzte Meldung je Einreichungsquartal (Berichtigungen ersetzen die erste)
let snapshotIndex: Map<string, Map<string, Snapshot>> | null = null
function bySlugAndQuarter(): Map<string, Map<string, Snapshot>> {
  if (snapshotIndex) return snapshotIndex
  const index = new Map<string, Map<string, Snapshot>>()
  for (const [slug, snaps] of Object.entries(holdingsHistory)) {
    if (!Array.isArray(snaps) || snaps.length === 0) continue
    const m = new Map<string, Snapshot>()
    for (const s of snaps) if (s?.quarter && s.data?.positions) m.set(s.quarter, s)
    if (m.size > 0) index.set(slug, m)
  }
  snapshotIndex = index
  return index
}

// ── Quartale ───────────────────────────────────────────────────────────────

let optionsCache: QuarterOption[] | null = null
/** Die letzten vier Berichtsquartale, das neueste zuerst */
export function quarterOptions(): QuarterOption[] {
  if (optionsCache) return optionsCache
  const filing = new Set<string>()
  for (const m of bySlugAndQuarter().values()) for (const q of m.keys()) filing.add(q)
  optionsCache = [...filing].sort().reverse().slice(0, QUARTER_OPTIONS).map(optionFor)
  return optionsCache
}

function rank(moves: Move[], types: MoveType[], limit: number): StockRank[] {
  const byStock = new Map<string, Map<string, Move>>()
  for (const m of moves) {
    if (!types.includes(m.type)) continue
    const key = SAME_FIRM[m.key] ?? m.key
    const group = byStock.get(key) ?? new Map<string, Move>()
    const seen = group.get(m.slug)
    if (seen) group.set(m.slug, { ...seen, value: seen.value + m.value })
    else group.set(m.slug, key !== m.key ? { ...m, key, ticker: key } : m)
    byStock.set(key, group)
  }
  return [...byStock.values()]
    .map(group => [...group.values()].sort((a, b) => b.value - a.value))
    .map(list => ({
      ticker: list[0].ticker,
      name: list[0].name,
      count: list.length,
      value: Math.round(list.reduce((a, m) => a + m.value, 0)),
      who: list.slice(0, 3).map(m => person(m.slug).name),
    }))
    .sort((a, b) => b.count - a.count || b.value - a.value)
    .slice(0, limit)
}

function bets(moves: Move[], dir: 'buy' | 'sell', limit: number): Bet[] {
  return moves
    .filter(m => (dir === 'buy' ? isBuy(m) && m.weightDelta > 0 : !isBuy(m) && m.weightDelta < 0))
    .filter(m => m.value >= MIN_BET_VALUE)
    .sort((a, b) => Math.abs(b.weightDelta) - Math.abs(a.weightDelta))
    .slice(0, limit)
    .map(m => ({
      ...person(m.slug),
      ticker: m.ticker,
      stock: m.name,
      type: m.type,
      value: Math.round(m.value),
      sharePct: m.sharePct,
      weightDelta: Math.round(m.weightDelta * 1000) / 10,
    }))
}

const chip = (m: Move): MoveChip => ({ ticker: m.ticker, name: m.name, type: m.type, value: Math.round(m.value), sharePct: m.sharePct })

const activityCache = new Map<string, QuarterActivity | null>()

/** Käufe und Verkäufe für ein Berichtsquartal ("q3-2026"); ohne Angabe das neueste. */
export function quarterActivity(key?: string): QuarterActivity | null {
  const option = key ? quarterOptions().find(o => o.key === key) : quarterOptions()[0]
  if (!option) return null
  if (activityCache.has(option.key)) return activityCache.get(option.key)!

  const index = bySlugAndQuarter()
  const previous = previousFilingQuarter(option.filingQuarter)
  const all: Move[] = []
  const perInvestor: InvestorMoves[] = []
  let reported = 0
  let latestFilingDate: string | null = null

  for (const [slug, quarters] of index) {
    const cur = quarters.get(option.filingQuarter)
    if (!cur) continue
    reported++
    const filed = cur.data.date ?? null
    if (filed && (!latestFilingDate || filed > latestFilingDate)) latestFilingDate = filed
    const prev = quarters.get(previous)
    if (!prev) continue
    const { moves, totalNow } = movesBetween(prev, cur, slug)
    if (moves.length === 0) continue
    all.push(...moves)
    const counts = { neu: 0, auf: 0, ab: 0, raus: 0 } as Record<MoveType, number>
    for (const m of moves) counts[m.type]++
    perInvestor.push({
      ...person(slug),
      filed,
      total: Math.round(totalNow),
      counts,
      buys: moves.filter(isBuy).sort((a, b) => b.value - a.value).slice(0, 5).map(chip),
      sells: moves.filter(m => !isBuy(m)).sort((a, b) => b.value - a.value).slice(0, 5).map(chip),
    })
  }
  perInvestor.sort((a, b) => (b.filed ?? '').localeCompare(a.filed ?? '') || b.total - a.total)

  const counts = { neu: 0, auf: 0, ab: 0, raus: 0 } as Record<MoveType, number>
  for (const m of all) counts[m.type]++

  const result: QuarterActivity | null =
    reported === 0
      ? null
      : {
          quarter: option,
          reported,
          tracked: index.size,
          latestFilingDate,
          counts,
          mostBought: rank(all, ['neu', 'auf'], 6),
          mostSold: rank(all, ['ab', 'raus'], 6),
          newPicks: rank(all, ['neu'], 6),
          exits: rank(all, ['raus'], 6),
          betsBuy: bets(all, 'buy', 6),
          betsSell: bets(all, 'sell', 6),
          investors: perInvestor,
        }
  activityCache.set(option.key, result)
  return result
}

let moodCache: MoodPoint[] | null = null
/**
 * Wie viele Investoren je Quartal unterm Strich gekauft bzw. verkauft haben. Jeder
 * Investor zählt einmal, egal wie groß sein Depot ist.
 */
export function moodHistory(): MoodPoint[] {
  if (moodCache) return moodCache
  const mood = new Map<string, MoodPoint>()
  for (const [slug, quarters] of bySlugAndQuarter()) {
    for (const [q, cur] of quarters) {
      const prev = quarters.get(previousFilingQuarter(q))
      if (!prev) continue
      const { moves } = movesBetween(prev, cur, slug)
      const bought = moves.filter(isBuy).reduce((a, m) => a + m.value, 0)
      const sold = moves.filter(m => !isBuy(m)).reduce((a, m) => a + m.value, 0)
      const point = mood.get(q) ?? { label: reportQuarterLabel(q), buyers: 0, sellers: 0, total: 0 }
      point.total++
      if (bought > sold) point.buyers++
      else if (sold > bought) point.sellers++
      mood.set(q, point)
    }
  }
  moodCache = [...mood.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-MOOD_QUARTERS)
    .map(([, p]) => p)
  return moodCache
}

// ── Investorenliste ────────────────────────────────────────────────────────

let rowsCache: InvestorRow[] | null = null
/** Alle Investoren mit Depotwert, größten Positionen und kleiner Skyline, nach Depotwert sortiert */
export function investorRows(): InvestorRow[] {
  if (rowsCache) return rowsCache
  const index = bySlugAndQuarter()
  const latestFiling = quarterOptions()[0]?.filingQuarter
  rowsCache = buildInvestorList().map(inv => {
    const quarters = index.get(inv.slug)
    const lastQuarter = quarters ? [...quarters.keys()].sort().at(-1) : undefined
    const snap = lastQuarter ? quarters!.get(lastQuarter) : undefined
    const held = snap ? [...aggregate(snap.data.positions).values()].sort((a, b) => b.value - a.value) : []
    const sum = held.reduce((a, b) => a + b.value, 0)
    const weight = (v: number) => (sum > 0 ? Math.round((v / sum) * 1000) / 10 : 0)
    const p = person(inv.slug)
    return {
      ...p,
      name: p.name || inv.name,
      firm: p.firm || inv.subtitle,
      type: inv.type,
      total: Math.round(inv.totalValue),
      positions: held.length,
      top: held.slice(0, 3).map(h => ({ label: h.ticker ?? h.name, weight: weight(h.value) })),
      bars: held.slice(0, 12).map(h => weight(h.value)),
      filed: snap?.data.date ?? null,
      quarterLabel: lastQuarter ? reportQuarterLabel(lastQuarter) : null,
      current: !!lastQuarter && lastQuarter === latestFiling,
    }
  })
  return rowsCache
}
