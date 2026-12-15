// src/lib/news/newsProcessor.ts
// AI-basierte News-Verarbeitung: Ticker-Matching, Summaries, Kategorisierung
// Nutzt OpenAI (bereits konfiguriert) für Batch-Processing.

import { RawArticle } from './feedFetcher'

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ProcessedArticle {
  title: string
  summaryDe: string
  summaryEn: string
  url: string
  sourceName: string
  sourceUrl: string
  publishedAt: Date
  language: 'de' | 'en'
  tickers: string[]           // ["AAPL", "NVDA"]
  category: string            // "earnings" | "macro" | "geopolitics" | "analyst" | "product" | "m&a" | "general"
  relevanceScore: number      // 0-1
  imageUrl: string | null
}

// ─── Spam Filter ─────────────────────────────────────────────────────────────
// Filtert irrelevante Artikel (ETF NAVs, Werbung, etc.)

const SPAM_PATTERNS = [
  /net asset value/i,
  /NAV\(s\)/i,
  /UCITS ETF/i,
  /^Amundi\s/i,
  /^iShares\s/i,
  /^Xtrackers\s/i,
  /werbung|anzeige|sponsored|advertorial/i,
  /^PR:/i,
  /press release$/i,
]

function isSpam(article: RawArticle): boolean {
  return SPAM_PATTERNS.some(p => p.test(article.title))
}

// ─── Ticker-Zuordnung (ohne AI) ──────────────────────────────────────────────
// Erkennt Firmen in Überschrift und Beschreibung. Es gilt:
// 1. Namen und Kürzel zählen nur als ganzes Wort. Als Wortteil traf "GS" in
//    "Earnings", "NKE" in "Banken", "LLY" in "Rally" und "COIN" in "Bitcoin".
// 2. Kürzel zählen nur in Großschreibung und allein nur, wenn sie mindestens
//    vier Buchstaben haben und kein Wort sind (NVDA, TSLA). Kurze oder
//    mehrdeutige (GS, CAT, DIS, V, COIN) zählen nur in der Börsenform
//    "(NYSE: GS)"; sonst muss der Firmenname im Text stehen.
// 3. Namen, die auch Alltagswörter sind (Apple, Meta, Visa), zählen nur in der
//    eingetragenen Schreibweise.
// Die Kürzel selbst (auch "SAP" ohne und "SIE.DE" mit Endung) bleiben, wie sie
// in news_articles.tickers schon stehen.

interface CompanyRule {
  ticker: string
  /** Schreibweisen des Namens (Regex-Quelltext), Groß- und Kleinschreibung egal; ein Leerzeichen steht auch für den Bindestrich */
  names?: string[]
  /** Schreibweisen, die nur genau so zählen: "Apple", nicht "apple" */
  exact?: string[]
  /** Kürzel, die allein als großgeschriebenes Wort genügen */
  bare?: string[]
  /** Börsenplätze für die Form "(NYSE: GS)" */
  exchange?: 'us' | 'de'
  /** Kürzel in der Börsenform, wenn es anders geschrieben wird als der Ticker (Regex-Quelltext) */
  symbol?: string
  /** Der Name zählt nicht, wenn das direkt folgt: "Siemens Energy" ist nicht Siemens */
  notBefore?: string
  /** Der Name zählt nicht, wenn das direkt davor steht: "Klima-Allianz" ist kein Versicherer */
  notAfter?: string
  /** Der Name zählt nur, wenn der Text auch eines dieser Wörter enthält */
  context?: RegExp
}

