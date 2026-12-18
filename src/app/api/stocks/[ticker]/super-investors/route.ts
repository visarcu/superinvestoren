// src/app/api/stocks/[ticker]/super-investors/route.ts
// Superinvestoren einer Aktie für die Ansicht "Superinvestoren" der Aktienseite.
//
// Halter: nur Investoren mit aktuellem 13F (lib/stockSuperinvestors, gleiche
// Regel wie die öffentliche Aktienseite). Wer seit Jahren nichts gemeldet hat,
// zählt nicht mehr mit; früher stand hier jeder, dessen letzte Meldung den
// Titel enthielt, und die Seite verlangte einen Eintrag in der statischen
// Aktienliste (neue Börsengänge fehlten deshalb ganz).
//
// Je Halter dazu: Platz der Aktie im eigenen Depot, seit welchem Quartal die
// Position ununterbrochen besteht, und ob sie zuletzt aufgestockt oder
// reduziert wurde. Als Veränderung zählt dieselbe Schwelle wie im Kurschart
// des Überblicks (lib/smartMoney): mindestens 1 % und 1.000 Stück.
//
// Quartale: Käufe und Verkäufe je Berichtsquartal aus lib/smartMoney. Es
// stehen nur Quartale da, für die mindestens halb so viele Investoren zwei
// aufeinanderfolgende Meldungen haben wie im jüngsten; davor ist die Abdeckung
// zu dünn, und die Zahlen sähen nach einem Trend aus, der keiner ist.
import { NextRequest, NextResponse } from 'next/server'
import holdingsHistory, { type Snapshot } from '@/data/holdings'
import { getPositionTicker } from '@/lib/holdingsTicker'
import { reportQuarter } from '@/lib/investorQuarterSummary'
import { getSuperinvestorEvents } from '@/lib/smartMoney'
import { getStockSuperinvestors } from '@/lib/stockSuperinvestors'

// Liest die komplette Holdings-Historie: nicht beim Build vorrendern
export const dynamic = 'force-dynamic'

/** So viele Berichtsquartale höchstens im Verlauf */
const MAX_QUARTERS = 12
/** Schwelle für "aufgestockt" und "reduziert", wie in lib/smartMoney */
const MIN_CHANGE_PCT = 1
const MIN_CHANGE_SHARES = 1000

type Position = Snapshot['data']['positions'][number]

function isStockPosition(p: Position): boolean {
  if (p.putCall) return false
  return !p.optionType || p.optionType === 'STOCK'
}

function sharesOf(snapshot: Snapshot | undefined, ticker: string): number {
  let shares = 0
  for (const p of snapshot?.data?.positions ?? []) {
    if (isStockPosition(p) && getPositionTicker(p)?.toUpperCase() === ticker) shares += p.shares || 0
  }
  return shares
}

