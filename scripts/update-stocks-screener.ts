// scripts/update-stocks-screener.ts
// Erzeugt public/data/stocks-screener.json: die Fundamentaldaten des
// Aktien-Finders (/analyse/finder). Kurse stehen nur zur Orientierung in der
// Datei; der Finder holt Kurs und Marktkapitalisierung zur Laufzeit und rechnet
// die kursabhängigen Kennzahlen darauf um (src/lib/stockFinder.ts).
//
//   npm run update-screener                       Voll-Lauf, rund 90 Minuten
//   npm run update-screener -- --symbols=INIO,SPCX   einzelne Kürzel nachtragen (Name und Kennzahlen für
//                                                    Kalender und Watchlist; im Finder erscheint eine Aktie
//                                                    erst, wenn FMPs Kursliste sie führt)
//   npm run update-screener -- --limit=20 --out=/tmp/probe.json   Probelauf mit den 20 größten
//
// Der FMP-Tarif kennt keine Massen-Endpunkte (402), deshalb drei Abrufe je
// Aktie: Kennzahlen der letzten zwölf Monate (ratios-ttm, key-metrics-ttm) und
// die Jahresabschlüsse für Margen und Wachstum. Bei Firmen, die nicht in
// US-Dollar berichten, kommen die Dividendenzahlungen dazu. Einmal je Minute
// wird die Liste aller Kurse als Bezug für die Umrechnung erneuert. Das Skript
// fragt bewusst langsam ab (CALLS_PER_MINUTE), weil derselbe Schlüssel die
// Website bedient.
//
// Ein abgebrochener Lauf setzt beim nächsten Start dort fort, wo er stand
// (Zwischenstand im Temp-Ordner, gültig für 24 Stunden).

import fs from 'fs'
import os from 'os'
import path from 'path'
import { config } from 'dotenv'
import { isCommonShare, type ScreenerFile, type ScreenerStock } from '../src/lib/stockFinder'

config({ path: '.env.local' })

const API_KEY = process.env.FMP_API_KEY
if (!API_KEY) {
  console.error('FMP_API_KEY fehlt (.env.local oder Umgebung)')
  process.exit(1)
}

const argValue = (name: string): string | null => {
  const arg = process.argv.find(a => a.startsWith(`--${name}=`))
  return arg ? arg.slice(name.length + 3) : null
}
const TRIAL_LIMIT = Number(argValue('limit')) || 0
const OUTPUT_PATH = argValue('out') || 'public/data/stocks-screener.json'
const CHECKPOINT_PATH = path.join(os.tmpdir(), 'finclue-stocks-screener-checkpoint.json')
const CHECKPOINT_MAX_AGE_MS = 24 * 60 * 60 * 1000
const BASE = 'https://financialmodelingprep.com/stable'
const EXCHANGES = 'NASDAQ,NYSE,AMEX'
const SCREENER_QUERY = `company-screener?isActivelyTrading=true&isEtf=false&isFund=false&limit=20000&exchange=${EXCHANGES}`
/** So alt darf die Kursliste höchstens sein, aus der der Bezug für die Umrechnung kommt */
const REFERENCE_MAX_AGE_MS = 60_000
/** Fundamentaldaten ab dieser Marktkapitalisierung (US-Dollar). Darunter liefert FMP zu oft Lücken und Ausreißer. */
const MIN_MARKET_CAP = 50_000_000
const CALLS_PER_MINUTE = 150
/** Ein Jahresabschluss, der älter ist, gilt nicht mehr als aktueller Stand der Firma */
const MAX_STATEMENT_AGE_DAYS = 800
/** Fehlt mehr als dieser Anteil, wird die alte Datei nicht ersetzt */
const MAX_FAILED_SHARE = 0.03
/** So viele Ausfälle hintereinander heißen: FMP ist weg */
const MAX_FAILURES_IN_A_ROW = 20
/**
 * FMP antwortet auf manche Kürzel leer (frische Abspaltungen, Zweitnotierungen). Fällt der Anteil
 * der Aktien mit Fundamentaldaten aber unter diese Grenzen, liegt es an FMP und nicht an den Aktien:
 * Dann bleibt die alte Datei stehen, statt den Finder still auszudünnen.
 */
const MIN_SHARE_WITH_DATA = 0.8
const MIN_SHARE_OF_PREVIOUS = 0.9
/** Zeilen der Vorgängerdatei helfen bei einem Ausfall nur aus, solange sie so jung sind */
const MAX_PREVIOUS_ROW_AGE_DAYS = 35

