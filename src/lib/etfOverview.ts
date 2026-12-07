// src/lib/etfOverview.ts
// Daten der ETF-Seite im Terminal: Stammdaten, Kosten und Zusammensetzung
// (größte Positionen, Länder, Sektoren). Nur serverseitig, braucht FMP_API_KEY.
//
// Quellen bei FMP, am 06.12.2026 für US- und UCITS-Fonds geprüft (VOO, VWCE.DE,
// VGWL.DE, EXS1.DE, AGGH.DE, 4GLD.DE):
//  - v4 etf-info: Name, ISIN, Anbieter, Kosten, Volumen, Sektoren. Fehlt bei
//    manchen Anleihefonds ganz (AGGH.DE), dann bleiben diese Felder leer.
//  - v3 etf-holder: Bestände, auch für europäische Fonds. Der Abruf über
//    v4 etf-holdings kennt nur US-Fonds (Meldungen an die SEC). Anleihen, Gold
//    und manche Auslandsaktien tragen dort kein Kürzel; sie zählen hier mit
//    (die Durchschau im Depot lässt sie weg, deshalb ein eigener Abruf).
//  - v3 etf-country-weightings: Länder. Die v4-Variante antwortet leer.
// Kurs, Verlauf und Ausschüttungen lädt die Seite über die Routen der Aktienseite.

import { unstable_cache } from 'next/cache'
import { fetchFmpJson, isOutage } from '@/lib/marketData/fmpRequest'
import { getETFBySymbol } from '@/lib/etfUtils'

export interface EtfSlice {
  /** Länder auf Deutsch, Sektoren in der Schreibweise der Quelle */
  name: string
  /** Anteil in Prozent */
  weight: number
}

export interface EtfHoldingRow {
  /** Kürzel bei FMP; null bei Anleihen, Bargeld und Titeln ohne Kürzel */
  symbol: string | null
  name: string
  /** Anteil in Prozent */
  weight: number
}

export interface EtfOverview {
  symbol: string
  name: string | null
  isin: string | null
  issuer: string | null
  /** Fondsdomizil als Ländername */
  domicile: string | null
  /** Anlageklasse laut Quelle, z. B. "Equity" oder "Commodities" */
  assetClass: string | null
  inceptionDate: string | null
  website: string | null
  description: string | null
  /** Laufende Kosten in Prozent pro Jahr */
  ter: number | null
  /** Fondsvolumen in der Fondswährung */
  aum: number | null
  currency: string | null
  /** Zahl der Positionen laut Stammdaten, sonst die der geladenen Bestände */
  holdingsCount: number | null
  /** Aus dem Namen gelesen; null, wenn der Name es nicht sagt */
  distribution: 'accumulating' | 'distributing' | null
  sectors: EtfSlice[]
  countries: EtfSlice[]
  /** Die größten Positionen, absteigend nach Gewicht */
  holdings: EtfHoldingRow[]
  /** Anteil der zehn größten Positionen in Prozent */
  top10Weight: number | null
  /** Mindestens ein Abruf ist an einer Störung der Quelle gescheitert: Lücken heißen dann nicht "gibt es nicht" */
  outage: boolean
}

const FMP = 'https://financialmodelingprep.com/api'
const HOLDINGS_SHOWN = 25
const HOLDINGS_REVALIDATE = 60 * 60 * 24

// ── Länder ──────────────────────────────────────────────────────────────────
// FMP nennt Länder auf Englisch. Die Zuordnung zum ISO-Code entsteht aus den
// englischen Ländernamen der Laufzeit; nur abweichende Schreibweisen stehen hier.
const COUNTRY_ALIASES: Record<string, string> = {
  'United States of America': 'US', 'Great Britain': 'GB', 'Czech Republic': 'CZ', 'Turkey': 'TR', 'Türkiye': 'TR',
  'Hong Kong': 'HK', 'Macau': 'MO', 'Macao': 'MO', 'Korea, Republic of': 'KR', 'Republic of Korea': 'KR', 'Korea': 'KR',
  'Taiwan (Province of China)': 'TW', 'Taiwan, Province of China': 'TW', "China (People's Republic of)": 'CN',
  'Viet Nam': 'VN', 'Russian Federation': 'RU',
}
const COUNTRY_NAMES_DE: Record<string, string> = { US: 'USA', HK: 'Hongkong', MO: 'Macau' }

