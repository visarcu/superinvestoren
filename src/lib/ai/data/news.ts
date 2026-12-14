// src/lib/ai/data/news.ts
// Server-only: Nachrichten aus der eigenen Sammlung (news_articles, rund 1.400
// neue Artikel am Tag), ergänzt um FMP, wenn zu einer Aktie wenig da ist.
// Notierungen außerhalb der USA (SIE.DE, ALV.DE, ASML.AS) laufen zusätzlich über
// loadOwnStockNews: Dort entscheidet der Firmenname im Titel, nicht die Spalte tickers.

import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { companyPhrase, loadOwnStockNews } from '@/lib/news/ownStockNews'
import { fmpList } from './fmp'

export interface NewsItem {
  title: string
  summary: string | null
  source: string
  url: string | null
  publishedAt: string
  relevance: number
  /** Liveblogs und Marktberichte behalten die Uhrzeit ihrer ersten Fassung */
  rolling: boolean
}

const ROLLING = /markets wrap|live ?blog|newsblog|newsticker|live:|\bticker\b|aktuell:/i
/** Bloomberg schreibt Marktberichte den Tag über fort und behält die erste Uhrzeit */
const ROLLING_BLOOMBERG = /^(?:Stocks?|Treasuries|Gold|Silver|Oil|Copper|Dollar|Euro|Pound|Yen|Bitcoin|Crypto|Bonds?|Yields?|Asian?|European?|Emerging|Global|Wall Street|S&P 500|US (?:Stocks|Equities))\b/i
/** Sammelklage-Werbung und reine Produktmeldungen */
const NOISE = /class action|law offices|shareholder alert|deadline alert|investors? (?:with|who) loss|rosen law|pomerantz|WeeklyPay|declares? \$?\d/i

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }
export function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/<[^>]+>/g, '')
    .trim()
}

function words(title: string): Set<string> {
  return new Set(title.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w.length > 3))
}

/** gleiche Meldung aus mehreren Quellen nur einmal */
function dedupe(items: NewsItem[]): NewsItem[] {
  const out: Array<{ item: NewsItem; words: Set<string> }> = []
  for (const item of items) {
    const w = words(item.title)
    const twin = out.some(o => {
      let hits = 0
      for (const x of w) if (o.words.has(x)) hits++
      return hits / Math.max(1, Math.min(w.size, o.words.size)) > 0.75
    })
    if (!twin) out.push({ item, words: w })
  }
  return out.map(o => o.item)
}

const STOP = new Set(['aktie', 'aktien', 'börse', 'boerse', 'stock', 'stocks', 'market', 'markets', 'heute', 'nach', 'wegen', 'with', 'from', 'after', 'that', 'this', 'what', 'will', 'über', 'ueber', 'eine', 'einen', 'einer', 'nicht', 'noch', 'wird', 'sind', 'auch', 'mehr', 'says', 'wall', 'street'])

/**
 * Früheste Meldungen zum beherrschenden Thema: häufigste Wörter der Titel
 * bestimmen, dann die ersten Artikel, die mindestens zwei davon enthalten.
 */
export function firstReports(items: NewsItem[], name: string, symbol: string, since: Date, limit = 5): NewsItem[] {
  const own = words(name)
  const fresh = items.filter(i => !i.rolling && mentions(i.title, name, symbol) && Date.parse(i.publishedAt) >= since.getTime())
  if (fresh.length < 6) return []
  const counts = new Map<string, number>()
  for (const item of fresh) for (const w of words(item.title)) if (!own.has(w) && !STOP.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1)
  const top = [...counts.entries()].filter(([, n]) => n >= Math.max(3, fresh.length * 0.12)).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([w]) => w)
  if (top.length < 2) return []
  const hits = fresh.filter(i => {
    const w = words(i.title)
    return top.filter(t => w.has(t)).length >= 2
  })
  return hits.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt)).slice(0, limit)
}

const GENERIC_NAME = new Set(['corporation', 'company', 'holding', 'holdings', 'group', 'international', 'technologies', 'systems', 'limited', 'aktiengesellschaft', 'gesellschaft', 'manufacturing', 'platforms', 'motors', 'energy', 'bank', 'financial', 'industries'])

