// app/api/social-sentiment/[ticker]/route.ts
// Beiträge zu einer Aktie auf StockTwits und X je Stunde, für die Ansicht
// Stimmung im Tab News (StockSocialClient).
//
// Quelle: FMP historical/social-sentiment. Eine Seite reicht rund drei Tage
// zurück, neueste Stunde zuerst; die letzte Stunde einer Seite steht als erste
// auf der nächsten noch einmal. Die Zeiten sind New Yorker Ortszeit ohne Zone.
// Fünf Seiten ergeben gut zwei Wochen, genug für "7 Tage gegen die 7 davor".
import { NextResponse } from 'next/server'
import { fetchFmpJson } from '@/lib/marketData/fmpRequest'
import { newYorkTimeToIso } from '@/lib/newYorkTime'

// Ohne Angabe fror Next 13.5 diese GET-Route samt FMP-Antworten pro Deployment ein
export const revalidate = 900

const PAGES = 5

interface Platform {
  posts: number
  comments: number
  likes: number
  impressions: number
  /** 0 bis 1, 0,5 ist neutral; in Stunden ohne Beitrag setzt FMP 0,5 */
  sentiment: number
}

interface Hour {
  /** Beginn der Stunde als ISO-Zeit (UTC) */
  time: string
  stocktwits: Platform
  x: Platform
}

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)
const score = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5)

function toHour(row: any): Hour | null {
  const time = newYorkTimeToIso(row?.date)
  if (!time) return null
  return {
    time,
    stocktwits: {
      posts: count(row.stocktwitsPosts),
      comments: count(row.stocktwitsComments),
      likes: count(row.stocktwitsLikes),
      impressions: count(row.stocktwitsImpressions),
      sentiment: score(row.stocktwitsSentiment),
    },
    x: {
      posts: count(row.twitterPosts),
      comments: count(row.twitterComments),
      likes: count(row.twitterLikes),
      impressions: count(row.twitterImpressions),
      sentiment: score(row.twitterSentiment),
    },
  }
}

export async function GET(_request: Request, { params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase()
  if (!/^[A-Z0-9.-]{1,12}$/.test(ticker)) {
    return NextResponse.json({ error: 'Invalid ticker format' }, { status: 400 })
  }
  const apiKey = process.env.FMP_API_KEY
  if (!apiKey) {
    return NextResponse.json({ error: 'API key not configured' }, { status: 500 })
  }

  const pages = await Promise.all(
    Array.from({ length: PAGES }, (_, page) =>
      fetchFmpJson(`https://financialmodelingprep.com/api/v4/historical/social-sentiment?symbol=${encodeURIComponent(ticker)}&page=${page}&apikey=${apiKey}`),
    ),
  )

  // Ohne die erste Seite fehlen die jüngsten Stunden: dann lieber eine Störung melden als alte Werte zeigen
  if (pages[0].outage) {
    return NextResponse.json({ error: 'Social sentiment temporarily unavailable', ticker, hours: [] }, { status: 503 })
  }

  const byTime = new Map<string, Hour>()
  for (const page of pages) {
    if (!Array.isArray(page.data)) break
    for (const row of page.data) {
      const hour = toHour(row)
      if (hour && !byTime.has(hour.time)) byTime.set(hour.time, hour)
    }
    if (page.data.length === 0) break
  }
  const hours = Array.from(byTime.values()).sort((a, b) => a.time.localeCompare(b.time))
  // Fehlt eine spätere Seite wegen einer Störung, ist die Reihe kürzer: nicht für alle zwischenspeichern
  const partial = pages.some(page => page.outage)

  return NextResponse.json(
    { ticker, hours },
    { headers: { 'Cache-Control': partial ? 'no-store' : 'public, s-maxage=900, stale-while-revalidate=1800' } },
  )
}