// ── Abruf ───────────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

let nextCallAt = 0
async function pace() {
  const now = Date.now()
  const wait = Math.max(0, nextCallAt - now)
  nextCallAt = Math.max(now, nextCallAt) + 60_000 / CALLS_PER_MINUTE
  if (wait > 0) await sleep(wait)
}

let callCount = 0
let limitHits = 0

/** JSON von FMP. `null` heißt: FMP hat zu diesem Papier nichts. Eine Störung wirft. */
async function fmp(pathAndQuery: string): Promise<any> {
  const url = `${BASE}/${pathAndQuery}${pathAndQuery.includes('?') ? '&' : '?'}apikey=${API_KEY}`
  let lastError = ''
  for (let attempt = 0; attempt < 6; attempt++) {
    await pace()
    callCount++
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
      const text = await response.text()
      const limited = response.status === 429 || /limit reach/i.test(text.slice(0, 200))
      if (limited) {
        limitHits++
        lastError = 'Abruflimit'
        // Das Minutenlimit läuft von selbst ab; die Website soll nicht darunter leiden
        await sleep(45_000)
        continue
      }
      if (response.status >= 500) {
        lastError = `HTTP ${response.status}`
        await sleep(5_000 * (attempt + 1))
        continue
      }
      if (!response.ok) return null
      try {
        return JSON.parse(text)
      } catch {
        return null
      }
    } catch (error) {
      lastError = error instanceof Error ? error.name : 'Netzfehler'
      await sleep(3_000 * (attempt + 1))
    }
  }
  throw new Error(`FMP nicht erreichbar (${lastError}): ${pathAndQuery.split('?')[0]}`)
}

// ── Rechnen ─────────────────────────────────────────────────────────────────

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const round = (value: number | null, digits: number): number | null =>
  value == null ? null : Number(value.toFixed(digits))
/** FMP schreibt für "unbekannt" oft 0; bei diesen Kennzahlen ist 0 kein echter Wert */
const nonZero = (value: unknown): number | null => {
  const n = finite(value)
  return n == null || n === 0 ? null : n
}
const percent = (value: number | null): number | null => round(value == null ? null : value * 100, 2)

interface Year { fiscalYear: number; date: string; currency: string; revenue: number | null; grossProfit: number | null; operatingIncome: number | null; netIncome: number | null; eps: number | null }

function toYears(statements: any): Year[] {
  if (!Array.isArray(statements)) return []
  return statements
    .map((row: any): Year => ({
      fiscalYear: Number(row?.fiscalYear ?? String(row?.date ?? '').slice(0, 4)),
      date: String(row?.date ?? ''),
      currency: String(row?.reportedCurrency ?? ''),
      revenue: finite(row?.revenue),
      grossProfit: finite(row?.grossProfit),
      operatingIncome: finite(row?.operatingIncome),
      netIncome: finite(row?.netIncome),
      eps: finite(row?.eps),
    }))
    .filter(year => Number.isFinite(year.fiscalYear) && year.date.length >= 10)
    .sort((a, b) => b.fiscalYear - a.fiscalYear)
}

// Dieselben Regeln wie im Tab Wachstum der Aktienseite (components/stock/growthMath):
// Eine Rate gibt es nur zwischen zwei positiven Werten und über lückenlose Geschäftsjahre.
// Dazu: nur zwischen Jahren in derselben Währung. FMP führt manche Firmen je Jahr in
// wechselnder Währung (YPF: 2024 in US-Dollar, 2025 in Peso), das ergäbe +137.000 %.
function growth(years: Year[], field: 'revenue' | 'eps', span: number): number | null {
  const last = years[0]
  const from = years.find(year => year.fiscalYear === last.fiscalYear - span)
  if (!from || from.currency !== last.currency) return null
  const end = last[field]
  const start = from[field]
  if (end == null || start == null || start <= 0) return null
  if (span === 1) return round(((end - start) / start) * 100, 2)
  if (end <= 0) return null
  const rate = (Math.pow(end / start, 1 / span) - 1) * 100
  return Number.isFinite(rate) ? round(rate, 2) : null
}

interface BaseRow { symbol: string; name: string; sector: string; industry: string; exchange: string; country: string; price: number | null; marketCap: number | null }

