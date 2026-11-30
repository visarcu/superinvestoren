// Leitplanken für die Preisangabe im Profil. Ausführen:
// npx tsx --test src/lib/subscriptionPrice.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type Stripe from 'stripe'
import {
  formatSubscriptionPrice,
  parseSubscriptionPrice,
  pickRunningSubscription,
  toSubscriptionPrice,
} from './subscriptionPrice'

interface AboAngaben {
  id?: string
  status?: string
  betrag?: number | null
  intervall?: 'day' | 'week' | 'month' | 'year'
  anzahl?: number
  menge?: number
  verbrauch?: 'licensed' | 'metered'
  rabatteAbo?: string[]
  rabattePosten?: string[]
  posten?: number
}

// Nur die Felder, die lib/subscriptionPrice liest, in der Form der Stripe-API (basil)
function abo(angaben: AboAngaben = {}): Stripe.Subscription {
  const posten = {
    quantity: angaben.menge ?? 1,
    discounts: angaben.rabattePosten ?? [],
    price: {
      unit_amount: angaben.betrag === undefined ? 900 : angaben.betrag,
      currency: 'eur',
      recurring: {
        interval: angaben.intervall ?? 'month',
        interval_count: angaben.anzahl ?? 1,
        usage_type: angaben.verbrauch ?? 'licensed',
      },
    },
  }
  return {
    id: angaben.id ?? 'sub_test',
    status: angaben.status ?? 'active',
    discounts: angaben.rabatteAbo ?? [],
    items: { data: Array.from({ length: angaben.posten ?? 1 }, () => posten) },
  } as unknown as Stripe.Subscription
}

// Intl setzt zwischen Betrag und Währungszeichen ein geschütztes Leerzeichen
const lesbar = (text: string) => text.replace(/ /g, ' ')

function anzeige(subscription: Stripe.Subscription): string | null {
  const price = toSubscriptionPrice(subscription)
  return price ? lesbar(formatSubscriptionPrice(price)) : null
}

test('Jahresabo erscheint als Jahresbetrag', () => {
  // Gründerpreis vom Black Friday 2026 und regulärer Jahrespreis
  assert.equal(anzeige(abo({ betrag: 6900, intervall: 'year' })), '69,00 € / Jahr')
  assert.equal(anzeige(abo({ betrag: 7900, intervall: 'year' })), '79,00 € / Jahr')
})

test('Monatsabo erscheint als Monatsbetrag', () => {
  assert.equal(anzeige(abo({ betrag: 900, intervall: 'month' })), '9,00 € / Monat')
  assert.equal(anzeige(abo({ betrag: 1299, intervall: 'month' })), '12,99 € / Monat')
})

test('im Trial zählt der Preis des gebuchten Plans', () => {
  const trial = abo({ id: 'sub_trial', status: 'trialing', betrag: 900, intervall: 'month' })
  const running = pickRunningSubscription([trial])
  assert.equal(running?.id, 'sub_trial')
  assert.equal(anzeige(running!), '9,00 € / Monat')
})

test('nur laufende Abos zählen, das am Profil vermerkte zuerst', () => {
  const beendet = ['canceled', 'incomplete', 'incomplete_expired', 'unpaid', 'paused'].map((status, i) =>
    abo({ id: `sub_aus_${i}`, status })
  )
  assert.equal(pickRunningSubscription(beendet), null)
  assert.equal(pickRunningSubscription([]), null)

  const neu = abo({ id: 'sub_neu', status: 'active' })
  const alt = abo({ id: 'sub_alt', status: 'past_due' })
  // Stripe listet absteigend nach Erstellung: ohne Vermerk gilt das jüngste
  assert.equal(pickRunningSubscription([...beendet, neu, alt])?.id, 'sub_neu')
  assert.equal(pickRunningSubscription([neu, alt], 'sub_alt')?.id, 'sub_alt')
  // Vermerk zeigt auf ein beendetes oder fremdes Abo: das laufende gilt
  assert.equal(pickRunningSubscription([neu, ...beendet], 'sub_aus_0')?.id, 'sub_neu')
  assert.equal(pickRunningSubscription([neu], 'sub_unbekannt')?.id, 'sub_neu')
})

test('keine Angabe, wenn der Planpreis nicht der abgebuchte Betrag ist', () => {
  assert.equal(toSubscriptionPrice(abo({ rabatteAbo: ['di_1'] })), null)
  assert.equal(toSubscriptionPrice(abo({ rabattePosten: ['di_1'] })), null)
  assert.equal(toSubscriptionPrice(abo({ posten: 2 })), null)
  assert.equal(toSubscriptionPrice(abo({ posten: 0 })), null)
  assert.equal(toSubscriptionPrice(abo({ verbrauch: 'metered' })), null)
  // Staffelpreise haben keinen festen Stückpreis
  assert.equal(toSubscriptionPrice(abo({ betrag: null })), null)
})

test('Menge und abweichende Intervalle gehen in die Angabe ein', () => {
  assert.equal(anzeige(abo({ betrag: 900, menge: 3 })), '27,00 € / Monat')
  assert.equal(anzeige(abo({ betrag: 2500, intervall: 'month', anzahl: 3 })), '25,00 € / 3 Monate')
  assert.equal(anzeige(abo({ betrag: 500, intervall: 'week', anzahl: 2 })), '5,00 € / 2 Wochen')
})

test('Währungen ohne Nachkommastellen werden nicht durch 100 geteilt', () => {
  const yen = formatSubscriptionPrice({ amount: 1500, currency: 'jpy', interval: 'month', intervalCount: 1 })
  assert.equal(lesbar(yen), '1.500 ¥ / Monat')
})

test('die Antwort der Route wird im Browser geprüft', () => {
  const gut = { amount: 6900, currency: 'eur', interval: 'year', intervalCount: 1 }
  assert.deepEqual(parseSubscriptionPrice(gut), gut)
  assert.deepEqual(parseSubscriptionPrice({ ...gut, currency: 'EUR' }), gut)

  for (const kaputt of [
    null,
    undefined,
    'eur',
    {},
    { ...gut, amount: '6900' },
    { ...gut, amount: 69.5 },
    { ...gut, amount: -1 },
    { ...gut, currency: 'euro' },
    { ...gut, interval: 'quarter' },
    { ...gut, interval: 'toString' },
    { ...gut, intervalCount: 0 },
  ]) {
    assert.equal(parseSubscriptionPrice(kaputt), null, JSON.stringify(kaputt))
  }
})
