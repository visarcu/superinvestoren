// src/lib/portfolio/fundYearPrices.ts
//
// Kurs eines Fonds zu Beginn und Ende eines Kalenderjahres in Euro: die
// Grundlage der Vorabpauschale (§ 18 InvStG) in der Steuer-Ansicht. Die Bank
// rechnet mit dem Rücknahmepreis der Fondsgesellschaft, wir mit dem
// Börsenschluss. Der Unterschied liegt bei rund einem Prozent des Betrags.

import { fetchEurCloses } from '@/lib/portfolio/history'
import { walkFifo, yearPriceFrom, type FundYearPrice, type TaxClass, type TaxTransaction } from '@/lib/portfolio/taxes'
import type { Instrument } from '@/lib/marketData/types'

/** Gleichzeitige Kursabfragen */
const BATCH = 4
/** Länger wartet die Steuer-Ansicht nicht auf einen einzelnen Fonds */
const SYMBOL_TIMEOUT_MS = 12_000
/** Danach startet keine weitere Abfrage, der Rest gilt als nicht schätzbar */
const TOTAL_BUDGET_MS = 30_000

// Kurse abgeschlossener Jahre ändern sich nur durch einen Split. Ein Tag reicht
// als Haltbarkeit, die Reihe selbst hält history.ts ebenso lange vor.
const yearCache = new Map<string, { price: FundYearPrice | null; expires: number }>()
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
/** Fehlende Kurse (Störung der Quelle) nur kurz merken */
const MISSING_TTL_MS = 5 * 60 * 1000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), ms)
    promise.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(null)
      },
    )
  })
}

async function loadSymbolYears(symbol: string, years: number[], instrument: Instrument | null): Promise<Map<number, FundYearPrice | null>> {
  const result = new Map<number, FundYearPrice | null>()
  const sorted = [...years].sort((a, b) => a - b)
  const whole = await fetchEurCloses(symbol, `${sorted[0] - 1}-12-15`, `${sorted[sorted.length - 1]}-12-31`, instrument)
  for (const year of sorted) result.set(year, whole ? yearPriceFrom(whole, year) : null)
  // Manche Quellen kappen lange Zeiträume: fehlende Jahre einzeln nachladen
  const missing = sorted.filter(year => result.get(year) === null)
  if (whole && missing.length > 0 && missing.length < sorted.length) {
    for (const year of missing) {
      const single = await fetchEurCloses(symbol, `${year - 1}-12-15`, `${year}-12-31`, instrument)
      if (single) result.set(year, yearPriceFrom(single, year))
    }
  }
  return result
}

/**
 * Lädt die Jahreskurse aller Fonds, die zu einem Jahresende im Depot lagen, und
 * gibt die Abfrage für computeTaxReport zurück. null = Kurs fehlt, die
 * Vorabpauschale dieses Fonds weist die Rechnung dann als nicht schätzbar aus.
 */
export async function loadFundYearPrices(
  transactions: readonly TaxTransaction[],
  classOf: (symbol: string) => TaxClass,
  instruments: ReadonlyMap<string, Instrument>,
  throughYear: number,
): Promise<(symbol: string, year: number) => FundYearPrice | null> {
  // Probelauf ohne Kurse: Er fragt genau die Fonds und Jahre an, die zählen
  const needed = new Map<string, Set<number>>()
  walkFifo(transactions, {
    advanceThroughYear: throughYear - 1,
    fundYear: (symbol, year) => {
      if (!classOf(symbol).fund) return undefined
      const years = needed.get(symbol) ?? new Set<number>()
      years.add(year)
      needed.set(symbol, years)
      return null
    },
  })

  const prices = new Map<string, FundYearPrice | null>()
  const open: Array<{ symbol: string; years: number[] }> = []
  const now = Date.now()
  for (const [symbol, years] of needed) {
    const uncached: number[] = []
    for (const year of years) {
      const hit = yearCache.get(`${symbol}|${year}`)
      if (hit && hit.expires > now) prices.set(`${symbol}|${year}`, hit.price)
      else uncached.push(year)
    }
    if (uncached.length > 0) open.push({ symbol, years: uncached })
  }

  const started = Date.now()
  for (let i = 0; i < open.length; i += BATCH) {
    if (Date.now() - started > TOTAL_BUDGET_MS) break
    await Promise.all(
      open.slice(i, i + BATCH).map(async ({ symbol, years }) => {
        const loaded = await withTimeout(loadSymbolYears(symbol, years, instruments.get(symbol) ?? null), SYMBOL_TIMEOUT_MS)
        for (const year of years) {
          const price = loaded?.get(year) ?? null
          prices.set(`${symbol}|${year}`, price)
          yearCache.set(`${symbol}|${year}`, { price, expires: Date.now() + (price ? CACHE_TTL_MS : MISSING_TTL_MS) })
        }
      }),
    )
  }

  return (symbol, year) => prices.get(`${symbol.toUpperCase()}|${year}`) ?? null
}