const COMPANY_RULES: CompanyRule[] = [
  // Mega Caps
  { ticker: 'AAPL', exchange: 'us', exact: ['Apple', 'APPLE'], bare: ['AAPL'] },
  { ticker: 'MSFT', exchange: 'us', names: ['Microsoft'], bare: ['MSFT'] },
  { ticker: 'NVDA', exchange: 'us', names: ['Nvidia'], bare: ['NVDA'] },
  { ticker: 'GOOGL', exchange: 'us', symbol: 'GOOGL?', names: ['Google'], exact: ['Alphabet', 'ALPHABET'], bare: ['GOOGL', 'GOOG'] },
  { ticker: 'AMZN', exchange: 'us', names: ['Amazon'], bare: ['AMZN'] },
  { ticker: 'META', exchange: 'us', names: ['Facebook'], exact: ['Meta', 'META'], notBefore: '-(?:Analyse|Ebene|Studie|Daten)' },
  { ticker: 'TSLA', exchange: 'us', names: ['Tesla'], bare: ['TSLA'] },
  { ticker: 'NFLX', exchange: 'us', names: ['Netflix'], bare: ['NFLX'] },
  // Tech
  { ticker: 'AMD', exchange: 'us', names: ['Advanced Micro Devices'], exact: ['AMD'] },
  { ticker: 'INTC', exchange: 'us', exact: ['Intel', 'INTEL'], bare: ['INTC'] },
  { ticker: 'CRWD', exchange: 'us', names: ['CrowdStrike'], bare: ['CRWD'] },
  { ticker: 'PLTR', exchange: 'us', names: ['Palantir'], bare: ['PLTR'] },
  { ticker: 'SNOW', exchange: 'us', exact: ['Snowflake', 'SNOWFLAKE'] },
  { ticker: 'SHOP', exchange: 'us', names: ['Shopify'] },
  { ticker: 'SPOT', exchange: 'us', names: ['Spotify'] },
  { ticker: 'UBER', exchange: 'us', exact: ['Uber', 'UBER'] },
  { ticker: 'ABNB', exchange: 'us', names: ['Airbnb'], bare: ['ABNB'] },
  { ticker: 'COIN', exchange: 'us', names: ['Coinbase'] },
  { ticker: 'ASML', exchange: 'us', exact: ['ASML'] },
  // "Ark" allein ist auch ein Wort und ein fremder Firmenname ("ARK Capital")
  { ticker: 'ARKK', exchange: 'us', exact: ['A[Rr][Kk] Invest', 'A[Rr][Kk] Innovation', "Cathie Wood(?:['’]s|s)? Ark"], bare: ['ARKK'] },
  { ticker: 'CRM', exchange: 'us', exact: ['Salesforce', 'SALESFORCE'] },
  // "Adobe Stock" steht als Bildnachweis unter fremden Artikeln
  { ticker: 'ADBE', exchange: 'us', exact: ['Adobe', 'ADOBE'], bare: ['ADBE'], notBefore: '\\s?Stock' },
  // Finance
  { ticker: 'JPM', exchange: 'us', names: ['JPMorgan'] },
  { ticker: 'GS', exchange: 'us', names: ['Goldman Sachs'] },
  // "Visa" ist auch die Mehrzahl von Visum und im Englischen das Visum selbst
  { ticker: 'V', exchange: 'us', exact: ['Visa', 'VISA'], context: /Mastercard|Kreditkarte|Karte|\bcards?\b|PayPal|Zahlung|\bpayments?\b|Aktie|\bInc\b|\bstock|\bshares/i },
  { ticker: 'MA', exchange: 'us', names: ['Mastercard'], notBefore: '\\s*University' },
  { ticker: 'PYPL', exchange: 'us', names: ['PayPal'], bare: ['PYPL'] },
  { ticker: 'BRK.B', exchange: 'us', symbol: 'BRK[.-]?[AB]', names: ['Berkshire'] },
  // Healthcare
  { ticker: 'PFE', exchange: 'us', names: ['Pfizer'] },
  { ticker: 'LLY', exchange: 'us', names: ['Eli Lilly'] },
  { ticker: 'NVO', exchange: 'us', names: ['Novo Nordisk'] },
  { ticker: 'JNJ', exchange: 'us', names: ['Johnson\\s?(?:&|and|und)\\s?Johnson'] },
  // Consumer
  { ticker: 'WMT', exchange: 'us', names: ['Walmart'] },
  // Die Abfüller sind eigene Börsenwerte
  { ticker: 'KO', exchange: 'us', names: ['Coca Cola'], notBefore: '[\\s-](?:Femsa|HBC|Europacific|Consolidated|Icecek|Bottlers)' },
  { ticker: 'NKE', exchange: 'us', exact: ['Nike', 'NIKE'] },
  { ticker: 'DIS', exchange: 'us', names: ['Disney'] },
  { ticker: 'SBUX', exchange: 'us', names: ['Starbucks'], bare: ['SBUX'] },
  { ticker: 'MCD', exchange: 'us', names: ["McDonald['’]?s"] },
  // Industrial
  { ticker: 'BA', exchange: 'us', names: ['Boeing'] },
  { ticker: 'CAT', exchange: 'us', exact: ['Caterpillar', 'CATERPILLAR'] },
  // Energy
  { ticker: 'XOM', exchange: 'us', names: ['Exxon(?:\\s?Mobil)?'] },
  { ticker: 'CVX', exchange: 'us', exact: ['Chevron', 'CHEVRON'] },
  // German / DAX
  { ticker: 'SAP', exchange: 'de', exact: ['SAP'], notBefore: '\\s*Community' },
  { ticker: 'SIE.DE', exchange: 'de', names: ['Siemens'], notBefore: '[\\s-](?:Energy|Healthineers|Gamesa)' },
  // "Allianz" ist auch das Bündnis: "Klima-Allianz", "Neue Allianz gegen Drohnen", "schmiedet Allianz mit"
  {
    ticker: 'ALV.DE', exchange: 'de', names: ['Allianz'],
    notAfter: '-|\\b(?:eine|einer|neue|neuen|neuer|nationale|nationalen|strategische|strategischen|globale|breite|starke|starken|europäische|schmiedet|schmieden)\\s',
    notBefore: '\\s(?:mit|zur|zum|gegen|zwischen|aus)\\s',
  },
  { ticker: 'DTE.DE', exchange: 'de', names: ['Telekom'], notBefore: '\\sAustria|-(?:Unternehmen|Branche|Sektor|Markt|Konzerne|Werte|Riesen)|-\\sund\\b', notAfter: '(?:Magyar|Hrvatski|Slovak)\\s' },
  { ticker: 'BAS.DE', exchange: 'de', exact: ['BASF'] },
  { ticker: 'BMW.DE', exchange: 'de', exact: ['BMW'] },
  // "Daimler" allein meint seit der Umbenennung Daimler Truck
  { ticker: 'MBG.DE', exchange: 'de', names: ['Mercedes'] },
  { ticker: 'ADS.DE', exchange: 'de', names: ['Adidas'] },
  { ticker: 'VOW3.DE', exchange: 'de', names: ['Volkswagen'], exact: ['VW'] },
  { ticker: 'BAYN.DE', exchange: 'de', exact: ['Bayer', 'BAYER'], notBefore: '[\\s-](?:Leverkusen|München|04|Uerdingen)' },
  // "Deutsche Bank Research" ist das Analystenhaus in fremden Meldungen
  { ticker: 'DBK.DE', exchange: 'de', names: ['Deutschen? Bank'], notBefore: '\\sResearch' },
  { ticker: 'DB1.DE', exchange: 'de', names: ['Deutschen? B(?:ö|oe)rse'] },
  // Crypto
  { ticker: 'BTC', names: ['Bitcoin'] },
  { ticker: 'ETH', names: ['Ethereum'], exact: ['Ether'] },
  // Indices (nicht als Ticker, aber als Kontext)
  { ticker: 'SPX', names: ['S&P[\\s-]?500'] },
  { ticker: 'QQQ', names: ['Nasdaq[\\s-]?100'] },
  { ticker: 'DAX', names: ['DAX'] },
  // "Dow Jones" meint nicht immer den Index: die Agentur ("DOW JONES--", "Dow Jones
  // Newswires", "Dow Jones Market Data"), den Verlag als Arbeitgeber oder Sparte
  // ("... at Dow Jones, says", "Dow Jones segment"), den Indexanbieter ("S&P Dow
  // Jones Indices"), die Kolumnistin "Mrs. Dow Jones" und andere Indizes und Fonds
  // mit dem Namen ("Dow Jones Internet", "Dow Jones Transportation Average").
  // "at Dow Jones" gilt nur vor einem Satzzeichen als Arbeitgeber ("a look at Dow
  // Jones futures" bleibt Index), und "bei Dow Jones und S&P 500" meint den Index.
  {
    ticker: 'DJI', exact: ['Dow Jones'], bare: ['DJIA'],
    notAfter: 'S&P[\\s-]|Mrs\\.\\s|(?<![\\p{L}\\p{N}])at\\s(?=Dow[\\s-]+Jones(?:[,.;:]|\\s*$))',
    notBefore: '\\)?\\s?--|[\\s-](?:Newswires|Market Data|segment|Internet|International|REIT|Best-in-Class|Transportation)',
  },
]

