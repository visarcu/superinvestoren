// src/lib/news/ownStockNews.ts
// Nur für den Server: Meldungen zu einer Aktie aus der eigenen Sammlung
// (news_articles, vor allem deutsche Quellen).
//
// Gedacht für Notierungen außerhalb der USA: FMP führt zu SAP.DE, SIE.DE oder
// ALV.DE keine einzige Meldung, die eigene Sammlung dagegen viele. Die
// Zuordnung in der Spalte tickers taugt dafür allein nicht (sie kennt nur rund
// sechzig Firmen und trifft auch Wortteile), deshalb entscheidet der Titel:
// Er muss die Firma nennen.

import { supabaseAdmin } from '@/lib/supabaseAdmin'

export interface OwnStockArticle {
  title: string
  url: string
  /** ISO-Zeit */
  publishedDate: string
  text: string
  image: string
  site: string
}

const WINDOW_DAYS = 30
const FETCH_LIMIT = 250

// Rechtsformen und Füllwörter am Namen: "SAP SE" → "SAP", "Allianz SE" → "Allianz",
// "Mercedes-Benz Group AG" → "Mercedes-Benz"
const LEGAL = /\b(?:se|ag|sa|s\.a\.|nv|n\.v\.|plc|p\.l\.c\.|inc|corp|corporation|co|kgaa|ltd|limited|holdings?|group|aktiengesellschaft|oyj|ab|asa|a\/s|spa|s\.p\.a\.|adr|company)\b\.?/gi

// Andere Firmen, deren Name mit dem einer hier geführten beginnt. Steht der
// längere Name im Titel, zählt die Meldung nicht für die kürzere: "Siemens Energy"
// ist nicht Siemens, "Merck & Co" nicht die Darmstädter Merck.
const LONGER_NAMES = [
  'siemens energy', 'siemens healthineers', 'siemens gamesa',
  'deutsche bank research',
  'merck & co', 'merck and co', 'merck sharp',
  'bayer leverkusen', 'bayer 04',
  'continental europe', 'continental resources',
]

/** Sammelklage-Werbung, dazu Werbetexte für Nebenwerte, die bekannte Namen nur aufzählen ("… spottbillig! … jubelt! Rheinmetall, Airbus, …") */
const NOISE = /class action|law offices|shareholder alert|deadline alert|investors? (?:with|who) loss|rosen law|pomerantz|!.*!/i

// Analystenstimmen der Agentur kommen in zwei festen Formen:
//   "JPMORGAN stuft MERCK KGAA auf 'Overweight'"
//   "ANALYSE-FLASH: Jefferies hebt Ziel für Continental auf 89 Euro - 'Buy'"
// Vorn steht das Analystenhaus, die Meldung gehört zur Firma dahinter.
// Die erste Form endet immer mit dem Rating in Anführung und kennt nur "stuft".
// Andere Verben hinter einem großgeschriebenen Namen sind gewöhnliche Meldungen
// der Firma selbst ("BMW startet im Januar weiteren Aktienrückkauf", "HORNBACH
// hebt Jahresprognose an") und bleiben deshalb ganz.
const ANALYST_NOTE = /^[\p{Lu}\p{N} &.'’+/-]+\sstuft\s+(.+?)\s+auf\s+['‘"„“][^'‘’"„“”]+['’"“”]$/u
// Haus = großgeschriebene Wörter, danach das erste kleingeschriebene Wort als Verb
// (hebt, senkt, belässt, nimmt, startet, setzt, streicht, dreht)
const ANALYST_FLASH = /^ANALYSE-FLASH:\s*(?:[\p{Lu}\p{N}]\S*\s+)+?\p{Ll}\S*\s+(.+)$/u

/** Der Teil des Titels, der die gemeinte Firma nennt: bei Analystenstimmen der hinter dem Analystenhaus */
function subjectOf(title: string): string {
  return (ANALYST_NOTE.exec(title) ?? ANALYST_FLASH.exec(title))?.[1] ?? title
}

// Pflichtmitteilungen kommen in Serie ("EQS-DD: SAP SE: …, Erhalt von 444 SAP-Aktien",
// am 11.12.2026 fünfzehn davon binnen einer Stunde). Je Art und Tag bleibt die jüngste.
const REGULATORY = /^(?:EQS|PTA|DGAP)-[\p{L}]+/iu

// Namensvettern: Englische Quellen meinen mit "Merck" den US-Konzern Merck & Co.
// Für die Darmstädter Merck zählen deshalb nur deutsche Artikel oder solche mit "KGaA".
const GERMAN_ARTICLES_ONLY = new Set(['MRK.DE', 'MRK.F'])

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }
function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match)
    .replace(/<[^>]+>/g, '')
    .trim()
}

