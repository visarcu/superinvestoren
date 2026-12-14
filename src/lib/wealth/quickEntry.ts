// src/lib/wealth/quickEntry.ts
//
// Freitext → Vorschlag fürs Formular: "500 Miete vom Girokonto", "gestern 45,90
// Rewe", "300 vom Giro aufs Tagesgeld", "Wohnung Köln 320k". Läuft im Browser,
// während getippt wird. Vorher ging jede Eingabe an ein Sprachmodell, mit
// Wartezeit und ohne Not: Betrag, Datum und Konto folgen festen Mustern.
// Gespeichert wird erst, was der Nutzer im Formular bestätigt.

import { addDays, isoDate, monthNumberFromName } from './dates'
import { parseAmount, roundCents } from './amounts'
import { categorize } from './categories'
import type { AssetCategory, CategoryRule } from './types'

interface NamedAccount {
  id: string
  name: string
  category: AssetCategory
}

const WEEKDAYS = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag']
const MONTH_NAMES = 'januar|jan|februar|feb|märz|maerz|mär|april|apr|mai|juni|jun|juli|jul|august|aug|september|sept|sep|oktober|okt|november|nov|dezember|dez'

/** Datumsangabe finden und aus dem Text nehmen. Nie in der Zukunft. */
export function extractDate(text: string, today: string): { date: string; rest: string; found: boolean } {
  const take = (match: RegExpMatchArray, date: string | null) =>
    date ? { date: date > today ? today : date, rest: text.replace(match[0], ' '), found: true } : null

  const relative = text.match(/(?<![a-zäöü])(heute|vorgestern|gestern)(?![a-zäöü])/i)
  if (relative) {
    const offset = { heute: 0, gestern: -1, vorgestern: -2 }[relative[1].toLowerCase() as 'heute']
    return take(relative, addDays(today, offset))!
  }
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (iso) {
    const hit = take(iso, isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3])))
    if (hit) return hit
  }
  const year = Number(today.slice(0, 4))
  /** Ohne Jahr gilt das letzte Mal, dass es diesen Tag gab */
  const withoutYear = (month: number, day: number) => {
    const current = isoDate(year, month, day)
    return current && current > today ? isoDate(year - 1, month, day) : current
  }
  const numeric = text.match(/(?:\bam\s+|\bvom\s+)?\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?/i)
  if (numeric) {
    const [, d, m, y] = numeric
    const hit = take(numeric, y ? isoDate(y.length === 2 ? 2000 + Number(y) : Number(y), Number(m), Number(d)) : withoutYear(Number(m), Number(d)))
    if (hit) return hit
  }
  const named = text.match(new RegExp(`(?:\\bam\\s+)?\\b(\\d{1,2})\\.?\\s+(${MONTH_NAMES})\\b\\.?(?:\\s+(\\d{4}))?`, 'i'))
  if (named) {
    const month = monthNumberFromName(named[2])
    const hit = month ? take(named, named[3] ? isoDate(Number(named[3]), month, Number(named[1])) : withoutYear(month, Number(named[1]))) : null
    if (hit) return hit
  }
  const weekday = text.match(new RegExp(`(?:\\b(?:am|letzten|letzter|diesen)\\s+)?\\b(${WEEKDAYS.join('|')})\\b`, 'i'))
  if (weekday) {
    const wanted = WEEKDAYS.indexOf(weekday[1].toLowerCase())
    const current = new Date(`${today}T00:00:00Z`).getUTCDay()
    return take(weekday, addDays(today, -((current - wanted + 7) % 7)))!
  }
  return { date: today, rest: text, found: false }
}

