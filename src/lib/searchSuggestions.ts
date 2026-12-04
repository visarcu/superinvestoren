// src/lib/searchSuggestions.ts
// Gemeinsame Vorschlagslogik für die Navbar-Suche und die Suche auf der Startseite.
//
// Reihenfolge der Aktien: zuerst das genaue Kürzel, dann Treffer am Anfang von
// Kürzel oder Name und ganze Wörter im Namen, dann angefangene spätere Wörter,
// zuletzt Treffer mitten im Wort. Innerhalb einer Stufe steht vorn, was mehr
// Superinvestoren halten. So zeigt "apple" Apple vor Apple Hospitality und
// "tesla" Tesla vor den Hebel-ETFs auf Tesla.
//
// Verglichen wird nicht buchstabengenau: Großschreibung, Akzente und
// Satzzeichen zählen nicht. "nestle" findet Nestlé, "coca cola" Coca-Cola,
// "mcdonalds" McDonald's und "dr horton" D.R. Horton.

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

// — Schreibweisen —

const UMLAUT_SPELLED_OUT: Record<string, string> = { Ä: 'AE', Ö: 'OE', Ü: 'UE' }
// Buchstaben, die sich nicht in Grundbuchstabe und Akzent zerlegen lassen
const SPECIAL_LETTERS: Record<string, string> = { Ø: 'O', Æ: 'AE', Œ: 'OE', Ł: 'L', Đ: 'D' }

/** Großbuchstaben ohne Akzente. Umlaute als Grundbuchstabe (Ü → U) oder ausgeschrieben (Ü → UE). */
function foldLetters(text: string, spellOutUmlauts: boolean): string {
  let upper = text
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // unsichtbare Zeichen mitten im Wort
    .toUpperCase()
  if (spellOutUmlauts) upper = upper.replace(/[ÄÖÜ]/g, letter => UMLAUT_SPELLED_OUT[letter])
  // In Grundbuchstabe und Akzent zerlegen, dann die Akzente (U+0300 bis U+036F) entfernen
  return upper
    .normalize('NFD')
    .replace(/[\u0300-\u036F]/g, '')
    .replace(/[ØÆŒŁĐ]/g, letter => SPECIAL_LETTERS[letter])
}

/** Nur Wörter aus Buchstaben und Ziffern, getrennt durch je ein Leerzeichen */
function asWords(upper: string): string {
  return upper.replace(/[^A-Z0-9]+/g, ' ').trim()
}

/**
 * Wie asWords, aber Apostroph, Bindestrich, "&" und der Punkt nach einem
 * einzelnen Buchstaben verbinden, statt zu trennen: "MCDONALDS", "COCACOLA",
 * "ATT", "DR HORTON" (D.R. Horton), "JM SMUCKER" (J. M. Smucker), "EON" (E.ON).
 */