function quarterEnd(q: number, year: number): string {
  const month = q * 3
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Platz des Titels im Depot nach Wert (1 = größte Position) und Zahl der Positionen */
function rankIn(snapshot: Snapshot, ticker: string): { rank: number | null; positions: number } {
  const byTicker = new Map<string, number>()
  for (const p of snapshot.data.positions) {
    if (!isStockPosition(p)) continue
    const key = getPositionTicker(p)?.toUpperCase() || p.cusip
    if (!key) continue
    byTicker.set(key, (byTicker.get(key) ?? 0) + (p.value || 0))
  }
  const sorted = Array.from(byTicker.entries()).sort((a, b) => b[1] - a[1])
  const index = sorted.findIndex(([key]) => key === ticker)
  return { rank: index >= 0 ? index + 1 : null, positions: sorted.length }
}

export async function GET(_req: NextRequest, { params }: { params: { ticker: string } }) {
  // 13F schreibt Aktienklassen mit Bindestrich (BRK-B), manche Links mit Punkt
  const ticker = params.ticker.toUpperCase().replace(/\./g, '-')
  if (!/^[A-Z0-9-]{1,12}$/.test(ticker)) {
    return NextResponse.json({ error: 'Ungültiges Kürzel' }, { status: 400 })
  }

  try {
    const history = holdingsHistory as Record<string, Snapshot[]>
    const data = getStockSuperinvestors(ticker)

    const holders = data.holders.map(holder => {
      const snaps = history[holder.slug] ?? []
      const latest = snaps[snaps.length - 1]

      // Veränderung mit der Schwelle des Kurscharts: kleine Umschichtungen gelten als gehalten
      let change = holder.change
      if ((change === 'increased' || change === 'reduced') && holder.pctChange != null) {
        const before = holder.shares / (1 + holder.pctChange / 100)
        const delta = Math.abs(holder.shares - before)
        if (Math.abs(holder.pctChange) < MIN_CHANGE_PCT || delta < MIN_CHANGE_SHARES) change = 'unchanged'
      }

      // Beginn der aktuellen Haltephase: vom jüngsten Snapshot rückwärts
      let first = snaps.length - 1
      while (first > 0 && sharesOf(snaps[first - 1], ticker) > 0) first--
      const start = snaps[first]?.data?.date ? reportQuarter(snaps[first].data.date) : null

      const { rank, positions } = latest ? rankIn(latest, ticker) : { rank: null, positions: 0 }
      return {
        slug: holder.slug,
        name: holder.name,
        firm: holder.firm,
        imageUrl: holder.imageUrl,
        periodLabel: holder.periodLabel,
        filingDate: holder.filingDate,
        shares: holder.shares,
        value: holder.value,
        portfolioShare: holder.portfolioShare,
        change,
        pctChange: change === 'increased' || change === 'reduced' ? holder.pctChange : null,
        rank,
        positions,
        since: start
          ? { label: `Q${start.q} ${start.year}`, end: quarterEnd(start.q, start.year), fromStart: first === 0 }
          : null,
      }
    })

    // Abdeckung je Berichtsquartal: Investoren mit zwei aufeinanderfolgenden Meldungen
    const coverage = new Map<string, number>()
    for (const snaps of Object.values(history)) {
      for (let i = 1; i < (snaps?.length ?? 0); i++) {
        const date = snaps[i]?.data?.date
        if (!date) continue
        const { q, year } = reportQuarter(date)
        const key = `${year}-Q${q}`
        coverage.set(key, (coverage.get(key) ?? 0) + 1)
      }
    }

    const events = getSuperinvestorEvents(ticker)
    const latestKey = data.holders.length || data.soldOut.length
      ? (() => {
          const { q, year } = reportQuarter(
            [...data.holders.map(h => h.filingDate), ...data.soldOut.map(s => s.filingDate)].sort().pop() as string,
          )
          return `${year}-Q${q}`
        })()
      : events[events.length - 1]?.reportQuarter ?? null

    const quarters: Array<{ key: string; label: string; end: string; events: unknown[] }> = []
    if (latestKey) {
      const latestCoverage = coverage.get(latestKey) ?? 0
      let [year, q] = [Number(latestKey.slice(0, 4)), Number(latestKey.slice(6))]
      while (quarters.length < MAX_QUARTERS) {
        const key = `${year}-Q${q}`
        if ((coverage.get(key) ?? 0) < latestCoverage * 0.5) break
        quarters.unshift({
          key,
          label: `Q${q} ${year}`,
          end: quarterEnd(q, year),
          events: events
            .filter(e => e.reportQuarter === key)
            .sort((a, b) => b.valueUsd - a.valueUsd)
            .map(e => ({
              action: e.action,
              slug: e.actor.slug,
              name: e.actor.name,
              imageUrl: e.actor.imageUrl,
              shares: e.shares,
              sharesChange: e.sharesChange,
              changePct: e.changePct,
              valueUsd: e.valueUsd,
              pctOfPortfolio: e.pctOfPortfolio,
              filedDate: e.filedDate,
              sourceUrl: e.sourceUrl,
            })),
        })
        q -= 1
        if (q === 0) { q = 4; year -= 1 }
      }
    }

    return NextResponse.json(
      {
        ticker,
        filingName: data.filingName,
        trackedInvestors: data.trackedInvestors,
        totalValue: data.totalValue,
        holders,
        soldOut: data.soldOut,
        quarters,
      },
      // 13F-Daten ändern sich mit einem Deployment, nicht zwischendurch
      { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } },
    )
  } catch (error) {
    console.error(`[super-investors] ${ticker}:`, error)
    return NextResponse.json({ error: 'Superinvestoren konnten nicht geladen werden' }, { status: 500 })
  }
}
