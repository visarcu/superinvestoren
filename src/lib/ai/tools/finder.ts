// src/lib/ai/tools/finder.ts
// Aktien nach Kennzahlen filtern: dieselben Daten und Regeln wie der
// Aktien-Finder (/analyse/finder, lib/stockFinder). Die KI wählt die Filter
// selbst; das Ergebnis enthält einen Link, der den Finder mit genau diesen
// Filtern öffnet, damit man dort weiterarbeiten kann.

import { z } from 'zod'
import {
  DEFAULT_SORT,
  FINDER_EXCHANGES,
  FINDER_METRICS,
  FINDER_SECTORS,
  finderSearchParams,
  hasAnyFilter,
  matchesFilters,
  metricDef,
  sanitizeFilters,
  sectorLabel,
  sortStocks,
  type FinderFilters,
  type FinderSort,
  type FinderStock,
  type MetricKey,
} from '@/lib/stockFinder'
import { buildUniverse, loadFundamentals, loadLiveQuotes, type LiveSnapshot } from '@/lib/stockFinderData'
import { cleanPeFor, earningsQuality } from '@/lib/earningsQuality'
import type { AiBlock } from '../types'
import { round } from '../data/fmp'
import { berlin, defineTool, germanDate, ToolError } from './base'
import { symbolSchema } from './market'

const FINDER_URL = 'https://finclue.de/analyse/finder'
const DEFAULT_COUNT = 10
const MAX_COUNT = 20
const MAX_CHECKS = 5
/** So lange darf die Prüfung auf Sondereinflüsse im Gewinn dauern, danach ohne sie */
const QUALITY_TIMEOUT_MS = 5_000

const METRIC_KEYS = FINDER_METRICS.map(m => m.key) as [MetricKey, ...MetricKey[]]

/** Feldnamen im Ergebnis: sprechend, mit Einheit, damit die KI nichts verwechselt */
const FIELD: Record<MetricKey, string> = {
  marketCap: 'boersenwert_mrd_usd',
  price: 'kurs_usd',
  pe: 'kgv',
  priceToBook: 'kbv',
  priceToSales: 'kuv',
  dividendYield: 'dividendenrendite_prozent',
  roe: 'eigenkapitalrendite_prozent',
  roic: 'kapitalrendite_roic_prozent',
  grossMargin: 'bruttomarge_prozent',
  operatingMargin: 'operative_marge_prozent',
  netProfitMargin: 'nettomarge_prozent',
  revenueGrowth1Y: 'umsatzwachstum_letztes_geschaeftsjahr_prozent',
  revenueGrowth3Y: 'umsatzwachstum_3_jahre_pro_jahr_prozent',
  revenueGrowth5Y: 'umsatzwachstum_5_jahre_pro_jahr_prozent',
  epsGrowth1Y: 'gewinnwachstum_je_aktie_letztes_geschaeftsjahr_prozent',
  epsGrowth3Y: 'gewinnwachstum_je_aktie_3_jahre_pro_jahr_prozent',
  epsGrowth5Y: 'gewinnwachstum_je_aktie_5_jahre_pro_jahr_prozent',
  debtToEquity: 'schulden_zu_eigenkapital',
  beta: 'beta',
}

function unitHint(key: MetricKey): string {
  if (key === 'marketCap') return 'in Mrd. US-Dollar, 10 = 10 Mrd. $'
  const unit = metricDef(key).unit
  if (unit === 'percent') return 'in Prozent, 3 = 3 %'
  if (unit === 'usd') return 'in US-Dollar'
  return 'als Faktor'
}

const BOUND_PROPS = Object.fromEntries(
  FINDER_METRICS.map(m => [m.key, { type: 'number', description: `${m.label}, ${unitHint(m.key)}` }]),
)

// ── Schreibweisen ───────────────────────────────────────────────────────────

const de = (value: number, digits: number): string =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })

