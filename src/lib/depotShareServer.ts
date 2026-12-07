// src/lib/depotShareServer.ts
//
// Geteilte Depots, Serverseite:
// - Freigaben des angemeldeten Inhabers lesen und speichern (für /api/portfolio/share)
// - das geteilte Depot für die öffentliche Seite /depot/<token> laden
//
// Die öffentliche Fassung enthält ausschließlich Prozentwerte: Gewicht je
// Position, auf Wunsch Rendite gesamt und je Position. Eurobeträge, Stückzahlen,
// Einstandskurse, Buchungen, Bargeld und alles zum Inhaber verlassen diese Datei nicht.
//
// Bewertung wie im Depot selbst: Live-Kurse über den Kursdienst, ohne Kurs zählt
// die Position zum Einstand (lib/portfolio/metrics valuateHolding).

import { randomInt } from 'crypto'
import { stocks } from '@/data/stocks'
import {
  SHARE_DEFAULT_TITLE,
  SHARE_TOKEN_PATTERN,
  cleanShareTitle,
  type DepotShare,
} from '@/lib/depotShare'
import { getExchangeRate } from '@/lib/exchangeRates'
import { detectTickerCurrency } from '@/lib/fmp'
import { investorCountFor, overlapWithInvestors, toUsTicker, type InvestorOverlap } from '@/lib/investorOverlap'
import { convertAmount } from '@/lib/marketData/currency'
import { getQuotes } from '@/lib/marketData/quoteService'
import {
  calculateDepotReturn,
  calculateDepotXirr,
  calculateRealizedGains,
  estimateMissingAmounts,
  filterPerformanceTransactions,
  valuateHolding,
  type Holding,
  type Transaction,
} from '@/lib/portfolio/metrics'
import { isSampleDepot } from '@/lib/sampleDepotShared'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

const TABLE = 'portfolio_shares'
const SHARE_COLUMNS = 'portfolio_id, token, title, show_performance, created_at'

interface ShareRow {
  portfolio_id: string
  token: string
  title: string | null
  show_performance: boolean
  created_at: string
}

const toShare = (row: ShareRow): DepotShare => ({
  portfolioId: row.portfolio_id,
  token: row.token,
  title: row.title,
  showPerformance: row.show_performance,
  createdAt: row.created_at,
})

/** Fehler mit einer Meldung, die der Inhaber sehen darf */
export class ShareError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

// — Inhaber —

export async function listShares(userId: string): Promise<DepotShare[]> {
  const { data, error } = await supabaseAdmin.from(TABLE).select(SHARE_COLUMNS).eq('user_id', userId)
  if (error) throw new Error('Freigaben nicht lesbar')
  return ((data ?? []) as ShareRow[]).map(toShare)
}

// Ohne l, i, o, 0 und 1: Der Link wird auch abgetippt und vorgelesen
const TOKEN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const TOKEN_LENGTH = 12

function newToken(): string {
  let token = ''
  for (let i = 0; i < TOKEN_LENGTH; i++) token += TOKEN_ALPHABET[randomInt(TOKEN_ALPHABET.length)]
  return token
}

export interface SaveShareInput {
  portfolioId: string
  enabled: boolean
  /** undefined = unverändert lassen */
  title?: unknown
  showPerformance?: unknown
}

/**
 * Freigabe ein- oder ausschalten bzw. ändern. Ausschalten löscht die Zeile:
 * Der alte Link ist damit endgültig tot, erneutes Einschalten ergibt einen neuen.
 * @returns die Freigabe oder null (ausgeschaltet)
 */