/**
 * Marktkapitalisierung im Moment des Abrufs: der Bezug, auf den der Finder die
 * kursabhängigen Kennzahlen umrechnet. Sie muss aus derselben Quelle kommen wie
 * später der Live-Wert (Kursliste oder Kurs-Abruf, beide nennen dieselbe Zahl).
 * Die Angabe in key-metrics-ttm taugt dafür nicht: Sie steht bei Firmen, die
 * nicht in US-Dollar berichten, in der Berichtswährung (TSM: das 31-Fache) und
 * weicht auch sonst ab (BUD: 13 %), was das KGV um denselben Anteil verschöbe.
 */
interface ReferencePoint { marketCap: number; price: number }
type Reference = (symbol: string) => Promise<ReferencePoint | null>

const toReferencePoint = (entry: any): ReferencePoint | null => {
  const marketCap = finite(entry?.marketCap)
  const price = finite(entry?.price)
  return marketCap != null && marketCap > 0 && price != null && price > 0 ? { marketCap, price } : null
}

let referenceList: { at: number; points: Map<string, ReferencePoint> } | null = null
function readReferenceList(listed: any[]): Map<string, ReferencePoint> {
  const points = new Map<string, ReferencePoint>()
  for (const entry of listed) {
    const point = toReferencePoint(entry)
    if (typeof entry?.symbol === 'string' && point) points.set(entry.symbol, point)
  }
  return points
}
/** Voll-Lauf: Kursliste, höchstens eine Minute alt (ein Abruf je Minute statt einer je Aktie) */
const referenceFromList: Reference = async symbol => {
  if (!referenceList || Date.now() - referenceList.at > REFERENCE_MAX_AGE_MS) {
    const listed = await fmp(SCREENER_QUERY)
    if (!Array.isArray(listed) || listed.length < 3000) throw new Error('Kursliste unvollständig')
    referenceList = { at: Date.now(), points: readReferenceList(listed) }
  }
  return referenceList.points.get(symbol) ?? null
}
/** Einzelne Kürzel: ein Kurs-Abruf, weil die Kursliste frische Börsengänge oft noch nicht führt */
const referenceFromQuote: Reference = async symbol =>
  toReferencePoint((await fmp(`quote?symbol=${encodeURIComponent(symbol)}`))?.[0])

const DAY_MS = 86_400_000
// Wie in /api/dividends: Ein Jahreszahler, dessen Termin etwas später liegt als im Vorjahr, zahlt weiter
const ANNUAL_PAYER_MIN_GAP_DAYS = 300
const ANNUAL_PAYER_MAX_DAYS_SINCE_PAYMENT = 456

/**
 * Dividende je Aktie der letzten zwölf Monate in Kurswährung, gerechnet wie auf
 * der Aktienseite (/api/dividends): Summe der Zahlungen nach Ex-Tag. `null`,
 * wenn FMP keine Liste liefert.
 */
function ttmDividend(history: any): number | null {
  if (!Array.isArray(history)) return null
  const now = Date.now()
  const paid = history
    .map((row: any) => ({ time: Date.parse(String(row?.date ?? '')), amount: finite(row?.adjDividend) || finite(row?.dividend) || 0 }))
    .filter(payment => Number.isFinite(payment.time) && payment.time <= now && payment.amount > 0)
    .sort((a, b) => b.time - a.time)
  if (paid.length === 0) return 0

  const yearAgo = new Date(now)
  yearAgo.setFullYear(yearAgo.getFullYear() - 1)
  const recent = paid.filter(payment => payment.time >= yearAgo.getTime())
  if (recent.length > 0) return recent.reduce((sum, payment) => sum + payment.amount, 0)

  const daysSinceLast = (now - paid[0].time) / DAY_MS
  const lastGapDays = paid.length > 1 ? (paid[0].time - paid[1].time) / DAY_MS : 0
  if (daysSinceLast > ANNUAL_PAYER_MAX_DAYS_SINCE_PAYMENT || lastGapDays < ANNUAL_PAYER_MIN_GAP_DAYS) return 0
  const lastYear = new Date(paid[0].time).getUTCFullYear()
  return paid.filter(payment => new Date(payment.time).getUTCFullYear() === lastYear).reduce((sum, payment) => sum + payment.amount, 0)
}