/** Zusätze am Namensende, die Überschriften weglassen */
const GENERIC_TAIL = new Set(['technologies', 'technology', 'international', 'industries', 'systems', 'solutions', 'global', 'worldwide', 'enterprises'])

/** Name, wie ihn Überschriften schreiben; null, wenn er zu kurz oder zu allgemein ist */
export function companyPhrase(companyName: string): string | null {
  let phrase = companyName
    // Abkürzungen mit Punkten zusammenziehen, sonst greift die Liste der Rechtsformen nicht: "N.V." → "NV"
    .replace(/(?:\p{L}\.){2,}/gu, dotted => dotted.replace(/\./g, ''))
    .replace(LEGAL, ' ')
    // Punkte im Wort bleiben ("E.ON")
    .replace(/\.(?=\s|$)|[,&()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // Überschriften sagen "Infineon", nicht "Infineon Technologies"
  const words = phrase.split(' ')
  while (words.length > 1 && GENERIC_TAIL.has(words[words.length - 1].toLowerCase()) && words[0].length >= 4) words.pop()
  phrase = words.join(' ')
  // Unter drei Zeichen oder ohne Buchstaben trifft der Name alles Mögliche
  if ((phrase.match(/\p{L}/gu) ?? []).length < 3) return null
  // Mehr als drei Wörter schreibt keine Überschrift aus ("Bayerische Motoren Werke")
  if (phrase.split(' ').length > 3) return null
  return phrase
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Muster für den Namen als ganzes Wort, Leerzeichen und Bindestrich gelten gleich */
function phrasePattern(phrase: string): string {
  return phrase.split(/[\s-]+/).map(escapeRegex).join('[\\s-]+')
}

/**
 * Derselbe Name als ILIKE-Muster, ein grober Vorfilter für die Datenbank. Den
 * regulären Ausdruck allein prüft Postgres bei dreiteiligen Namen sehr langsam
 * ("Bayerische Motoren Werke": 2,4 s über 34.000 Titel, mit Vorfilter 0,13 s);
 * unter Last lief die Abfrage in den Zeitabbruch und die Seite blieb ohne Meldungen.
 * Das Muster darf mehr treffen als der Ausdruck, nie weniger.
 */
function phraseLike(phrase: string): string {
  return `%${phrase.split(/[\s-]+/).map(part => part.replace(/\\/g, '_')).join('%')}%`
}

function normalize(title: string): string {
  return title.toLowerCase().replace(/[‐-―-]/g, ' ').replace(/\s+/g, ' ')
}

/** Titel ohne die längeren Namen anderer Firmen */
function withoutLongerNames(title: string, phrase: string | null): string {
  let text = normalize(title)
  const own = phrase ? normalize(phrase) : ''
  for (const longer of LONGER_NAMES) {
    // Der längere Name ist die Firma selbst (Seite von Siemens Energy)
    if (own && own.startsWith(longer)) continue
    text = text.split(longer).join(' ')
  }
  return text
}

function titleWords(title: string): Set<string> {
  return new Set(normalize(title).replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter(word => word.length > 3))
}

/** Dieselbe Meldung aus mehreren Quellen nur einmal */
function dedupe<T extends { title: string }>(items: T[]): T[] {
  const kept: Array<{ item: T; words: Set<string> }> = []
  for (const item of items) {
    const words = titleWords(item.title)
    const twin = kept.some(other => {
      let hits = 0
      for (const word of words) if (other.words.has(word)) hits++
      return hits / Math.max(1, Math.min(words.size, other.words.size)) > 0.75
    })
    if (!twin) kept.push({ item, words })
  }
  return kept.map(entry => entry.item)
}

/**
 * Meldungen der letzten 30 Tage, deren Titel die Firma nennt, neueste zuerst.
 * @param symbol       Kürzel mit Börsenendung, z. B. SAP.DE
 * @param companyName  Firmenname laut Stammdaten, z. B. "SAP SE"
 */
export async function loadOwnStockNews(symbol: string, companyName: string | null): Promise<OwnStockArticle[]> {
  const phrase = companyName ? companyPhrase(companyName) : null
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString()
  const columns = 'title, summary_de, summary_en, url, source_name, published_at, image_url, tickers, language'

  const base = () =>
    supabaseAdmin
      .from('news_articles')
      .select(columns)
      .gte('published_at', since)
      .order('published_at', { ascending: false })
      .limit(FETCH_LIMIT)

  // Zwei Wege zum Artikel: die Zuordnung der Sammlung und der Name im Titel
  const [tagged, named] = await Promise.all([
    base().contains('tickers', [symbol]),
    phrase
      ? base().ilike('title', phraseLike(phrase)).filter('title', 'imatch', `\\m${phrasePattern(phrase)}\\M`)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (tagged.error) throw new Error(`news_articles: ${tagged.error.message}`)
  if (named.error) throw new Error(`news_articles: ${named.error.message}`)

  const phraseTest = phrase ? new RegExp(`(?<![\\p{L}\\p{N}])${phrasePattern(normalize(phrase))}(?![\\p{L}\\p{N}])`, 'iu') : null
  // Das Kürzel selbst zählt nur bei Artikeln, die die Sammlung dieser Aktie zuordnet
  // ("BMW" für BMW.DE): Als bloßes Wort wäre "SIE" oder "ADS" zu oft etwas anderes.
  const baseSymbol = symbol.replace(/\..*$/, '')
  const symbolTest = baseSymbol.length >= 3 ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(baseSymbol)}(?![\\p{L}\\p{N}])`) : null

  const seen = new Set<string>()
  const articles: OwnStockArticle[] = []
  for (const row of [...(tagged.data ?? []), ...(named.data ?? [])] as any[]) {
    if (!row?.url || !row.title || !row.published_at || seen.has(row.url)) continue
    seen.add(row.url)
    const title = decodeEntities(String(row.title))
    if (NOISE.test(title)) continue
    if (GERMAN_ARTICLES_ONLY.has(symbol) && row.language !== 'de' && !/kgaa/i.test(title)) continue

    const cleaned = withoutLongerNames(subjectOf(title), phrase)
    const isTagged = Array.isArray(row.tickers) && row.tickers.includes(symbol)
    const namesCompany =
      (phraseTest?.test(cleaned) ?? false) ||
      (isTagged && symbolTest !== null && symbolTest.test(title) && cleaned.includes(baseSymbol.toLowerCase()))
    if (!namesCompany) continue

    const published = new Date(row.published_at)
    if (Number.isNaN(published.getTime())) continue
    const summary = row.summary_de || row.summary_en || ''
    articles.push({
      title,
      url: String(row.url),
      publishedDate: published.toISOString(),
      text: summary ? decodeEntities(String(summary)) : '',
      image: row.image_url ? String(row.image_url) : '',
      site: row.source_name ? String(row.source_name) : 'Nachricht',
    })
  }

  articles.sort((a, b) => b.publishedDate.localeCompare(a.publishedDate))

  const regulatorySeen = new Set<string>()
  const withoutSeries = articles.filter(article => {
    const kind = REGULATORY.exec(article.title)?.[0].toUpperCase()
    if (!kind) return true
    const key = `${kind}|${article.publishedDate.slice(0, 10)}`
    if (regulatorySeen.has(key)) return false
    regulatorySeen.add(key)
    return true
  })
  return dedupe(withoutSeries)
}
