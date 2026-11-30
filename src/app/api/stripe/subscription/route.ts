// src/app/api/stripe/subscription/route.ts
//
// GET: Preis und Abrechnungsintervall des laufenden Abos des angemeldeten
// Nutzers, für die Anzeige im Profil. Wessen Abo gelesen wird, entscheidet
// allein das Zugangstoken: Die Route nimmt weder Nutzer- noch Kundennummer
// entgegen und liefert nichts außer Betrag, Währung und Intervall.
//
// Antwort: { subscription: { amount, currency, interval, intervalCount } }
// oder { subscription: null }, wenn kein Abo läuft oder sich der abgebuchte
// Betrag nicht sicher nennen lässt (siehe lib/subscriptionPrice). Das Profil
// lässt die Preiszeile dann weg.

import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { getRequestUser, unauthorizedResponse } from '@/lib/apiAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { pickRunningSubscription, toSubscriptionPrice } from '@/lib/subscriptionPrice'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {})

// Die Antwort gehört zu genau einem Nutzer und darf nirgends zwischengespeichert werden
const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  const user = await getRequestUser(request)
  if (!user) return unauthorizedResponse()

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('stripe_customer_id, stripe_subscription_id')
    .eq('user_id', user.id)
    .maybeSingle()

  if (profileError) {
    console.error('❌ Abo-Preis: Profil nicht lesbar:', profileError.message)
    return NextResponse.json({ error: 'Abo konnte nicht geladen werden' }, { status: 500, headers: NO_STORE })
  }

  // Ohne Stripe-Kunde gibt es kein Abo (kostenloses Konto oder manuell vergebenes Premium)
  if (!profile?.stripe_customer_id) {
    return NextResponse.json({ subscription: null }, { headers: NO_STORE })
  }

  try {
    // Ohne status-Filter liefert Stripe alle nicht beendeten Abos des Kunden
    const subscriptions = await stripe.subscriptions.list({
      customer: profile.stripe_customer_id,
      limit: 20,
    })
    const running = pickRunningSubscription(subscriptions.data, profile.stripe_subscription_id)

    return NextResponse.json(
      { subscription: running ? toSubscriptionPrice(running) : null },
      { headers: NO_STORE }
    )
  } catch (error) {
    console.error('❌ Abo-Preis: Stripe-Abfrage fehlgeschlagen:', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Abo konnte nicht geladen werden' }, { status: 502, headers: NO_STORE })
  }
}
