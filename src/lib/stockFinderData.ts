// src/lib/stockFinderData.ts
// Daten des Aktien-Finders, nur für den Server.
//
// Fundamentaldaten kommen aus public/data/stocks-screener.json (erzeugt von
// scripts/update-stocks-screener.ts). Kurs und Marktkapitalisierung kommen bei
// jeder Suche aus dem FMP-Screener: ein Abruf für alle US-Aktien, je
// Serverinstanz zehn Minuten gehalten. Dateikurse werden nie angezeigt; fällt
// der Abruf aus, gibt es eine Fehlermeldung statt alter Kurse.

import fs from 'fs'
import path from 'path'
import {
  buildFinderStock,
  type FinderStock,
  type LiveQuote,
  type ScreenerFile,
  type ScreenerStock,
} from './stockFinder'

// ── Fundamentaldaten ────────────────────────────────────────────────────────

export interface Fundamentals {
  /** Ende des letzten vollständigen Laufs (ISO) */
  updatedAt: string
  /** Nur Aktien mit Fundamentaldaten */
  rows: ScreenerStock[]
  industries: string[]
  /** Untergrenze der Marktkapitalisierung, ab der die Datei Fundamentaldaten führt (US-Dollar) */
  minMarketCap: number | null
  mtimeMs: number
}

let fundamentals: Fundamentals | null = null

/** null, wenn die Datei fehlt oder noch im alten Format (ohne refMarketCap) vorliegt */
export function loadFundamentals(): Fundamentals | null {
  const filePath = path.join(process.cwd(), 'public', 'data', 'stocks-screener.json')
  try {
    const { mtimeMs } = fs.statSync(filePath)
    if (fundamentals && fundamentals.mtimeMs === mtimeMs) return fundamentals

    const file = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as ScreenerFile
    const rows = (file.stocks ?? []).filter(row => typeof row.refMarketCap === 'number' && row.refMarketCap > 0)
    if (rows.length === 0 || !file.meta?.updatedAt) return null
    const industries = Array.from(new Set(rows.map(row => row.industry).filter(Boolean))).sort()
    const minMarketCap = typeof file.meta.minMarketCap === 'number' ? file.meta.minMarketCap : null
    fundamentals = { updatedAt: file.meta.updatedAt, rows, industries, minMarketCap, mtimeMs }
    return fundamentals
  } catch (error) {
    console.error('[stock-finder] Fundamentaldaten nicht lesbar:', error instanceof Error ? error.message : error)
    return null
  }
}

// ── Live-Kurse ──────────────────────────────────────────────────────────────

export interface LiveSnapshot {
  quotes: Map<string, LiveQuote>
  /** Zeitpunkt des Abrufs */
  fetchedAt: number
  /** Zeit des letzten Handels laut FMP, daraus der Kursstand auf der Seite; null, wenn nicht ermittelbar */
  marketTime: number | null
}

const LIVE_TTL_MS = 10 * 60 * 1000
/** Bei einer Störung darf die letzte Kopie so lange aushelfen; ihr echter Stand steht auf der Seite */
const LIVE_STALE_MAX_MS = 6 * 60 * 60 * 1000
// Die Liste (rund 2,5 MB) kommt gewöhnlich in zwei Sekunden. Gelegentlich bleibt die
// Verbindung mitten in der Antwort stehen: Dann lieber früh abbrechen und einmal neu abrufen.
const LIVE_TIMEOUT_MS = 8_000
const RATE_LIMITED = 'FMP-Abruflimit erreicht'
const FMP = 'https://financialmodelingprep.com/stable'
// Die Liste nennt keine Uhrzeit. Der Kurs-Abruf einer viel gehandelten Aktie
// liefert den Zeitpunkt des letzten Handels und damit den Stand aller Kurse.
const MARKET_CLOCK_SYMBOL = 'AAPL'

let live: LiveSnapshot | null = null
let pending: Promise<LiveSnapshot> | null = null