function bigUsd(value: number): string {
  if (value >= 1e12) return `${de(value / 1e12, 2)} Bio. $`
  if (value >= 1e9) return `${de(value / 1e9, value >= 1e11 ? 0 : 1)} Mrd. $`
  return `${de(value / 1e6, 0)} Mio. $`
}

/** Wert einer Kennzahl für Text und Tabelle */
function metricText(key: MetricKey, value: number | null): string {
  if (value == null) return 'k. A.'
  if (key === 'marketCap') return bigUsd(value)
  if (key === 'price') return `${de(value, 2)} $`
  if (key === 'dividendYield' && value === 0) return 'keine'
  if (metricDef(key).unit === 'percent') {
    if (value > 999) return 'über 999 %'
    if (value < -999) return 'unter −999 %'
    return `${de(value, 1)} %`
  }
  return de(value, key === 'pe' ? 1 : 2)
}

/** Wert für die KI: gerundet wie in der Tabelle, Börsenwert in Mrd. */
function metricValue(key: MetricKey, value: number | null): number | null {
  if (value == null) return null
  if (key === 'marketCap') return round(value / 1e9, value >= 1e10 ? 1 : 2)
  if (key === 'price') return round(value, 2)
  return round(value, metricDef(key).unit === 'percent' || key === 'pe' ? 1 : 2)
}

function describeFilters(filters: FinderFilters): string[] {
  const lines: string[] = []
  if (filters.sector) lines.push(`Sektor ${sectorLabel(filters.sector)}`)
  if (filters.industries?.length) lines.push(`Branche ${filters.industries.join(' oder ')}`)
  if (filters.country) lines.push(`Sitzland ${filters.country}`)
  if (filters.exchange) lines.push(`Börse ${filters.exchange}`)
  if (filters.nameContains) lines.push(`Name enthält „${filters.nameContains}“`)
  for (const m of FINDER_METRICS) {
    const min = filters[`${m.key}Min`]
    const max = filters[`${m.key}Max`]
    if (min != null && max != null) lines.push(`${m.label} ${metricText(m.key, min)} bis ${metricText(m.key, max)}`)
    else if (min != null) lines.push(`${m.label} ab ${metricText(m.key, min)}`)
    else if (max != null) lines.push(`${m.label} bis ${metricText(m.key, max)}`)
  }
  return lines
}

/** Woran eine Aktie scheitert; leer, wenn sie alle Filter erfüllt */
function failures(stock: FinderStock, filters: FinderFilters): string[] {
  const out: string[] = []
  if (filters.sector && stock.sector !== filters.sector) out.push(`Sektor ist ${sectorLabel(stock.sector)}, gesucht ${sectorLabel(filters.sector)}`)
  if (filters.industries && !filters.industries.includes(stock.industry)) out.push(`Branche ist ${stock.industry}`)
  if (filters.country && stock.country !== filters.country) out.push(`Sitzland ist ${stock.country}`)
  if (filters.exchange && stock.exchange !== filters.exchange) out.push(`notiert an der ${stock.exchange}`)
  if (filters.nameContains) {
    const needle = filters.nameContains.toLowerCase()
    if (!stock.name.toLowerCase().includes(needle) && !stock.symbol.toLowerCase().includes(needle)) out.push('Name passt nicht')
  }
  for (const m of FINDER_METRICS) {
    const min = filters[`${m.key}Min`]
    const max = filters[`${m.key}Max`]
    if (min == null && max == null) continue
    const value = stock[m.key]
    if (value == null) out.push(`${m.label}: kein Wert, deshalb nicht nachweislich erfüllt`)
    else if (min != null && value < min) out.push(`${m.label} ${metricText(m.key, value)}, gesucht ab ${metricText(m.key, min)}`)
    else if (max != null && value > max) out.push(`${m.label} ${metricText(m.key, value)}, gesucht bis ${metricText(m.key, max)}`)
  }
  return out
}