let countryCodes: Map<string, string> | null = null
function countryCode(english: string): string | null {
  if (!countryCodes) {
    countryCodes = new Map()
    const names = new Intl.DisplayNames(['en'], { type: 'region' })
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    for (const a of letters) {
      for (const b of letters) {
        const code = a + b
        let name: string | undefined
        try { name = names.of(code) } catch { name = undefined }
        if (name && name !== code) countryCodes.set(name.toLowerCase(), code)
      }
    }
    for (const [name, code] of Object.entries(COUNTRY_ALIASES)) countryCodes.set(name.toLowerCase(), code)
  }
  return countryCodes.get(english.trim().toLowerCase()) ?? null
}

let germanCountries: Intl.DisplayNames | null = null
function countryNameDE(raw: string): string {
  const trimmed = raw.trim()
  if (/^others?$/i.test(trimmed)) return 'Sonstige'
  const code = trimmed.length === 2 ? trimmed.toUpperCase() : countryCode(trimmed)
  if (!code) return trimmed
  if (COUNTRY_NAMES_DE[code]) return COUNTRY_NAMES_DE[code]
  if (!germanCountries) germanCountries = new Intl.DisplayNames(['de'], { type: 'region' })
  try { return germanCountries.of(code) ?? trimmed } catch { return trimmed }
}

// ── Kleine Helfer ───────────────────────────────────────────────────────────
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
const positive = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null)

function percent(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? parseFloat(value.replace('%', '')) : NaN
  return Number.isFinite(parsed) ? parsed : null
}

/** Manche Fonds melden Aktien in Großbuchstaben ("SIEMENS N AG"). Kurze Teile wie AG, SE, NV bleiben stehen. */
function tidyName(name: string): string {
  if (name !== name.toUpperCase() || !/[A-Z]{4}/.test(name)) return name
  return name.replace(/[A-ZÄÖÜ]{4,}/g, word => word[0] + word.slice(1).toLowerCase())
}

/** "Acc" und "Dist" stehen bei UCITS-Fonds meist im Namen. Ohne Hinweis bleibt die Frage offen. */
function distributionFromName(name: string | null): EtfOverview['distribution'] {
  if (!name) return null
  if (/\bacc(umulating)?\b|\(acc\)|thesaurierend/i.test(name)) return 'accumulating'
  if (/\bdist(ributing)?\b|\(dist\)|ausschüttend/i.test(name)) return 'distributing'
  return null
}

/** Symbole, die die Aktienseite öffnen kann (dieselben Zeichen wie in deren Adresse) */
const LINKABLE_SYMBOL = /^[A-Z0-9][A-Z0-9.-]{0,19}$/

// ── Bestände ────────────────────────────────────────────────────────────────
interface HoldingsSummary {
  rows: EtfHoldingRow[]
  count: number
  top10Weight: number | null
}

class SourceOutage extends Error {}

// Bestandslisten großer Fonds sind über 2 MB groß (VT: 10.000 Titel). Das nimmt
// der Daten-Cache von Next nicht an und schreibt stattdessen die Adresse samt
// Schlüssel ins Log. Deshalb ohne fetch-Cache laden, auf die größten Positionen
// kürzen und erst das Ergebnis zwischenspeichern. Innerhalb von unstable_cache
// ohne cache-Angabe: Next 13.5 wirft dort bei no-store einen Fehler.
async function loadHoldingsSummary(symbol: string, init?: RequestInit): Promise<HoldingsSummary> {
  const apiKey = process.env.FMP_API_KEY
  const empty: HoldingsSummary = { rows: [], count: 0, top10Weight: null }
  if (!apiKey) return empty
  const res = await fetch(`${FMP}/v3/etf-holder/${encodeURIComponent(symbol)}?apikey=${apiKey}`, init)
  if (isOutage(res.status)) throw new SourceOutage()
  if (!res.ok) return empty
  const data: unknown = await res.json().catch(() => null)
  if (!Array.isArray(data)) {
    // Das Abruflimit meldet FMP auch als gewöhnliche Antwort mit Fehlertext
    if (data === null || /limit reach/i.test(String((data as Record<string, unknown>)['Error Message'] ?? ''))) throw new SourceOutage()
    return empty
  }
  const sorted = (data as Array<Record<string, unknown>>)
    .map(row => ({ asset: text(row.asset)?.toUpperCase() ?? null, name: text(row.name), weight: percent(row.weightPercentage) ?? 0 }))
    .filter(row => row.weight > 0 && (row.asset || row.name))
    .sort((a, b) => b.weight - a.weight)
  return {
    rows: sorted.slice(0, HOLDINGS_SHOWN).map(row => ({
      symbol: row.asset && LINKABLE_SYMBOL.test(row.asset) ? row.asset : null,
      // Nur Aktien glätten: Anleihen tragen Kürzel und Laufzeiten im Namen ("FHLMC 30YR UMBS")
      name: row.asset && row.name ? tidyName(row.name) : row.name ?? row.asset ?? '',
      weight: row.weight,
    })),
    count: sorted.length,
    // Erst ab zehn Positionen sagt der Anteil der zehn größten etwas (ein Goldfonds hat eine)
    top10Weight: sorted.length > 10 ? sorted.slice(0, 10).reduce((sum, row) => sum + row.weight, 0) : null,
  }
}

