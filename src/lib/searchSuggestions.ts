// src/lib/searchSuggestions.ts
// Gemeinsame Vorschlagslogik für die Navbar-Suche und die Suche auf der Startseite.
//
// Reihenfolge der Aktien: zuerst das genaue Kürzel, dann Treffer am Anfang von
// Kürzel oder Name und ganze Wörter im Namen, dann angefangene spätere Wörter,
// zuletzt Treffer mitten im Wort. Innerhalb einer Stufe steht vorn, was mehr
// Superinvestoren halten. So zeigt "apple" Apple vor Apple Hospitality und
// "tesla" Tesla vor den Hebel-ETFs auf Tesla.

import { stocks } from '@/data/stocks'
import { stocks as germanStocks } from '@/data/stocks-de'
import { investors } from '@/data/investors'
// Anzahl Superinvestoren je Kürzel, vorberechnet von scripts/buildStockHolderCounts.ts
import holderCounts from '@/data/stockHolderCounts.json'

export interface SearchResult {
  type: 'stock' | 'investor'
  id: string
  title: string
  subtitle: string
  href: string
}

// Güte eines Texttreffers, kleiner ist besser
const EXACT = 0 // Kürzel stimmt genau
const START = 1 // Kürzel oder Name beginnt mit dem Begriff
const WORD = 2 // ganzes späteres Wort im Namen ("schwab" in "The Charles Schwab Corporation")
const WORD_START = 3 // ein späteres Wort beginnt mit dem Begriff
const INSIDE = 4 // Begriff steht mitten im Wort ("apple" in "Pineapple")

// START und WORD bilden eine Stufe: Wer "disney" oder "schwab" tippt, meint das
// Unternehmen und nicht den ETF, dessen Name zufällig so anfängt. Über die
// Reihenfolge entscheidet dort die Halterzahl.
const STAGE = [0, 1, 1, 2, 3]

interface StockEntry {
  ticker: string
  name: string
  upperName: string
  /** Hinter einem führenden "The " ("The Coca-Cola Company" zählt als Treffer am Anfang für "coca") */
  nameStart: number
  /** Superinvestoren mit dieser Aktie im jüngsten 13F-Filing */
  holders: number
  /** Länge des Kürzels ohne Börsen-Endung ("ALV.DE" → 3) */
  baseLength: number
  /** Position in der Liste, letzter Gleichstandsbrecher */
  order: number
}

interface InvestorEntry {
  slug: string
  title: string
  /** Name und Slug in Großbuchstaben, für den Vergleich */
  haystack: string
}

// Erst bei der ersten Suche aufbauen: Die Navbar lädt dieses Modul auf jeder
// Seite, gesucht wird aber nur selten.
let stockIndex: StockEntry[] | null = null
let investorIndex: InvestorEntry[] | null = null

function getStockIndex(): StockEntry[] {
  if (!stockIndex) {
    const counts: Record<string, number> = holderCounts
    // stocks-de.ts führt drei Aktien zusätzlich ohne Börsen-Endung (SAP, DB, SIE),
    // als zweite Schreibweise fürs Terminal. Die Suche überspringt diese Zeilen:
    // SAP und DB stehen als US-Notierung ohnehin in der Liste, und "SIE" gibt es
    // an keiner Börse. Die öffentliche Aktienseite kennt nur SIE.DE.
    const aliasRows = new Set<unknown>(germanStocks.filter(stock => !stock.ticker.includes('.')))
    const entries: StockEntry[] = []
    stocks.forEach((stock, order) => {
      if (aliasRows.has(stock)) return
      const upperName = stock.name.toUpperCase()
      const dot = stock.ticker.indexOf('.')
      entries.push({
        ticker: stock.ticker,
        name: stock.name,
        upperName,
        nameStart: upperName.startsWith('THE ') ? 4 : 0,
        holders: counts[stock.ticker] ?? 0,
        baseLength: dot === -1 ? stock.ticker.length : dot,
        order,
      })
    })
    stockIndex = entries
  }
  return stockIndex
}

function getInvestorIndex(): InvestorEntry[] {
  if (!investorIndex) {
    investorIndex = investors.map(investor => ({
      slug: investor.slug,
      title: investor.name.split('–')[0].trim(),
      haystack: `${investor.name} ${investor.slug}`.toUpperCase(),
    }))
  }
  return investorIndex
}

/** Buchstabe oder Ziffer (auch Umlaute und Akzente), alles andere trennt Wörter */
function isWordChar(char: string | undefined): boolean {
  if (!char) return false
  return (char >= '0' && char <= '9') || char.toLowerCase() !== char.toUpperCase()
}

/** Bester Treffer des Begriffs als späteres Wort im Text, null ohne Treffer */
function wordMatch(text: string, query: string): typeof WORD | typeof WORD_START | typeof INSIDE | null {
  let best: typeof WORD_START | typeof INSIDE | null = null
  for (let at = text.indexOf(query); at !== -1; at = text.indexOf(query, at + 1)) {
    if (isWordChar(text[at - 1])) {
      best ??= INSIDE
    } else if (!isWordChar(text[at + query.length])) {
      return WORD
    } else {
      best = WORD_START
    }
  }
  return best
}

