// src/app/api/analyst-gradings/recent/route.ts
// Jüngste Analysten-Bewertungen für eine feste Auswahl viel beachteter US-Aktien,
// genutzt von /analyse/analyst-ratings und vom News-Tab der App.
//
// Quelle ist FMP stable/grades, dieselbe wie bei den Meldungen
// (lib/analystRatingNotifications). Das ältere api/v4/upgrades-downgrades hängt
// Sammelartikel an einzelne Aktien: Am 04.12.2026 standen dort drei Bewertungen
// für Rivian (HSBC, Morgan Stanley auf Overweight, Cantor Fitzgerald), von denen
// nur die von Morgan Stanley zu Rivian gehörte, und die auf Equal Weight.
// stable/grades kennt weder Artikel noch den Kurs am Tag der Bewertung, dafür
// stimmen Aktie, Haus und Note.
import { NextResponse } from 'next/server'
import { fetchRecentGradings, normalizeAction, type FMPGrading } from '@/lib/analystRatingNotifications'

const MAJOR_TICKERS = [
  'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'TSLA', 'BRK-B', 'JPM', 'V',
  'UNH', 'MA', 'JNJ', 'XOM', 'PG', 'HD', 'AVGO', 'CVX', 'MRK', 'ABBV',
  'KO', 'PEP', 'COST', 'LLY', 'WMT', 'BAC', 'CRM', 'TMO', 'CSCO', 'ACN',
  'MCD', 'ABT', 'NKE', 'DHR', 'TXN', 'ORCL', 'INTC', 'AMD', 'NFLX', 'DIS',
  'QCOM', 'ADBE', 'PM', 'LOW', 'UPS', 'IBM', 'GS', 'MS', 'BLK', 'AMGN',
  'CAT', 'BA', 'GE', 'RTX', 'AXP', 'SBUX', 'ISRG', 'MDLZ', 'PLD', 'SYK',
  'MMM', 'AMAT', 'NOW', 'BKNG', 'ABNB', 'UBER', 'SHOP', 'XYZ', 'PYPL', 'SNOW',
  'PLTR', 'COIN', 'RIVN', 'LCID', 'SOFI', 'ARM', 'PANW', 'CRWD', 'ZS', 'NET',
]

/** So weit reicht die Liste zurück */
const WINDOW_DAYS = 30
const BATCH_SIZE = 10
/** Fehlt mehr als dieser Anteil der Aktien wegen einer Störung, gibt es einen Fehler statt einer dünnen Liste */
const MAX_OUTAGE_SHARE = 0.25

// Reihenfolge innerhalb eines Tages: erst was sich geändert hat
const ACTION_RANK: Record<string, number> = { upgrade: 0, downgrade: 1, initiated: 2, maintained: 3 }

/** upgrade, downgrade, initiated, maintained; alles andere bleibt, wie FMP es schreibt */
function ratingAction(raw: string): string {
  const action = normalizeAction(raw)
  // FMP schreibt "maintain", vereinzelt "reiterate" oder "hold" (das Haus bleibt bei seiner Note)
  if (/maintain|reiterat/.test(action) || action === 'hold') return 'maintained'
  return action
}

export async function GET(req: Request) {
  const apiKey = process.env.FMP_API_KEY
  if (!apiKey) return NextResponse.json({ error: 'API key missing' }, { status: 500 })

  const { searchParams } = new URL(req.url)
  const requested = parseInt(searchParams.get('limit') || '50', 10)
  const limit = Math.min(Number.isFinite(requested) && requested > 0 ? requested : 50, 1000)
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000)

  const gradings: FMPGrading[] = []
  let outages = 0

  for (let i = 0; i < MAJOR_TICKERS.length; i += BATCH_SIZE) {
    const batch = MAJOR_TICKERS.slice(i, i + BATCH_SIZE)
    const results = await Promise.all(
      batch.map(symbol =>
        fetchRecentGradings(symbol, since, apiKey).catch(() => {
          outages++
          return [] as FMPGrading[]
        })
      )
    )
    gradings.push(...results.flat())
  }

  if (outages > MAJOR_TICKERS.length * MAX_OUTAGE_SHARE) {
    console.error(`[analyst-gradings] FMP gestört: ${outages} von ${MAJOR_TICKERS.length} Aktien ohne Antwort`)
    return NextResponse.json(
      { error: 'Die Datenquelle antwortet gerade nicht. Bitte in ein paar Minuten erneut versuchen.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const rows = gradings
    .map(grading => ({ ...grading, action: ratingAction(grading.action) }))
    .sort(
      (a, b) =>
        b.publishedDate.localeCompare(a.publishedDate) ||
        (ACTION_RANK[a.action] ?? 9) - (ACTION_RANK[b.action] ?? 9) ||
        a.symbol.localeCompare(b.symbol) ||
        a.gradingCompany.localeCompare(b.gradingCompany)
    )

  return NextResponse.json(rows.slice(0, limit))
}