// Wortgrenzen, die auch Umlaute und Ziffern kennen (\b kennt nur ASCII)
const WORD_START = '(?<![\\p{L}\\p{N}])'
const WORD_END = '(?![\\p{L}\\p{N}])'
const EXCHANGES = { us: 'NYSE|NASDAQ|Nasdaq|NasdaqGS', de: 'XETRA|Xetra|ETR|FRA|FWB' }

interface CompiledRule {
  ticker: string
  tests: RegExp[]
  nameTests: RegExp[]
  context?: RegExp
}

function compileRule(rule: CompanyRule): CompiledRule {
  // Name als ganzes Wort, auch im Genitiv ("Nvidias", "Apple's")
  const namePattern = (variants: string[]) =>
    (rule.notAfter ? `(?<!${rule.notAfter})` : '') +
    `${WORD_START}(?:${variants.map(v => v.replace(/ /g, '[\\s-]+')).join('|')})(?:['’]?s)?${WORD_END}` +
    (rule.notBefore ? `(?!${rule.notBefore})` : '')

  const nameTests: RegExp[] = []
  if (rule.names?.length) nameTests.push(new RegExp(namePattern(rule.names), 'iu'))
  if (rule.exact?.length) nameTests.push(new RegExp(namePattern(rule.exact), 'u'))

  const tests: RegExp[] = []
  if (rule.bare?.length) tests.push(new RegExp(`${WORD_START}(?:${rule.bare.join('|')})${WORD_END}`, 'u'))
  if (rule.exchange) {
    const symbol = rule.symbol ?? rule.ticker.replace(/\.DE$/, '').replace(/[.]/g, '\\.')
    tests.push(new RegExp(`${WORD_START}(?:${EXCHANGES[rule.exchange]})\\s?:\\s?(?:${symbol})${WORD_END}`, 'u'))
  }
  return { ticker: rule.ticker, tests, nameTests, context: rule.context }
}

