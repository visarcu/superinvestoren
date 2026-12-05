// src/lib/notificationDisplay.ts
// Darstellung der Inbox-Meldungen (Tabelle notifications), für Inbox-Seite und Erzeuger.
//
// Die gespeicherten Titel taugen nur bedingt zur Anzeige: Emoji davor, Investoren mit
// Firmenname ("Ray Dalio - Bridgewater Associates"), US-Zahlenformat ("43.4%") und bei
// Superinvestor-Meldungen falsche Zählung ("5 Superinvestoren kaufen", obwohl einer davon
// verkauft). Wo die Meldung strukturierte Daten (data) mitbringt, wird daraus neu formuliert.

import { investorNames, splitInvestorName } from '@/data/investorNames'

export type NotificationCategory = 'si' | 'kurse' | 'termine' | 'analysten' | 'system'

export const CATEGORY_LABEL: Record<NotificationCategory, string> = {
  si: 'Superinvestoren',
  kurse: 'Kurse',
  termine: 'Termine',
  analysten: 'Analysten',
  system: 'System',
}

const CATEGORY_OF: Record<string, NotificationCategory> = {
  portfolio_update: 'si',
  filing_alert: 'si',
  fundamental_alert: 'si',
  watchlist_dip: 'kurse',
  portfolio_mover: 'kurse',
  price_target: 'kurse',
  earnings_alert: 'termine',
  dividend_alert: 'termine',
  economic_event: 'termine',
  analyst_rating: 'analysten',
}

export const categoryOf = (type: string): NotificationCategory => CATEGORY_OF[type] ?? 'system'

export interface StoredNotification {
  id: string
  type: string
  title: string
  message: string
  data: any
  read: boolean
  href?: string | null
  created_at: string
}

export type MoveKind = 'neu_gekauft' | 'aufgestockt' | 'reduziert' | 'verkauft'

export interface MoveChip {
  label: string
  value: string
  tone: 'up' | 'down'
}

export interface NotificationView {
  category: NotificationCategory
  /** Logo der Aktie */
  ticker: string | null
  /** Bild des Investors (13F-Meldung) */
  investorSlug: string | null
  headline: string
  detail: string | null
  /** kleine Zeile über den Details, z. B. "In deinem Depot · 13F für Q3 2026" */
  context: string | null
  chips: MoveChip[]
  href: string | null
}

// ── Formate ──────────────────────────────────────────────────────────────

const nf = (v: number, digits = 1) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v)

/** Emoji und Pfeile am Anfang eines gespeicherten Titels */
export const stripLeadingEmoji = (s: string) => s.replace(/^[\p{Extended_Pictographic}️‍\s]+/u, '').trim()

/** "Ray Dalio - Bridgewater Associates" → "Ray Dalio"; Fonds ohne Personennamen bleiben */
export function shortInvestorName(full: string): string {
  // auch "Chase Coleman (Tiger Global Management)"
  // Manche Meldungen tragen nur den Kurznamen ("druckenmiller")
  const known = investorNames[full.trim()]
  const name = splitInvestorName(known ?? full).name.replace(/\s*\([^)]*\)\s*$/, '').trim()
  return name || full.trim()
}

/** Meldequartal "2026-Q4" → Berichtsquartal "Q3 2026" (13F erscheint im Folgequartal) */
export function reportQuarterLabel(filingQuarter: string | null | undefined): string | null {
  const m = /^(\d{4})-Q([1-4])$/.exec(filingQuarter ?? '')
  if (!m) return null
  let year = Number(m[1])
  let q = Number(m[2]) - 1
  if (q === 0) {
    q = 4
    year -= 1
  }
  return `Q${q} ${year}`
}

