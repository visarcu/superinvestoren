// src/app/api/stock-finder/search/route.ts
// Trefferliste des Aktien-Finders. Fundamentaldaten aus der Datei, Kurs und
// Marktkapitalisierung live; die Regeln stehen in lib/stockFinder.
import { NextResponse } from 'next/server'
import { getRequestUser, unauthorizedResponse } from '@/lib/apiAuth'
import { matchesFilters, sanitizeFilters, sanitizeSort, sortStocks } from '@/lib/stockFinder'
import { buildUniverse, loadFundamentals, loadLiveQuotes, type LiveSnapshot } from '@/lib/stockFinderData'

export const dynamic = 'force-dynamic'
// Zwei Versuche beim Kursabruf zu je höchstens 8 Sekunden brauchen mehr als die Standardlaufzeit
export const maxDuration = 30

const DEFAULT_LIMIT = 100
// Die Seite lädt beim Nachladen die ganze Liste neu, damit alle Zeilen denselben Kursstand haben
const MAX_LIMIT = 500

export async function POST(request: Request) {
  const user = await getRequestUser(request)
  if (!user) return unauthorizedResponse()

  const body = await request.json().catch(() => null)
  const data = loadFundamentals()
  if (!data) {
    return NextResponse.json({ error: 'Die Fundamentaldaten sind gerade nicht verfügbar.' }, { status: 503 })
  }

  let snapshot: LiveSnapshot
  try {
    snapshot = await loadLiveQuotes()
  } catch (error) {
    console.error('[stock-finder] Kurse nicht abrufbar:', error instanceof Error ? error.message : error)
    return NextResponse.json(
      { error: 'Die Kurse sind gerade nicht abrufbar. Bitte versuche es in einer Minute erneut.' },
      { status: 503 },
    )
  }

  const filters = sanitizeFilters(body?.filters, new Set(data.industries))
  const sort = sanitizeSort(body?.sort)
  const limit = Math.min(Math.max(Math.trunc(Number(body?.limit)) || DEFAULT_LIMIT, 1), MAX_LIMIT)
  const offset = Math.max(Math.trunc(Number(body?.offset)) || 0, 0)

  const universe = buildUniverse(data, snapshot)
  const matches = sortStocks(universe.filter(stock => matchesFilters(stock, filters)), sort)

  return NextResponse.json({
    stocks: matches.slice(offset, offset + limit),
    total: matches.length,
    universe: universe.length,
    minMarketCap: data.minMarketCap,
    filters,
    sort,
    asOf: {
      // Zeit des letzten Handels; fehlt sie, gilt der Zeitpunkt des Abrufs
      prices: new Date(snapshot.marketTime ?? snapshot.fetchedAt).toISOString(),
      pricesAreMarketTime: snapshot.marketTime != null,
      fundamentals: data.updatedAt,
    },
  })
}
