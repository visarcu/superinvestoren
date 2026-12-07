// src/app/api/portfolio/share/route.ts
// Öffentlicher Link für ein Depot (finclue.de/depot/<token>), nur für den Inhaber.
// GET: alle Freigaben des angemeldeten Nutzers.
// PUT: Freigabe für ein Depot einschalten, ändern oder ausschalten
//      ({ portfolioId, enabled, title?, showPerformance? }).
//
// Die öffentliche Seite selbst braucht keine API-Route: Sie lädt das Depot auf
// dem Server (lib/depotShareServer) und bekommt dort nur Prozentwerte.

import { NextResponse } from 'next/server'
import { getRequestUser, unauthorizedResponse } from '@/lib/apiAuth'
import { isUuid } from '@/lib/depotRoutes'
import { ShareError, listShares, saveShare } from '@/lib/depotShareServer'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const user = await getRequestUser(request)
  if (!user) return unauthorizedResponse()
  try {
    return NextResponse.json({ shares: await listShares(user.id) }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[portfolio/share] GET:', error)
    return NextResponse.json({ error: 'Freigaben konnten nicht geladen werden' }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  const user = await getRequestUser(request)
  if (!user) return unauthorizedResponse()

  const body = await request.json().catch(() => null)
  const portfolioId = typeof body?.portfolioId === 'string' ? body.portfolioId : ''
  if (!isUuid(portfolioId) || typeof body?.enabled !== 'boolean') {
    return NextResponse.json({ error: 'Ungültige Anfrage' }, { status: 400 })
  }

  try {
    const share = await saveShare(user.id, {
      portfolioId,
      enabled: body.enabled,
      title: body.title,
      showPerformance: typeof body.showPerformance === 'boolean' ? body.showPerformance : undefined,
    })
    return NextResponse.json({ share }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof ShareError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('[portfolio/share] PUT:', error)
    return NextResponse.json({ error: 'Freigabe konnte nicht gespeichert werden' }, { status: 500 })
  }
}
