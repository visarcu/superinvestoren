// src/app/api/notifications/check-watchlist/route.ts - ERWEITERT
import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabaseClient'
import { createClient } from '@supabase/supabase-js'
import { hasPremiumAccess } from '@/lib/premiumAccess'

// TEST MODE: Set to your user ID to only send notifications to yourself
// Set to null to send to all users. Must be a valid UUID format.
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const envTestUserId = process.env.TEST_USER_ID || null
const TEST_USER_ID = envTestUserId && UUID_REGEX.test(envTestUserId) ? envTestUserId : null

const supabaseService = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  }
)

// Hilfsfunktion: In-App Notification erstellen
async function sendPushNotification(userId: string, title: string, body: string, data?: any) {
  try {
    const secret = process.env.INTERNAL_API_SECRET
    if (!secret) return

    const baseUrl = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://finclue.de'
    await fetch(`${baseUrl}/api/notifications/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': secret,
      },
      body: JSON.stringify({ userIds: [userId], title, body, data }),
    })
  } catch (e) {
    console.error('[Push] Failed to send push notification:', e)
  }
}

async function createInAppNotification({
  userId,
  type,
  title,
  message,
  data,
  href,
  sendPush = true,
}: {
  userId: string
  type: string
  title: string
  message: string
  data?: any
  href?: string
  sendPush?: boolean
}): Promise<boolean> {
  try {
    const { error } = await supabaseService
      .from('notifications')
      .insert({
        user_id: userId,
        type,
        title,
        message,
        data: data || {},
        href
      })

    if (error) {
      console.error('Error creating in-app notification:', error)
      return false
    }
    console.log(`✅ In-app notification created for user ${userId}: ${title}`)
    // Also send Expo push notification to mobile app
    if (sendPush) {
      await sendPushNotification(userId, title, message, data)
    }
    return true
  } catch (error) {
    console.error('Failed to create in-app notification:', error)
    return false
  }
}

// Entdoppelung über notification_log: Eine Aktie wird höchstens einmal pro
// Woche gemeldet. Davor nur, wenn sie seit der letzten Meldung eine weitere
// Stufe unterschreitet (Schwelle, Schwelle + 10, Schwelle + 20 … Prozentpunkte
// unter dem 52-Wochen-Hoch) und dabei mindestens MIN_DEEPER_GAP_POINTS tiefer
// steht als die tiefste Meldung der Woche. Ohne den Abstand reicht schon ein
// kleiner Schritt über eine Stufengrenze (etwa 18,6 auf 20,2 %).
const REMIND_AFTER_DAYS = 7
const DEEPER_STEP_POINTS = 10
const MIN_DEEPER_GAP_POINTS = 5
const LOG_LOOKBACK_ROWS = 20

type DipAlertType = 'new_dip' | 'persistent_dip' | 'deeper_dip'

type DipLogRow = { sent_at: string | null; content: any }

function dipLevel(dipAbs: number, threshold: number): number {
  return Math.floor((dipAbs - threshold) / DEEPER_STEP_POINTS)
}

function decideDipAlert(
  logs: DipLogRow[],
  dipAbs: number,
  threshold: number,
  now: Date
): DipAlertType | null {
  if (logs.length === 0) return 'new_dip'

  const windowStart = now.getTime() - REMIND_AFTER_DAYS * 24 * 60 * 60 * 1000
  const recent = logs.filter(l => l.sent_at && new Date(l.sent_at).getTime() > windowStart)
  if (recent.length === 0) return 'persistent_dip'

  const recentDips = recent
    .map(l => Math.abs(parseFloat(String(l.content?.dipPercent))))
    .filter(d => Number.isFinite(d))
  // Ohne lesbaren Vergleichswert lieber bis zur Wochenfrist warten als fluten
  if (recentDips.length === 0) return null

  const deepestRecent = Math.max(...recentDips)
  const newLevel = dipLevel(dipAbs, threshold) > dipLevel(deepestRecent, threshold)
  // Auf eine Nachkommastelle wie in der Meldung, damit 15,1 → 20,1 als 5 Punkte zählt
  const gap = Math.round((dipAbs - deepestRecent) * 10) / 10
  const farEnough = gap >= MIN_DEEPER_GAP_POINTS
  return newLevel && farEnough ? 'deeper_dip' : null
}

function getTestUserFromRequest(request: NextRequest): string | null {
  const q = new URL(request.url).searchParams.get('testUserId')
  return q && UUID_REGEX.test(q) ? q : null
}

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return handleWatchlistCheck(getTestUserFromRequest(request))
}

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return handleWatchlistCheck(getTestUserFromRequest(request))
}

async function handleWatchlistCheck(queryTestUserId: string | null = null) {
  try {
    const testUser = queryTestUserId || TEST_USER_ID
    console.log('[Cron] Starting watchlist check...')
    console.log(`[Cron] Test mode: ${testUser ? 'ON (user: ' + testUser + ')' : 'OFF'}`)

    // 1. Alle User mit aktivierten Watchlist-Notifications holen
    let query = supabaseService
      .from('notification_settings')
      .select(`
        user_id,
        watchlist_threshold_percent,
        last_notification_sent
      `)
      .eq('watchlist_enabled', true)

    // Filter by test user if set
    if (testUser) {
      query = query.eq("user_id", testUser)
    }

    const { data: usersWithNotifications, error: usersError } = await query

    if (usersError) {
      console.error('[Cron] Users Error:', usersError)
      return NextResponse.json({ error: 'Database error' }, { status: 500 })
    }

    console.log(`[Cron] Found ${usersWithNotifications?.length || 0} users with notifications enabled`)

    let totalEmailsSent = 0
    let totalInAppNotifications = 0
    let totalTickersChecked = 0
    let totalDipsFound = 0

    // 2. Für jeden User: Watchlist prüfen
    for (const userSettings of usersWithNotifications || []) {
      try {
        // User's Watchlist holen
        const { data: watchlistItems, error: watchlistError } = await supabaseService
          .from('watchlists')
          .select('ticker')
          .eq('user_id', userSettings.user_id)

        if (watchlistError || !watchlistItems?.length) {
          continue
        }

        // Ein Ticker kann in mehreren Listen liegen → nur einmal prüfen
        const uniqueItems = Array.from(new Set(watchlistItems.map(w => w.ticker))).map(ticker => ({
          ticker,
        }))

        totalTickersChecked += uniqueItems.length

        const threshold = userSettings.watchlist_threshold_percent
        const candidates: {
          stock: { ticker: string; currentPrice: number; dipPercent: string; yearHigh: number }
          alertType: DipAlertType
          title: string
          message: string
        }[] = []

        // 3. Für jeden Ticker: Aktuellen Kurs prüfen
        for (const item of uniqueItems) {
          try {
            // FMP API Call
            const res = await fetch(
              `https://financialmodelingprep.com/api/v3/quote/${item.ticker}?apikey=${process.env.FMP_API_KEY}`
            )
            
            if (!res.ok) continue
            
            const [quote] = await res.json()
            if (!quote) continue

            // Dip berechnen
            const dipPercent = ((quote.price - quote.yearHigh) / quote.yearHigh) * 100
            const isDip = dipPercent <= -threshold

            if (isDip) {
              totalDipsFound++
              const dipAbs = Math.abs(dipPercent)

              // Letzte Meldungen zu dieser Aktie (für alle Konten, nicht nur Premium)
              const { data: logs, error: logError } = await supabaseService
                .from('notification_log')
                .select('sent_at, content')
                .eq('user_id', userSettings.user_id)
                .eq('notification_type', 'watchlist_dip')
                .eq('reference_id', item.ticker)
                .order('sent_at', { ascending: false })
                .limit(LOG_LOOKBACK_ROWS)

              let alertType: DipAlertType | null = null
              if (logError) {
                // Ohne Log keine Entdoppelung möglich: lieber diesen Lauf auslassen
                console.error(`[Cron] notification_log für ${item.ticker} nicht lesbar:`, logError.message)
              } else {
                alertType = decideDipAlert((logs || []) as DipLogRow[], dipAbs, threshold, new Date())
              }

              if (alertType) {
                console.log(`[Cron] ${alertType} ${item.ticker}: ${dipAbs.toFixed(1)}% unter 52W-Hoch`)
                const title =
                  alertType === 'new_dip'
                    ? `${item.ticker} ist um ${dipAbs.toFixed(1)}% gefallen`
                    : alertType === 'deeper_dip'
                      ? `${item.ticker} fällt weiter: ${dipAbs.toFixed(1)}% unter 52W-Hoch`
                      : `${item.ticker} weiterhin ${dipAbs.toFixed(1)}% unter 52W-Hoch`

                candidates.push({
                  stock: {
                    ticker: item.ticker,
                    currentPrice: quote.price,
                    dipPercent: dipPercent.toFixed(1),
                    yearHigh: quote.yearHigh
                  },
                  alertType,
                  title,
                  message: `Aktueller Kurs: $${quote.price.toFixed(2)} (${dipPercent.toFixed(1)}% vom 52W-Hoch)`,
                })
              }
            }

            // Stock Alert Tabelle updaten (für Tracking)
            await supabaseService
              .from('stock_alerts')
              .upsert({
                ticker: item.ticker,
                current_price: quote.price,
                price_52w_high: quote.yearHigh,
                price_52w_low: quote.yearLow,
                dip_percent: dipPercent,
                last_updated: new Date().toISOString()
              }, {
                onConflict: 'ticker'
              })

          } catch (stockError) {
            console.error(`[Cron] Error checking ${item.ticker}:`, stockError)
            continue
          }
        }

        // 4. In-App-Meldung anlegen und sofort im notification_log vermerken.
        // Das Log ist die Grundlage der Entdoppelung und muss für jede Meldung
        // geschrieben werden, nicht nur bei versendeter E-Mail (sonst meldet
        // jeder Cron-Lauf dieselben Aktien bei Konten ohne Premium erneut).
        const reported: { logId: string | null; stock: (typeof candidates)[number]['stock'] }[] = []
        for (const c of candidates) {
          const created = await createInAppNotification({
            userId: userSettings.user_id,
            type: 'watchlist_dip',
            title: c.title,
            message: c.message,
            data: { ...c.stock, alertType: c.alertType },
            href: `/analyse/stocks/${c.stock.ticker.toLowerCase()}`
          })
          if (!created) continue
          totalInAppNotifications++

          const { data: logRow, error: logInsertError } = await supabaseService
            .from('notification_log')
            .insert({
              user_id: userSettings.user_id,
              notification_type: 'watchlist_dip',
              reference_id: c.stock.ticker,
              content: { ...c.stock, alertType: c.alertType },
              email_sent: false
            })
            .select('id')
            .single()

          if (logInsertError) {
            console.error(`[Cron] notification_log für ${c.stock.ticker} nicht geschrieben:`, logInsertError.message)
          }
          reported.push({ logId: logRow?.id ?? null, stock: c.stock })
        }

        // 5. E-Mail nur für Premium, nur mit den eben gemeldeten Aktien
        if (reported.length > 0) {
          const dippedStocks = reported.map(r => r.stock)
          const { data: profile } = await supabaseService
            .from('profiles')
            .select('user_id, is_premium, subscription_status, subscription_end_date')
            .eq('user_id', userSettings.user_id)
            .maybeSingle()

          // Check if user is Premium (or in test mode)
          const isPremiumUser = hasPremiumAccess(profile)
          const bypassPremiumCheck = !!testUser && userSettings.user_id === testUser

          if (profile && (isPremiumUser || bypassPremiumCheck)) {
            const { data: { user } } = await supabaseService.auth.admin.getUserById(userSettings.user_id)

            if (user?.email) {
              if (bypassPremiumCheck && !isPremiumUser) {
                console.log(`[Cron] Test mode: Bypassing premium check for user ${userSettings.user_id}`)
              }

              // Email-Service aufrufen
              let emailOk = false
              try {
                const emailRes = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/api/notifications/send-email`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${process.env.CRON_SECRET}`
                  },
                  body: JSON.stringify({
                    type: 'watchlist_dips',
                    userEmail: user.email,
                    data: {
                      dippedStocks,
                      threshold
                    }
                  })
                })
                emailOk = emailRes.ok
                if (!emailOk) {
                  console.error(`[Cron] Watchlist-E-Mail für ${userSettings.user_id} fehlgeschlagen: HTTP ${emailRes.status}`)
                }
              } catch (emailError) {
                console.error(`[Cron] Watchlist-E-Mail für ${userSettings.user_id} fehlgeschlagen:`, emailError)
              }

              if (emailOk) {
                const logIds = reported.map(r => r.logId).filter((id): id is string => !!id)
                if (logIds.length > 0) {
                  const { error: markError } = await supabaseService
                    .from('notification_log')
                    .update({ email_sent: true })
                    .in('id', logIds)
                  if (markError) {
                    console.error('[Cron] email_sent im notification_log nicht gesetzt:', markError.message)
                  }
                }
                totalEmailsSent += dippedStocks.length
              }
            }
          } else if (!isPremiumUser) {
            console.log(`[Cron] Skipping email for non-Premium user ${userSettings.user_id} (in-app notification already created)`)
          }
        }

      } catch (userError) {
        console.error(`[Cron] Error processing user ${userSettings.user_id}:`, userError)
        continue
      }
    }

    console.log(`[Cron] Checked ${totalTickersChecked} tickers, found ${totalDipsFound} dips`)
    console.log(`[Cron] Sent ${totalEmailsSent} email notifications`)
    console.log(`[Cron] Created ${totalInAppNotifications} in-app notifications`)

    return NextResponse.json({
      success: true,
      testMode: !!testUser,
      usersChecked: usersWithNotifications?.length || 0,
      tickersChecked: totalTickersChecked,
      dipsFound: totalDipsFound,
      emailNotificationsSent: totalEmailsSent,
      inAppNotificationsSent: totalInAppNotifications
    })

  } catch (error) {
    console.error('[Cron] Fatal error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}