/** Spalten: was gefiltert oder sortiert wird, aufgefüllt mit KGV und Dividende */
function columnsFor(filters: FinderFilters, sort: FinderSort): MetricKey[] {
  const used = METRIC_KEYS.filter(key => key !== 'marketCap' && (filters[`${key}Min`] != null || filters[`${key}Max`] != null || sort.key === key))
  for (const fallback of ['pe', 'dividendYield', 'revenueGrowth3Y'] as MetricKey[]) {
    if (used.length >= 3) break
    if (!used.includes(fallback)) used.push(fallback)
  }
  return ['marketCap', ...used.slice(0, 5)]
}

/**
 * Die ersten Treffer, je Firma eine Zeile: Aktiengattungen derselben Firma
 * (Berkshire A und B) stehen sonst doppelt. Es bleibt die günstigere Gattung
 * an der Stelle der ersten.
 */
function distinctCompanies(matches: FinderStock[], count: number): FinderStock[] {
  const byName = new Map<string, number>()
  const out: FinderStock[] = []
  for (const stock of matches) {
    const key = stock.name.toLowerCase()
    const index = byName.get(key)
    if (index != null) {
      if ((stock.price ?? Infinity) < (out[index].price ?? Infinity)) out[index] = stock
      continue
    }
    if (out.length >= count) continue
    byName.set(key, out.length)
    out.push(stock)
  }
  return out
}

/** Bereinigtes KGV je Kürzel, nur wo ein Sondereinfluss das angezeigte KGV verzerrt */
async function adjustedPes(stocks: FinderStock[]): Promise<Map<string, number>> {
  const result = new Map<string, number>()
  const work = Promise.all(stocks.filter(s => s.pe != null).map(async stock => {
    const quality = await earningsQuality(stock.symbol).catch(() => null)
    const clean = cleanPeFor(quality, stock.pe)
    if (clean != null) result.set(stock.symbol, clean)
  }))
  await Promise.race([work, new Promise(resolve => setTimeout(resolve, QUALITY_TIMEOUT_MS))])
  return result
}

// ── Werkzeug ────────────────────────────────────────────────────────────────

const boundsSchema = z.record(z.enum(METRIC_KEYS), z.number().finite()).optional()

