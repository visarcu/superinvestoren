// src/app/api/etf-overview/[symbol]/route.ts
// Stammdaten und Zusammensetzung eines ETFs für die ETF-Seite im Terminal.
// Nur mit Anmeldung. Kurs und Verlauf kommen über die Routen der Aktienseite.
import { NextResponse } from 'next/server'
import { getRequestUser, sanitizeSymbols, unauthorizedResponse } from '@/lib/apiAuth'
import { loadEtfOverview } from '@/lib/etfOverview'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: { symbol: string } }) {
  const user = await getRequestUser(request)
  if (!user) return unauthorizedResponse()

  const symbol = sanitizeSymbols([params.symbol], 1)?.[0]
  if (!symbol) return NextResponse.json({ error: 'Ungültiges Symbol' }, { status: 400 })

  try {
    const overview = await loadEtfOverview(symbol)
    if (!overview) return NextResponse.json({ error: 'Kein ETF unter diesem Symbol' }, { status: 404 })
    return NextResponse.json(overview, {
      // Antwort hängt an der Anmeldung: nur im Browser halten. Nach einer Störung gar nicht.
      headers: { 'Cache-Control': overview.outage ? 'no-store' : 'private, max-age=900' },
    })
  } catch (error) {
    console.error('[etf-overview] Abruf fehlgeschlagen:', error instanceof Error ? error.message : 'unbekannter Fehler')
    return NextResponse.json({ error: 'ETF-Daten gerade nicht abrufbar' }, { status: 502 })
  }
}