const COMPILED_RULES = COMPANY_RULES.map(compileRule)

// Analystenstimmen der Agenturen: "JPMORGAN stuft SAP auf 'Overweight'" und
// "ANALYSE-FLASH: Goldman senkt Deutsche Telekom auf 'Neutral'". Vorn steht das
// Analystenhaus, die Meldung handelt von der Firma dahinter. Die Beschreibung
// nennt das Haus noch einmal und oft weitere Firmen der Branche, deshalb zählt
// bei diesen Meldungen nur der Titel hinter dem Verb.
const ANALYST_NOTE = /^(?:[\p{Lu}\p{N}&.'’+/-]+\s)+stuft\s+(.+)$/u
const ANALYST_FLASH = /^ANALYSE-FLASH:\s*.+?\s(?:stuft|setzt|senkt|hebt|startet|belässt|streicht|nimmt|dreht)\s+(.+)$/u

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }

/** Titel und Beschreibungen kommen mit Entities ("S&amp;P 500") und teils mit HTML samt Bildadressen */
function plainText(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match)
    .replace(/<[^>]+>/g, ' ')
}

export function matchTickers(title: string, description: string): string[] {
  const cleanTitle = plainText(title).trim()
  const subject = (ANALYST_NOTE.exec(cleanTitle) ?? ANALYST_FLASH.exec(cleanTitle))?.[1]
  const text = subject ?? `${cleanTitle} ${plainText(description)}`

  const matched: string[] = []
  for (const rule of COMPILED_RULES) {
    const named = rule.nameTests.some(test => test.test(text)) && (!rule.context || rule.context.test(text))
    if (named || rule.tests.some(test => test.test(text))) matched.push(rule.ticker)
  }
  return matched
}

// ─── Kategorie-Erkennung ─────────────────────────────────────────────────────

function detectCategory(text: string): string {
  const lower = text.toLowerCase()
  if (/earnings|quartalszahlen|geschäftszahlen|quarterly results|gewinn|revenue report/i.test(lower)) return 'earnings'
  if (/merger|acquisition|übernahme|takeover|m&a|deal/i.test(lower)) return 'ma'
  if (/analyst|kursziel|price target|rating|upgrade|downgrade|buy|sell|hold/i.test(lower)) return 'analyst'
  if (/fed|ezb|ecb|zins|inflation|gdp|bip|arbeitsmarkt|employment|tariff|zoll/i.test(lower)) return 'macro'
  if (/trump|biden|geopolitik|sanction|krieg|war|china|russia|iran/i.test(lower)) return 'geopolitics'
  if (/produkt|launch|iphone|feature|update|release|ai\s|künstliche/i.test(lower)) return 'product'
  if (/dividende|dividend|split|buyback|rückkauf/i.test(lower)) return 'corporate'
  return 'general'
}