/** Nennt der Titel die Firma selbst (und nicht nur die Branche)? */
export function mentions(title: string, name: string, symbol: string): boolean {
  const t = title.toLowerCase()
  const base = symbol.replace(/\..*$/, '').toLowerCase()
  if (base.length > 1 && new RegExp(`(?:^|[^\\p{L}\\p{N}])${base.replace(/[^a-z0-9]/g, '.')}(?:$|[^\\p{L}\\p{N}])`, 'iu').test(t)) return true
  return [...words(name)].some(w => !GENERIC_NAME.has(w) && t.includes(w))
}

/** Börsenendung wie .DE, .AS oder .PA; "BRK.B" ist eine Aktiengattung und keine Endung */
const EXCHANGE_SUFFIX = /\.[A-Z]{1,3}$/
const SHARE_CLASS = /^[A-Z]+[.-][AB]$/
/** So weit reicht loadOwnStockNews zurück */
const OWN_NEWS_DAYS = 30
/** Eigene Meldungen tragen keine Bewertung; sie nennen die Firma im Titel und liegen damit im oberen Mittelfeld */
const OWN_NEWS_RELEVANCE = 0.6

/**
 * Schreibweisen eines Kürzels in news_articles.tickers: deutsche Werte mit Endung
 * ("SIE.DE"), SAP und ASML ohne ("SAP", "ASML"), Berkshire als "BRK.B" (FMP: "BRK-B").
 */
function tickerLabels(symbol: string, foreign: boolean): string[] {
  const labels = new Set([symbol])
  if (SHARE_CLASS.test(symbol)) labels.add(symbol.replace('-', '.'))
  if (foreign) labels.add(symbol.replace(EXCHANGE_SUFFIX, ''))
  return [...labels]
}

async function profileName(symbol: string): Promise<string | null> {
  const profile = (await fmpList('/stable/profile', { symbol }, { revalidate: 86400 }))[0]
  return typeof profile?.companyName === 'string' && profile.companyName.trim() ? profile.companyName.trim() : null
}

function isRolling(title: string, source: string | null): boolean {
  return ROLLING.test(title) || (source === 'Bloomberg' && ROLLING_BLOOMBERG.test(title))
}

/** Prüft, ob ein Titel den Firmennamen als ganzes Wort nennt ("SAP SE" → "SAP", "BAE Systems plc" → "BAE Systems") */
function titleNames(companyName: string | null): ((title: string) => boolean) | null {
  const phrase = companyName ? companyPhrase(companyName) : null
  if (!phrase) return null
  const pattern = phrase.split(/[\s-]+/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s-]+')
  const test = new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'iu')
  return title => test.test(title)
}

