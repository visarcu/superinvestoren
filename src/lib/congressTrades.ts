// src/lib/congressTrades.ts
// Aktiengeschäfte von US-Kongressmitgliedern (Meldungen nach dem STOCK Act).
//
// Zwei Quellen, eine Lesart:
//  - src/data/politician-trades: eigene Dateien aus den Meldungen von House
//    Clerk und Senat. Stand der Dateien: Trades bis 2026-03-31.
//  - FMP (stable/house-trades, senate-trades, house-latest, senate-latest):
//    ergänzt zur Laufzeit alles, was in den Dateien fehlt. Die Dateien selbst
//    bleiben unverändert, sie speisen auch die eigene Daten-API (/api/v1).
//
// Beim Lesen der Dateien werden zwei Fehler der Rohdaten bereinigt:
//  - Datum: 1.246 Trades stehen als MM/TT/JJJJ statt JJJJ-MM-TT. Als Text
//    sortiert landeten sie an der falschen Stelle und fehlten im Kurschart.
//  - Kammer: 72 der 126 Abgeordneten stehen als Senat in den Dateien, obwohl sie
//    im Repräsentantenhaus sitzen (auch Nancy Pelosi). Die Kammer ergibt sich
//    deshalb aus den Trades selbst (Link zur Meldung, Wahlkreis), die
//    gespeicherte gilt nur ersatzweise.
//
// Nur auf dem Server benutzen (liest Dateien).

import fs from 'fs'
import path from 'path'

const DATA_DIR = path.join(process.cwd(), 'src/data/politician-trades')
const FMP_STABLE = 'https://financialmodelingprep.com/stable'
/** So lange gilt eine FMP-Antwort (Meldungen kommen mit bis zu 45 Tagen Verzug) */
const FMP_REVALIDATE_SECONDS = 1800

export type Chamber = 'house' | 'senate'

export interface CongressTrade {
  disclosureYear: string
  /** JJJJ-MM-TT, leer wenn unbekannt */
  disclosureDate: string
  /** JJJJ-MM-TT, leer wenn unbekannt */
  transactionDate: string
  owner: string
  ticker: string
  assetDescription: string
  /** purchase | sale | exchange | receive */
  type: string
  typeRaw?: string
  amount: string
  representative: string
  /** Wie representative, für ältere Abnehmer */
  politicianName: string
  district: string
  link: string
  capitalGainsOver200USD: string
  slug: string
  party?: string
  state?: string
  chamber?: Chamber
  /** Kennung des Kongresses für die Person, soweit bekannt */
  bioguideId?: string
}

export interface CongressIndexEntry {
  slug: string
  name: string
  chamber: string
  state: string
  district?: string
  tradeCount: number
  lastTradeDate: string
  recentTickers: string[]
  bioguideId?: string
  photoUrl?: string
  party?: string
}

// ─── Bausteine ───────────────────────────────────────────────────────────────

export function nameToSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
}

