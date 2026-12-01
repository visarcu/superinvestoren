// src/components/stock/smartMoneyModel.ts
// Bereitet die Antwort von /api/stocks/[ticker]/smart-money für Chart und
// rechte Spalte auf: Superinvestoren je Quartal, Insider und Kongress je Tag.
// Rechnet mit Tagesnummern, damit die Zeitachse des Charts direkt damit arbeitet.

import type { CongressEvent, InsiderEvent, SmartMoneyEvent } from '@/lib/smartMoney.types'
import { cleanPersonName, insiderDisplayName, isoToDay, toIsoDate } from './format'

export interface QuarterGroup {
  /** "2026-Q3" */
  key: string
  year: number
  quarter: number
  /** Erster und letzter Kalendertag als Tagesnummer */
  start: number
  end: number
  buys: number
  sells: number
  /** Spätestes Einreichungsdatum der 13F-Meldungen dieses Quartals (ISO) */
  filed: string
  /** Nach Positionswert absteigend */
  events: SmartMoneyEvent[]
}

export interface InsiderDay {
  day: number
  date: string
  name: string
  role: string | null
  action: 'buy' | 'sell'
  shares: number
  price: number | null
  valueUsd: number
  sourceUrl: string | null
}

export interface CongressDay {
  day: number
  date: string
  disclosed: string | null
  name: string
  action: 'buy' | 'sell'
  amountRange: string
  amountMidUsd: number
  owner: string | null
}

export interface DaySpan {
  from: number
  to: number
}

export interface SmartSelection {
  /** Schlüssel des gewählten Quartals */
  sup: string | null
  ins: DaySpan | null
  con: DaySpan | null
}

export const EMPTY_SELECTION: SmartSelection = { sup: null, ins: null, con: null }

export interface SmartMoneyModel {
  quarters: QuarterGroup[]
  quarterByKey: Record<string, QuarterGroup>
  insider: InsiderDay[]
  congress: CongressDay[]
}

function quarterBounds(key: string): { year: number; quarter: number; start: number; end: number } | null {
  const match = /^(\d{4})-Q([1-4])$/.exec(key)
  if (!match) return null
  const year = Number(match[1])
  const quarter = Number(match[2])
  return {
    year,
    quarter,
    start: Date.UTC(year, (quarter - 1) * 3, 1) / 86_400_000,
    end: Date.UTC(year, quarter * 3, 0) / 86_400_000,
  }
}

export function buildSmartMoneyModel(
  events: SmartMoneyEvent[] | undefined,
  insiderEvents: InsiderEvent[] | undefined,
  congressEvents: CongressEvent[] | undefined,
): SmartMoneyModel {
  const quarterByKey: Record<string, QuarterGroup> = {}
  for (const event of events ?? []) {
    const bounds = quarterBounds(event.reportQuarter)
    if (!bounds) continue
    const group = quarterByKey[event.reportQuarter] ?? (quarterByKey[event.reportQuarter] = {
      key: event.reportQuarter, ...bounds, buys: 0, sells: 0, filed: '', events: [],
    })
    if (event.action === 'new' || event.action === 'add') group.buys += 1
    else group.sells += 1
    group.events.push(event)
    if (event.filedDate && event.filedDate > group.filed) group.filed = event.filedDate
  }
  const quarters = Object.values(quarterByKey).sort((a, b) => a.start - b.start)
  for (const group of quarters) group.events.sort((a, b) => b.valueUsd - a.valueUsd)

  const insider: InsiderDay[] = []
  for (const event of insiderEvents ?? []) {
    const date = toIsoDate(event.date)
    if (!date) continue
    insider.push({
      day: isoToDay(date), date,
      name: insiderDisplayName(event.actor.name), role: event.actor.role,
      action: event.action, shares: event.shares, price: event.price, valueUsd: event.valueUsd,
      sourceUrl: event.sourceUrl,
    })
  }
  insider.sort((a, b) => a.day - b.day)

  const congress: CongressDay[] = []
  for (const event of congressEvents ?? []) {
    // Ein Teil der Meldungen kommt als MM/TT/JJJJ, siehe toIsoDate
    const date = toIsoDate(event.date)
    if (!date) continue
    congress.push({
      day: isoToDay(date), date, disclosed: toIsoDate(event.disclosedDate),
      name: cleanPersonName(event.actor.name), action: event.action,
      amountRange: event.amountRange, amountMidUsd: event.amountMidUsd, owner: event.owner ?? null,
    })
  }
  congress.sort((a, b) => a.day - b.day)

  return { quarters, quarterByKey, insider, congress }
}

export const quarterLabel = (group: { quarter: number; year: number }): string => `Q${group.quarter} ${group.year}`
