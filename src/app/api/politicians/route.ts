// src/app/api/politicians/route.ts
// Aktiengeschäfte von US-Kongressmitgliedern.
// Eigene Dateien (src/data/politician-trades, Stand Trades bis 2026-03-31) plus
// laufende Ergänzung aus FMP für beide Kammern. Bereinigung, Kammer und
// Zusammenführung stehen in lib/congressTrades.

import { NextRequest, NextResponse } from 'next/server'
import {
  getCongressTradesForTicker,
  getLatestCongressTradesFromFmp,
  getPoliticianTradesFromFmp,
  loadLocalCongressData,
  mergeCongressTrades,
  sortNewestFirst,
  type CongressIndexEntry,
  type CongressTrade,
} from '@/lib/congressTrades'

export type PoliticianTrade = CongressTrade
export type PoliticianIndexEntry = CongressIndexEntry

// Liest Dateien und fragt FMP: nicht beim Build vorrendern
export const dynamic = 'force-dynamic'

const FEED_PAGE_SIZE = 100
/** Seiten je Kammer für den Feed (je 100 Meldungen) */
const FEED_FMP_PAGES = 3
/** Antworten dürfen so lange im CDN liegen; bei einer FMP-Störung gar nicht */
const CACHE_OK = 'public, s-maxage=1800, stale-while-revalidate=3600'

function cacheHeaders(complete: boolean): Record<string, string> {
  return { 'Cache-Control': complete ? CACHE_OK : 'no-store' }
}

function slugToName(slug: string): string {
  return slug
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

/** Nachname für die Namenssuche bei FMP: letztes Wort ohne Namenszusatz */
function lastNameOf(name: string): string {
  const words = name.replace(/["“”.,]/g, ' ').split(/\s+/).filter(Boolean)
  const withoutSuffix = words.filter(word => !/^(jr|sr|ii|iii|iv)$/i.test(word))
  return withoutSuffix[withoutSuffix.length - 1] ?? name
}

// GET /api/politicians?page=0 | ?politician=nancy-pelosi | ?ticker=MSFT&limit=500
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const page = Math.max(0, parseInt(searchParams.get('page') || '0') || 0)
  const politicianSlug = (searchParams.get('politician') || '').toLowerCase()
  const tickerFilter = (searchParams.get('ticker') || '').toUpperCase()
  const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '200') || 200, 1), 500)

  try {
    // ── Trades in einer Aktie (alle Abgeordneten) ───────────────────────────
    if (tickerFilter && !politicianSlug) {
      if (!/^[A-Z0-9.-]{1,10}$/.test(tickerFilter)) {
        return NextResponse.json({ error: 'Ungültiges Kürzel' }, { status: 400 })
      }
      const { trades, complete } = await getCongressTradesForTicker(tickerFilter)
      // Porträt je Abgeordnetem aus dem eigenen Verzeichnis, damit die Aktienseite
      // das Verzeichnis nicht selbst laden muss
      const photoBySlug = new Map(loadLocalCongressData().index.map(entry => [entry.slug, entry.photoUrl || null]))
      const withPhotos = trades.slice(0, limit).map(trade => ({ ...trade, photoUrl: photoBySlug.get(trade.slug) ?? null }))
      return NextResponse.json(
        { trades: withPhotos, ticker: tickerFilter, total: trades.length, source: 'local+fmp', complete },
        { headers: cacheHeaders(complete) }
      )
    }

    // ── Einzelner Abgeordneter ──────────────────────────────────────────────
    if (politicianSlug) {
      if (!/^[a-z0-9-]{1,80}$/.test(politicianSlug)) {
        return NextResponse.json({ error: 'Ungültiger Name' }, { status: 400 })
      }
      const local = loadLocalCongressData()
      const own = local.bySlug.get(politicianSlug)
      const name = own?.name ?? slugToName(politicianSlug)
      // FMP sucht über den Namen und findet dabei auch Namensvettern: Es zählen
      // nur Zeilen, die auf genau diesen Abgeordneten zeigen.
      const fromFmp = await getPoliticianTradesFromFmp(lastNameOf(name))
      // Dieselbe Person steht bei FMP teils unter zwei Schreibweisen: Über die
      // Kennung des Kongresses gehören auch diese Zeilen dazu.
      const ids = new Set(fromFmp.trades.filter(trade => trade.slug === politicianSlug && trade.bioguideId).map(trade => trade.bioguideId))
      const theirs = fromFmp.trades
        .filter(trade => trade.slug === politicianSlug || (trade.bioguideId != null && ids.has(trade.bioguideId)))
        .map(trade => (trade.slug === politicianSlug ? trade : { ...trade, slug: politicianSlug }))
      const trades = mergeCongressTrades(own?.trades ?? [], theirs)

      if (trades.length === 0 && !own) {
        // Unbekannter Name: bei FMP-Störung ein Ausfall, sonst gibt es ihn nicht
        return fromFmp.complete
          ? NextResponse.json({ error: 'Keine Daten verfügbar' }, { status: 404 })
          : NextResponse.json({ error: 'Daten derzeit nicht abrufbar' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
      }
      return NextResponse.json(
        {
          trades,
          politician: own?.name ?? theirs[0]?.politicianName ?? name,
          source: own ? 'local+fmp' : 'fmp',
          total: trades.length,
          complete: fromFmp.complete,
        },
        { headers: cacheHeaders(fromFmp.complete) }
      )
    }

    // ── Feed: jüngste Meldungen beider Kammern ──────────────────────────────
    const local = loadLocalCongressData()
    const threeMonthsAgo = new Date()
    threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3)
    const cutoff = threeMonthsAgo.toISOString().slice(0, 10)

    const ownRecent: CongressTrade[] = []
    for (const politician of local.bySlug.values()) {
      for (const trade of politician.trades) {
        if ((trade.transactionDate || trade.disclosureDate) >= cutoff) ownRecent.push(trade)
      }
    }
    const latest = await getLatestCongressTradesFromFmp(FEED_FMP_PAGES)
    const recentFmp = latest.trades.filter(trade => (trade.transactionDate || trade.disclosureDate) >= cutoff)
    const feed = sortNewestFirst(mergeCongressTrades(ownRecent, recentFmp))

    const start = page * FEED_PAGE_SIZE
    return NextResponse.json(
      {
        trades: feed.slice(start, start + FEED_PAGE_SIZE),
        index: local.index.slice(0, 200),
        page,
        total: feed.length,
        source: 'local+fmp',
        complete: latest.complete,
      },
      { headers: cacheHeaders(latest.complete) }
    )
  } catch (err) {
    console.error('Politiker-Trades Fehler:', err)
    return NextResponse.json({ error: 'Serverfehler' }, { status: 500 })
  }
}