/** Ersten Betrag finden: "15k", "1,5 Mio", "3.500 €", "45.90" */
export function extractAmount(text: string): { amount: number; signed: boolean; rest: string } | null {
  const match = text.match(/(?<![\w.,])([+\-−–]\s?)?(\d[\d.,]*\d|\d)\s*(mio\.?|millionen|million|tsd\.?|tausend|k\b)?\s*(€|eur\b|euro\b)?/i)
  if (!match) return null
  const base = parseAmount(match[2])
  if (base === null) return null
  const unit = (match[3] ?? '').toLowerCase()
  const factor = unit.startsWith('mi') ? 1_000_000 : unit ? 1_000 : 1
  const sign = match[1] ? (match[1].trim() === '+' ? 1 : -1) : 1
  return { amount: roundCents(base * factor) * sign, signed: !!match[1], rest: text.replace(match[0], ' ') }
}

const ACCOUNT_WORDS: Partial<Record<AssetCategory, RegExp>> = {
  cash: /giro|konto|hauptkonto|gehaltskonto/i,
  tagesgeld: /tagesgeld|sparkonto|notgroschen/i,
  festgeld: /festgeld/i,
  kreditkarte: /kreditkarte|visa|mastercard/i,
}

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9äöüß ]/g, ' ').split(/\s+/).filter(word => word.length > 1)

/** Bestes Konto zu einer Nennung wie "giro" oder "tagesgeld ing" */
function matchAccount(phrase: string, accounts: NamedAccount[]): { account: NamedAccount; used: string[] } | null {
  const tokens = words(phrase)
  if (tokens.length === 0) return null
  let best: { account: NamedAccount; used: string[]; score: number } | null = null
  for (const account of accounts) {
    const names = words(account.name)
    const used: string[] = []
    let score = 0
    for (const token of tokens) {
      const inName = names.some(name => name === token || (token.length >= 3 && (name.startsWith(token) || token.startsWith(name))))
      if (inName) {
        score += 2
        used.push(token)
      } else if (ACCOUNT_WORDS[account.category]?.test(token)) {
        score += 1
        used.push(token)
      } else break
    }
    if (score > 0 && (!best || score > best.score)) best = { account, used, score }
  }
  return best ? { account: best.account, used: best.used } : null
}

export interface QuickBooking {
  amount: number
  date: string
  description: string
  category: string | null
  accountId: string | null
  /** Gesetzt bei "300 vom Giro aufs Tagesgeld" */
  toAccountId: string | null
}

const INCOME_WORDS = /\b(gehalt|lohn|eingang|einnahme|bekommen|erhalten|erstattung|rückzahlung|rückerstattung|kindergeld|bonus|zinsen|dividende|rente|bafög|verkauft|einzahlung|gutschrift|honorar)\b/i
const FILLER = /^(von|vom|auf|aufs|aus|für|bei|beim|an|am|der|die|das|den|dem|ein|eine|einen|und|mit|im|in|zum|zur|nach|ins|ist|war|habe|hab|ich)$/i