function stockMatch(entry: StockEntry, query: string): number | null {
  if (entry.ticker === query) return EXACT
  if (
    entry.ticker.startsWith(query) ||
    entry.upperName.startsWith(query) ||
    (entry.nameStart > 0 && entry.upperName.startsWith(query, entry.nameStart))
  ) {
    return START
  }
  return wordMatch(entry.upperName, query)
}

function rankStocks(query: string, limit: number): StockEntry[] {
  // Die Liste führt 188 Kürzel mehrfach (mehrere CUSIPs je Aktie für die
  // 13F-Zuordnung). Je Kürzel bleibt die Zeile mit dem besten Treffer.
  const best = new Map<string, { entry: StockEntry; match: number }>()
  for (const entry of getStockIndex()) {
    const match = stockMatch(entry, query)
    if (match === null) continue
    const seen = best.get(entry.ticker)
    if (!seen || match < seen.match) best.set(entry.ticker, { entry, match })
  }

  // Bei gleicher Stufe und Halterzahl: Treffer am Anfang vor späterem Wort,
  // dann der kürzere Name ("Bayer AG" vor "Bayerische Motoren Werke AG"), dann
  // das kürzere Kürzel. Das stellt die Aktie vor ihre Vorzüge und Optionsscheine
  // (MS vor MS-PQ) und die Heimatbörse vor das US-Zweitkürzel (ALV.DE vor ALIZY).
  return Array.from(best.values())
    .sort(
      (a, b) =>
        STAGE[a.match] - STAGE[b.match] ||
        b.entry.holders - a.entry.holders ||
        a.match - b.match ||
        a.entry.name.length - b.entry.name.length ||
        a.entry.baseLength - b.entry.baseLength ||
        a.entry.order - b.entry.order
    )
    .slice(0, limit)
    .map(candidate => candidate.entry)
}

/** Investoren, bei denen ein Wort mit dem Begriff beginnt, und solche mit Treffer mitten im Wort */
function matchInvestors(query: string, limit: number): { strong: InvestorEntry[]; weak: InvestorEntry[] } {
  const strong: InvestorEntry[] = []
  const weak: InvestorEntry[] = []
  for (const investor of getInvestorIndex()) {
    const match = wordMatch(investor.haystack, query)
    if (match === null) continue
    if (match === INSIDE) weak.push(investor)
    else strong.push(investor)
  }
  const strongShown = strong.slice(0, limit)
  return { strong: strongShown, weak: weak.slice(0, limit - strongShown.length) }
}

function stockResult(entry: StockEntry, signedIn: boolean): SearchResult {
  return {
    type: 'stock',
    id: entry.ticker,
    title: entry.ticker,
    subtitle: entry.name,
    // Das Terminal leitet Besucher ohne Anmeldung sofort auf die Anmeldeseite um.
    // Sie bekommen deshalb die öffentliche Aktienseite, Angemeldete die volle Analyse.
    href: signedIn ? `/analyse/stocks/${entry.ticker}` : `/aktie/${entry.ticker.toLowerCase()}`,
  }
}

function investorResult(entry: InvestorEntry): SearchResult {
  return {
    type: 'investor',
    id: entry.slug,
    title: entry.title,
    subtitle: 'Investor Portfolio',
    href: `/superinvestor/${entry.slug}`,
  }
}

// Die Startseite rechnet die Vorschläge bei jedem Rendern neu, auch wenn nur
// die Maus über die Liste fährt. Das letzte Ergebnis reicht dafür als Zwischenspeicher.
let lastKey = ''
let lastResults: SearchResult[] = []

export function getSearchSuggestions(
  term: string,
  {
    stockLimit = 6,
    investorLimit = 4,
    signedIn = false,
  }: {
    stockLimit?: number
    investorLimit?: number
    /** Angemeldete landen direkt in der Analyse, alle anderen auf der öffentlichen Aktienseite */
    signedIn?: boolean
  } = {}
): SearchResult[] {
  const query = term.trim().replace(/\s+/g, ' ').toUpperCase()
  if (!query) return []

  const key = `${signedIn}|${stockLimit}|${investorLimit}|${query}`
  if (key === lastKey) return lastResults

  const stockEntries = rankStocks(query, stockLimit)
  const investorEntries = matchInvestors(query, investorLimit)

  // Reihenfolge: genaues Kürzel → Investoren → übrige Wertpapiere → Investoren,
  // bei denen der Begriff nur mitten im Namen steht ("tes" in "Gates").
  // Investoren stehen vor den übrigen Wertpapieren, sonst rutscht Warren Buffett
  // bei "buff" unter die Buffer-ETFs.
  const exactTicker = stockEntries.filter(entry => entry.ticker === query)
  const otherStocks = stockEntries.filter(entry => entry.ticker !== query)

  lastKey = key
  lastResults = [
    ...exactTicker.map(entry => stockResult(entry, signedIn)),
    ...investorEntries.strong.map(investorResult),
    ...otherStocks.map(entry => stockResult(entry, signedIn)),
    ...investorEntries.weak.map(investorResult),
  ]
  return lastResults
}
