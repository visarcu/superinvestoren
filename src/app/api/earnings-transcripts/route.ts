// app/api/earnings-transcripts/route.ts
// Transkripte der Earnings Calls für den Tab Quartalszahlen (StockEarningsCallsClient)
// und die App: ein Array aus { symbol, quarter, year, date, content }, neueste zuerst.
// 404 heißt "keine Calls", 503 "FMP gerade gestört, später erneut versuchen".
//
// Zwischenspeicher ist der Datencache von Next (unstable_cache), ein Eintrag je
// Ticker und Geschäftsjahr. Auf Vercel teilen sich alle Instanzen diesen Speicher.
// Bis Dezember 2026 las die Route stattdessen eine Supabase-Tabelle
// earnings_transcripts, die nie angelegt wurde, und versuchte danach jedes Transkript
// einzeln und nacheinander dort zu speichern. Der Speicher im Arbeitsspeicher, der
// daneben lief, hielt nur eine Stunde je Instanz. So kostete fast jeder Aufruf auf
// Vercel sechs große Abrufe bei FMP und 20 vergebliche Schreibversuche.
import { NextRequest, NextResponse } from 'next/server'
import { unstable_cache } from 'next/cache'
import { isOutage } from '@/lib/marketData/fmpRequest'

const FMP_API_KEY = process.env.FMP_API_KEY

// Laufende Geschäftsjahre bekommen noch neue Calls, abgeschlossene nicht mehr
const LIVE_REVALIDATE = 3 * 60 * 60 // 3 Stunden
const CLOSED_REVALIDATE = 7 * 24 * 60 * 60 // 7 Tage
// Höchstens drei Abrufe gleichzeitig bei FMP, nicht alle sechs Jahre auf einmal
const CONCURRENCY = 3
const TIMEOUT_MS = 8000
// Dieselbe Antwort für alle Nutzer: Das CDN von Vercel darf sie eine Stunde halten
const CACHE_OK = 'public, s-maxage=3600, stale-while-revalidate=86400'
const CACHE_EMPTY = 'public, s-maxage=3600'
// Kürzel wie MSFT, BRK-B, SAP.DE, 7203.T, ^GSPC
const TICKER_PATTERN = /^(?=.*[A-Z0-9])[A-Z0-9.^-]{1,20}$/

interface Transcript {
  symbol: string
  quarter: number
  year: number
  date: string
  content: string
}

/**
 * Gescheiterter Abruf bei FMP. Er landet nie im Zwischenspeicher: unstable_cache legt
 * nur ab, was die Funktion zurückgibt, ein älterer Eintrag bleibt dann stehen.
 * outage: Störung (Abruflimit, Serverfehler, Netz), sonst eine Ablehnung wie 401 oder
 * 403. Abgelehnt wird auch nicht gespeichert, sonst stünde etwa nach einem
 * Schlüsselwechsel tagelang "keine Calls".
 */
class FmpError extends Error {
  constructor(readonly outage: boolean, message: string) {
    super(message)
  }
}

/**
 * JSON-Antwort von FMP. Geloggt wird nur `label`, nie die Adresse: Sie enthält den
 * Schlüssel. Innerhalb von unstable_cache darf `init` weder cache noch revalidate
 * setzen (Next 13.5 wirft dann), außerhalb lädt der Aufrufer mit cache: 'no-store'.
 */