export async function saveShare(userId: string, input: SaveShareInput): Promise<DepotShare | null> {
  // Das Depot muss dem angemeldeten Nutzer gehören
  const { data: depot, error: depotError } = await supabaseAdmin
    .from('portfolios')
    .select('id, broker_name')
    .eq('id', input.portfolioId)
    .eq('user_id', userId)
    .maybeSingle()
  if (depotError) throw new Error('Depot nicht lesbar')
  if (!depot) throw new ShareError('Depot nicht gefunden', 404)

  if (!input.enabled) {
    const { error } = await supabaseAdmin.from(TABLE).delete().eq('portfolio_id', depot.id).eq('user_id', userId)
    if (error) throw new Error('Freigabe nicht löschbar')
    return null
  }

  if (isSampleDepot(depot)) throw new ShareError('Das Beispieldepot lässt sich nicht teilen.', 400)

  const { data: existing, error: existingError } = await supabaseAdmin
    .from(TABLE)
    .select(SHARE_COLUMNS)
    .eq('portfolio_id', depot.id)
    .maybeSingle()
  if (existingError) throw new Error('Freigabe nicht lesbar')

  if (existing) {
    const changes: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (input.title !== undefined) changes.title = cleanShareTitle(input.title)
    if (input.showPerformance !== undefined) changes.show_performance = input.showPerformance !== false
    const { data, error } = await supabaseAdmin
      .from(TABLE)
      .update(changes)
      .eq('portfolio_id', depot.id)
      .select(SHARE_COLUMNS)
      .single()
    if (error) throw new Error('Freigabe nicht speicherbar')
    return toShare(data as ShareRow)
  }

  // Neuer Link. Ein doppeltes Token ist praktisch ausgeschlossen, wird aber abgefangen.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await supabaseAdmin
      .from(TABLE)
      .insert({
        portfolio_id: depot.id,
        user_id: userId,
        token: newToken(),
        title: cleanShareTitle(input.title),
        show_performance: input.showPerformance !== false,
      })
      .select(SHARE_COLUMNS)
      .single()
    if (!error) return toShare(data as ShareRow)
    // 23505 = unique_violation (Token schon vergeben)
    if (error.code !== '23505') throw new Error('Freigabe nicht speicherbar')
  }
  throw new Error('Freigabe nicht speicherbar')
}

// — Öffentliche Seite —

export interface SharedPosition {
  symbol: string
  name: string
  /** Anteil an den Wertpapieren des Depots, 0 bis 100 */
  percent: number
  /** Kursgewinn seit Kauf in Prozent; null, wenn die Rendite nicht geteilt ist oder der Kurs fehlt */
  gainPercent: number | null
  /** So viele Superinvestoren halten die Aktie laut letzter 13F-Meldung */
  investors: number
  /** Öffentliche Aktienseite, falls es eine gibt */
  stockHref: string | null
}

export interface SharedPerformance {
  totalReturnPercent: number
  /** Rendite pro Jahr (XIRR); null bei Depots, die jünger als ein Jahr sind */
  xirrPercent: number | null
  dayChangePercent: number
  /** Tag der ersten Buchung (ISO) */
  since: string | null
}

export interface SharedDepot {
  token: string
  title: string
  positions: SharedPosition[]
  /** null, wenn der Inhaber die Rendite nicht teilt */
  performance: SharedPerformance | null
  overlaps: InvestorOverlap[]
  /** Positionen ohne aktuellen Kurs (zählen zum Einstand) */
  missingPrices: number
  /** Zeitpunkt der Bewertung (ISO) */
  quotedAt: string
}

const PAGE = 1000
const MAX_TRANSACTIONS = 20_000
const MAX_POSITIONS = 2000
const stockTickers = new Set(stocks.map(s => s.ticker))

async function loadTransactions(portfolioId: string): Promise<Transaction[]> {
  const rows: Transaction[] = []
  for (let offset = 0; offset < MAX_TRANSACTIONS; offset += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('portfolio_transactions')
      .select('id, portfolio_id, type, symbol, name, quantity, price, total_value, fee, date, created_at, notes')
      .eq('portfolio_id', portfolioId)
      .order('date', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE - 1)
    if (error) throw new Error('Buchungen nicht lesbar')
    rows.push(...((data ?? []) as unknown as Transaction[]))
    if (!data || data.length < PAGE) break
  }
  return rows
}

