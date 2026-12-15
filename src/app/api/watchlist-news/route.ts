// app/api/watchlist-news/route.ts
import { NextResponse } from 'next/server'
import { newYorkTimeToIso } from '@/lib/newYorkTime'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  // Nur Kürzel durchlassen: der Wert landet in der Adresse der Abfrage bei FMP
  const tickers = (searchParams.get('tickers') ?? '')
    .split(',')
    .map(t => t.trim().toUpperCase())
    .filter(t => /^[A-Z0-9.-]{1,10}$/.test(t))
    .slice(0, 10)

  if (tickers.length === 0) {
    return NextResponse.json({ error: 'No tickers provided' }, { status: 400 })
  }

  try {
    // Hier verwendest du den API Key OHNE NEXT_PUBLIC_ Prefix
    // Dieser Key ist NUR im Backend verfügbar!
    const response = await fetch(
      `https://financialmodelingprep.com/api/v3/stock_news?tickers=${encodeURIComponent(tickers.join(','))}&limit=10&apikey=${process.env.FMP_API_KEY}`
    )

    const data = await response.json()
    // Bei einer Störung antwortet FMP mit einem Objekt statt einer Liste
    if (!response.ok || !Array.isArray(data)) {
      return NextResponse.json({ error: 'Failed to fetch news' }, { status: 502 })
    }

    // FMP nennt die Zeit als New Yorker Ortszeit ohne Zeitzone; der Browser las sie
    // als eigene Ortszeit, in Deutschland erschien jede Meldung sechs Stunden älter.
    const news = data.map((item: any) => ({
      ...item,
      publishedDate: newYorkTimeToIso(item?.publishedDate) ?? item?.publishedDate,
    }))

    return NextResponse.json(news, {
      headers: {
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=900' // 5 min cache, 15 min stale
      }
    })
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch news' }, { status: 500 })
  }
}