export function parseQuickBooking(
  text: string,
  accounts: NamedAccount[],
  today: string,
  rules: Pick<CategoryRule, 'match' | 'category'>[] = [],
): QuickBooking | null {
  const dated = extractDate(text.trim().slice(0, 200), today)
  const money = extractAmount(dated.rest)
  if (!money || money.amount === 0) return null
  let rest = ` ${money.rest.replace(/\s+/g, ' ')} `

  const pull = (pattern: RegExp): NamedAccount | null => {
    const match = rest.match(pattern)
    if (!match) return null
    const hit = matchAccount(match[2], accounts)
    if (!hit) return null
    const usedPattern = new RegExp(`\\s${match[1]}\\s+(?:(?:mein|meinem|meiner|meine|dem|das|der)\\s+)?${hit.used.map(word => `${word}\\S*`).join('\\s+')}(?=\\s)`, 'i')
    rest = rest.replace(usedPattern, ' ')
    return hit.account
  }
  const from = pull(/\s(vom|von|aus)\s+((?:\S+\s+){1,4})/i)
  const to = pull(/\s(aufs|auf|ins|zum|an|nach)\s+((?:\S+\s+){1,4})/i)
  let bare: NamedAccount | null = null
  if (!from && !to) {
    // "Giro 120 Einkauf" ohne Verhältniswort
    for (const word of words(rest)) {
      const hit = matchAccount(word, accounts)
      if (hit && accounts.length > 0 && word.length > 3) {
        bare = hit.account
        rest = rest.replace(new RegExp(`\\s${word}\\S*(?=\\s)`, 'i'), ' ')
        break
      }
    }
  }

  const description = rest
    .split(/\s+/)
    .filter(word => word && !FILLER.test(word) && !/^(überwiesen|überweisen|gezahlt|bezahlt|ausgegeben|umgebucht|umbuchen)$/i.test(word))
    .join(' ')
    .trim()
    .slice(0, 120)
  const title = description ? description.charAt(0).toUpperCase() + description.slice(1) : ''

  if (from && to && from.id !== to.id) {
    return { amount: Math.abs(money.amount), date: dated.date, description: title || 'Umbuchung', category: 'umbuchung', accountId: from.id, toAccountId: to.id }
  }
  const incoming = money.signed ? money.amount > 0 : !from && (INCOME_WORDS.test(text) || (!!to && !description))
  const amount = incoming ? Math.abs(money.amount) : -Math.abs(money.amount)
  return {
    amount,
    date: dated.date,
    description: title,
    category: categorize({ amount, counterparty: title, description: null }, rules),
    accountId: (from ?? to ?? bare)?.id ?? null,
    toAccountId: null,
  }
}

const ASSET_PATTERNS: [AssetCategory, RegExp][] = [
  ['kreditkarte', /kreditkarte/i],
  ['kredit', /kredit|darlehen|schulden|hypothek|baufinanzierung|finanzierung|studienkredit/i],
  ['tagesgeld', /tagesgeld|sparkonto|sparbuch|notgroschen/i],
  ['festgeld', /festgeld|termingeld|sparbrief/i],
  ['cash', /giro|geschäftskonto|gemeinschaftskonto|konto\b|bargeld|\bcash\b/i],
  ['vorsorge', /riester|rürup|ruerup|basisrente|lebensversicherung|rentenversicherung|betriebliche|\bbav\b|altersvorsorge|bausparvertrag|bausparer/i],
  ['immobilie', /wohnung|haus\b|immobilie|grundstück|garage|eigentum/i],
  ['fahrzeug', /\bauto\b|fahrzeug|motorrad|\bvw\b|golf|audi|bmw|mercedes|porsche|skoda|opel|ford|toyota|tesla|seat|wohnmobil|\bboot\b|e-?bike|fahrrad/i],
  ['krypto', /krypto|bitcoin|\bbtc\b|ethereum|\beth\b|solana|wallet/i],
  ['edelmetall', /gold|silber|platin|krügerrand|münzen|barren/i],
  ['depot_extern', /depot|wertpapiere|aktien|fonds|etf/i],
]

export function guessAssetCategory(text: string): AssetCategory {
  return ASSET_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'sonstiges'
}

/** "Tagesgeld ING jetzt 5.000" → Name, Kategorie, Wert */
export function parseQuickAsset(text: string): { name: string; category: AssetCategory; value: number } | null {
  const money = extractAmount(text.trim().slice(0, 200))
  if (!money || money.amount === 0) return null
  const name = money.rest
    .split(/\s+/)
    .filter(word => word && !/^(jetzt|noch|wert|ist|sind|mit|aktuell|stand|hat|habe|hab|ich|ca\.?|etwa|rund|bei|auf|der|die|das|mein|meine)$/i.test(word))
    .join(' ')
    .replace(/[:,;=]+$/g, '')
    .trim()
    .slice(0, 60)
  if (!name) return null
  return {
    name: name.charAt(0).toUpperCase() + name.slice(1),
    category: guessAssetCategory(name),
    value: Math.abs(money.amount),
  }
}