/** Mehrere Zeilen zum selben Wertpapier zusammenführen (Stückzahl addiert, Einstand gewichtet) */
function mergeBySymbol(rows: any[]): any[] {
  const merged = new Map<string, any>()
  for (const row of rows) {
    const quantity = Number(row.quantity) || 0
    const symbol = String(row.symbol || '').trim()
    if (quantity <= 0 || !symbol) continue
    const price = Number(row.purchase_price) || 0
    const key = symbol.toUpperCase()
    const entry = merged.get(key)
    if (!entry) {
      merged.set(key, { ...row, symbol, quantity, purchase_price: price })
      continue
    }
    const total = entry.quantity + quantity
    entry.purchase_price = (entry.quantity * entry.purchase_price + quantity * price) / total
    entry.quantity = total
    // Kauf-Wechselkurse der Zeilen unterscheiden sich: keine Aufteilung in Kurs und Währung
    entry.purchase_fx_rate = null
    if (row.purchase_date && (!entry.purchase_date || row.purchase_date < entry.purchase_date)) entry.purchase_date = row.purchase_date
  }
  return [...merged.values()]
}

/** Live-Kurse in Euro, gleiche Bausteine wie /api/portfolio/summary und die Finclue AI */
async function valuate(rows: any[]): Promise<Holding[]> {
  if (rows.length === 0) return []
  const symbols = [...new Set(rows.map(r => String(r.symbol)))]
  const quotes = await getQuotes(symbols)
  const currencies = [...new Set(symbols.map(s => detectTickerCurrency(s)))].filter(c => c !== 'EUR')
  const byCurrency: Record<string, number | null> = Object.fromEntries(
    await Promise.all(currencies.map(async c => [c, await getExchangeRate(c, 'EUR')] as const)),
  )
  const rates = { usdToEurRate: byCurrency.USD ?? null, gbpToEurRate: byCurrency.GBP ?? null, byCurrency }

  const prices = new Map<string, { price: number; change: number }>()
  for (const symbol of symbols) {
    const quote = quotes.get(symbol.toUpperCase())
    if (!quote) continue
    const currency = detectTickerCurrency(symbol)
    const price = await convertAmount(quote.price, quote.currency, currency === 'GBP' ? 'GBX' : currency)
    if (price === null || price <= 0) continue
    prices.set(symbol, { price, change: quote.changePercent })
  }
  return rows.map(row => {
    const quote = prices.get(row.symbol)
    return valuateHolding(row, quote?.price ?? 0, quote?.change ?? 0, rates)
  })
}

const DAY_MS = 86_400_000

function performanceOf(holdings: Holding[], transactions: Transaction[], stockValue: number): SharedPerformance {
  // Dieselbe Rechnung wie die Kennzahl "Gesamtrendite" im Depot (summarizeDepot)
  const filtered = filterPerformanceTransactions(transactions, holdings)
  const enriched = estimateMissingAmounts(filtered, holdings)
  const result = calculateDepotReturn(filtered, holdings, calculateRealizedGains(enriched))

  const dayChange = holdings.reduce((sum, h) => sum + (h.day_change_value || 0), 0)
  const before = stockValue - dayChange

  const dates = [
    ...transactions.map(t => t.date),
    ...holdings.map(h => h.purchase_date),
  ].filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d))
  const since = dates.length > 0 ? dates.reduce((min, d) => (d < min ? d : min)).slice(0, 10) : null

  // Eine Jahresrendite aus wenigen Wochen wäre eine Hochrechnung, keine Angabe
  const oldEnough = since !== null && Date.now() - new Date(since).getTime() >= 365 * DAY_MS
  const xirr = oldEnough ? calculateDepotXirr(enriched, holdings, stockValue) : null

  return {
    totalReturnPercent: result.totalPercent,
    xirrPercent: xirr !== null && Number.isFinite(xirr) && Math.abs(xirr) < 1000 ? xirr : null,
    dayChangePercent: before > 0 ? (dayChange / before) * 100 : 0,
    since,
  }
}