async function fmpJson(pathAndQuery: string, apiKey: string): Promise<any> {
  const response = await fetch(`${FMP}/${pathAndQuery}&apikey=${apiKey}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
  })
  const body = await response.json().catch(() => null)
  // Das Abruflimit meldet FMP als 429 oder als gewöhnliche Antwort mit Fehlertext
  if (response.status === 429 || /limit reach/i.test(String(body?.['Error Message'] ?? ''))) {
    throw new Error(RATE_LIMITED)
  }
  if (!response.ok) throw new Error(`FMP ${response.status}`)
  return body
}

async function fetchScreenerList(apiKey: string): Promise<any[]> {
  const list = await fmpJson(
    'company-screener?isActivelyTrading=true&isEtf=false&isFund=false&limit=20000&exchange=NASDAQ,NYSE,AMEX',
    apiKey
  )
  // Eine abgebrochene Antwort ergibt kein JSON, eine gestörte Quelle eine kurze Liste
  if (!Array.isArray(list) || list.length < 1000) throw new Error('FMP-Screener unvollständig')
  return list
}

async function fetchLive(apiKey: string): Promise<LiveSnapshot> {
  const [list, clock] = await Promise.all([
    // Ein zweiter Versuch, außer das Abruflimit ist erschöpft: Dann hilft nur Warten
    fetchScreenerList(apiKey).catch(error => {
      if (error instanceof Error && error.message === RATE_LIMITED) throw error
      return fetchScreenerList(apiKey)
    }),
    fmpJson(`quote?symbol=${MARKET_CLOCK_SYMBOL}`, apiKey).catch(() => null),
  ])

  const quotes = new Map<string, LiveQuote>()
  for (const entry of list) {
    const price = Number(entry?.price)
    const marketCap = Number(entry?.marketCap)
    if (typeof entry?.symbol !== 'string' || !(price > 0) || !(marketCap > 0)) continue
    const beta = Number(entry.beta)
    quotes.set(entry.symbol, { price, marketCap, beta: Number.isFinite(beta) && beta !== 0 ? beta : null })
  }
  const seconds = Number(clock?.[0]?.timestamp)
  return {
    quotes,
    fetchedAt: Date.now(),
    marketTime: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
  }
}

/** Wirft, wenn es weder frische Kurse noch eine brauchbare ältere Kopie gibt */
export async function loadLiveQuotes(): Promise<LiveSnapshot> {
  if (live && Date.now() - live.fetchedAt < LIVE_TTL_MS) return live
  const apiKey = process.env.FMP_API_KEY
  if (!apiKey) throw new Error('FMP_API_KEY fehlt')

  if (!pending) {
    pending = fetchLive(apiKey)
      .then(snapshot => {
        live = snapshot
        return snapshot
      })
      .finally(() => {
        pending = null
      })
  }
  try {
    return await pending
  } catch (error) {
    if (live && Date.now() - live.fetchedAt < LIVE_STALE_MAX_MS) {
      console.warn('[stock-finder] Kursabruf gestört, nutze Kopie vom', new Date(live.fetchedAt).toISOString())
      return live
    }
    throw error
  }
}

// ── Auswahl des Finders ─────────────────────────────────────────────────────

let universe: { stocks: FinderStock[]; fetchedAt: number; mtimeMs: number } | null = null

/** Alle Aktien mit Fundamentaldaten und aktuellem Kurs, je Kursstand einmal gerechnet */
export function buildUniverse(data: Fundamentals, snapshot: LiveSnapshot): FinderStock[] {
  if (universe && universe.fetchedAt === snapshot.fetchedAt && universe.mtimeMs === data.mtimeMs) return universe.stocks
  const stocks: FinderStock[] = []
  for (const row of data.rows) {
    const quote = snapshot.quotes.get(row.symbol)
    // Ohne aktuellen Kurs (nicht mehr gelistet, Handel ausgesetzt) erscheint die Aktie nicht
    if (!quote) continue
    const stock = buildFinderStock(row, quote)
    if (stock) stocks.push(stock)
  }
  universe = { stocks, fetchedAt: snapshot.fetchedAt, mtimeMs: data.mtimeMs }
  return stocks
}