async function holdingsSummary(symbol: string): Promise<{ summary: HoldingsSummary | null; outage: boolean }> {
  try {
    const summary = await unstable_cache(() => loadHoldingsSummary(symbol), ['etf-overview-holdings-v1', symbol], { revalidate: HOLDINGS_REVALIDATE })()
    return { summary, outage: false }
  } catch (error) {
    if (error instanceof SourceOutage) return { summary: null, outage: true }
    // Außerhalb von Next (Skripte) gibt es keinen Daten-Cache
    try {
      return { summary: await loadHoldingsSummary(symbol, { cache: 'no-store' }), outage: false }
    } catch {
      return { summary: null, outage: true }
    }
  }
}

export async function loadEtfOverview(rawSymbol: string): Promise<EtfOverview | null> {
  const apiKey = process.env.FMP_API_KEY
  if (!apiKey) return null
  const symbol = rawSymbol.toUpperCase()
  const encoded = encodeURIComponent(symbol)

  const [infoResult, countryResult, holdingsResult] = await Promise.all([
    fetchFmpJson(`${FMP}/v4/etf-info?symbol=${encoded}&apikey=${apiKey}`),
    fetchFmpJson(`${FMP}/v3/etf-country-weightings/${encoded}?apikey=${apiKey}`),
    holdingsSummary(symbol),
  ])

  const info: Record<string, unknown> | null = Array.isArray(infoResult.data) && infoResult.data[0] ? infoResult.data[0] : null
  const known = getETFBySymbol(symbol)

  const holdings = holdingsResult.summary?.rows ?? []
  const holdingsLoaded = holdingsResult.summary?.count ?? 0

  const sectors: EtfSlice[] = (Array.isArray(info?.sectorsList) ? (info!.sectorsList as Array<Record<string, unknown>>) : [])
    .map(row => ({ name: text(row.industry) ?? '', weight: percent(row.exposure) ?? 0 }))
    .filter(row => row.name && row.weight > 0)
    .sort((a, b) => b.weight - a.weight)

  const countries: EtfSlice[] = (Array.isArray(countryResult.data) ? (countryResult.data as Array<Record<string, unknown>>) : [])
    .map(row => ({ name: countryNameDE(text(row.country) ?? ''), weight: percent(row.weightPercentage) ?? 0 }))
    .filter(row => row.name && row.weight > 0)
    .sort((a, b) => b.weight - a.weight)

  const name = text(info?.name) ?? known?.name ?? null
  const domicile = text(info?.domicile)
  const found = info !== null || holdings.length > 0 || countries.length > 0
  const outage = infoResult.outage || countryResult.outage || holdingsResult.outage
  if (!found && !outage) return null

  return {
    symbol,
    name,
    isin: text(info?.isin) ?? known?.isin ?? null,
    issuer: text(info?.etfCompany) ?? (known?.issuer && known.issuer !== 'Unknown' ? known.issuer : null),
    domicile: domicile ? countryNameDE(domicile) : null,
    assetClass: text(info?.assetClass),
    inceptionDate: text(info?.inceptionDate),
    website: text(info?.website),
    description: text(info?.description),
    // FMP führt die Kosten nach; die gepflegte Liste ist der Rückfall (VWCE stand dort noch mit 0,22 statt 0,14 %)
    ter: positive(info?.expenseRatio) ?? positive(known?.ter),
    aum: positive(info?.aum),
    currency: text(info?.navCurrency),
    holdingsCount: positive(info?.holdingsCount) ?? (holdingsLoaded > 0 ? holdingsLoaded : null),
    distribution: distributionFromName(name),
    sectors,
    countries,
    holdings,
    top10Weight: holdingsResult.summary?.top10Weight ?? null,
    outage,
  }
}