// ─── Relevanz-Score ──────────────────────────────────────────────────────────

function calculateRelevance(article: RawArticle, tickers: string[], category: string): number {
  let score = 0.3 // Base score

  // Mehr Ticker = relevanter
  score += Math.min(tickers.length * 0.1, 0.3)

  // Bestimmte Kategorien sind relevanter
  if (['earnings', 'ma', 'macro', 'geopolitics'].includes(category)) score += 0.2
  if (category === 'analyst') score += 0.1

  // Quelle mit hoher Priorität
  if (article.source.priority === 1) score += 0.1

  // Hat Beschreibung (= mehr Kontext)
  if (article.description.length > 100) score += 0.05

  return Math.min(score, 1.0)
}

// ─── Main Processor ──────────────────────────────────────────────────────────

/**
 * Verarbeitet rohe RSS-Artikel: Spam-Filter, Ticker-Matching, Kategorisierung.
 * Phase 1: Ohne AI (schnell, kostenlos). AI-Summaries kommen in Phase 2.
 */
export function processArticles(rawArticles: RawArticle[]): ProcessedArticle[] {
  const filtered = rawArticles.filter(a => !isSpam(a))
  console.log(`🔍 [Processor] ${rawArticles.length} → ${filtered.length} nach Spam-Filter`)

  return filtered.map(article => {
    const fullText = `${article.title} ${article.description}`
    const tickers = matchTickers(article.title, article.description)
    const category = detectCategory(fullText)
    const relevance = calculateRelevance(article, tickers, category)

    return {
      title: article.title,
      summaryDe: article.source.language === 'de' ? article.description : '',
      summaryEn: article.source.language === 'en' ? article.description : '',
      url: article.url,
      sourceName: article.source.name,
      sourceUrl: article.source.url,
      publishedAt: article.publishedAt,
      language: article.source.language,
      tickers,
      category,
      relevanceScore: relevance,
      imageUrl: article.imageUrl,
    }
  }).sort((a, b) => {
    // Erst nach Relevanz, dann nach Datum
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore
    return b.publishedAt.getTime() - a.publishedAt.getTime()
  })
}

/**
 * Generiert einen Morning/Evening Recap aus den top Artikeln.
 * Phase 1: Einfache Zusammenstellung. Phase 2: Claude-generierter Recap.
 */
export function generateSimpleRecap(
  articles: ProcessedArticle[],
  type: 'morning' | 'evening' = 'morning'
): { content: string; tickers: string[] } {
  // Top 10 relevanteste Artikel
  const top = articles.slice(0, 10)

  const allTickers = [...new Set(top.flatMap(a => a.tickers))]
  const categories = [...new Set(top.map(a => a.category))]

  // Gruppiere nach Kategorie
  const byCategory = new Map<string, ProcessedArticle[]>()
  for (const a of top) {
    if (!byCategory.has(a.category)) byCategory.set(a.category, [])
    byCategory.get(a.category)!.push(a)
  }

  let content = `## ${type === 'morning' ? 'Morning Recap' : 'Evening Recap'}\n\n`

  // Macro/Geopolitics zuerst
  for (const cat of ['macro', 'geopolitics', 'earnings', 'analyst', 'ma', 'product', 'general']) {
    const catArticles = byCategory.get(cat)
    if (!catArticles || catArticles.length === 0) continue

    const catLabels: Record<string, string> = {
      macro: 'Makro & Wirtschaft',
      geopolitics: 'Geopolitik',
      earnings: 'Quartalszahlen',
      analyst: 'Analysten',
      ma: 'M&A & Übernahmen',
      product: 'Produkte & Innovation',
      corporate: 'Unternehmen',
      general: 'Märkte',
    }

    content += `### ${catLabels[cat] || cat}\n`
    for (const a of catArticles.slice(0, 3)) {
      const tickerStr = a.tickers.length > 0 ? ` [${a.tickers.join(', ')}]` : ''
      content += `- **${a.title}**${tickerStr} — ${a.sourceName}\n`
    }
    content += '\n'
  }

  return { content, tickers: allTickers }
}
