// src/lib/wealth/types.ts
//
// Vermögen, Konten und Cashflow im Depot: gemeinsame Typen und Einteilungen.
// Tabellen: manual_assets, manual_asset_valuations, manual_asset_transactions,
// manual_recurring, manual_category_rules (supabase/migrations/20261211_wealth.sql).

export const ASSET_CATEGORIES = [
  'cash',
  'tagesgeld',
  'festgeld',
  'kreditkarte',
  'depot_extern',
  'vorsorge',
  'immobilie',
  'fahrzeug',
  'krypto',
  'edelmetall',
  'sonstiges',
  'kredit',
] as const

export type AssetCategory = (typeof ASSET_CATEGORIES)[number]

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  cash: 'Girokonto',
  tagesgeld: 'Tagesgeld',
  festgeld: 'Festgeld',
  kreditkarte: 'Kreditkarte',
  depot_extern: 'Externes Depot',
  vorsorge: 'Altersvorsorge',
  immobilie: 'Immobilie',
  fahrzeug: 'Fahrzeug',
  krypto: 'Krypto',
  edelmetall: 'Edelmetall',
  sonstiges: 'Sonstiges',
  kredit: 'Kredit',
}

/** Kategorien mit Buchungen: Sie stehen auf der Seite "Konten" */
export const ACCOUNT_CATEGORIES: readonly AssetCategory[] = ['cash', 'tagesgeld', 'festgeld', 'kreditkarte']

/**
 * Klassen der Vermögensübersicht. Die Farbe gehört zur Klasse, nie zum Rang.
 * Farbfolge geprüft auf Farbfehlsichtigkeit und Kontrast, dunkel (#121410) wie
 * hell (#fafaf7); die hellen Werte stehen in components/portfolio/depot-theme.css.
 */
export type WealthClass = 'depots' | 'konten' | 'sachwerte' | 'alternativ'

export const WEALTH_CLASSES: { key: WealthClass; label: string; color: string }[] = [
  { key: 'depots', label: 'Depots', color: 'var(--wealth-depots, #14a697)' },
  { key: 'konten', label: 'Konten', color: 'var(--wealth-konten, #3b82f6)' },
  { key: 'sachwerte', label: 'Sachwerte & Vorsorge', color: 'var(--wealth-sachwerte, #d98a0b)' },
  { key: 'alternativ', label: 'Krypto & Edelmetalle', color: 'var(--wealth-alternativ, #d6569a)' },
]

const CLASS_OF_CATEGORY: Record<AssetCategory, WealthClass | 'schulden'> = {
  cash: 'konten',
  tagesgeld: 'konten',
  festgeld: 'konten',
  kreditkarte: 'konten',
  depot_extern: 'depots',
  vorsorge: 'sachwerte',
  immobilie: 'sachwerte',
  fahrzeug: 'sachwerte',
  sonstiges: 'sachwerte',
  krypto: 'alternativ',
  edelmetall: 'alternativ',
  kredit: 'schulden',
}

export function toAssetCategory(value: string): AssetCategory {
  return (ASSET_CATEGORIES as readonly string[]).includes(value) ? (value as AssetCategory) : 'sonstiges'
}

export function classOf(category: AssetCategory): WealthClass | 'schulden' {
  return CLASS_OF_CATEGORY[category]
}

export function isAccount(category: AssetCategory): boolean {
  return ACCOUNT_CATEGORIES.includes(category)
}

/** Wie schnell ist das Geld verfügbar? */
export type Liquidity = 'sofort' | 'tage' | 'gebunden'

export const LIQUIDITY_LABELS: Record<Liquidity, string> = {
  sofort: 'Sofort verfügbar',
  tage: 'In wenigen Tagen',
  gebunden: 'Langfristig gebunden',
}

export function liquidityOf(category: AssetCategory): Liquidity {
  switch (category) {
    case 'cash':
    case 'tagesgeld':
    case 'kreditkarte':
      return 'sofort'
    case 'depot_extern':
    case 'krypto':
    case 'edelmetall':
      return 'tage'
    default:
      return 'gebunden'
  }
}

export interface WealthAsset {
  id: string
  name: string
  category: AssetCategory
  /** Heutiger Stand laut Datenbank. Kredite stehen positiv und zählen negativ. */
  value: number
  institution: string | null
  /** Zinssatz in % pro Jahr */
  interest_rate: number | null
  /** Monatliche Rate (Kredite) */
  monthly_payment: number | null
  maturity_date: string | null
  purchase_price: number | null
  purchase_date: string | null
  /** Ab diesem Tag nicht mehr im Vermögen (verkauft, aufgelöst, abbezahlt) */
  closed_on: string | null
  created_at: string
}

/** Fester Stand an einem Tag */
export interface Valuation {
  id: string
  asset_id: string
  date: string
  value: number
  recorded_at: string
}

export interface Booking {
  id: string
  asset_id: string
  /** Eingang positiv, Ausgang negativ */
  amount: number
  description: string | null
  counterparty: string | null
  category: string | null
  kind: string
  date: string
  created_at: string
  external_id: string | null
  transfer_id: string | null
  recurring_id: string | null
}

export type RecurringInterval = 1 | 2 | 3 | 6 | 12

export const INTERVAL_LABELS: Record<RecurringInterval, string> = {
  1: 'monatlich',
  2: 'alle 2 Monate',
  3: 'vierteljährlich',
  6: 'halbjährlich',
  12: 'jährlich',
}

export interface RecurringRule {
  id: string
  asset_id: string
  amount: number
  description: string
  category: string | null
  interval_months: RecurringInterval
  anchor_day: number
  next_date: string
  end_date: string | null
}

export interface CategoryRule {
  id: string
  match: string
  category: string
}