/** Drei Abrufe je Aktie. Ohne verwertbare Daten bleibt es bei den Stammdaten. */
async function withFundamentals(base: BaseRow, today: string, reference: Reference): Promise<ScreenerStock> {
  const symbol = encodeURIComponent(base.symbol)
  // Erst der Bezug, direkt danach die Kennzahlen: beide sehen denselben Kurs
  const point = await reference(base.symbol)
  const refMarketCap = point?.marketCap ?? null
  const ratios = (await fmp(`ratios-ttm?symbol=${symbol}`))?.[0]
  const metrics = (await fmp(`key-metrics-ttm?symbol=${symbol}`))?.[0]
  const years = toYears(await fmp(`income-statement?symbol=${symbol}&period=annual&limit=6`))

  const latest = years[0]
  const ageDays = latest ? (Date.now() - Date.parse(`${latest.date.slice(0, 10)}T00:00:00Z`)) / 86_400_000 : Infinity
  if (!ratios || !metrics || !refMarketCap || refMarketCap <= 0 || !latest || ageDays > MAX_STATEMENT_AGE_DAYS) {
    return { ...base }
  }

  const margin = (part: number | null) =>
    part != null && latest.revenue != null && latest.revenue > 0 ? round((part / latest.revenue) * 100, 2) : null
  // Dividendenrendite: FMPs Kennzahl entspricht bei Firmen, die in US-Dollar berichten, der Summe
  // der Zahlungen durch den Kurs. Bei anderen rechnet FMP aus der Berichtswährung zum heutigen
  // Wechselkurs, die Aktienseite aus den tatsächlichen Zahlungen in Kurswährung (Novo Nordisk:
  // 4,09 % gegen 4,36 %). Damit beide Seiten dasselbe zeigen, zählen dort die Zahlungen.
  let dividendYield = finite(ratios.dividendYieldTTM)
  if (latest.currency !== 'USD' && point) {
    const paid = ttmDividend(await fmp(`dividends?symbol=${symbol}`))
    if (paid != null) dividendYield = paid / point.price
  }

  return {
    ...base,
    refMarketCap: Math.round(refMarketCap),
    pe: round(nonZero(ratios.priceToEarningsRatioTTM), 3),
    priceToBook: round(nonZero(ratios.priceToBookRatioTTM), 3),
    priceToSales: round(nonZero(ratios.priceToSalesRatioTTM), 3),
    dividendYield: dividendYield == null ? null : round(Math.max(0, dividendYield) * 100, 4),
    roe: percent(nonZero(metrics.returnOnEquityTTM)),
    roic: percent(nonZero(metrics.returnOnInvestedCapitalTTM)),
    grossMargin: margin(latest.grossProfit),
    operatingMargin: margin(latest.operatingIncome),
    netProfitMargin: margin(latest.netIncome),
    revenueGrowth1Y: growth(years, 'revenue', 1),
    revenueGrowth3Y: growth(years, 'revenue', 3),
    revenueGrowth5Y: growth(years, 'revenue', 5),
    epsGrowth1Y: growth(years, 'eps', 1),
    epsGrowth3Y: growth(years, 'eps', 3),
    epsGrowth5Y: growth(years, 'eps', 5),
    debtToEquity: round(finite(ratios.debtToEquityRatioTTM), 3),
    fiscalYear: latest.fiscalYear,
    updatedAt: today,
  }
}

// ── Datei ───────────────────────────────────────────────────────────────────

function readExisting(): ScreenerFile | null {
  try {
    return JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf-8')) as ScreenerFile
  } catch {
    return null
  }
}

// Eine Aktie je Zeile: klein genug zum Ausliefern, im Diff trotzdem lesbar
function writeFile(meta: ScreenerFile['meta'], stocks: ScreenerStock[]) {
  stocks.sort((a, b) => (b.marketCap || 0) - (a.marketCap || 0))
  const lines = stocks.map(stock => JSON.stringify(stock)).join(',\n')
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true })
  fs.writeFileSync(OUTPUT_PATH, `{"meta":${JSON.stringify(meta)},"stocks":[\n${lines}\n]}\n`, 'utf-8')
}

const toBaseRow = (entry: any): BaseRow => ({
  symbol: String(entry.symbol),
  name: String(entry.companyName || ''),
  sector: String(entry.sector || ''),
  industry: String(entry.industry || ''),
  exchange: String(entry.exchangeShortName || entry.exchange || ''),
  country: String(entry.country || ''),
  price: round(finite(entry.price), 4),
  marketCap: finite(entry.marketCap) == null ? null : Math.round(entry.marketCap),
})

