// src/lib/subscriptionPrice.ts
//
// Preis und Abrechnungsintervall des laufenden Stripe-Abos, so wie das Profil
// sie anzeigt. Quelle ist immer das Abo selbst (Preis des Abo-Postens), nie
// die Preisliste aus lib/pricing: Bestandsabos behalten ihren Preis
// (Gründerpreis, frühere Jahres- und Monatspreise), und wer jährlich zahlt,
// darf im Profil keinen Monatspreis lesen.

import type Stripe from 'stripe'

export type BillingInterval = 'day' | 'week' | 'month' | 'year'

export interface SubscriptionPrice {
  /** Betrag je Abrechnung in der kleinsten Einheit der Währung (bei EUR Cent) */
  amount: number
  /** Währungscode in Kleinbuchstaben, wie Stripe ihn liefert ("eur") */
  currency: string
  interval: BillingInterval
  /** Anzahl Intervalle je Abrechnung, 3 bei "alle 3 Monate" */
  intervalCount: number
}

// Laufend heißt: aktiv, im Trial oder mit offener Zahlung (Stripe versucht den
// Einzug weiter). Dieselbe Abgrenzung wie beim Checkout, der kein zweites Abo
// neben einem laufenden zulässt.
const RUNNING_STATUSES: ReadonlySet<string> = new Set(['active', 'trialing', 'past_due'])

/**
 * Das laufende Abo aus der Liste eines Kunden. Bevorzugt wird das Abo, das der
 * Webhook am Profil vermerkt hat; ist es nicht (mehr) dabei, das jüngste
 * laufende (Stripe listet absteigend nach Erstellung).
 */
export function pickRunningSubscription(
  subscriptions: Stripe.Subscription[],
  preferredId?: string | null
): Stripe.Subscription | null {
  const running = subscriptions.filter(subscription => RUNNING_STATUSES.has(subscription.status))
  return running.find(subscription => subscription.id === preferredId) ?? running[0] ?? null
}

/**
 * Preis je Abrechnung für ein Abo. null, sobald der Preis des Postens nicht
 * sicher der abgebuchte Betrag ist: mehrere Posten, ein Rabatt am Abo oder am
 * Posten, Staffel- oder verbrauchsabhängige Preise. Das Profil lässt die
 * Preiszeile dann weg, statt einen Betrag zu nennen, den niemand so zahlt.
 */
export function toSubscriptionPrice(subscription: Stripe.Subscription): SubscriptionPrice | null {
  const items = subscription.items?.data ?? []
  if (items.length !== 1) return null

  const item = items[0]
  if ((subscription.discounts?.length ?? 0) > 0 || (item.discounts?.length ?? 0) > 0) return null

  const price = item.price
  const recurring = price?.recurring
  if (!price || !recurring || recurring.usage_type !== 'licensed') return null
  if (typeof price.unit_amount !== 'number') return null

  return parseSubscriptionPrice({
    amount: price.unit_amount * (item.quantity ?? 1),
    currency: price.currency,
    interval: recurring.interval,
    intervalCount: recurring.interval_count,
  })
}

const INTERVAL_LABELS: Record<BillingInterval, { one: string; many: string }> = {
  day: { one: 'Tag', many: 'Tage' },
  week: { one: 'Woche', many: 'Wochen' },
  month: { one: 'Monat', many: 'Monate' },
  year: { one: 'Jahr', many: 'Jahre' },
}

function isBillingInterval(value: unknown): value is BillingInterval {
  // Eigene Schlüssel, nicht `in`: sonst gälte auch "toString" als Intervall
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(INTERVAL_LABELS, value)
}

/**
 * Prüft eine Angabe unbekannter Herkunft (Antwort der Route im Browser) und
 * gibt sie nur zurück, wenn sie vollständig und plausibel ist.
 */
export function parseSubscriptionPrice(value: unknown): SubscriptionPrice | null {
  if (!value || typeof value !== 'object') return null
  const { amount, currency, interval, intervalCount } = value as Record<string, unknown>

  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0) return null
  if (typeof currency !== 'string' || !/^[a-z]{3}$/i.test(currency)) return null
  if (!isBillingInterval(interval)) return null
  if (typeof intervalCount !== 'number' || !Number.isInteger(intervalCount) || intervalCount < 1) return null

  return { amount, currency: currency.toLowerCase(), interval, intervalCount }
}

/** "69,00 € / Jahr", "9,00 € / Monat", "27,00 € / 3 Monate" */
export function formatSubscriptionPrice(price: SubscriptionPrice): string {
  const formatter = new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: price.currency.toUpperCase(),
  })
  // Stripe rechnet in der kleinsten Einheit der Währung: Cent bei EUR, ganze Yen bei JPY
  const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2
  const amount = formatter.format(price.amount / 10 ** fractionDigits)

  const labels = INTERVAL_LABELS[price.interval]
  const period = price.intervalCount === 1 ? labels.one : `${price.intervalCount} ${labels.many}`
  return `${amount} / ${period}`
}
