// src/components/portfolio/wealth/model.ts
// Aus den Rohdaten (useWealth) und den Depots das Bild von heute.

import { addDays, daysBetween } from '@/lib/wealth/dates'
import { buildTimeline, type AssetTimeline } from '@/lib/wealth/valuation'
import { classOf, isAccount, liquidityOf, type Booking, type Liquidity, type Valuation, type WealthAsset } from '@/lib/wealth/types'
import type { Portfolio } from '@/hooks/usePortfolio'
import type { Wealth } from '@/hooks/useWealth'

export interface WealthDepot {
  id: string
  label: string
  portfolio: Portfolio
  /** Wertpapiere */
  securities: number
  cash: number
  /** Wertpapierkredit, positiv */
  credit: number
  positions: number
  /** Veränderung am letzten Handelstag */
  dayGain: number | null
}

export interface WealthEntry {
  asset: WealthAsset
  timeline: AssetTimeline
  valuations: Valuation[]
  bookings: Booking[]
  /** Heutiger Stand; Kredite mit Rate laufen seit dem letzten Stand weiter */
  value: number
  closed: boolean
}

export interface WealthModel {
  entries: WealthEntry[]
  active: WealthEntry[]
  closed: WealthEntry[]
  accounts: WealthEntry[]
  depots: WealthDepot[]
  /** Wertpapiere plus Cash aller Depots */
  depotValue: number
  credit: number
  net: number
  gross: number
  debts: number
  liquidity: Record<Liquidity, number>
  /** Zinsen pro Jahr: Guthaben minus Kredite */
  interest: { earned: number; paid: number }
}

export function buildModel(wealth: Pick<Wealth, 'assets' | 'valuations' | 'bookings' | 'today'>, depots: WealthDepot[]): WealthModel {
  const { today } = wealth
  const valuationsOf = new Map<string, Valuation[]>()
  for (const entry of wealth.valuations) valuationsOf.set(entry.asset_id, [...(valuationsOf.get(entry.asset_id) ?? []), entry])
  const bookingsOf = new Map<string, Booking[]>()
  for (const entry of wealth.bookings) {
    const list = bookingsOf.get(entry.asset_id)
    if (list) list.push(entry)
    else bookingsOf.set(entry.asset_id, [entry])
  }

  const entries = wealth.assets.map((asset): WealthEntry => {
    const valuations = valuationsOf.get(asset.id) ?? []
    const bookings = bookingsOf.get(asset.id) ?? []
    const timeline = buildTimeline(asset, valuations, bookings)
    return { asset, timeline, valuations, bookings, value: timeline.valueAt(today), closed: !!asset.closed_on && asset.closed_on <= today }
  })
  const active = entries.filter(entry => !entry.closed).sort((a, b) => b.value - a.value)

  const depotValue = depots.reduce((sum, depot) => sum + depot.securities + depot.cash, 0)
  const credit = depots.reduce((sum, depot) => sum + depot.credit, 0)
  const liquidity: Record<Liquidity, number> = {
    sofort: 0,
    tage: depots.reduce((sum, depot) => sum + depot.securities + Math.max(0, depot.cash), 0),
    gebunden: 0,
  }
  let gross = liquidity.tage
  // Negatives Cash im Depot ist geliehenes Geld
  let debts = credit + depots.reduce((sum, depot) => sum + Math.max(0, -depot.cash), 0)
  const interest = { earned: 0, paid: 0 }
  for (const { asset, value } of active) {
    const rate = (asset.interest_rate ?? 0) / 100
    if (classOf(asset.category) === 'schulden') {
      debts += value
      interest.paid += value * rate
      continue
    }
    if (value >= 0) gross += value
    else debts -= value
    liquidity[liquidityOf(asset.category)] += value
    if (isAccount(asset.category)) {
      if (value > 0) interest.earned += value * rate
      else interest.paid -= value * rate
    }
  }

  return {
    entries,
    active,
    closed: entries.filter(entry => entry.closed),
    accounts: active.filter(entry => isAccount(entry.asset.category)),
    depots,
    depotValue,
    credit,
    net: gross - debts,
    gross,
    debts,
    liquidity,
    interest,
  }
}

export const STALE_DAYS = 90

/**
 * Seit wann kam nichts Neues? null, solange der Stand frisch ist. Ein Kredit mit
 * Rate rechnet sich selbst fort und veraltet nicht.
 */
export function staleSince(entry: WealthEntry, today: string): string | null {
  if (entry.asset.category === 'kredit' && entry.asset.monthly_payment) return null
  return daysBetween(entry.timeline.lastKnown, today) > STALE_DAYS ? entry.timeline.lastKnown : null
}

/** Stützstellen für die kleine Linie neben einem Eintrag */
export function sparkValues(entry: WealthEntry, from: string, today: string, points = 24): number[] {
  const start = entry.asset.purchase_date && entry.asset.purchase_date > from ? entry.asset.purchase_date : from
  const days = daysBetween(start, today)
  if (days < 2) return []
  const steps = Math.min(points, days)
  return Array.from({ length: steps + 1 }, (_, i) => entry.timeline.valueAt(addDays(start, Math.round((days * i) / steps))))
}