// Pflichtmitteilungen kommen in Serie ("EQS-DD: SAP SE: …, Erhalt von 444 SAP-Aktien",
// fünfzehn davon binnen einer Stunde). Je Art und Tag bleibt die jüngste.
const REGULATORY = /^(?:EQS|PTA|DGAP)-\p{L}+/iu
function withoutRegulatorySeries(items: NewsItem[]): NewsItem[] {
  const seen = new Set<string>()
  return [...items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).filter(item => {
    const kind = REGULATORY.exec(item.title)?.[0].toUpperCase()
    if (!kind) return true
    const key = `${kind}|${item.publishedAt.slice(0, 10)}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export async function loadNews(opts: {
  symbol?: string | null
  /** Firmenname: Artikel, die ihn im Titel nennen, werden bevorzugt */
  name?: string | null
  search?: string | null
  from: Date
  to: Date
  limit: number
  minRelevance?: number
}): Promise<{ items: NewsItem[]; total: number; all: NewsItem[] }> {
  const symbol = opts.symbol || null
  const foreign = !!symbol && EXCHANGE_SUFFIX.test(symbol) && !SHARE_CLASS.test(symbol)
  const search = opts.search ? opts.search.replace(/[%_,()]/g, ' ').trim() : ''
  // Ohne Firmennamen findet loadOwnStockNews nur, was die Sammlung selbst zugeordnet hat
  const name = opts.name?.trim() || (foreign && symbol ? await profileName(symbol) : null)

  let query = supabaseAdmin
    .from('news_articles')
    .select('title, summary_de, summary_en, source_name, url, published_at, relevance_score, tickers', { count: 'planned' })
    .gte('published_at', opts.from.toISOString())
    .lte('published_at', opts.to.toISOString())
    .order('published_at', { ascending: false })
    .limit(symbol ? 300 : 120)
  if (symbol) query = query.overlaps('tickers', tickerLabels(symbol, foreign))
  if (search) query = query.ilike('title', `%${search}%`)
  if (opts.minRelevance) query = query.gte('relevance_score', opts.minRelevance)

  const ownReach = Date.now() - OWN_NEWS_DAYS * 86_400_000
  const [{ data }, own] = await Promise.all([
    query,
    foreign && symbol && opts.to.getTime() > ownReach
      ? loadOwnStockNews(symbol, name).catch(error => {
          console.error('[loadNews] eigene Meldungen nicht geladen:', error instanceof Error ? error.message : error)
          return []
        })
      : Promise.resolve([]),
  ])

  let items: NewsItem[] = []
  const namesCompany = foreign ? titleNames(name) : null
  for (const row of (data ?? []) as any[]) {
    const title = decodeEntities(row.title ?? '')
    // Das Kürzel ohne Endung kann einer anderen Firma gehören ("BA" ist Boeing, BA.L ist BAE Systems):
    // Solche Artikel zählen nur, wenn der Titel den Firmennamen nennt
    const exactLabel = !foreign || (Array.isArray(row.tickers) && row.tickers.includes(symbol))
    if (!exactLabel && !namesCompany?.(title)) continue
    const summary = row.summary_de || row.summary_en
    items.push({
      title,
      summary: summary ? decodeEntities(summary).slice(0, 260) : null,
      source: row.source_name ?? 'Nachricht',
      url: row.url ?? null,
      publishedAt: row.published_at,
      relevance: Number(row.relevance_score) || 0,
      rolling: isRolling(title, row.source_name),
    })
  }

  // Meldungen, die die Firma im Titel nennen, auch wenn die Sammlung sie keinem Kürzel zugeordnet hat
  const known = new Set(items.map(i => i.url))
  const needle = search.toLowerCase()
  for (const article of own) {
    const published = Date.parse(article.publishedDate)
    if (known.has(article.url) || published < opts.from.getTime() || published > opts.to.getTime()) continue
    if (needle && !article.title.toLowerCase().includes(needle)) continue
    items.push({
      title: article.title,
      summary: article.text ? article.text.slice(0, 260) : null,
      source: article.site,
      url: article.url,
      publishedAt: article.publishedDate,
      relevance: OWN_NEWS_RELEVANCE,
      rolling: isRolling(article.title, article.site),
    })
  }

  if (symbol && items.length < 8) {
    const extra = await fmpList('/stable/news/stock', { symbols: symbol, limit: 30 }, { revalidate: 600 })
    for (const row of extra) {
      const published = typeof row.publishedDate === 'string' ? new Date(`${row.publishedDate.replace(' ', 'T')}-05:00`) : null
      if (!published || Number.isNaN(published.getTime()) || published < opts.from || published > opts.to) continue
      items.push({
        title: decodeEntities(row.title ?? ''), summary: row.text ? decodeEntities(row.text).slice(0, 260) : null, source: row.publisher ?? row.site ?? 'FMP',
        url: row.url ?? null, publishedAt: published.toISOString(), relevance: 0.5, rolling: false,
      })
    }
  }

  items = items.filter(i => i.title && !NOISE.test(i.title))
  // Zu einer einzelnen Aktie; im Marktüberblick stammen gleichartige Mitteilungen von verschiedenen Firmen
  if (symbol) items = withoutRegulatorySeries(items)
  const total = items.length
  // Wichtiges zuerst auswählen, danach zeitlich sortieren
  const weight = (i: NewsItem) => i.relevance - (symbol && name && !mentions(i.title, name, symbol) ? 0.35 : 0)
  const ranked = dedupe([...items].sort((a, b) => weight(b) - weight(a) || b.publishedAt.localeCompare(a.publishedAt))).slice(0, opts.limit)
  return { items: ranked.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt)), total, all: items }
}