/** JJJJ-MM-TT aus JJJJ-MM-TT… oder MM/TT/JJJJ; leer, wenn das Datum nicht lesbar ist */
export function toIsoDate(value: unknown): string {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10)
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`
  return ''
}

/** purchase | sale | exchange | receive aus "Sale (Partial)", "Purchase", "P" … */
export function normalizeTradeType(raw: unknown): string {
  const text = String(raw ?? '').toLowerCase().trim()
  if (text.includes('purchase') || text === 'buy' || text === 'p') return 'purchase'
  if (text.includes('sale') || text.includes('sell') || text === 's') return 'sale'
  if (text.includes('exchange')) return 'exchange'
  if (text.includes('receive')) return 'receive'
  return text
}

/** Kammer, soweit ein einzelner Trade sie belegt (Link zur Meldung, Wahlkreis) */
function chamberEvidence(trade: { link?: string; district?: string }): Chamber | null {
  const link = trade.link ?? ''
  if (link.includes('house.gov')) return 'house'
  if (link.includes('senate.gov')) return 'senate'
  const district = (trade.district ?? '').trim()
  if (/\(senator\)/i.test(district)) return 'senate'
  // Wahlkreis des Repräsentantenhauses: Staat plus Nummer ("MI09")
  if (/^[A-Z]{2}\d{1,2}$/.test(district)) return 'house'
  return null
}

function asChamber(value: unknown): Chamber | undefined {
  return value === 'house' || value === 'senate' ? value : undefined
}

function stateFromDistrict(district: string): string {
  const match = /^([A-Z]{2})(\d{0,2})$/.exec(district.trim())
  return match ? match[1] : ''
}

// ─── Eigene Dateien ──────────────────────────────────────────────────────────

interface LocalPolitician {
  slug: string
  name: string
  chamber?: Chamber
  state: string
  party?: string
  trades: CongressTrade[]
}

interface LocalData {
  index: CongressIndexEntry[]
  bySlug: Map<string, LocalPolitician>
  slugByBioguide: Map<string, string>
  byTicker: Map<string, CongressTrade[]>
}

let localCache: LocalData | null = null

function readJson(file: string): any {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'))
  } catch {
    return null
  }
}

/** Alle eigenen Dateien, einmal je Serverinstanz gelesen und bereinigt */
export function loadLocalCongressData(): LocalData {
  if (localCache) return localCache

  const rawIndex = readJson('index.json')
  const indexEntries: CongressIndexEntry[] = Array.isArray(rawIndex) ? rawIndex : []
  const metaBySlug = new Map(indexEntries.map(entry => [entry.slug, entry]))

  const bySlug = new Map<string, LocalPolitician>()
  const byTicker = new Map<string, CongressTrade[]>()

  let files: string[] = []
  try {
    files = fs.readdirSync(DATA_DIR).filter(file => file.endsWith('.json') && file !== 'index.json')
  } catch {
    files = []
  }

  for (const file of files) {
    const parsed = readJson(file)
    if (!parsed) continue
    const slug: string = parsed.slug || file.replace(/\.json$/, '')
    const meta = metaBySlug.get(slug)
    const name: string = parsed.name || meta?.name || slug
    const rawTrades: any[] = Array.isArray(parsed.trades) ? parsed.trades : []

    // Kammer: Mehrheit der Belege in den Trades, sonst die gespeicherte
    const votes = { house: 0, senate: 0 }
    for (const trade of rawTrades) {
      const evidence = chamberEvidence(trade)
      if (evidence) votes[evidence] += 1
    }
    const stored = asChamber(parsed.chamber) ?? asChamber(meta?.chamber)
    const chamber: Chamber | undefined = votes.house === votes.senate ? stored : votes.house > votes.senate ? 'house' : 'senate'

    const state: string = parsed.state || meta?.state || ''
    const party: string | undefined = parsed.party || meta?.party || undefined
    const bioguideId: string | undefined = meta?.bioguideId || undefined

    const trades: CongressTrade[] = rawTrades.map(trade => {
      const transactionDate = toIsoDate(trade.transactionDate)
      const disclosureDate = toIsoDate(trade.disclosureDate)
      const district = String(trade.district ?? '')
      return {
        disclosureYear: String(trade.disclosureYear ?? disclosureDate.slice(0, 4)),
        disclosureDate,
        transactionDate,
        owner: String(trade.owner ?? ''),
        ticker: String(trade.ticker ?? '').toUpperCase().trim(),
        assetDescription: String(trade.assetDescription ?? ''),
        type: normalizeTradeType(trade.type || trade.typeRaw),
        typeRaw: trade.typeRaw,
        amount: String(trade.amount ?? ''),
        representative: trade.representative || name,
        politicianName: name,
        district,
        link: String(trade.link ?? ''),
        capitalGainsOver200USD: String(trade.capitalGainsOver200USD ?? ''),
        slug,
        party: trade.party || party,
        state: trade.state || state || stateFromDistrict(district),
        chamber,
        bioguideId,
      }
    })

    bySlug.set(slug, { slug, name, chamber, state, party, trades })
    for (const trade of trades) {
      if (!trade.ticker) continue
      const list = byTicker.get(trade.ticker)
      if (list) list.push(trade)
      else byTicker.set(trade.ticker, [trade])
    }
  }

  const slugByBioguide = new Map<string, string>()
  const index = indexEntries.map(entry => {
    if (entry.bioguideId) slugByBioguide.set(entry.bioguideId, entry.slug)
    const politician = bySlug.get(entry.slug)
    if (!politician) return entry
    const lastTradeDate = politician.trades.reduce((latest, trade) => (trade.transactionDate > latest ? trade.transactionDate : latest), '')
    return {
      ...entry,
      chamber: politician.chamber ?? entry.chamber,
      lastTradeDate: lastTradeDate || toIsoDate(entry.lastTradeDate) || entry.lastTradeDate,
    }
  })

  localCache = { index, bySlug, slugByBioguide, byTicker }
  return localCache
}

// ─── FMP ─────────────────────────────────────────────────────────────────────

/** null = FMP nicht erreichbar oder Antwort unbrauchbar (nicht dasselbe wie "keine Trades") */
async function fmpList(pathAndQuery: string): Promise<any[] | null> {
  const apiKey = process.env.FMP_API_KEY
  if (!apiKey) return null
  try {
    const separator = pathAndQuery.includes('?') ? '&' : '?'
    const res = await fetch(`${FMP_STABLE}/${pathAndQuery}${separator}apikey=${apiKey}`, {
      next: { revalidate: FMP_REVALIDATE_SECONDS },
    })
    if (!res.ok) return null
    const data = await res.json()
    return Array.isArray(data) ? data : null
  } catch {
    return null
  }
}

/** FMP-Zeile in die Form der eigenen Dateien. Die Kammer steht fest: sie folgt dem Endpunkt. */
function fromFmpRow(row: any, chamber: Chamber, local: LocalData): CongressTrade | null {
  const transactionDate = toIsoDate(row?.transactionDate)
  const disclosureDate = toIsoDate(row?.disclosureDate)
  if (!transactionDate && !disclosureDate) return null

  const fullName = [row?.firstName, row?.lastName].map((part: unknown) => String(part ?? '').trim()).filter(Boolean).join(' ')
  // senateID ist bei beiden Kammern die Kennung des Kongresses (Bioguide), über sie
  // finden Foto, Partei und die eigene Seite des Abgeordneten zusammen
  const knownSlug = row?.senateID ? local.slugByBioguide.get(String(row.senateID)) : undefined
  const slug = knownSlug ?? nameToSlug(fullName)
  if (!slug) return null
  const known = local.bySlug.get(slug)
  const name = known?.name ?? fullName
  const district = String(row?.district ?? '')

  return {
    disclosureYear: disclosureDate.slice(0, 4),
    disclosureDate,
    transactionDate,
    owner: String(row?.owner ?? ''),
    ticker: String(row?.symbol ?? '').toUpperCase().trim(),
    assetDescription: String(row?.assetDescription ?? ''),
    type: normalizeTradeType(row?.type),
    typeRaw: row?.type ? String(row.type) : undefined,
    amount: String(row?.amount ?? ''),
    representative: name,
    politicianName: name,
    district,
    link: String(row?.link ?? ''),
    capitalGainsOver200USD: String(row?.capitalGainsOver200USD ?? ''),
    slug,
    party: known?.party,
    state: stateFromDistrict(district) || known?.state || '',
    chamber,
    bioguideId: row?.senateID ? String(row.senateID) : undefined,
  }
}

/**
 * FMP führt dieselbe Person teils unter zwei Schreibweisen ("Chuck Fleischmann",
 * 'Charles J. "Chuck" Fleischmann'). Ohne eigene Datei entstünden daraus zwei
 * Abgeordnete: Je Kennung gilt deshalb die Schreibweise der jüngsten Zeile.
 */
function unifyNames(trades: CongressTrade[], local: LocalData): CongressTrade[] {
  const canonical = new Map<string, { slug: string; name: string; date: string }>()
  for (const trade of trades) {
    if (!trade.bioguideId || local.slugByBioguide.has(trade.bioguideId)) continue
    const date = trade.transactionDate || trade.disclosureDate
    const current = canonical.get(trade.bioguideId)
    if (!current || date > current.date) canonical.set(trade.bioguideId, { slug: trade.slug, name: trade.politicianName, date })
  }
  return trades.map(trade => {
    const chosen = trade.bioguideId ? canonical.get(trade.bioguideId) : undefined
    if (!chosen || chosen.slug === trade.slug) return trade
    return { ...trade, slug: chosen.slug, representative: chosen.name, politicianName: chosen.name }
  })
}

async function fmpTrades(pathAndQuery: string, chamber: Chamber, local: LocalData): Promise<CongressTrade[] | null> {
  const rows = await fmpList(pathAndQuery)
  if (!rows) return null
  return rows.map(row => fromFmpRow(row, chamber, local)).filter((trade): trade is CongressTrade => trade !== null)
}

// ─── Zusammenführen ──────────────────────────────────────────────────────────

/** Untere Grenze der Betragsspanne als Ziffernfolge ("$1,001 - $15,000" → "1001") */
function amountKey(amount: string): string {
  const match = /\d[\d,]*/.exec(amount)
  return match ? match[0].replace(/,/g, '') : ''
}

function tradeKey(trade: CongressTrade): string {
  return [trade.slug, trade.transactionDate, trade.ticker, trade.type, amountKey(trade.amount)].join('|')
}

/**
 * Eigene Trades plus alle FMP-Trades, die dort fehlen. Derselbe Abgeordnete
 * meldet oft mehrere gleiche Posten an einem Tag: Deshalb zählt je Schlüssel
 * die Anzahl, und aus FMP kommt nur dazu, was über die eigene Anzahl hinausgeht.
 */
export function mergeCongressTrades(local: CongressTrade[], fmp: CongressTrade[]): CongressTrade[] {
  const remaining = new Map<string, number>()
  for (const trade of local) {
    const key = tradeKey(trade)
    remaining.set(key, (remaining.get(key) ?? 0) + 1)
  }
  const merged = [...local]
  for (const trade of fmp) {
    const key = tradeKey(trade)
    const left = remaining.get(key) ?? 0
    if (left > 0) {
      remaining.set(key, left - 1)
      continue
    }
    merged.push(trade)
  }
  return sortNewestFirst(merged)
}

export function sortNewestFirst(trades: CongressTrade[]): CongressTrade[] {
  const dateOf = (trade: CongressTrade) => trade.transactionDate || trade.disclosureDate
  return [...trades].sort((a, b) => dateOf(b).localeCompare(dateOf(a)))
}

// ─── Abfragen ────────────────────────────────────────────────────────────────

export interface CongressResult {
  trades: CongressTrade[]
  /** false = FMP war nicht erreichbar, es stehen nur die eigenen Dateien da */
  complete: boolean
}

/** Alle bekannten Trades in einer Aktie, neueste zuerst */
export async function getCongressTradesForTicker(ticker: string): Promise<CongressResult> {
  const symbol = ticker.toUpperCase()
  const local = loadLocalCongressData()
  const own = local.byTicker.get(symbol) ?? []
  const [house, senate] = await Promise.all([
    fmpTrades(`house-trades?symbol=${encodeURIComponent(symbol)}`, 'house', local),
    fmpTrades(`senate-trades?symbol=${encodeURIComponent(symbol)}`, 'senate', local),
  ])
  // Nur Zeilen mit genau diesem Kürzel (Schutz, falls FMP einmal weiter fasst als angefragt)
  const fromFmp = unifyNames([...(house ?? []), ...(senate ?? [])].filter(trade => trade.ticker === symbol), local)
  return {
    trades: mergeCongressTrades(own, fromFmp),
    complete: house !== null && senate !== null,
  }
}

/** Jüngste Meldungen beider Kammern aus FMP (je Seite 100 Zeilen und Kammer) */
export async function getLatestCongressTradesFromFmp(pages: number): Promise<CongressResult> {
  const local = loadLocalCongressData()
  const requests: Array<Promise<CongressTrade[] | null>> = []
  for (let page = 0; page < pages; page++) {
    requests.push(fmpTrades(`house-latest?page=${page}&limit=100`, 'house', local))
    requests.push(fmpTrades(`senate-latest?page=${page}&limit=100`, 'senate', local))
  }
  const results = await Promise.all(requests)
  return {
    trades: unifyNames(results.flatMap(list => list ?? []), local),
    complete: results.every(list => list !== null),
  }
}

/** Trades eines Abgeordneten aus FMP über den Namen (für Abgeordnete ohne eigene Datei und als Ergänzung) */
export async function getPoliticianTradesFromFmp(name: string): Promise<CongressResult> {
  const local = loadLocalCongressData()
  const query = encodeURIComponent(name)
  const [house, senate] = await Promise.all([
    fmpTrades(`house-trades-by-name?name=${query}`, 'house', local),
    fmpTrades(`senate-trades-by-name?name=${query}`, 'senate', local),
  ])
  return {
    trades: [...(house ?? []), ...(senate ?? [])],
    complete: house !== null && senate !== null,
  }
}