/** Aktienseiten immer klein verlinken (großes Kürzel lässt die Tabs hängen) */
export const normalizeHref = (href: string | null | undefined): string | null =>
  href ? href.replace(/^\/analyse\/stocks\/([^/?#]+)/, (_, t: string) => `/analyse/stocks/${t.toLowerCase()}`) : null

const currencySuffix = (ticker: string) => (ticker.includes('.') ? '' : ' $')

const longDate = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' })

// ── Superinvestor-Bewegungen ──────────────────────────────────────────────

export interface StoredMove {
  investor: string
  type: MoveKind
  changePercent: number
}

const isBuy = (t: MoveKind) => t === 'neu_gekauft' || t === 'aufgestockt'

/** Veränderung der Stückzahl; ab +200 % als Faktor ("+77.824 %" bei Kleinstpositionen sagt nichts) */
function changeLabel(pct: number): string {
  if (pct >= 200) return `×${nf(1 + pct / 100, 0)}`
  return `${pct >= 0 ? '+' : '−'}${nf(Math.abs(pct), 0)} %`
}

export function moveChip(m: StoredMove): MoveChip {
  const value = m.type === 'neu_gekauft' ? 'neu' : m.type === 'verkauft' ? 'raus' : changeLabel(m.changePercent)
  return { label: shortInvestorName(m.investor), value, tone: isBuy(m.type) ? 'up' : 'down' }
}

const MOVE_ORDER: Record<MoveKind, number> = { neu_gekauft: 0, aufgestockt: 1, verkauft: 2, reduziert: 3 }

/** Käufe vor Verkäufen, innerhalb davon neue Positionen und Komplettverkäufe zuerst, dann nach Größe */
export const sortMoves = <T extends StoredMove>(moves: T[]): T[] =>
  [...moves].sort((a, b) => MOVE_ORDER[a.type] - MOVE_ORDER[b.type] || Math.abs(b.changePercent) - Math.abs(a.changePercent))

const plural = (n: number) => (n === 1 ? 'Superinvestor' : 'Superinvestoren')

/** Überschrift einer Superinvestor-Meldung, ehrlich gezählt */
export function siMovesHeadline(ticker: string, moves: StoredMove[]): string {
  if (moves.length === 1) {
    const m = moves[0]
    const name = shortInvestorName(m.investor)
    switch (m.type) {
      case 'neu_gekauft':
        return `${name} kauft ${ticker} neu`
      case 'aufgestockt':
        return `${name} stockt ${ticker} auf`
      case 'reduziert':
        return `${name} reduziert ${ticker}`
      default:
        return `${name} verkauft ${ticker} komplett`
    }
  }
  const buys = moves.filter(m => isBuy(m.type)).length
  const sells = moves.length - buys
  if (sells === 0) return `${buys} ${plural(buys)} kaufen ${ticker}`
  if (buys === 0) return `${sells} ${plural(sells)} verkaufen ${ticker}`
  return `${ticker}: ${buys} ${buys === 1 ? 'kauft' : 'kaufen'}, ${sells} ${sells === 1 ? 'verkauft' : 'verkaufen'}`
}

// ── Eine Meldung ──────────────────────────────────────────────────────────

export function describeNotification(n: StoredNotification): NotificationView {
  const d = n.data && typeof n.data === 'object' ? n.data : {}
  const base: NotificationView = {
    category: categoryOf(n.type),
    ticker: typeof (d.ticker ?? d.symbol) === 'string' ? String(d.ticker ?? d.symbol).toUpperCase() : null,
    investorSlug: null,
    headline: stripLeadingEmoji(n.title || ''),
    detail: n.message || null,
    context: null,
    chips: [],
    href: normalizeHref(n.href),
  }

  if (n.type === 'portfolio_update' && Array.isArray(d.moves) && d.moves.length > 0 && base.ticker) {
    const moves = d.moves as StoredMove[]
    const quarter = reportQuarterLabel(d.quarter)
    return {
      ...base,
      headline: siMovesHeadline(base.ticker, moves),
      detail: null,
      context: `In deinem Depot${quarter ? ` · 13F für ${quarter}` : ''}`,
      chips: sortMoves(moves).map(moveChip),
    }
  }

  if (n.type === 'watchlist_dip' && base.ticker) {
    const dip = Math.abs(parseFloat(String(d.dipPercent)))
    const price = Number(d.currentPrice)
    const high = Number(d.yearHigh)
    if (Number.isFinite(dip) && price > 0) {
      const cur = currencySuffix(base.ticker)
      return {
        ...base,
        headline: `${base.ticker} ${nf(dip)} % unter dem 52-Wochen-Hoch`,
        detail: `Kurs ${nf(price, 2)}${cur}${high > 0 ? ` · Hoch ${nf(high, 2)}${cur}` : ''}`,
        context:
          d.alertType === 'persistent_dip'
            ? 'Watchlist · weiterhin tief'
            : d.alertType === 'deeper_dip'
              ? 'Watchlist · weiter gefallen'
              : 'Watchlist',
      }
    }
  }

  if (n.type === 'filing_alert' && typeof d.investor === 'string') {
    const full = investorNames[d.investor]
    const name = full ? shortInvestorName(full) : base.headline.replace(/^Neues 13F-Filing von\s*/i, '')
    const quarter = reportQuarterLabel(d.quarterKey)
    return {
      ...base,
      ticker: null,
      investorSlug: d.investor,
      headline: quarter ? `${name} hat das 13F für ${quarter} eingereicht` : `${name} hat ein neues 13F eingereicht`,
      detail: null,
      context: 'Käufe, Verkäufe und neue Positionen ansehen',
    }
  }

  if (n.type === 'earnings_alert' && typeof d.symbol === 'string' && typeof d.date === 'string') {
    return {
      ...base,
      headline: `${d.symbol.toUpperCase()} legt am ${longDate(d.date)} Zahlen vor`,
      detail: null,
      context: 'Quartalszahlen',
    }
  }

  return base
}

// ── Watchlist-Meldungen eines Tages bündeln ──────────────────────────────

export interface DipChip {
  ticker: string
  value: string
  href: string
}

export function dipChip(n: StoredNotification): DipChip | null {
  const d = n.data ?? {}
  const ticker = typeof d.ticker === 'string' ? d.ticker.toUpperCase() : null
  const dip = Math.abs(parseFloat(String(d.dipPercent)))
  if (!ticker || !Number.isFinite(dip)) return null
  return { ticker, value: `−${nf(dip)} %`, href: `/analyse/stocks/${ticker.toLowerCase()}` }
}
