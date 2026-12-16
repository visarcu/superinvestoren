// src/lib/ai/investorSuggestions.ts
// Fragevorschläge auf der Investor-Seite, gebildet aus der letzten Meldung.

import type { InvestorQuarterSummaryData } from '@/lib/investorQuarterSummary'

export function investorSuggestions(name: string, s: InvestorQuarterSummaryData | null): string[] {
  const list: string[] = []
  if (s?.top3[0]) list.push(`Wie hat sich die Position in ${s.top3[0].name} verändert?`)
  list.push(`Welche meiner Aktien hält ${name} auch?`)
  const buy = s?.topBuys.find(b => b.ticker)
  if (buy) list.push(`Wer hat ${buy.name} noch gekauft?`)
  const sell = s?.topSells.find(b => b.ticker && b.name !== buy?.name)
  if (sell) list.push(`Wer verkauft ${sell.name} noch?`)
  list.push('Welche Aktien liegen am längsten im Depot?')
  return list.slice(0, 4)
}

export const OVERVIEW_SUGGESTIONS = [
  'Was wurde im letzten Quartal am häufigsten neu gekauft?',
  'Welche Aktien liegen in den meisten Depots?',
  'Was haben Buffett und Ackman gemeinsam?',
  'Welche meiner Aktien halten Superinvestoren?',
]