// ── Einzelne Kürzel ─────────────────────────────────────────────────────────

function parseSymbolsArg(): string[] {
  return (argValue('symbols') ?? '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
}

// Ergänzt oder ersetzt einzelne Kürzel (frische Börsengänge führt der Screener
// oft noch nicht). meta.updatedAt bleibt stehen, weil der Rest nicht neu geladen wird.
async function upsertSymbols(symbols: string[]) {
  const existing = readExisting()
  if (!existing) {
    console.error(`${OUTPUT_PATH} fehlt oder ist unlesbar: erst einen Voll-Lauf starten`)
    process.exit(1)
  }
  const today = new Date().toISOString().slice(0, 10)
  const stocks = existing.stocks

  for (const symbol of symbols) {
    const profile = (await fmp(`profile?symbol=${encodeURIComponent(symbol)}`))?.[0]
    if (!profile) {
      console.error(`Kein FMP-Profil für ${symbol}, übersprungen`)
      continue
    }
    const base = toBaseRow({ ...profile, exchangeShortName: profile.exchange })
    if (profile.isEtf || profile.isFund || !isCommonShare(base)) {
      console.error(`${symbol} ist keine Stammaktie (${base.name}), übersprungen`)
      continue
    }
    const row = await withFundamentals(base, today, referenceFromQuote)
    const index = stocks.findIndex(s => s.symbol === symbol)
    if (index >= 0) stocks[index] = row
    else stocks.push(row)
    console.log(`${symbol} ${index >= 0 ? 'aktualisiert' : 'ergänzt'}: ${row.name}${row.refMarketCap ? '' : ' (ohne Fundamentaldaten)'}`)
  }

  writeFile(
    { ...existing.meta, totalStocks: stocks.length, withFundamentals: stocks.filter(s => s.refMarketCap).length },
    stocks,
  )
}

// ── Voll-Lauf ───────────────────────────────────────────────────────────────

interface Checkpoint { startedAt: string; rows: Record<string, ScreenerStock> }

function loadCheckpoint(): Checkpoint | null {
  try {
    const data = JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf-8')) as Checkpoint
    if (Date.now() - Date.parse(data.startedAt) > CHECKPOINT_MAX_AGE_MS) return null
    return data
  } catch {
    return null
  }
}

async function main() {
  const onlySymbols = parseSymbolsArg()
  if (onlySymbols.length > 0) {
    await upsertSymbols(onlySymbols)
    return
  }

  const started = Date.now()
  const today = new Date().toISOString().slice(0, 10)
  console.log(`Start ${new Date().toISOString()}`)

  const listed = await fmp(SCREENER_QUERY)
  if (!Array.isArray(listed) || listed.length < 3000) {
    throw new Error(`Screener liefert nur ${Array.isArray(listed) ? listed.length : 0} Papiere, Lauf abgebrochen`)
  }
  referenceList = { at: Date.now(), points: readReferenceList(listed) }

  const seen = new Set<string>()
  const bases: BaseRow[] = []
  for (const entry of listed) {
    if (!entry?.symbol || seen.has(entry.symbol)) continue
    const base = toBaseRow(entry)
    if (!base.marketCap || base.marketCap <= 0 || !isCommonShare(base)) continue
    seen.add(base.symbol)
    bases.push(base)
  }
  bases.sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0))
  let targets = bases.filter(base => (base.marketCap ?? 0) >= MIN_MARKET_CAP)
  if (TRIAL_LIMIT > 0) {
    if (!argValue('out')) throw new Error('--limit nur zusammen mit --out, damit ein Probelauf die echte Datei nicht ersetzt')
    targets = targets.slice(0, TRIAL_LIMIT)
  }
  console.log(`${listed.length} Papiere gelistet, ${bases.length} Stammaktien, ${targets.length} ab ${MIN_MARKET_CAP / 1e6} Mio. $ mit Fundamentaldaten`)

  const checkpoint = (TRIAL_LIMIT > 0 ? null : loadCheckpoint()) ?? { startedAt: new Date().toISOString(), rows: {} }
  const done = Object.keys(checkpoint.rows).length
  if (done > 0) console.log(`Zwischenstand gefunden: ${done} Aktien schon geladen`)

  const failed: string[] = []
  let failuresInARow = 0
  let processed = 0
  for (const base of targets) {
    processed++
    if (checkpoint.rows[base.symbol]) continue
    try {
      checkpoint.rows[base.symbol] = await withFundamentals(base, today, referenceFromList)
      failuresInARow = 0
    } catch (error) {
      failed.push(base.symbol)
      failuresInARow++
      console.warn(`${base.symbol}: ${error instanceof Error ? error.message : 'Fehler'}`)
      // Nicht stur weiterlaufen, wenn FMP weg ist. Der Zwischenstand bleibt für den nächsten Start.
      if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
        if (TRIAL_LIMIT === 0) fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify(checkpoint), 'utf-8')
        throw new Error(`${failuresInARow} Ausfälle in Folge, Lauf abgebrochen. Neuer Start setzt fort.`)
      }
    }
    if (processed % 50 === 0) {
      if (TRIAL_LIMIT === 0) fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify(checkpoint), 'utf-8')
      const minutes = (Date.now() - started) / 60_000
      const rest = ((targets.length - processed) * 3 * 60) / CALLS_PER_MINUTE / 60
      console.log(`${processed}/${targets.length}, ${callCount} Abrufe in ${minutes.toFixed(0)} min, Limit ${limitHits}x, Rest rund ${rest.toFixed(0)} min`)
    }
  }

  if (failed.length > targets.length * MAX_FAILED_SHARE) {
    if (TRIAL_LIMIT === 0) fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify(checkpoint), 'utf-8')
    throw new Error(`${failed.length} von ${targets.length} Aktien ohne Antwort: Datei bleibt, wie sie war. Neuer Start setzt fort.`)
  }

  // Für die wenigen Ausfälle gilt der Stand der bisherigen Datei, sofern er das neue Format hat und jung genug ist
  const existing = readExisting()
  const previous = new Map((failed.length > 0 ? existing?.stocks ?? [] : []).map(stock => [stock.symbol, stock]))
  const failedSet = new Set(failed)
  const youngEnough = (day: string | undefined) =>
    !!day && (Date.now() - Date.parse(`${day}T00:00:00Z`)) / DAY_MS <= MAX_PREVIOUS_ROW_AGE_DAYS
  const stocks: ScreenerStock[] = bases.map(base => {
    const fresh = checkpoint.rows[base.symbol]
    if (fresh) return { ...fresh, ...base }
    const old = failedSet.has(base.symbol) ? previous.get(base.symbol) : undefined
    return old?.refMarketCap && youngEnough(old.updatedAt) ? { ...old, ...base } : base
  })

  const withData = stocks.filter(stock => stock.refMarketCap).length
  // Aktien, zu denen FMP nichts Verwertbares hat: sichtbar machen, die größten zuerst
  const targetSet = new Set(targets.map(base => base.symbol))
  const withoutData = stocks.filter(stock => targetSet.has(stock.symbol) && !stock.refMarketCap)
  if (withoutData.length > 0) {
    console.log(`Ohne Fundamentaldaten trotz ${MIN_MARKET_CAP / 1e6} Mio. $: ${withoutData.length}, die größten: ${withoutData.slice(0, 15).map(stock => stock.symbol).join(', ')}`)
  }
  if (TRIAL_LIMIT === 0) {
    const previousCount = existing?.meta?.withFundamentals ?? 0
    const tooFew = withData < targets.length * MIN_SHARE_WITH_DATA || withData < previousCount * MIN_SHARE_OF_PREVIOUS
    if (tooFew) {
      fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify(checkpoint), 'utf-8')
      throw new Error(`Nur ${withData} von ${targets.length} Aktien mit Fundamentaldaten (bisherige Datei: ${previousCount}): Datei bleibt, wie sie war.`)
    }
  }
  writeFile(
    {
      updatedAt: new Date().toISOString(),
      totalStocks: stocks.length,
      withFundamentals: withData,
      minMarketCap: MIN_MARKET_CAP,
      version: '2.0',
    },
    stocks,
  )
  try { fs.unlinkSync(CHECKPOINT_PATH) } catch { /* schon weg */ }

  const sizeKb = Math.round(fs.statSync(OUTPUT_PATH).size / 1024)
  console.log(`Fertig: ${stocks.length} Aktien, ${withData} mit Fundamentaldaten, ${failed.length} Ausfälle, ${callCount} Abrufe, ${sizeKb} KB, ${Math.round((Date.now() - started) / 60_000)} min`)
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
