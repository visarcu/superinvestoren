// src/app/api/cron/check-analyst-ratings/route.ts
//
// Cron job: checks FMP for recent analyst upgrades/downgrades and notifies
// users who have the affected stock in their watchlist.
//
// Schedule: once daily at 08:00 UTC (after European/US pre-market)
// Auth: Bearer CRON_SECRET header

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { countedDepots } from '@/lib/sampleDepotShared'
import {
  type AnalystDigestItem,
  type FMPGrading,
  buildAnalystDigestEmail,
  fetchRecentGradings,
  gradingKey,
  gradingTexts,
  isNotifiableAction,
  normalizeAction,
} from '@/lib/analystRatingNotifications'

// Ein Lauf über alle Watchlist- und Depotwerte (rund 500 Aktien, je 150 ms Pause)
export const maxDuration = 300

const resend = new Resend(process.env.RESEND_API_KEY)

const supabaseService = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

const FMP_API_KEY = process.env.FMP_API_KEY

async function sendPushNotification(userId: string, title: string, body: string, data?: object) {
  try {
    const secret = process.env.INTERNAL_API_SECRET
    if (!secret) return
    const baseUrl = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://finclue.de'
    await fetch(`${baseUrl}/api/notifications/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-secret': secret },
      body: JSON.stringify({ userIds: [userId], title, body, data }),
    })
  } catch (e) {
    console.error('[AnalystRatings] Push error:', e)
  }
}

async function createInAppNotification(
  userId: string,
  title: string,
  message: string,
  data: object,
  href: string
): Promise<boolean> {
  const { error } = await supabaseService.from('notifications').insert({
    user_id: userId,
    type: 'analyst_rating',
    title,
    message,
    data,
    href,
  })
  if (error) {
    console.error('[AnalystRatings] In-app notification error:', error)
    return false
  }
  await sendPushNotification(userId, title, message, data)
  return true
}

// Welche Bewertungen dieser Aktie stehen bei den Konten schon in der Inbox?
// Die Inbox selbst ist die Entdoppelung je Konto (Nutzer können Meldungen nicht löschen).
// Liefert `${userId}|${gradingKey}`. Wirft bei Lesefehlern, damit der Lauf die Aktie
// auslässt, statt alle Bewertungen erneut zu melden.
async function loadNotifiedKeys(symbol: string, userIds: string[], since: Date): Promise<Set<string>> {
  const keys = new Set<string>()
  if (userIds.length === 0) return keys

  // Eine Meldung entsteht frühestens bei Veröffentlichung der Bewertung (>= since);
  // eine Woche Puffer für Zeitzonen und Datumsformate von FMP.
  const from = new Date(since.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const PAGE = 1000
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabaseService
      .from('notifications')
      .select('id, user_id, data')
      .eq('type', 'analyst_rating')
      .eq('data->>symbol', symbol)
      .in('user_id', userIds)
      .gte('created_at', from)
      .order('id', { ascending: true })
      .range(offset, offset + PAGE - 1)
    if (error) throw new Error(`notifications read failed: ${error.message}`)

    for (const row of data ?? []) {
      const d = (row.data ?? {}) as Record<string, string | null | undefined>
      keys.add(`${row.user_id}|${gradingKey(symbol, d.gradingCompany, d.publishedDate, d.newGrade)}`)
    }
    if (!data || data.length < PAGE) break
  }
  return keys
}

const ANALYST_EMAIL_TEST_MODE = false // set true to redirect all emails to ANALYST_EMAIL_TEST_ADDRESS
const ANALYST_EMAIL_TEST_ADDRESS = 'visi1@hotmail.de'

async function sendAnalystDigestEmail(
  userEmail: string,
  items: AnalystDigestItem[],
) {
  if (items.length === 0) return

  const toAddress = ANALYST_EMAIL_TEST_MODE ? ANALYST_EMAIL_TEST_ADDRESS : userEmail
  const { subject, html } = buildAnalystDigestEmail(items, { testBanner: ANALYST_EMAIL_TEST_MODE })

  const { error } = await resend.emails.send({
    from: 'Finclue <noreply@finclue.de>',
    to: toAddress,
    subject,
    html,
  })
  // Resend wirft nicht, sondern liefert den Fehler zurück
  if (error) throw new Error(`Resend: ${error.message}`)
}

async function handleCheck(queryTestUserId: string | null = null) {
  console.log('[AnalystRatings] Starting check...')

  if (!FMP_API_KEY) {
    return NextResponse.json({ error: 'FMP_API_KEY not set' }, { status: 500 })
  }

  // TEST MODE: query param overrides env var
  const testUserId = queryTestUserId || process.env.ANALYST_RATINGS_TEST_USER_ID || null
  if (testUserId) {
    console.log(`[AnalystRatings] TEST MODE — only notifying user ${testUserId}`)
  }

  // ── 1. Watchlist + Portfolio symbols grouped by user ─────────────────────
  let watchlistQuery = supabaseService.from('watchlists').select('user_id, ticker')
  if (testUserId) watchlistQuery = watchlistQuery.eq('user_id', testUserId)
  const { data: watchlistRows, error: wlError } = await watchlistQuery
  if (wlError) {
    console.error('[AnalystRatings] Watchlist fetch error:', wlError)
    return NextResponse.json({ error: 'DB error' }, { status: 500 })
  }

  // symbol → Set<user_id>
  const symbolToUsers = new Map<string, Set<string>>()

  // Add watchlist
  for (const row of (watchlistRows || [])) {
    const sym = (row.ticker as string).toUpperCase()
    if (!symbolToUsers.has(sym)) symbolToUsers.set(sym, new Set())
    symbolToUsers.get(sym)!.add(row.user_id as string)
  }

  // Add portfolio holdings
  let portfolioQuery = supabaseService.from('portfolios').select('id, user_id, broker_name')
  if (testUserId) portfolioQuery = portfolioQuery.eq('user_id', testUserId)
  const { data: portfolioRows } = await portfolioQuery
  const portfolios = countedDepots(portfolioRows ?? [])
  if (portfolios && portfolios.length > 0) {
    const portfolioIds = portfolios.map((p: any) => p.id)
    const portfolioMap = new Map(portfolios.map((p: any) => [p.id, p.user_id]))
    const { data: holdings } = await supabaseService
      .from('portfolio_holdings').select('portfolio_id, symbol').in('portfolio_id', portfolioIds)
    for (const h of (holdings || [])) {
      const sym = (h.symbol as string).toUpperCase()
      const userId = portfolioMap.get(h.portfolio_id) as string
      if (!userId) continue
      if (!symbolToUsers.has(sym)) symbolToUsers.set(sym, new Set())
      symbolToUsers.get(sym)!.add(userId)
    }
  }

  if (symbolToUsers.size === 0) {
    return NextResponse.json({ success: true, checked: 0, notified: 0 })
  }

  const allUserIds = [...new Set([...(watchlistRows || []).map((r) => r.user_id as string),
    ...(portfolios || []).map((p: any) => p.user_id as string)])]

  // ── 2. Load notification settings (analyst_ratings_enabled per user) ──────
  const { data: settingsRows } = await supabaseService
    .from('notification_settings')
    .select('user_id, analyst_ratings_enabled')
    .in('user_id', allUserIds)

  // Users who explicitly disabled analyst rating notifications
  const disabledUsers = new Set<string>()
  if (settingsRows) {
    for (const s of settingsRows) {
      if (s.analyst_ratings_enabled === false) disabledUsers.add(s.user_id as string)
    }
  }

  // ── 2b. Load user emails ──────────────────────────────────────────────────
  const userEmailMap = new Map<string, string>()
  if (allUserIds.length > 0) {
    const { data: { users } } = await supabaseService.auth.admin.listUsers({ perPage: 1000 })
    for (const u of (users || [])) {
      if (u.email && allUserIds.includes(u.id)) userEmailMap.set(u.id, u.email)
    }
  }

  // ── 3. Determine lookback window ──────────────────────────────────────────
  // Test mode: 30 Tage, damit garantiert was gefunden wird.
  // Production: 4 Tage, damit Bewertungen von Freitag nach dem Lauf und Feiertage
  // am Montag noch ankommen. Doppelte verhindert die Entdoppelung je Konto (Schritt 4).
  const lookbackHours = testUserId ? 30 * 24 : 96
  const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000)

  const symbols = [...symbolToUsers.keys()]
  console.log(`[AnalystRatings] Checking ${symbols.length} symbols since ${since.toISOString()}`)

  let totalNotified = 0
  let totalNew = 0
  let totalEmailsSent = 0
  const dedupeFailedSymbols: string[] = []
  const fmpFailedSymbols: string[] = []
  const emailDigestByUser = new Map<string, AnalystDigestItem[]>()

  // ── 4. Process each symbol ────────────────────────────────────────────────
  for (const symbol of symbols) {
    // Rate-limit: 150ms between FMP calls (stays well under 10 req/s)
    await new Promise((r) => setTimeout(r, 150))

    let gradings: FMPGrading[]
    try {
      gradings = await fetchRecentGradings(symbol, since, FMP_API_KEY)
    } catch (e) {
      // FMP gestört: nicht als "keine Bewertung" werten; der Rückblick holt es im nächsten Lauf nach
      console.warn(`[AnalystRatings] FMP unavailable for ${symbol}, skipping symbol this run:`, e)
      fmpFailedSymbols.push(symbol)
      continue
    }
    const notifiable = gradings.filter((g) => isNotifiableAction(g.action))

    if (notifiable.length === 0) continue

    // Users who watch this symbol and haven't disabled the feature
    const usersToNotify = [...(symbolToUsers.get(symbol) ?? [])]
      .filter((uid) => !disabledUsers.has(uid))
    if (usersToNotify.length === 0) continue

    // Entdoppelung je Konto, auch im Testmodus: jede Bewertung nur einmal pro Konto.
    // Lesefehler: Aktie in diesem Lauf auslassen und den Lauf als fehlerhaft melden.
    let alreadyNotified: Set<string>
    try {
      alreadyNotified = await loadNotifiedKeys(symbol, usersToNotify, since)
    } catch (e) {
      console.error(`[AnalystRatings] Dedupe read failed for ${symbol}, skipping symbol this run:`, e)
      dedupeFailedSymbols.push(symbol)
      continue
    }

    for (const grading of notifiable) {
      const key = gradingKey(symbol, grading.gradingCompany, grading.publishedDate, grading.newGrade)
      const recipients = usersToNotify.filter((uid) => !alreadyNotified.has(`${uid}|${key}`))
      if (recipients.length === 0) continue

      totalNew++

      const { label, title, message, gradeChange } = gradingTexts(symbol, grading)

      const notifData = {
        symbol,
        action: normalizeAction(grading.action),
        gradingCompany: grading.gradingCompany,
        newGrade: grading.newGrade,
        previousGrade: grading.previousGrade,
        publishedDate: grading.publishedDate,
        // Mobile deep link → stock detail, estimates tab
        screen: 'stock',
        ticker: symbol,
        tab: 'estimates',
      }
      const href = `/analyse/stocks/${symbol.toLowerCase()}/ratings`

      for (const userId of recipients) {
        const created = await createInAppNotification(userId, title, message, notifData, href)
        if (!created) continue // nächster Lauf versucht es erneut
        // FMP liefert dieselbe Bewertung mitunter doppelt: im selben Lauf nur einmal melden
        alreadyNotified.add(`${userId}|${key}`)

        // Send at most one analyst email per user and cron run.
        const email = userEmailMap.get(userId)
        if (email) {
          const items = emailDigestByUser.get(userId) || []
          items.push({ symbol, label, grading, gradeChange })
          emailDigestByUser.set(userId, items)
        }
        totalNotified++
      }
    }
  }

  for (const [userId, items] of emailDigestByUser) {
    const email = userEmailMap.get(userId)
    if (!email || items.length === 0) continue

    try {
      items.sort((a, b) => {
        const actionDiff = a.label.localeCompare(b.label)
        if (actionDiff !== 0) return actionDiff
        return a.symbol.localeCompare(b.symbol)
      })
      await sendAnalystDigestEmail(email, items)
      totalEmailsSent++
    } catch (e) {
      console.error(`[AnalystRatings] Digest email error for ${userId}:`, e)
    }
  }

  console.log(
    `[AnalystRatings] Done: ${symbols.length} symbols checked, ${totalNew} new actions, ${totalNotified} notifications sent, ${totalEmailsSent} emails sent, ${dedupeFailedSymbols.length} symbols skipped (dedupe read failed), ${fmpFailedSymbols.length} skipped (FMP unavailable)`
  )

  const ok = dedupeFailedSymbols.length === 0
  return NextResponse.json({
    success: ok,
    symbolsChecked: symbols.length,
    newActions: totalNew,
    notificationsSent: totalNotified,
    emailsSent: totalEmailsSent,
    dedupeFailedSymbols,
    fmpFailedSymbols,
  }, { status: ok ? 200 : 500 })
}

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return handleCheck(new URL(request.url).searchParams.get('testUserId'))
}

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return handleCheck(new URL(request.url).searchParams.get('testUserId'))
}