export const aktienFinder = defineTool({
  name: 'aktien_finder',
  description:
    'Filtert rund 4.000 an US-Börsen gelistete Aktien (NYSE, NASDAQ, AMEX, auch ADRs ausländischer Firmen; keine ETFs, keine Börsen außerhalb der USA) nach Kennzahlen, Sektor, Branche und Sitzland. '
    + 'Für "Finde Aktien mit ...", "Welche Halbleiter haben ...", "Dividendenaktien mit KGV unter 15", "Small Caps mit Umsatzwachstum über 20 %". '
    + 'Liefert die Zahl der Treffer, die ersten Treffer als Tabelle, einen Link, der den Aktien-Finder mit denselben Filtern öffnet, und auf Wunsch, woran bestimmte Aktien scheitern. '
    + 'Ohne Zahl in der Frage: Wachstum = Umsatz, 3 Jahre pro Jahr; Marge = Nettomarge; Large Cap ab 10 Mrd. $, Mid Cap 2 bis 10, Small Cap bis 2; hohe Dividende ab 4 %. '
    + 'Ranglisten ("höchste Marge", "stärkstes Wachstum") ohne Größenangabe mit Börsenwert ab 1 Mrd. $, sonst stehen Kleinstfirmen mit Sonderwerten oben; nenne diese Grenze. Bei Verlust gibt es kein KGV, eine Untergrenze dafür ist unnötig.',
  schema: z.object({
    sektor: z.enum(Object.keys(FINDER_SECTORS) as [string, ...string[]]).optional(),
    branchen: z.array(z.string().trim().min(2).max(60)).max(8).optional(),
    land: z.string().trim().regex(/^[A-Za-z]{2}$/).optional(),
    boerse: z.enum([...FINDER_EXCHANGES] as [string, ...string[]]).optional(),
    mindestens: boundsSchema,
    hoechstens: boundsSchema,
    sortieren_nach: z.enum(METRIC_KEYS).optional(),
    richtung: z.enum(['absteigend', 'aufsteigend']).optional(),
    anzahl: z.number().int().min(1).max(MAX_COUNT).optional(),
    pruefen: z.array(symbolSchema).max(MAX_CHECKS).optional(),
  }),
  inputSchema: {
    type: 'object',
    properties: {
      sektor: {
        type: 'string',
        enum: Object.keys(FINDER_SECTORS),
        description: `Ganzer Sektor: ${Object.entries(FINDER_SECTORS).map(([en, deName]) => `${en} = ${deName}`).join(', ')}`,
      },
      branchen: {
        type: 'array',
        items: { type: 'string' },
        maxItems: 8,
        description: 'Branchen auf Englisch, ein Teilwort reicht: "Semiconductors", "Software", "Banks", "Insurance", "REIT", "Oil & Gas", "Aerospace & Defense", "Biotechnology", "Medical - Devices". Ein unbekanntes Wort liefert die Liste aller Branchen.',
      },
      land: { type: 'string', description: 'Sitzland der Firma als zweistelliger Code: US, CA, GB, CN, DE, CH, NL, JP, TW ...' },
      boerse: { type: 'string', enum: [...FINDER_EXCHANGES] },
      mindestens: { type: 'object', properties: BOUND_PROPS, additionalProperties: false, description: 'Untergrenzen ("über", "ab", "mindestens")' },
      hoechstens: { type: 'object', properties: BOUND_PROPS, additionalProperties: false, description: 'Obergrenzen ("unter", "bis", "höchstens")' },
      sortieren_nach: { type: 'string', enum: METRIC_KEYS, description: 'Standard: Börsenwert, größte zuerst' },
      richtung: { type: 'string', enum: ['absteigend', 'aufsteigend'], description: 'Standard absteigend' },
      anzahl: { type: 'integer', minimum: 1, maximum: MAX_COUNT, description: `Wie viele Treffer in der Tabelle, Standard ${DEFAULT_COUNT}` },
      pruefen: { type: 'array', items: { type: 'string' }, maxItems: MAX_CHECKS, description: 'Kürzel, für die gezeigt wird, ob sie die Filter erfüllen und woran sie scheitern ("Warum ist Apple nicht dabei?")' },
    },
    additionalProperties: false,
  },
  label: () => 'Aktien filtern',
  async run(input, ctx) {
    const data = loadFundamentals()
    if (!data) throw new ToolError('Die Daten des Aktien-Finders sind gerade nicht verfügbar.')

    let snapshot: LiveSnapshot
    try {
      snapshot = await loadLiveQuotes()
    } catch {
      throw new ToolError('Die Kurse für den Aktien-Finder sind gerade nicht abrufbar.')
    }

    // Branchen: Teilwort gegen die Namen in den Daten, ein genauer Treffer hat Vorrang
    const unknownIndustries: string[] = []
    const industries = new Set<string>()
    for (const term of input.branchen ?? []) {
      const needle = term.toLowerCase()
      const exact = data.industries.find(name => name.toLowerCase() === needle)
      const hits = exact ? [exact] : data.industries.filter(name => name.toLowerCase().includes(needle))
      if (hits.length === 0) unknownIndustries.push(term)
      for (const hit of hits) industries.add(hit)
    }
    if (unknownIndustries.length > 0 && industries.size === 0) {
      return {
        data: {
          fehler: `Keine Branche passt zu: ${unknownIndustries.join(', ')}. Wähle aus der Liste und rufe das Werkzeug erneut auf.`,
          verfuegbare_branchen: data.industries,
        },
      }
    }

    const raw: Record<string, unknown> = {
      sector: input.sektor,
      industries: Array.from(industries),
      country: input.land,
      exchange: input.boerse,
    }
    for (const [bounds, suffix] of [[input.mindestens, 'Min'], [input.hoechstens, 'Max']] as const) {
      for (const [key, value] of Object.entries(bounds ?? {})) {
        if (value == null) continue
        raw[`${key}${suffix}`] = key === 'marketCap' ? value * 1e9 : value
      }
    }
    // KGV gibt es nur bei Gewinn; eine Untergrenze knapp über null ändert nichts und liest sich seltsam ("KGV ab 0,1")
    if (typeof raw.peMin === 'number' && raw.peMin <= 0.5) delete raw.peMin
    const filters = sanitizeFilters(raw, new Set(data.industries))
    const checks = input.pruefen ?? []
    if (!hasAnyFilter(filters) && checks.length === 0 && !input.sortieren_nach) {
      throw new ToolError('Ohne Filter gibt es keine Auswahl. Nenne mindestens eine Bedingung.')
    }
    const sort: FinderSort = input.sortieren_nach
      ? { key: input.sortieren_nach, dir: input.richtung === 'aufsteigend' ? 'asc' : 'desc' }
      : DEFAULT_SORT

    const universe = buildUniverse(data, snapshot)
    const matches = sortStocks(universe.filter(stock => matchesFilters(stock, filters)), sort)
    const count = input.anzahl ?? DEFAULT_COUNT
    const shown = distinctCompanies(matches, count)
    const columns = columnsFor(filters, sort)
    const peFilter = filters.peMax ?? null

    // KGV ohne Sondererträge, dieselbe Prüfung wie auf den Aktienseiten. Ohne sie
    // stünde Alphabet mit dem Gewinn aus Beteiligungen als "günstig" in der Liste.
    const cleanPe = await adjustedPes([...shown, ...checks.map(symbol => universe.find(s => s.symbol === symbol)).filter((s): s is FinderStock => !!s)])

    const row = (stock: FinderStock) => {
      const adjusted = cleanPe.get(stock.symbol) ?? null
      return {
        name: stock.name,
        symbol: stock.symbol,
        sektor: sectorLabel(stock.sector),
        branche: stock.industry,
        sitzland: stock.country,
        ...Object.fromEntries(
          Array.from(new Set<MetricKey>([...columns, 'price', 'pe', 'dividendYield'])).map(key => [FIELD[key], metricValue(key, stock[key])]),
        ),
        ...(adjusted != null
          ? {
              kgv_ohne_sondereinfluss_ueberschlaegig: round(adjusted, 1),
              sondereinfluss_im_gewinn: adjusted > (stock.pe ?? 0)
                ? 'Gewinn enthält hohe Erträge außerhalb des laufenden Geschäfts, das KGV wirkt dadurch zu niedrig. Sage das, wenn du diese Aktie nennst.'
                : 'Gewinn ist durch hohe Belastungen außerhalb des laufenden Geschäfts gedrückt, das KGV wirkt dadurch zu hoch.',
              ...(peFilter != null && adjusted > peFilter ? { kgv_filter_nur_wegen_sondereinfluss_erfuellt: true } : {}),
            }
          : {}),
      }
    }

    const bySymbol = new Map(universe.map(stock => [stock.symbol, stock]))
    const rank = new Map(matches.map((stock, index) => [stock.symbol, index + 1]))
    const checked = checks.map(symbol => {
      const stock = bySymbol.get(symbol)
      if (!stock) {
        const inFile = data.rows.some(r => r.symbol === symbol)
        return {
          symbol,
          in_der_auswahl: false,
          grund: inFile
            ? 'Gerade kein aktueller Kurs (Handel ausgesetzt oder nicht mehr gelistet).'
            : 'Nicht in der Auswahl: nur Aktien an US-Börsen mit Fundamentaldaten. Für Aktien nur an europäischen Börsen andere Werkzeuge nutzen.',
        }
      }
      const failed = failures(stock, filters)
      return {
        symbol,
        name: stock.name,
        in_der_auswahl: true,
        erfuellt_alle_filter: failed.length === 0,
        ...(failed.length > 0 ? { scheitert_an: failed } : { platz: rank.get(symbol) ?? null }),
        werte: row(stock),
      }
    })

    const query = finderSearchParams(filters, sort)
    const link = query ? `${FINDER_URL}?${query}` : FINDER_URL
    const pricesAt = berlin(snapshot.marketTime ?? snapshot.fetchedAt)
    const id = shown.length > 0 ? ctx.nextBlockId() : null
    const minCap = data.minMarketCap

    return {
      data: {
        treffer: matches.length,
        durchsucht: universe.length,
        auswahl: `Aktien an US-Börsen (NYSE, NASDAQ, AMEX)${minCap ? ` ab ${bigUsd(minCap)} Börsenwert` : ''}, auch ADRs ausländischer Firmen. Keine ETFs, keine Börsen außerhalb der USA.`,
        filter: describeFilters(filters),
        ...(unknownIndustries.length > 0 ? { ohne_passende_branche: unknownIndustries } : {}),
        sortiert_nach: `${metricDef(sort.key === 'symbol' ? 'marketCap' : sort.key).label}, ${sort.dir === 'desc' ? 'höchste zuerst' : 'niedrigste zuerst'}`,
        aktien: shown.map(row),
        ...(checked.length > 0 ? { geprueft: checked } : {}),
        stand: { kurse: pricesAt, fundamentaldaten: germanDate(data.updatedAt) },
        hinweise: [
          'KGV, KBV, KUV und Dividendenrendite: heutiger Kurs zu den Zahlen der letzten zwölf Monate, KGV ohne Bereinigung um Sondererträge. Eigenkapital- und Kapitalrendite: letzte zwölf Monate. Margen: letztes Geschäftsjahr. Wachstum über Geschäftsjahre, 3 und 5 Jahre als Durchschnitt pro Jahr.',
          'Eine Aktie ohne Wert in einer gefilterten Kennzahl fällt heraus (zum Beispiel Margen und Umsatzwachstum bei Banken, KGV bei Verlust).',
          'Ein Sondereinfluss im Gewinn ist nur bei Aktien mit kgv_ohne_sondereinfluss_ueberschlaegig belegt. Bei anderen auffällig niedrigen oder hohen KGVs vermute keinen Grund.',
          'Kein Filter für: Dividendenwachstum, Nettoschulden zu EBITDA, Kursentwicklung, Indexzugehörigkeit, Themen wie KI, Analystenmeinungen, Superinvestoren. Nenne, was davon in der Frage nicht gefiltert werden konnte.',
          'Der Link zum Finder steht unter der Antwort, schreibe ihn nicht in den Text.',
        ],
        ...(id ? { grafik: id } : {}),
      },
      blocks: id
        ? [<AiBlock>{
            id,
            type: 'tabelle',
            titel: `${matches.length > shown.length ? `Die ersten ${shown.length} von ${matches.length.toLocaleString('de-DE')}` : `${matches.length}`} Treffer`,
            spalten: ['Aktie', ...columns.map(key => metricDef(key).short)],
            zeilen: shown.map(stock => [
              `${stock.name} (${stock.symbol})`,
              ...columns.map(key => {
                const adjusted = key === 'pe' ? cleanPe.get(stock.symbol) : null
                return adjusted != null ? `${metricText(key, stock[key])} (bereinigt ${de(adjusted, 1)})` : metricText(key, stock[key])
              }),
            ]),
          }]
        : [],
      sources: [{
        label: matches.length > 1 ? `Alle ${matches.length.toLocaleString('de-DE')} Treffer im Aktien-Finder` : 'Im Aktien-Finder öffnen',
        url: link,
        stand: `Kurse ${pricesAt}`,
      }],
    }
  },
})