/** Geteiltes Depot zum Link, oder null (kein solcher Link, Freigabe beendet, Depot gelöscht) */
export async function loadSharedDepot(token: string): Promise<SharedDepot | null> {
  if (!SHARE_TOKEN_PATTERN.test(token)) return null

  const { data: share, error: shareError } = await supabaseAdmin
    .from(TABLE)
    .select('portfolio_id, token, title, show_performance')
    .eq('token', token)
    .maybeSingle()
  if (shareError) throw new Error('Freigabe nicht lesbar')
  if (!share) return null

  const { data: depot, error: depotError } = await supabaseAdmin
    .from('portfolios')
    .select('id, broker_name')
    .eq('id', share.portfolio_id)
    .maybeSingle()
  if (depotError) throw new Error('Depot nicht lesbar')
  if (!depot || isSampleDepot(depot)) return null

  const [holdingRows, transactions] = await Promise.all([
    supabaseAdmin
      .from('portfolio_holdings')
      .select('id, portfolio_id, symbol, name, quantity, purchase_price, purchase_date, purchase_fx_rate')
      .eq('portfolio_id', depot.id)
      .limit(MAX_POSITIONS),
    share.show_performance ? loadTransactions(depot.id) : Promise.resolve<Transaction[]>([]),
  ])
  if (holdingRows.error) throw new Error('Positionen nicht lesbar')

  const holdings = (await valuate(mergeBySymbol(holdingRows.data ?? []))).sort((a, b) => b.value - a.value)
  const stockValue = holdings.reduce((sum, h) => sum + h.value, 0)
  const base = {
    token: share.token as string,
    title: (share.title as string | null) || SHARE_DEFAULT_TITLE,
    quotedAt: new Date().toISOString(),
  }
  if (stockValue <= 0) return { ...base, positions: [], performance: null, overlaps: [], missingPrices: 0 }

  const investorCounts = investorCountFor(holdings.map(h => h.symbol))
  const positions: SharedPosition[] = holdings.map(h => {
    const usTicker = toUsTicker(h.symbol)
    const hasCost = h.purchase_price_display > 0
    return {
      symbol: h.symbol,
      name: h.name || h.symbol,
      percent: (h.value / stockValue) * 100,
      gainPercent: share.show_performance && !h.price_missing && hasCost ? h.gain_loss_percent : null,
      investors: investorCounts.get(h.symbol) ?? 0,
      stockHref: stockTickers.has(usTicker) ? `/aktie/${usTicker.toLowerCase()}` : null,
    }
  })

  return {
    ...base,
    positions,
    performance: share.show_performance ? performanceOf(holdings, transactions, stockValue) : null,
    overlaps: overlapWithInvestors(positions.map(p => ({ symbol: p.symbol, percent: p.percent }))),
    missingPrices: holdings.filter(h => h.price_missing).length,
  }
}

// Seite und Metadaten fragen im selben Aufruf beide nach dem Depot: die zweite
// Anfrage bekommt das Ergebnis der ersten. Nur wenige Sekunden, damit ein
// abgeschalteter Link sofort tot ist.
const DEDUPE_MS = 3000
const inFlight = new Map<string, { at: number; result: Promise<SharedDepot | null> }>()

export function loadSharedDepotOnce(token: string): Promise<SharedDepot | null> {
  const now = Date.now()
  for (const [key, entry] of inFlight) if (now - entry.at > DEDUPE_MS) inFlight.delete(key)
  const hit = inFlight.get(token)
  if (hit) return hit.result
  const result = loadSharedDepot(token)
  inFlight.set(token, { at: now, result })
  result.catch(() => inFlight.delete(token))
  return result
}