async function fmpGet(path: string, label: string, init?: RequestInit): Promise<unknown> {
  let res: Response
  try {
    const separator = path.includes('?') ? '&' : '?'
    res = await fetch(`https://financialmodelingprep.com/api${path}${separator}apikey=${FMP_API_KEY}`, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    console.warn(`⚠️ FMP ${label}: ${error instanceof Error ? error.name : 'Fehler'} beim Abruf`)
    throw new FmpError(true, 'Abruf gescheitert')
  }
  if (!res.ok) {
    console.warn(`⚠️ FMP ${label}: HTTP ${res.status}`)
    throw new FmpError(isOutage(res.status), `HTTP ${res.status}`)
  }
  const body: unknown = await res.json().catch(() => undefined)
  if (body === undefined) {
    console.warn(`⚠️ FMP ${label}: Antwort unlesbar`)
    throw new FmpError(true, 'Antwort unlesbar')
  }
  // Fehler meldet FMP teils als gewöhnliche Antwort mit Fehlertext, das Abruflimit auch
  const errorMessage = (body as Record<string, unknown> | null)?.['Error Message']
  if (errorMessage != null) {
    const limited = /limit reach/i.test(String(errorMessage))
    console.warn(`⚠️ FMP ${label}: ${limited ? 'Abruflimit erreicht' : 'Fehlertext statt Daten'}`)
    throw new FmpError(limited, limited ? 'Abruflimit' : 'Fehlertext')
  }
  return body
}

/** Nur die fünf Felder, die Tab und App lesen; das hält die Einträge im Speicher klein */
function toTranscripts(body: unknown): Transcript[] {
  const rows: unknown[] = Array.isArray(body) ? body : body && typeof body === 'object' ? [body] : []
  const transcripts: Transcript[] = []
  for (const row of rows) {
    const t = row as Partial<Transcript> | null
    if (!t || typeof t.content !== 'string' || !t.content) continue
    transcripts.push({
      symbol: t.symbol as string,
      quarter: t.quarter as number,
      year: t.year as number,
      date: t.date as string,
      content: t.content,
    })
  }
  return transcripts
}

/** Alle Calls eines Geschäftsjahres in einem Abruf */
const loadFiscalYear = async (ticker: string, year: number, init?: RequestInit) =>
  toTranscripts(
    await fmpGet(
      `/v4/batch_earning_call_transcript/${encodeURIComponent(ticker)}?year=${year}`,
      `Transkripte ${ticker} ${year}`,
      init
    )
  )

/** Ohne Jahr liefert der ältere Einzelabruf nur den neuesten Call */
const loadLatest = async (ticker: string, init?: RequestInit) =>
  toTranscripts(
    await fmpGet(`/v3/earning_call_transcript/${encodeURIComponent(ticker)}`, `neuestes Transkript ${ticker}`, init)
  )

/**
 * Aus dem Datencache, sonst von FMP. Ein veralteter Eintrag kommt sofort zurück und
 * wird im Hintergrund erneuert. Ist der Datencache selbst nicht nutzbar (etwa ein
 * Eintrag über 2 MB im Entwicklungsmodus), wird direkt geladen.
 */
async function cached(
  load: (init?: RequestInit) => Promise<Transcript[]>,
  keyParts: string[],
  revalidate: number
): Promise<Transcript[]> {
  try {
    return await unstable_cache(() => load(), ['earnings-transcripts-v1', ...keyParts], { revalidate })()
  } catch (error) {
    if (error instanceof FmpError) throw error
    return load({ cache: 'no-store' })
  }
}

function unavailable(ticker: string, years: number[]) {
  console.warn(`⚠️ Transkripte ${ticker}: FMP gestört${years.length > 0 ? ` (Geschäftsjahre ${years.join(', ')})` : ''}`)
  return NextResponse.json(
    { error: 'Earnings transcripts temporarily unavailable' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } }
  )
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const ticker = searchParams.get('ticker')?.trim().toUpperCase()
  const requestedLimit = Number.parseInt(searchParams.get('limit') ?? '', 10)
  const limit = requestedLimit > 0 ? Math.min(requestedLimit, 50) : 20

  if (!ticker) {
    return NextResponse.json({ error: 'Ticker is required' }, { status: 400 })
  }
  if (!TICKER_PATTERN.test(ticker)) {
    return NextResponse.json({ error: 'Invalid ticker' }, { status: 400 })
  }

  try {
    // FMP filtert nach GESCHÄFTSJAHR, nicht Kalenderjahr. Firmen mit
    // abweichendem GJ (NVDA endet Ende Januar, MSFT im Juni, ORCL im Mai)
    // sind dem Kalenderjahr voraus: NVDAs Calls ab Mai 2026 laufen als
    // GJ 2027. Deshalb currentYear + 1 mit abfragen, sonst fehlen die
    // neuesten Calls und ein alter wird als "Aktuell" angezeigt.
    const currentYear = new Date().getFullYear()
    const years = [currentYear + 1, currentYear, currentYear - 1, currentYear - 2, currentYear - 3, currentYear - 4]

    const byKey = new Map<string, Transcript>()
    const outageYears: number[] = []
    let newestYearWithCalls = -Infinity
    let refused = false

    // Von neu nach alt in Dreiergruppen, zuerst die laufenden Geschäftsjahre.
    // Schluss, sobald genug Calls da sind: Die App fragt nur acht ab.
    for (let i = 0; i < years.length && byKey.size < limit; i += CONCURRENCY) {
      const group = years.slice(i, i + CONCURRENCY)
      const results = await Promise.allSettled(
        group.map(year =>
          cached(
            init => loadFiscalYear(ticker, year, init),
            ['year', ticker, String(year)],
            year >= currentYear - 1 ? LIVE_REVALIDATE : CLOSED_REVALIDATE
          )
        )
      )
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          if (result.reason instanceof FmpError && !result.reason.outage) refused = true
          else outageYears.push(group[index])
          return
        }
        if (result.value.length > 0) newestYearWithCalls = Math.max(newestYearWithCalls, group[index])
        // Doppelte Quartale: der erste Eintrag gilt
        for (const t of result.value) {
          const key = `${t.year}-Q${t.quarter}`
          if (!byKey.has(key)) byKey.set(key, t)
        }
      })
      // Fehlt wegen einer Störung ein Jahr, das neuer ist als alle gefundenen Calls,
      // könnte der neueste Call fehlen und ein alter als "Aktuell" erscheinen. Ältere
      // Jahre ändern daran nichts mehr, also FMP nicht weiter fragen.
      if (outageYears.some(year => year > newestYearWithCalls)) {
        return unavailable(ticker, outageYears)
      }
    }

    let transcripts = Array.from(byKey.values())
    if (transcripts.length === 0) {
      // Ausweiche, falls der Abruf je Geschäftsjahr nichts liefert
      try {
        transcripts = await cached(init => loadLatest(ticker, init), ['latest', ticker], LIVE_REVALIDATE)
      } catch (error) {
        if (error instanceof FmpError && !error.outage) refused = true
        else return unavailable(ticker, [])
      }
    }

    const sorted = transcripts
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, limit)

    // Ins CDN nur vollständige Antworten; eine Lücke soll der nächste Aufruf füllen
    const complete = outageYears.length === 0 && !refused

    if (sorted.length === 0) {
      return NextResponse.json(
        { error: 'No transcripts found' },
        { status: 404, headers: { 'Cache-Control': complete ? CACHE_EMPTY : 'no-store' } }
      )
    }

    return NextResponse.json(sorted, { headers: { 'Cache-Control': complete ? CACHE_OK : 'no-store' } })
  } catch (error) {
    console.error('Error fetching earnings transcripts:', error instanceof Error ? error.message : error)
    return NextResponse.json(
      { error: 'Failed to fetch earnings transcripts' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}

// POST endpoint für manuelle Abfragen
export async function POST(request: NextRequest) {
  const body = await request.json()
  const { ticker, type = 'earnings' } = body

  if (!ticker) {
    return NextResponse.json({ error: 'Ticker is required' }, { status: 400 })
  }

  try {
    let endpoint = ''

    switch(type) {
      case 'earnings':
        endpoint = `https://financialmodelingprep.com/api/v3/earning_call_transcript/${ticker}?apikey=${FMP_API_KEY}`
        break
      case 'press':
        endpoint = `https://financialmodelingprep.com/api/v3/press-releases/${ticker}?apikey=${FMP_API_KEY}`
        break
      case 'news':
        endpoint = `https://financialmodelingprep.com/api/v3/stock_news?tickers=${ticker}&limit=50&apikey=${FMP_API_KEY}`
        break
      default:
        return NextResponse.json({ error: 'Invalid type' }, { status: 400 })
    }

    const response = await fetch(endpoint)

    if (!response.ok) {
      throw new Error(`FMP API error: ${response.status}`)
    }

    const data = await response.json()
    return NextResponse.json(data)

  } catch (error: any) {
    console.error(`Error fetching ${type}:`, error)
    return NextResponse.json(
      { error: `Failed to fetch ${type}`, details: error.message },
      { status: 500 }
    )
  }
}