function asJoinedWords(upper: string): string {
  // Verbindende Zeichen: Apostrophe (gerade, typografische und Akzentzeichen),
  // Bindestriche (auch U+2010 und U+2011) und "&"
  return asWords(
    upper
      .replace(/\b([A-Z])\.\s+(?=[A-Z]\.)/g, '$1.') // "J. M." → "J.M."
      .replace(/\b([A-Z])\.(?=[A-Z0-9])/g, '$1') // "J.M." → "JM.", "E.ON" → "EON"
      .replace(/(\d)[-\u2010\u2011&](?=\d)/g, '$1 ') // Zahlenbereiche bleiben getrennt: "0-3 Month" wird nicht "03"
      .replace(/['\u2019\u2018`\u00B4\-\u2010\u2011&]/g, '')
  )
}

/** Buchstaben-Varianten eines Textes: ohne Umlaute, bei Bedarf zusätzlich mit ausgeschriebenen */
function letterVariants(text: string): string[] {
  if (!/[^\x00-\x7F]/.test(text)) return [text.toUpperCase()]
  const plain = foldLetters(text, false)
  const spelledOut = foldLetters(text, true)
  return spelledOut === plain ? [plain] : [plain, spelledOut]
}

function unique(values: string[]): string[] {
  return values.filter((value, index) => value !== '' && values.indexOf(value) === index)
}

// Nur mit diesen Zeichen gibt es etwas zu verbinden, siehe asJoinedWords
const JOINABLE = /['\u2019\u2018`\u00B4\-\u2010\u2011&]|\b[A-Z]\./

/**
 * Alle Schreibweisen, unter denen der Name einer Aktie oder eines Investors
 * gefunden wird: mit getrennten und mit verbundenen Wörtern ("COCA COLA", "COCACOLA").
 */
function knownSpellings(text: string): string[] {
  const variants = letterVariants(text)
  // Der häufigste Fall zuerst und ohne Umwege: keine Akzente, nichts zu verbinden
  if (variants.length === 1 && !JOINABLE.test(variants[0])) return unique([asWords(variants[0])])
  return unique(
    variants.flatMap(variant =>
      JOINABLE.test(variant) ? [asWords(variant), asJoinedWords(variant)] : [asWords(variant)]
    )
  )
}

/** Schreibweisen eines Kürzels: "BRK-B" findet man auch als "BRK B", "BRK.B" und "BRKB" */
function tickerSpellings(ticker: string): string[] {
  const upper = ticker.toUpperCase()
  return unique([asWords(upper), asWords(upper.replace(/-/g, ''))])
}

/**
 * Schreibweisen des Suchbegriffs. Nur getrennte Wörter: "s&p" soll S&P finden
 * und nicht alles, was mit "SP" beginnt.
 */
function querySpellings(query: string): string[] {
  return unique(letterVariants(query).map(asWords))
}

// — Index —

interface StockEntry {
  ticker: string
  name: string
  /** Schreibweisen des Namens, siehe knownSpellings */
  nameSpellings: string[]
  /** Schreibweisen des Kürzels ("BRK-B" → "BRK B", "BRKB") */
  tickerSpellings: string[]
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
  /** Schreibweisen von Name und Slug */
  spellings: string[]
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
      const dot = stock.ticker.indexOf('.')
      entries.push({
        ticker: stock.ticker,
        name: stock.name,
        nameSpellings: knownSpellings(stock.name),
        tickerSpellings: tickerSpellings(stock.ticker),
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
      spellings: knownSpellings(`${investor.name} ${investor.slug}`),
    }))
  }
  return investorIndex
}

// — Treffer —

/**
 * Bester Treffer des Begriffs in einem Text aus Wörtern, null ohne Treffer.
 * Ein führendes "THE " zählt nicht mit: "The Coca-Cola Company" beginnt mit "coca".
 */
function textMatch(text: string, query: string): number | null {
  if (text.startsWith(query) || (text.startsWith('THE ') && text.startsWith(query, 4))) return START
  let best: number | null = null
  for (let at = text.indexOf(query); at !== -1; at = text.indexOf(query, at + 1)) {
    if (text[at - 1] !== ' ') {
      best ??= INSIDE
      continue
    }
    const after = text[at + query.length]
    if (after === undefined || after === ' ') return WORD
    best = WORD_START
  }
  return best
}

/** Bester Treffer über alle Schreibweisen von Text und Begriff */
function bestTextMatch(texts: string[], queries: string[]): number | null {
  let best: number | null = null
  for (const query of queries) {
    for (const text of texts) {
      const match = textMatch(text, query)
      if (match === START) return START
      if (match !== null && (best === null || match < best)) best = match
    }
  }
  return best
}

function stockMatch(entry: StockEntry, rawQuery: string, queries: string[]): number | null {
  // Genau ist nur das Kürzel, wie es an der Börse heißt ("BRK-B", auch "$AAPL").
  // "brkb" oder "brk.b" zählen als Treffer am Anfang.
  if (entry.ticker === rawQuery || queries.includes(entry.ticker)) return EXACT
  for (const query of queries) {
    for (const ticker of entry.tickerSpellings) {
      if (ticker.startsWith(query)) return START
    }
  }
  return bestTextMatch(entry.nameSpellings, queries)
}

interface StockCandidate {
  entry: StockEntry
  match: number
}

function rankStocks(rawQuery: string, queries: string[], limit: number): StockCandidate[] {
  // Die Liste führt 188 Kürzel mehrfach (mehrere CUSIPs je Aktie für die
  // 13F-Zuordnung). Je Kürzel bleibt die Zeile mit dem besten Treffer.
  const best = new Map<string, StockCandidate>()
  for (const entry of getStockIndex()) {
    const match = stockMatch(entry, rawQuery, queries)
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
}

/** Investoren, bei denen ein Wort mit dem Begriff beginnt, und solche mit Treffer mitten im Wort */
function matchInvestors(queries: string[], limit: number): { strong: InvestorEntry[]; weak: InvestorEntry[] } {
  const strong: InvestorEntry[] = []
  const weak: InvestorEntry[] = []
  for (const investor of getInvestorIndex()) {
    const match = bestTextMatch(investor.spellings, queries)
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
    // Aktienseiten immer kleingeschrieben verlinken, wie die Tabs der Seite: Ein Wechsel
    // nur der Schreibweise des Kürzels lässt die Navigation hängen (siehe (terminal)/layout.tsx).
    href: signedIn ? `/analyse/stocks/${entry.ticker.toLowerCase()}` : `/aktie/${entry.ticker.toLowerCase()}`,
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
  const rawQuery = term.trim().replace(/\s+/g, ' ').toUpperCase()
  if (!rawQuery) return []

  const key = `${signedIn}|${stockLimit}|${investorLimit}|${rawQuery}`
  if (key === lastKey) return lastResults

  lastKey = key
  lastResults = []

  // Ohne Buchstaben oder Ziffern (z. B. nur "&") gibt es nichts zu suchen
  const queries = querySpellings(rawQuery)
  if (queries.length === 0) return lastResults

  const stockCandidates = rankStocks(rawQuery, queries, stockLimit)
  const investorEntries = matchInvestors(queries, investorLimit)

  // Reihenfolge: genaues Kürzel → Investoren → übrige Wertpapiere → Investoren,
  // bei denen der Begriff nur mitten im Namen steht ("tes" in "Gates").
  // Investoren stehen vor den übrigen Wertpapieren, sonst rutscht Warren Buffett
  // bei "buff" unter die Buffer-ETFs.
  const exactTicker = stockCandidates.filter(candidate => candidate.match === EXACT)
  const otherStocks = stockCandidates.filter(candidate => candidate.match !== EXACT)

  lastResults = [
    ...exactTicker.map(candidate => stockResult(candidate.entry, signedIn)),
    ...investorEntries.strong.map(investorResult),
    ...otherStocks.map(candidate => stockResult(candidate.entry, signedIn)),
    ...investorEntries.weak.map(investorResult),
  ]
  return lastResults
}
