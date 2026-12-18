// src/lib/portfolio/taxes.ts
//
// Steuerschätzung für Anleger in Deutschland, je Depot und Kalenderjahr:
//  - Verkäufe nach FIFO je Depot (§ 20 Abs. 4 Satz 7 EStG). Der Rest des Depots
//    rechnet mit Durchschnittskosten (costBasis), die Bank aber mit FIFO.
//  - Zwei Verlusttöpfe wie bei der Bank: Aktienverluste nur gegen
//    Aktiengewinne, der allgemeine Topf gegen alles.
//  - Teilfreistellung für Fonds (Aktienfonds 30 %), Altbestand vor 2009 bei
//    Aktien steuerfrei.
//  - Vorabpauschale für Fonds (§ 18 InvStG) aus dem ersten und letzten Kurs des
//    Jahres. Sie zählt im Folgejahr als Ertrag und mindert beim Verkauf den
//    Gewinn. Die Bank bucht dazu nur die Steuer, und bei aktivem
//    Freistellungsauftrag gar nichts: aus den Buchungen ist sie nicht ablesbar.
//  - Abgleich mit den Steuerabzügen der Bank: Zieht sie bei einem Verkauf Steuer
//    ab, war ihr Verlusttopf leer und der Gewinn mindestens so hoch wie die
//    versteuerte Basis. Das fängt steuerfreie Ausschüttungen (Einlagekonto) und
//    unbekannte Einstände übertragener Stücke ab.
//  - Anrechenbare ausländische Quellensteuer mindert die geschätzte Steuer, nicht
//    den verbrauchten Freibetrag (BMF, Einzelfragen zur Abgeltungsteuer, Rz. 205 f.).
//  - Direkt gehaltene Kryptowerte laufen getrennt nach § 23 EStG: steuerfrei
//    nach einem Jahr, darunter Freigrenze 1.000 € im Jahr.
//
// Rein rechnend und ohne Serverabhängigkeiten, die Kurse für die Vorabpauschale
// reicht die Route herein. Sie liefert die Zahlen je Depot und Jahr bis vor den
// Freibetrag, den rechnet die Oberfläche selbst ein, damit eine Änderung am
// Freistellungsauftrag sofort sichtbar ist.
//
// Nicht enthalten: Mischfonds (15 %) und offene Immobilienfonds (60 %). Alles
// ist eine Schätzung aus den importierten Buchungen, maßgeblich bleibt die
// Abrechnung der Bank.

import { bookedAmount, costBasisKey, findSplitPairs, settleSplitBookings } from '@/lib/portfolio/costBasis'
import { cashFlowKind, orderCosts } from '@/lib/portfolio/cashFlows'

// ─── Einordnung ────────────────────────────────────────────────────────────

/** aktien = Aktientopf, allgemein = allgemeiner Topf, privat = § 23 (Krypto direkt) */
export type TaxPot = 'aktien' | 'allgemein' | 'privat'

export interface TaxClass {
  pot: TaxPot
  /** Teilfreistellung als Anteil (0,3 = 30 %), nur bei Fonds */
  exemption: number
  label: string
  /** Einordnung geschätzt (nur aus dem Namen oder unbekannt) */
  uncertain: boolean
  /** Investmentfonds (ETF, Fonds): Vorabpauschale. ETCs und Krypto-ETPs sind keine. */
  fund: boolean
}

/** Ergebnis von classifySecurity (lib/ai/depot/classify), hier nur als Form */
export interface SecurityClassLike {
  art: 'Aktie' | 'ETF' | 'Fonds' | 'Rohstoff' | 'Krypto'
  klasse: 'Aktien' | 'Anleihen' | 'Geldmarkt' | 'gehebelt' | null
  unsicher: boolean
}

// Gleiche Liste wie in classify.ts: Kryptowert gegen USD/EUR, also direkt gehalten
const CRYPTO_PAIR = /^(?:BTC|ETH|SOL|ADA|XRP|DOGE|DOT|LTC|BNB|AVAX|LINK|MATIC|POL|SHIB|UNI|ATOM|XLM|TRX|BCH|USDT|USDC|NEAR|APT|ARB|SUI)[-/]?(?:USD|EUR|USDT)$/

export const AKTIENFONDS_EXEMPTION = 0.3

// ETFs auf Immobilienaktien und REITs. REITs zählen nicht als Kapitalbeteiligung
// (§ 2 Abs. 8 InvStG), solche ETFs erreichen die Aktienquote in der Regel nicht
// und laufen bei der Bank ohne Teilfreistellung (HSBC FTSE EPRA NAREIT Developed:
// Steuer auf den vollen Gewinn).
const REAL_ESTATE_ETF_NAME = /\b(?:EPRA|NAREIT|REITs?|Real Estate|Property|Immobilien)\b/i

export function taxClassFor(symbol: string, security: SecurityClassLike | null | undefined, name?: string | null): TaxClass {
  if (!security) return { pot: 'aktien', exemption: 0, label: 'Aktie', uncertain: true, fund: false }
  const uncertain = security.unsicher
  switch (security.art) {
    case 'Krypto':
      // Krypto-ETPs rechnen die Banken als Kapitalertrag ab, direkt gehaltene
      // Kryptowerte sind private Veräußerungsgeschäfte
      return CRYPTO_PAIR.test(symbol.toUpperCase())
        ? { pot: 'privat', exemption: 0, label: 'Krypto', uncertain: false, fund: false }
        : { pot: 'allgemein', exemption: 0, label: 'Krypto-ETP', uncertain: false, fund: false }
    case 'Aktie':
      return { pot: 'aktien', exemption: 0, label: 'Aktie', uncertain, fund: false }
    case 'Rohstoff':
      return { pot: 'allgemein', exemption: 0, label: 'Rohstoff-ETC', uncertain, fund: false }
    case 'ETF':
    case 'Fonds': {
      const fund = security.art === 'ETF' ? 'ETF' : 'fonds'
      // Aktive Fonds können Mischfonds sein (15 %), das sehen wir nicht
      const fundUncertain = uncertain || security.art === 'Fonds'
      if (security.klasse === 'Anleihen') return { pot: 'allgemein', exemption: 0, label: `Anleihen-${fund}`, uncertain: fundUncertain, fund: true }
      if (security.klasse === 'Geldmarkt') return { pot: 'allgemein', exemption: 0, label: `Geldmarkt-${fund}`, uncertain: fundUncertain, fund: true }
      // Hebel-ETFs sind nicht immer Aktienfonds: lieber ohne Teilfreistellung
      if (security.klasse === 'gehebelt') return { pot: 'allgemein', exemption: 0, label: `Hebel-${fund}`, uncertain: true, fund: true }
      if (security.art === 'ETF' && name && REAL_ESTATE_ETF_NAME.test(name)) {
        return { pot: 'allgemein', exemption: 0, label: 'Immobilien-ETF', uncertain: true, fund: true }
      }
      return {
        pot: 'allgemein',
        exemption: AKTIENFONDS_EXEMPTION,
        label: security.art === 'ETF' ? 'Aktien-ETF' : 'Aktienfonds',
        uncertain: fundUncertain,
        fund: true,
      }
    }
  }
}

// ─── Vorabpauschale ────────────────────────────────────────────────────────

/**
 * Basiszins nach § 18 Abs. 4 InvStG in Prozent. Das BMF gibt ihn jeden Januar
 * für das laufende Jahr bekannt (2026: Schreiben vom 13.01.2026), gebraucht
 * wird er erst im Januar darauf. Fehlt ein Jahr, weist die Rechnung die
 * Vorabpauschale als nicht schätzbar aus, statt zu raten.
 */
const BASE_RATES: Record<number, number> = {
  2018: 0.87, 2019: 0.52, 2020: 0.07, 2021: -0.45, 2022: -0.05,
  2023: 2.55, 2024: 2.29, 2025: 2.53, 2026: 3.2,
}

/** null = für das Jahr noch nicht hinterlegt */
export function baseRate(year: number): number | null {
  return BASE_RATES[year] ?? null
}

/** Kurs eines Fonds zu Beginn und Ende des Kalenderjahres, in Euro je Anteil (heutige Stückelung) */
export interface FundYearPrice {
  start: number
  end: number
}

/**
 * Jahreskurse aus einer aufsteigend sortierten Kursreihe. Jahresanfang ist der
 * letzte Kurs des Vorjahres: Der Rücknahmepreis zum 31.12. ist der erste, der im
 * neuen Jahr festgesetzt wird, und so schließt ein Jahr an das nächste an. Fehlt
 * er (Fonds erst im Januar gelistet), der erste Kurs bis zum 10. Januar.
 * Jahresende ist der letzte Kurs ab dem 20. Dezember.
 */
export function yearPriceFrom(points: ReadonlyArray<{ date: string; close: number }>, year: number): FundYearPrice | null {
  let before: number | null = null
  let first: number | null = null
  let end: number | null = null
  for (const point of points) {
    if (!(point.close > 0)) continue
    if (point.date >= `${year - 1}-12-20` && point.date <= `${year - 1}-12-31`) before = point.close
    if (first === null && point.date >= `${year}-01-01` && point.date <= `${year}-01-10`) first = point.close
    if (point.date >= `${year}-12-20` && point.date <= `${year}-12-31`) end = point.close
  }
  const start = before ?? first
  return start !== null && end !== null ? { start, end } : null
}

/**
 * Vorabpauschale je Anteil für ein volles Jahr, vor Teilfreistellung: Basisertrag
 * (Kurs am Jahresanfang × 70 % des Basiszinses), höchstens der Wertzuwachs samt
 * Ausschüttungen, abzüglich der Ausschüttungen.
 */
export function advanceLumpSumPerShare(year: number, price: FundYearPrice, distributions: number): number {
  const rate = baseRate(year)
  if (rate === null || rate <= 0) return 0
  const baseReturn = price.start * (rate / 100) * 0.7
  const increase = price.end - price.start + distributions
  if (increase <= 0) return 0
  return Math.max(0, Math.min(baseReturn, increase) - distributions)
}

/** Vorabpauschale eines Fonds in einem Depot für ein Jahr */
export interface AdvanceLumpSum {
  portfolioId: string
  symbol: string
  name: string
  /** Jahr, für das sie anfällt. Sie gilt am ersten Werktag des Folgejahres als zugeflossen. */
  year: number
  /** Vor Teilfreistellung, null = Kurs oder Basiszins fehlt */
  amount: number | null
  /** Anteile zum Jahresende */
  quantity: number
}

// ─── Buchungen ─────────────────────────────────────────────────────────────

export interface TaxTransaction {
  id: string
  portfolio_id: string
  type: string
  symbol: string
  name?: string | null
  quantity: number | string | null
  price: number | string | null
  total_value: number | string | null
  fee: number | string | null
  date: string
  notes?: string | null
}

const POSITION_TYPES = new Set(['buy', 'sell', 'transfer_in', 'transfer_out'])
const EPS = 1e-6
/** Ein- und Ausbuchung desselben Papiers in zwei Depots gelten bis dahin als Depotübertrag */
const CROSS_DEPOT_TRANSFER_DAYS = 31
// Kennzeichen aus dem Scalable-Import, wie in costBasis
const RENAME_OUT_NOTE = /Kostenbasis übertragen|Aufgegliedert in/
const RENAME_IN_NOTE = /Einstandskurs übernommen/

const num = (value: number | string | null | undefined) => Number(value) || 0
const day = (tx: { date: string }) => String(tx.date).slice(0, 10)
const yearOf = (date: string) => Number(date.slice(0, 4))
const normSymbol = (symbol: string | null | undefined) => (symbol || '').trim().toUpperCase()

function isPosition(tx: TaxTransaction): boolean {
  const symbol = normSymbol(tx.symbol)
  return POSITION_TYPES.has(tx.type) && symbol !== '' && symbol !== 'CASH'
}

const isValueless = (tx: TaxTransaction) => !(num(tx.total_value) > 0) && !(num(tx.price) > 0)
const isRenameOut = (tx: TaxTransaction) => tx.type === 'transfer_out' && isValueless(tx) && RENAME_OUT_NOTE.test(tx.notes || '')
const isRenameIn = (tx: TaxTransaction) => tx.type === 'transfer_in' && RENAME_IN_NOTE.test(tx.notes || '')

function daysBetween(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
}

/** Steuer aus der Notiz: "Steuern: 4.50€" (Scalable), "Steuer 4.50€" (Trade Republic), "Steuern 4.50€" (Trading 212) */
export function noteTax(notes: string | null | undefined): number {
  const match = (notes || '').match(/(?:^|· )Steuern?:? ([\d.]+) ?€/)
  return match ? num(match[1]) : 0
}

/**
 * Quellensteuer aus Trading-212-Notizen ("WHT 1.23") in Euro. Sie steht in der
 * Währung der Dividende, der Kurs dazu in derselben Notiz ("@ FX 1.0850",
 * Fremdwährung je Euro).
 */
export function noteWithholding(notes: string | null | undefined): number {
  const text = notes || ''
  const wht = text.match(/· WHT ([\d.]+)/)
  if (!wht) return 0
  const amount = num(wht[1])
  const fx = num(text.match(/@ FX ([\d.]+)/)?.[1])
  return fx > 0 ? amount / fx : amount
}

// Zinsen auf Guthaben: Scalable "Zinsen", Trade Republic "Zinsgutschrift"/"Interest payment"
const INTEREST_NOTE = /^(?:zinsen|zinsgutschrift|interest payment)\b/i
const INTEREST_NAME = /^(?:zinsen|interest( on cash)?)$/i

function isInterestCredit(tx: TaxTransaction): boolean {
  if (tx.type !== 'cash_deposit') return false
  return INTEREST_NOTE.test((tx.notes || '').trim()) || INTEREST_NAME.test((tx.name || '').trim())
}

// ─── FIFO ──────────────────────────────────────────────────────────────────

interface Lot {
  quantity: number
  /** Einstand je Stück inkl. Kaufgebühren, null = unbekannt */
  unitCost: number | null
  /** Anschaffungstag (bei Depotüberträgen der ursprüngliche) */
  acquired: string
  /** Schon versteuerte Vorabpauschale je Stück, vor Teilfreistellung */
  advance: number
}

export interface SalePart {
  quantity: number
  /** null = Einstand unbekannt */
  cost: number | null
  proceeds: number
  acquired: string
  /** Schon versteuerte Vorabpauschale auf diese Stücke, mindert den Gewinn */
  advance: number
}

export interface TaxSale {
  id: string
  portfolioId: string
  symbol: string
  name: string
  date: string
  parts: SalePart[]
  /** Verkaufte Stücke ohne Kauf in den Buchungen */
  unmatched: number
  /** Von der Bank beim Verkauf einbehaltene Steuer */
  bankTax: number
  /** Von der Bank beim Verkauf erstattete Steuer (Verlust gegen schon versteuerte Gewinne) */
  bankRefund: number
}

export interface OpenLot {
  portfolioId: string
  symbol: string
  name: string
  quantity: number
  unitCost: number | null
  acquired: string
}

interface TransferStash {
  key: string
  portfolioId: string
  symbol: string
  date: string
  quantity: number
  lots: Lot[]
}

function takeLots(queue: Lot[], wanted: number): { taken: Lot[]; missing: number } {
  const taken: Lot[] = []
  let rest = wanted
  while (rest > EPS && queue.length > 0) {
    const lot = queue[0]
    if (lot.quantity <= rest + EPS) {
      taken.push({ ...lot })
      rest -= lot.quantity
      queue.shift()
    } else {
      taken.push({ ...lot, quantity: rest })
      lot.quantity -= rest
      rest = 0
    }
  }
  return { taken, missing: rest > EPS ? rest : 0 }
}

const lotsQuantity = (lots: Lot[]) => lots.reduce((sum, lot) => sum + lot.quantity, 0)

/** Stücke umrechnen, Einstand bleibt (Umbenennung mit anderer Stückzahl) */
function scaleLots(lots: Lot[], quantity: number): Lot[] {
  const held = lotsQuantity(lots)
  if (!(held > EPS)) return []
  const ratio = quantity / held
  return lots.map(lot => ({
    quantity: lot.quantity * ratio,
    unitCost: lot.unitCost === null ? null : lot.unitCost / ratio,
    acquired: lot.acquired,
    advance: lot.advance / ratio,
  }))
}

// Scalable nennt die Erstattung am Verkauf ("Steuererstattung: 4.50€")
const REFUND_NOTE = /(?:^|· )Steuererstattung: ([\d.]+) ?€/

export interface FifoOptions {
  /**
   * Kurse eines Fonds im Jahr für die Vorabpauschale. undefined = kein Fonds,
   * null = Fonds ohne Kurs (nicht schätzbar).
   */
  fundYear?: (symbol: string, year: number) => FundYearPrice | null | undefined
  /** Letztes Jahr, für das die Vorabpauschale gerechnet wird */
  advanceThroughYear?: number
}

/** Stückzahl-Verhältnis eines Split-Paars (neu je alt) */
interface SplitRatio {
  key: string
  date: string
  ratio: number
}

export interface FifoResult {
  sales: TaxSale[]
  open: OpenLot[]
  advances: AdvanceLumpSum[]
}

/**
 * Geht die Buchungen je Depot und Papier nach FIFO durch. Splits, Umbenennungen,
 * Umzüge im selben Depot und Depotüberträge behalten den ursprünglichen
 * Anschaffungstag und Einstand, wie es die Bank beim Übertrag tut.
 *
 * Mit fundYear rechnet der Lauf zu jedem Jahresende die Vorabpauschale der
 * gehaltenen Fondsanteile und merkt sie je Stück, damit ein späterer Verkauf sie
 * abziehen kann.
 */
export function walkFifo(transactions: readonly TaxTransaction[], options?: FifoOptions): FifoResult {
  if (!options?.fundYear) return walk(transactions, undefined, [])
  // Die Kurse stehen in heutiger Stückelung. Für Bestände vor einem Split-Paar
  // braucht die Vorabpauschale dessen Verhältnis, das erst der Lauf selbst ergibt.
  const { splits } = walk(transactions, undefined, [])
  return walk(transactions, options, splits)
}

function walk(
  transactions: readonly TaxTransaction[],
  options: FifoOptions | undefined,
  laterSplits: readonly SplitRatio[],
): FifoResult & { splits: SplitRatio[] } {
  const relevant = settleSplitBookings(transactions.filter(isPosition) as TaxTransaction[])
  const splitPairs = findSplitPairs(relevant)
  const fundYear = options?.fundYear
  const lastAdvanceYear = fundYear ? options?.advanceThroughYear ?? -Infinity : -Infinity
  // Ausschüttungen zählen für die Vorabpauschale je Anteil
  const payouts = fundYear
    ? transactions.filter(tx => tx.type === 'dividend' && normSymbol(tx.symbol) !== '' && normSymbol(tx.symbol) !== 'CASH')
    : []

  // Split-Paare je Papier und Tag zusammengefasst: alte Stücke aus, neue ein
  const splitGroups = new Map<string, { out: number; in: number }>()
  for (const tx of splitPairs) {
    const groupKey = `${costBasisKey(tx)}|${day(tx)}`
    const group = splitGroups.get(groupKey) ?? { out: 0, in: 0 }
    if (tx.type === 'transfer_in') group.in += num(tx.quantity)
    else group.out += num(tx.quantity)
    splitGroups.set(groupKey, group)
  }

  // Ausschüttungen vor den Käufen desselben Tages: Sie gehören zum Bestand davor
  const rank = (tx: TaxTransaction) =>
    tx.type === 'dividend' ? -2 : isRenameOut(tx) ? -1 : tx.type === 'buy' || tx.type === 'transfer_in' ? 0 : tx.type === 'sell' ? 1 : 2
  const timeline = [...relevant, ...payouts].sort((a, b) => day(a).localeCompare(day(b)) || rank(a) - rank(b))

  const queues = new Map<string, Lot[]>()
  const names = new Map<string, string>()
  const stash: TransferStash[] = []
  const renameStash = new Map<string, Lot[][]>()
  const doneSplits = new Set<string>()
  const sales: TaxSale[] = []
  const splits: SplitRatio[] = []
  const advances: AdvanceLumpSum[] = []
  // Ausschüttungen je Anteil (heutige Stückelung) je Papier und Jahr
  const distributions = new Map<string, number>()

  /** Heutige Stücke je Stück am Stichtag: Produkt der Split-Paare danach */
  const unitsFactor = (key: string, date: string) =>
    laterSplits.reduce((factor, split) => (split.key === key && split.date > date ? factor * split.ratio : factor), 1)

  const closeYear = (year: number) => {
    if (!fundYear || year > lastAdvanceYear) return
    const rate = baseRate(year)
    // Negativer Basiszins (2021, 2022): keine Vorabpauschale
    if (rate !== null && rate <= 0) return
    for (const [key, queue] of queues) {
      const held = lotsQuantity(queue)
      if (!(held > EPS)) continue
      const [portfolioId, symbol] = key.split('|')
      const price = fundYear(symbol, year)
      if (price === undefined) continue
      const entry = { portfolioId, symbol, name: names.get(key) || symbol, year, quantity: held }
      if (price === null || rate === null) {
        advances.push({ ...entry, amount: null })
        continue
      }
      const perShare = advanceLumpSumPerShare(year, price, distributions.get(`${key}|${year}`) ?? 0) * unitsFactor(key, `${year}-12-31`)
      if (!(perShare > 0)) continue
      let amount = 0
      for (const lot of queue) {
        // Im Jahr des Kaufs ein Zwölftel weniger je vollem Monat vor dem Kaufmonat
        const months = yearOf(lot.acquired) === year ? 13 - Number(lot.acquired.slice(5, 7)) : 12
        if (!(months >= 1 && months <= 12)) continue
        const lotAdvance = (perShare * months) / 12
        lot.advance += lotAdvance
        amount += lotAdvance * lot.quantity
      }
      if (amount > 0.005) advances.push({ ...entry, amount })
    }
  }
  let openYear: number | null = null

  for (const tx of timeline) {
    const txYear = yearOf(day(tx))
    if (openYear === null) openYear = txYear
    while (openYear < txYear) closeYear(openYear++)

    const key = costBasisKey(tx)
    const symbol = normSymbol(tx.symbol)
    if (tx.name) names.set(key, tx.name)
    let queue = queues.get(key)
    if (!queue) {
      queue = []
      queues.set(key, queue)
    }

    if (tx.type === 'dividend') {
      const held = lotsQuantity(queue)
      if (held > EPS) {
        const gross = bookedAmount(tx) + noteTax(tx.notes) + noteWithholding(tx.notes)
        const distKey = `${key}|${txYear}`
        distributions.set(distKey, (distributions.get(distKey) ?? 0) + gross / (held * unitsFactor(key, day(tx))))
      }
      continue
    }

    const quantity = num(tx.quantity)
    if (!(quantity > 0)) continue

    if (splitPairs.has(tx)) {
      const groupKey = `${key}|${day(tx)}`
      if (doneSplits.has(groupKey)) continue
      doneSplits.add(groupKey)
      const group = splitGroups.get(groupKey)!
      const held = lotsQuantity(queue)
      const after = held - group.out + group.in
      if (held > EPS && after > EPS) {
        const scaled = scaleLots(queue, after)
        queue.splice(0, queue.length, ...scaled)
        splits.push({ key, date: day(tx), ratio: after / held })
      } else if (after > EPS) {
        queue.push({ quantity: after, unitCost: null, acquired: day(tx), advance: 0 })
      }
      continue
    }

    if (tx.type === 'buy') {
      const amount = bookedAmount(tx)
      // Kaufgebühren und Steuern beim Kauf (Finanztransaktionssteuer) gehören zum Einstand
      const unitCost = amount > 0 ? (amount + Math.abs(num(tx.fee))) / quantity : null
      queue.push({ quantity, unitCost, acquired: day(tx), advance: 0 })
      continue
    }

    if (tx.type === 'transfer_in') {
      const renameKey = `${tx.portfolio_id}|${day(tx)}`
      const renamed = isRenameIn(tx) ? renameStash.get(renameKey) : undefined
      if (renamed?.length === 1) {
        queue.push(...scaleLots(renamed[0], quantity))
        renameStash.delete(renameKey)
        continue
      }
      // Rückübertrag ins selbe Depot, sonst Übertrag aus einem anderen Depot
      // mit gleicher Stückzahl kurz davor oder danach
      let source = stash.find(entry => entry.key === key && entry.date <= day(tx) && lotsQuantity(entry.lots) > EPS)
      if (!source) {
        source = stash.find(entry =>
          entry.portfolioId !== tx.portfolio_id &&
          entry.symbol === symbol &&
          lotsQuantity(entry.lots) > EPS &&
          daysBetween(entry.date, day(tx)) <= CROSS_DEPOT_TRANSFER_DAYS &&
          Math.abs(entry.quantity - quantity) <= Math.max(EPS, quantity * 0.001),
        )
      }
      if (source) {
        const { taken, missing } = takeLots(source.lots, quantity)
        queue.push(...taken)
        if (missing > EPS) {
          const amount = bookedAmount(tx)
          queue.push({ quantity: missing, unitCost: amount > 0 ? amount / quantity : null, acquired: day(tx), advance: 0 })
        }
        continue
      }
      const amount = bookedAmount(tx)
      queue.push({ quantity, unitCost: amount > 0 ? amount / quantity : null, acquired: day(tx), advance: 0 })
      continue
    }

    const { taken, missing } = takeLots(queue, quantity)

    if (tx.type === 'sell') {
      // Erlös nach Verkaufsgebühren. Einbehaltene Steuer steckt beim Import mit
      // in fee, mindert den Gewinn aber nicht.
      const proceedsTotal = bookedAmount(tx) - orderCosts(tx).fee
      const perShare = proceedsTotal / quantity
      sales.push({
        id: tx.id,
        portfolioId: tx.portfolio_id,
        symbol,
        name: tx.name || names.get(key) || symbol,
        date: day(tx),
        parts: taken.map(lot => ({
          quantity: lot.quantity,
          cost: lot.unitCost === null ? null : lot.unitCost * lot.quantity,
          proceeds: perShare * lot.quantity,
          acquired: lot.acquired,
          advance: lot.advance * lot.quantity,
        })),
        unmatched: missing,
        bankTax: orderCosts(tx).tax,
        bankRefund: num((tx.notes || '').match(REFUND_NOTE)?.[1]),
      })
      continue
    }

    // transfer_out: Depotübertrag oder Umbenennung, keine Veräußerung
    if (isRenameOut(tx)) {
      const renameKey = `${tx.portfolio_id}|${day(tx)}`
      renameStash.set(renameKey, [...(renameStash.get(renameKey) || []), taken])
    } else if (taken.length > 0) {
      stash.push({ key, portfolioId: tx.portfolio_id, symbol, date: day(tx), quantity, lots: taken })
    }
  }
  // Jahre nach der letzten Buchung: Der Bestand läuft weiter
  if (openYear !== null) while (openYear <= lastAdvanceYear) closeYear(openYear++)

  const open: OpenLot[] = []
  for (const [key, queue] of queues) {
    const [portfolioId, symbol] = key.split('|')
    for (const lot of queue) {
      if (lot.quantity <= EPS) continue
      open.push({ portfolioId, symbol, name: names.get(key) || symbol, quantity: lot.quantity, unitCost: lot.unitCost, acquired: lot.acquired })
    }
  }
  return { sales, open, advances, splits }
}

// ─── Jahreswerte je Depot ─────────────────────────────────────────────────

/** Ab dem Tag ist ein privates Veräußerungsgeschäft steuerfrei (mehr als ein Jahr gehalten) */
export function taxFreeFrom(acquired: string): string {
  const date = new Date(`${acquired}T00:00:00Z`)
  date.setUTCFullYear(date.getUTCFullYear() + 1)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

/** Bestandsschutz: Aktien vor 2009 gekauft sind beim Verkauf steuerfrei */
const ABGELTUNGSTEUER_START = '2009-01-01'

export interface DepotTaxYear {
  portfolioId: string
  year: number
  /** Aktienveräußerungen, positiv */
  stockGains: number
  stockLosses: number
  /** Fonds (nach Teilfreistellung) und sonstige Wertpapiere, positiv */
  otherGains: number
  otherLosses: number
  /** Dividenden und Ausschüttungen brutto nach Teilfreistellung */
  dividends: number
  interest: number
  /** Vorabpauschale für das Vorjahr, nach Teilfreistellung */
  advanceLumpSum: number
  /**
   * Abgleich mit den Steuerabzügen der Bank (Aktien bzw. Rest): versteuerte
   * Basis über unserem Gewinn, Erstattung über unserem Verlust, Verlusttopf
   * laut Bank schon leer. Erhöht (oder senkt) die Erträge.
   */
  bankAdjustStock: number
  bankAdjustOther: number
  /** Anrechenbare ausländische Quellensteuer, mindert die Steuer */
  foreignTax: number
  /** Durch Teilfreistellung steuerfrei (Gewinne und Erträge, abzüglich Verluste) */
  exempted: number
  /** Aktien-Altbestand vor 2009, steuerfrei */
  grandfathered: number
  /** § 23: Gewinn innerhalb der Haltefrist (Gewinne minus Verluste) */
  privateShortTerm: number
  /** § 23: Gewinn nach Ablauf der Haltefrist, steuerfrei */
  privateLongTerm: number
  /** Verlusttöpfe zu Jahresbeginn */
  carryInStock: number
  carryInOther: number
  /** Nach Verrechnung, vor Freibetrag */
  taxableBeforeAllowance: number
  /** Davon Aktiengewinne (für die Verlustbescheinigung anderer Banken) */
  taxableStockPart: number
  /** Verlusttöpfe zum Jahresende */
  carryOutStock: number
  carryOutOther: number
  /** Steuern laut Bank (Saldo aus Abzügen und Erstattungen, inkl. Quellensteuer) */
  withheld: number
  sales: number
  /** Verkäufe, bei denen Kauf oder Einstand fehlt (Gewinn unvollständig) */
  incompleteSales: number
}

function emptyYear(portfolioId: string, year: number): DepotTaxYear {
  return {
    portfolioId, year,
    stockGains: 0, stockLosses: 0, otherGains: 0, otherLosses: 0, dividends: 0, interest: 0,
    advanceLumpSum: 0, bankAdjustStock: 0, bankAdjustOther: 0, foreignTax: 0,
    exempted: 0, grandfathered: 0, privateShortTerm: 0, privateLongTerm: 0,
    carryInStock: 0, carryInOther: 0, taxableBeforeAllowance: 0, taxableStockPart: 0,
    carryOutStock: 0, carryOutOther: 0, withheld: 0, sales: 0, incompleteSales: 0,
  }
}

export interface PrivateLot extends OpenLot {
  taxFreeFrom: string
}

export interface TaxReport {
  years: number[]
  rows: DepotTaxYear[]
  /** Offene, direkt gehaltene Kryptowerte mit Ende der Haltefrist */
  privateLots: PrivateLot[]
  /** Verkäufe im Jahr je Depot, für die Detailansicht */
  sales: TaxReportSale[]
  /** Vorabpauschalen je Fonds, im Jahr des Zuflusses */
  advances: TaxReportAdvance[]
}

export interface TaxReportAdvance {
  portfolioId: string
  /** Jahr, in dem sie als Ertrag zählt (erster Werktag) */
  year: number
  /** Jahr, für das sie anfällt */
  forYear: number
  symbol: string
  name: string
  /** Vor Teilfreistellung, null = Kurs oder Basiszins fehlt */
  amount: number | null
  /** Nach Teilfreistellung */
  taxable: number | null
}

export interface TaxReportSale {
  id: string
  portfolioId: string
  year: number
  date: string
  symbol: string
  name: string
  label: string
  pot: TaxPot
  /** Gewinn vor Teilfreistellung, null = unvollständig */
  gain: number | null
  /** Steuerlich angesetzt (nach Teilfreistellung, ohne Altbestand), null = unvollständig */
  taxableGain: number | null
  /** Steuerlicher Wert aus dem Steuerabzug oder der Erstattung der Bank übernommen */
  bankAligned: boolean
}

export interface TaxReportOptions {
  /** Kurse je Fonds und Jahr für die Vorabpauschale (null = fehlt). Ohne Angabe wird keine gerechnet. */
  fundYear?: (symbol: string, year: number) => FundYearPrice | null
  /** Kirchensteuer laut Einstellungen: Aus dem Steuerabzug der Bank wird damit die versteuerte Basis */
  churchTax?: 0 | 8 | 9
}

/** So lange nach einem Depotübertrag kann der Verlusttopf noch unterwegs sein */
const POT_TRANSFER_DAYS = 60
/** Ab so vielen Einbuchungen an einem Tag gilt es als Übertrag eines ganzen Depots */
const DEPOT_TRANSFER_POSITIONS = 3

/** Ab dieser Abweichung gilt der Steuerabzug der Bank statt unserer Zahl (Rundung, nicht gesetzte Kirchensteuer) */
const bankTolerance = (base: number) => Math.max(1, Math.abs(base) * 0.07)

// Notiz, die nur aus dem Importvermerk besteht ("CSV-Import (Scalable Capital)")
const BARE_IMPORT_NOTE = /^(?:[A-Za-zÄÖÜäöü]{2,6}-Import(?: \([^)]*\))?)?$/

/**
 * Zurückgebuchte Dividenden, bei denen die Rückbuchung keinen Bezug zum Papier
 * trägt: Scalable bucht eine Ausschüttung mit falscher Quellensteuer netto
 * wieder aus (ohne Namen, ohne ISIN) und danach neu ein. Ohne diese Zuordnung
 * zählte sie doppelt. Erkannt wird nur die namenlose Auszahlung in genau der
 * Nettohöhe einer Dividende desselben Depots aus den Tagen davor.
 */
function findReversedDividends(transactions: readonly TaxTransaction[]): { dividends: Set<TaxTransaction>; reversals: Set<TaxTransaction> } {
  const dividends = new Set<TaxTransaction>()
  const reversals = new Set<TaxTransaction>()
  const byDepot = new Map<string, TaxTransaction[]>()
  for (const tx of transactions) {
    if (tx.type !== 'dividend' || !tx.portfolio_id) continue
    byDepot.set(tx.portfolio_id, [...(byDepot.get(tx.portfolio_id) || []), tx])
  }
  for (const tx of transactions) {
    if (tx.type !== 'cash_withdrawal' || !tx.portfolio_id) continue
    const symbol = normSymbol(tx.symbol)
    if ((symbol !== '' && symbol !== 'CASH') || (tx.name || '').trim() !== '') continue
    if (!BARE_IMPORT_NOTE.test((tx.notes || '').trim())) continue
    const amount = bookedAmount(tx)
    if (!(amount > 0)) continue
    let match: TaxTransaction | null = null
    for (const dividend of byDepot.get(tx.portfolio_id) || []) {
      if (dividends.has(dividend) || day(dividend) > day(tx)) continue
      if (daysBetween(day(dividend), day(tx)) > 5 || Math.abs(bookedAmount(dividend) - amount) > 0.005) continue
      if (!match || day(dividend) > day(match)) match = dividend
    }
    if (match) {
      dividends.add(match)
      reversals.add(tx)
    }
  }
  return { dividends, reversals }
}

/** Anrechenbar sind nach den meisten Doppelbesteuerungsabkommen höchstens 15 % */
const FOREIGN_TAX_CAP = 0.15

type DividendTaxPattern = 'none' | 'foreign' | 'foreign+german' | 'german' | 'unclear'

/**
 * Was der Steuerabzug einer Dividende ist, aus seinem Anteil am Bruttobetrag:
 * nur Quellensteuer (15 %, der Freistellungsauftrag deckt den Rest), Quellensteuer
 * plus deutsche Reststeuer (25,55 %) oder nur deutsche Steuer (26,375 %). Die
 * Notiz nennt nur die Summe. Bei kleinen Beträgen liegen die Sätze innerhalb der
 * Rundung beieinander, das bleibt "unclear".
 */
function dividendTaxPattern(gross: number, tax: number, churchTax: 0 | 8 | 9): DividendTaxPattern {
  if (!(gross > 0) || tax < 0.005) return 'none'
  const k = churchTax / 100
  const german = capitalGainsTaxRate(churchTax)
  const mixed = FOREIGN_TAX_CAP + (0.4 / (4 + k)) * (1 + 0.055 + k)
  const tolerance = Math.max(0.004, 0.015 / gross)
  const share = tax / gross
  if (Math.abs(share - FOREIGN_TAX_CAP) <= tolerance) return 'foreign'
  const nearMixed = Math.abs(share - mixed) <= tolerance
  const nearGerman = Math.abs(share - german) <= tolerance
  if (nearMixed && !nearGerman) return 'foreign+german'
  if (nearGerman && !nearMixed) return 'german'
  return 'unclear'
}

/**
 * Jahreswerte je Depot bis einschließlich throughYear. Die Verlusttöpfe laufen
 * von Jahr zu Jahr weiter, wie bei der Bank ohne Verlustbescheinigung.
 */
export function computeTaxReport(
  transactions: readonly TaxTransaction[],
  classOf: (symbol: string) => TaxClass,
  portfolioIds: readonly string[],
  throughYear: number,
  options: TaxReportOptions = {},
): TaxReport {
  const churchTax = options.churchTax ?? 0
  const rate = capitalGainsTaxRate(churchTax)
  const priceOf = options.fundYear
  const { sales, open, advances } = walkFifo(
    transactions,
    priceOf
      ? {
          // Die Vorabpauschale eines Jahres steht erst nach dessen Ende fest
          advanceThroughYear: throughYear - 1,
          fundYear: (symbol, year) => (classOf(symbol).fund ? priceOf(symbol, year) : undefined),
        }
      : undefined,
  )
  const rows = new Map<string, DepotTaxYear>()
  const rowFor = (portfolioId: string, year: number) => {
    const key = `${portfolioId}|${year}`
    let row = rows.get(key)
    if (!row) {
      row = emptyYear(portfolioId, year)
      rows.set(key, row)
    }
    return row
  }

  // Erträge in zeitlicher Folge je Depot und Jahr. Die Summe reicht für die
  // Verrechnung, die Folge braucht nur der Abgleich mit der Bank: Zieht sie bei
  // einem Verkauf Steuer ab (floor), war ihr Verlusttopf in dem Moment leer.
  interface Flow {
    date: string
    pot: 'aktien' | 'allgemein'
    amount: number
    /** Versteuerte Basis laut Steuerabzug der Bank bei diesem Verkauf */
    floor?: number
  }
  const flows = new Map<string, Flow[]>()
  const addFlow = (portfolioId: string, year: number, flow: Flow) => {
    const key = `${portfolioId}|${year}`
    flows.set(key, [...(flows.get(key) || []), flow])
  }

  let firstYear = throughYear
  for (const tx of transactions) {
    const year = yearOf(day(tx))
    if (year > 1990 && year < firstYear) firstYear = year
  }

  // Verkäufe: erst je Verkauf rechnen, dann mit den Steuerabzügen der Bank abgleichen
  interface SaleResult {
    sale: TaxSale
    year: number
    cls: TaxClass
    gain: number
    taxableGain: number
    costless: boolean
    bankAligned: boolean
    floor?: number
  }
  const saleResults: SaleResult[] = []
  for (const sale of sales) {
    const year = yearOf(sale.date)
    if (year > throughYear) continue
    const cls = classOf(sale.symbol)
    const row = rowFor(sale.portfolioId, year)
    row.sales += 1
    const incomplete = sale.unmatched > EPS || sale.parts.some(part => part.cost === null)
    if (incomplete) row.incompleteSales += 1

    let gain = 0
    let taxableGain = 0
    for (const part of sale.parts) {
      if (part.cost === null) continue
      const partGain = part.proceeds - part.cost
      gain += partGain
      if (cls.pot === 'privat') {
        if (sale.date >= taxFreeFrom(part.acquired)) row.privateLongTerm += partGain
        else {
          row.privateShortTerm += partGain
          taxableGain += partGain
        }
      } else if (cls.pot === 'aktien') {
        if (part.acquired < ABGELTUNGSTEUER_START) {
          row.grandfathered += partGain
          continue
        }
        taxableGain += partGain
        if (partGain >= 0) row.stockGains += partGain
        else row.stockLosses -= partGain
      } else {
        // Schon versteuerte Vorabpauschalen mindern den Gewinn (§ 19 InvStG)
        const base = partGain - part.advance
        const taxable = base * (1 - cls.exemption)
        row.exempted += base - taxable
        taxableGain += taxable
        if (taxable >= 0) row.otherGains += taxable
        else row.otherLosses -= taxable
      }
    }
    saleResults.push({
      sale, year, cls, gain, taxableGain,
      costless: incomplete && sale.parts.every(part => part.cost === null),
      bankAligned: false,
    })
  }

  // Abgleich mit der Bank: Ihr Steuerabzug nennt die versteuerte Basis. Liegt
  // sie über unserem Gewinn (steuerfreie Ausschüttung hat den Einstand gesenkt,
  // Einstand übertragener Stücke unbekannt, Fonds ohne Teilfreistellung), gilt
  // sie, entsprechend die Erstattung bei einem Verlust. Verkäufe desselben
  // Papiers am selben Tag zählen zusammen: Welche Stücke in welche Order
  // gingen, kann bei der Bank anders liegen als in unserer Reihenfolge.
  const saleGroups = new Map<string, SaleResult[]>()
  for (const result of saleResults) {
    if (result.cls.pot === 'privat') continue
    const key = `${result.sale.portfolioId}|${result.sale.symbol}|${result.sale.date}`
    saleGroups.set(key, [...(saleGroups.get(key) || []), result])
  }
  for (const group of saleGroups.values()) {
    const taxed = group.reduce((sum, result) => sum + result.sale.bankTax, 0) / rate
    const refunded = group.reduce((sum, result) => sum + result.sale.bankRefund, 0) / rate
    if (!(taxed > 0) && !(refunded > 0)) continue
    const ours = group.reduce((sum, result) => sum + result.taxableGain, 0)
    const bank = taxed - refunded
    let target: number | null = null
    if (bank > 0 && ours < bank - bankTolerance(bank)) target = bank
    else if (bank < 0 && ours > bank + bankTolerance(bank)) target = bank
    const last = group[group.length - 1]
    if (target !== null) {
      const row = rowFor(last.sale.portfolioId, last.year)
      if (last.cls.pot === 'aktien') row.bankAdjustStock += target - ours
      else row.bankAdjustOther += target - ours
      last.taxableGain += target - ours
      for (const result of group) result.bankAligned = true
    }
    if (bank > 0) last.floor = bank
  }

  const reportSales: TaxReportSale[] = []
  for (const result of saleResults) {
    const { sale, year, cls } = result
    if (cls.pot !== 'privat') {
      addFlow(sale.portfolioId, year, { date: sale.date, pot: cls.pot, amount: result.taxableGain, floor: result.floor })
    }
    reportSales.push({
      id: sale.id,
      portfolioId: sale.portfolioId,
      year,
      date: sale.date,
      symbol: sale.symbol,
      name: sale.name,
      label: cls.label,
      pot: cls.pot,
      gain: result.costless ? null : result.gain,
      taxableGain: result.costless && !result.bankAligned ? null : result.taxableGain,
      bankAligned: result.bankAligned,
    })
  }

  // Vorabpauschale: Ertrag am ersten Werktag des Folgejahres
  const reportAdvances: TaxReportAdvance[] = []
  for (const advance of advances) {
    const year = advance.year + 1
    if (year > throughYear) continue
    const cls = classOf(advance.symbol)
    const taxable = advance.amount === null ? null : advance.amount * (1 - cls.exemption)
    reportAdvances.push({
      portfolioId: advance.portfolioId,
      year,
      forYear: advance.year,
      symbol: advance.symbol,
      name: advance.name,
      amount: advance.amount,
      taxable,
    })
    if (advance.amount === null || taxable === null) continue
    const row = rowFor(advance.portfolioId, year)
    row.advanceLumpSum += taxable
    row.exempted += advance.amount - taxable
    addFlow(advance.portfolioId, year, { date: `${year}-01-02`, pot: 'allgemein', amount: taxable })
  }

  const reversed = findReversedDividends(transactions)

  // Welche Papiere führen ausländische Quellensteuer? Für Dividenden, deren
  // Steuerabzug allein nicht eindeutig ist (Rundung bei kleinen Beträgen).
  const grossOf = (tx: TaxTransaction) => bookedAmount(tx) + noteTax(tx.notes) + noteWithholding(tx.notes)
  const foreignEvidence = new Map<string, { foreign: boolean; german: boolean }>()
  for (const tx of transactions) {
    if (tx.type !== 'dividend' || reversed.dividends.has(tx)) continue
    const pattern = dividendTaxPattern(grossOf(tx), noteTax(tx.notes), churchTax)
    const key = costBasisKey(tx)
    const evidence = foreignEvidence.get(key) ?? { foreign: false, german: false }
    if (pattern === 'foreign' || pattern === 'foreign+german') evidence.foreign = true
    if (pattern === 'german') evidence.german = true
    foreignEvidence.set(key, evidence)
  }
  /** Anrechenbare ausländische Quellensteuer einer Dividende */
  const foreignTaxOf = (tx: TaxTransaction, cls: TaxClass): number => {
    const gross = grossOf(tx)
    const cap = gross * FOREIGN_TAX_CAP
    // Trading 212 weist sie eigens aus
    const explicit = noteWithholding(tx.notes)
    if (explicit > 0) return Math.min(explicit, cap)
    // Die Quellensteuer eines Fonds ist für den Anleger nicht anrechenbar
    if (cls.fund) return 0
    const tax = noteTax(tx.notes)
    switch (dividendTaxPattern(gross, tax, churchTax)) {
      case 'foreign': return Math.min(tax, cap)
      case 'foreign+german': return cap
      case 'unclear': {
        const evidence = foreignEvidence.get(costBasisKey(tx))
        return evidence?.foreign && !evidence.german && tax >= cap - 0.015 ? Math.min(tax, cap) : 0
      }
      default: return 0
    }
  }

  for (const tx of transactions) {
    const date = day(tx)
    const year = yearOf(date)
    if (year > throughYear || !tx.portfolio_id) continue

    if (tx.type === 'dividend') {
      if (reversed.dividends.has(tx)) continue
      const cls = classOf(normSymbol(tx.symbol))
      const net = bookedAmount(tx)
      const taxes = noteTax(tx.notes) + noteWithholding(tx.notes)
      const gross = net + taxes
      const row = rowFor(tx.portfolio_id, year)
      const taxable = gross * (1 - cls.exemption)
      row.dividends += taxable
      row.exempted += gross - taxable
      row.withheld += taxes
      row.foreignTax += foreignTaxOf(tx, cls)
      addFlow(tx.portfolio_id, year, { date, pot: 'allgemein', amount: taxable })
      continue
    }

    if (tx.type === 'sell') {
      const tax = orderCosts(tx).tax
      if (tax > 0) rowFor(tx.portfolio_id, year).withheld += tax
      continue
    }

    if (tx.type !== 'cash_deposit' && tx.type !== 'cash_withdrawal') continue
    if (reversed.reversals.has(tx)) continue
    const amount = bookedAmount(tx)

    if (isInterestCredit(tx)) {
      // Scalable bucht Zinsen netto ("Steuern: 0.13€"), Trade Republic brutto
      // mit eigener Steuerzeile ("Steuer 0.13€" nur als Hinweis)
      const scalableTax = /(?:^|· )Steuern: [\d.]+ ?€/.test(tx.notes || '') ? noteTax(tx.notes) : 0
      const row = rowFor(tx.portfolio_id, year)
      row.interest += amount + scalableTax
      row.withheld += scalableTax
      addFlow(tx.portfolio_id, year, { date, pot: 'allgemein', amount: amount + scalableTax })
      continue
    }

    const kind = cashFlowKind(tx)
    if (kind === 'tax') {
      rowFor(tx.portfolio_id, year).withheld += tx.type === 'cash_withdrawal' ? amount : -amount
    } else if (kind === 'dividend_correction') {
      // Zurückgebuchte Dividende mindert die Erträge
      const cls = classOf(normSymbol(tx.symbol))
      const row = rowFor(tx.portfolio_id, year)
      row.dividends -= amount * (1 - cls.exemption)
      row.exempted -= amount * cls.exemption
      addFlow(tx.portfolio_id, year, { date, pot: 'allgemein', amount: -amount * (1 - cls.exemption) })
    }
  }

  // Nach dem Übertrag eines ganzen Depots kommen die Verlusttöpfe mit Verzögerung
  // bei der neuen Bank an. Ein Steuerabzug in dieser Zeit belegt keinen leeren
  // Topf (Scalable, Umzug der Verwahrstelle im Dezember 2025: Steuer auf einen
  // Kleingewinn trotz Verlusttopf, im Januar war der Topf wieder da). Einzelne
  // übertragene Positionen bringen keinen Topf mit.
  const transfersPerDay = new Map<string, number>()
  for (const tx of transactions) {
    if (tx.type !== 'transfer_in' || !tx.portfolio_id) continue
    const key = `${tx.portfolio_id}|${day(tx)}`
    transfersPerDay.set(key, (transfersPerDay.get(key) ?? 0) + 1)
  }
  const depotTransferDays = new Map<string, string[]>()
  for (const [key, count] of transfersPerDay) {
    if (count < DEPOT_TRANSFER_POSITIONS) continue
    const [portfolioId, date] = key.split('|')
    depotTransferDays.set(portfolioId, [...(depotTransferDays.get(portfolioId) || []), date])
  }
  const potInTransit = (portfolioId: string, date: string) =>
    (depotTransferDays.get(portfolioId) || []).some(transfer => transfer <= date && daysBetween(transfer, date) <= POT_TRANSFER_DAYS)

  // Verrechnung je Depot, Jahr für Jahr mit Verlustvortrag
  const years: number[] = []
  for (let year = firstYear; year <= throughYear; year++) years.push(year)
  const ordered: DepotTaxYear[] = []
  for (const portfolioId of portfolioIds) {
    let carryStock = 0
    let carryOther = 0
    for (const year of years) {
      const row = rowFor(portfolioId, year)
      row.carryInStock = carryStock
      row.carryInOther = carryOther
      // Lauf durch das Jahr: ohne Steuerabzug der Bank ergibt er dieselbe Summe
      // wie Gewinne minus Verluste minus Vortrag
      let stockNet = -carryStock
      let otherNet = -carryOther
      // Tageweise: In welcher Folge die Bank die Orders eines Tages abrechnet,
      // steht nicht in den Buchungen. Nach dem Tag muss der Stand mindestens
      // die an dem Tag versteuerte Basis sein.
      const byDay = new Map<string, { stock: number; other: number; stockFloor: number; otherFloor: number }>()
      for (const event of flows.get(`${portfolioId}|${year}`) || []) {
        const entry = byDay.get(event.date) ?? { stock: 0, other: 0, stockFloor: 0, otherFloor: 0 }
        if (event.pot === 'aktien') {
          entry.stock += event.amount
          entry.stockFloor += event.floor ?? 0
        } else {
          entry.other += event.amount
          entry.otherFloor += event.floor ?? 0
        }
        byDay.set(event.date, entry)
      }
      for (const date of [...byDay.keys()].sort()) {
        const entry = byDay.get(date)!
        stockNet += entry.stock
        otherNet += entry.other
        if (potInTransit(portfolioId, date)) continue
        if (entry.stockFloor > 0) {
          if (stockNet < entry.stockFloor - bankTolerance(entry.stockFloor)) {
            row.bankAdjustStock += entry.stockFloor - stockNet
            stockNet = entry.stockFloor
          }
          // Allgemeine Verluste hätte die Bank zuerst mit dem Aktiengewinn verrechnet
          if (otherNet < -1) {
            row.bankAdjustOther -= otherNet
            otherNet = 0
          }
        }
        if (entry.otherFloor > 0 && otherNet < entry.otherFloor - bankTolerance(entry.otherFloor)) {
          row.bankAdjustOther += entry.otherFloor - otherNet
          otherNet = entry.otherFloor
        }
      }
      carryStock = 0
      carryOther = 0
      if (stockNet < 0) {
        carryStock = -stockNet
        stockNet = 0
      }
      if (otherNet < 0) {
        // Allgemeine Verluste dürfen auch Aktiengewinne mindern
        const offset = Math.min(-otherNet, stockNet)
        stockNet -= offset
        otherNet += offset
        carryOther = -otherNet
        otherNet = 0
      }
      row.taxableBeforeAllowance = stockNet + otherNet
      row.taxableStockPart = stockNet
      row.carryOutStock = carryStock
      row.carryOutOther = carryOther
      ordered.push(row)
    }
  }

  const privateLots: PrivateLot[] = open
    .filter(lot => classOf(lot.symbol).pot === 'privat')
    .map(lot => ({ ...lot, taxFreeFrom: taxFreeFrom(lot.acquired) }))
    .sort((a, b) => a.taxFreeFrom.localeCompare(b.taxFreeFrom))

  return {
    years,
    rows: ordered,
    privateLots,
    sales: reportSales.sort((a, b) => b.date.localeCompare(a.date)),
    advances: reportAdvances.sort((a, b) => (b.taxable ?? 0) - (a.taxable ?? 0)),
  }
}

// ─── Freibetrag und Steuersatz ────────────────────────────────────────────

export interface TaxSettings {
  /** Zusammenveranlagung (doppelter Sparerpauschbetrag) */
  joint: boolean
  /** Kirchensteuer in Prozent: 0, 8 (Bayern, Baden-Württemberg) oder 9 */
  churchTax: 0 | 8 | 9
  /** Freistellungsauftrag je Depot in Euro */
  exemptionOrders: Record<string, number>
}

export const DEFAULT_TAX_SETTINGS: TaxSettings = { joint: false, churchTax: 0, exemptionOrders: {} }

/** Sparerpauschbetrag: 1.000 € ab 2023, davor 801 € */
export function saverAllowance(year: number, joint: boolean): number {
  const single = year >= 2023 ? 1000 : 801
  return joint ? single * 2 : single
}

/** Freigrenze für private Veräußerungsgeschäfte: 1.000 € ab 2024, davor 600 € */
export function privateSalesExemptionLimit(year: number): number {
  return year >= 2024 ? 1000 : 600
}

/**
 * Abgeltungsteuer mit Solidaritätszuschlag und Kirchensteuer als Anteil am
 * Ertrag. Mit Kirchensteuer sinkt die Kapitalertragsteuer auf 25 / (1 + 0,25 k).
 */
export function capitalGainsTaxRate(churchTax: 0 | 8 | 9): number {
  const k = churchTax / 100
  const kapest = 0.25 / (1 + 0.25 * k)
  return kapest * (1 + 0.055 + k)
}

export interface AllowanceResult {
  /** Freistellungsauftrag dieser Bank */
  order: number
  used: number
  left: number
  /** Über dem Freistellungsauftrag, darauf zieht die Bank Steuer ab */
  taxable: number
  /** Nach Anrechnung der ausländischen Quellensteuer */
  tax: number
  /** So viel Steuer spart die angerechnete Quellensteuer */
  foreignTaxCredit: number
}

/**
 * Der Freistellungsauftrag mindert die Bemessungsgrundlage wie ein Verlust,
 * erst danach rechnet die Bank die ausländische Quellensteuer auf die Steuer an
 * (BMF, Einzelfragen zur Abgeltungsteuer, Rz. 205 f.). Was sie nicht anrechnen
 * kann, verfällt zum Jahresende. Kapitalertragsteuer nach § 32d Abs. 1 EStG:
 * (Ertrag − 4 × Quellensteuer) / (4 + Kirchensteuersatz).
 */
export function applyAllowance(row: DepotTaxYear, order: number, churchTax: 0 | 8 | 9): AllowanceResult {
  const used = Math.min(row.taxableBeforeAllowance, order)
  const taxable = row.taxableBeforeAllowance - used
  const withoutCredit = taxable * capitalGainsTaxRate(churchTax)
  const tax = taxAfterForeignCredit(taxable, row.foreignTax, churchTax)
  return { order, used, left: order - used, taxable, tax, foreignTaxCredit: Math.max(0, withoutCredit - tax) }
}

/** Kapitalertragsteuer mit Soli und Kirchensteuer nach Anrechnung der Quellensteuer */
function taxAfterForeignCredit(taxable: number, foreignTax: number, churchTax: 0 | 8 | 9): number {
  const k = churchTax / 100
  return (Math.max(0, taxable - 4 * foreignTax) / (4 + k)) * (1 + 0.055 + k)
}

// ─── Hinweise über alle Banken ────────────────────────────────────────────

export interface LossCertificateHint {
  /** Depot mit Verlusttopf, dort die Bescheinigung beantragen */
  portfolioId: string
  stockLoss: number
  otherLoss: number
  /** So viel ließe sich in der Steuererklärung mit Gewinnen anderer Banken verrechnen */
  offsettable: number
  saving: number
}

export interface ReallocationHint {
  /** Über dem Freistellungsauftrag versteuert, in Summe */
  taxedAbove: number
  /** Ungenutzter Freibetrag bei anderen Banken plus nicht verteilter Rest */
  unusedElsewhere: number
  movable: number
  saving: number
}

/**
 * Der ganze Sparerpauschbetrag über alle Banken, so wie ihn die
 * Steuererklärung ansetzt. Gilt unabhängig davon, wie die
 * Freistellungsaufträge verteilt sind, und ist die Sicht, solange noch keiner
 * eingetragen ist.
 */
export interface CombinedAllowance {
  /** Erträge aller Banken, jede nach ihrer eigenen Verlustverrechnung */
  income: number
  used: number
  left: number
  taxable: number
  tax: number
  foreignTaxCredit: number
}

export interface TaxYearSummary {
  allowance: number
  ordersTotal: number
  /** Nicht per Freistellungsauftrag verteilt, nur über die Steuererklärung nutzbar */
  unassigned: number
  used: number
  left: number
  taxable: number
  /** Nach Anrechnung der ausländischen Quellensteuer */
  tax: number
  foreignTaxCredit: number
  withheld: number
  carryOutStock: number
  carryOutOther: number
  byDepot: Map<string, AllowanceResult>
  combined: CombinedAllowance
  lossCertificates: LossCertificateHint[]
  reallocation: ReallocationHint | null
  privateShortTerm: number
  privateLongTerm: number
  privateLimit: number
}

export function summarizeTaxYear(
  rows: readonly DepotTaxYear[],
  year: number,
  settings: TaxSettings,
): TaxYearSummary {
  const yearRows = rows.filter(row => row.year === year)
  const rate = capitalGainsTaxRate(settings.churchTax)
  const allowance = saverAllowance(year, settings.joint)
  const byDepot = new Map<string, AllowanceResult>()
  let ordersTotal = 0
  let used = 0
  let left = 0
  let taxable = 0
  let tax = 0
  let foreignTaxCredit = 0
  let withheld = 0
  let carryOutStock = 0
  let carryOutOther = 0
  let privateShortTerm = 0
  let privateLongTerm = 0
  let income = 0
  let foreignTax = 0
  for (const row of yearRows) {
    income += Math.max(0, row.taxableBeforeAllowance)
    foreignTax += row.foreignTax
    const order = Math.max(0, settings.exemptionOrders[row.portfolioId] || 0)
    const result = applyAllowance(row, order, settings.churchTax)
    byDepot.set(row.portfolioId, result)
    ordersTotal += order
    used += result.used
    left += result.left
    taxable += result.taxable
    tax += result.tax
    foreignTaxCredit += result.foreignTaxCredit
    withheld += row.withheld
    carryOutStock += row.carryOutStock
    carryOutOther += row.carryOutOther
    privateShortTerm += row.privateShortTerm
    privateLongTerm += row.privateLongTerm
  }
  const unassigned = Math.max(0, allowance - ordersTotal)

  const combinedUsed = Math.min(income, allowance)
  const combinedTaxable = income - combinedUsed
  const combinedTax = taxAfterForeignCredit(combinedTaxable, foreignTax, settings.churchTax)
  const combined: CombinedAllowance = {
    income,
    used: combinedUsed,
    left: allowance - combinedUsed,
    taxable: combinedTaxable,
    tax: combinedTax,
    foreignTaxCredit: Math.max(0, combinedTaxable * rate - combinedTax),
  }

  // Verlustbescheinigung: Verluste bei Bank A, versteuerte Gewinne bei Bank B.
  // Aktienverluste nur gegen Aktiengewinne der anderen Banken.
  const lossCertificates: LossCertificateHint[] = []
  for (const row of yearRows) {
    if (row.carryOutStock < 0.5 && row.carryOutOther < 0.5) continue
    let otherTaxable = 0
    let otherStockTaxable = 0
    for (const other of yearRows) {
      if (other.portfolioId === row.portfolioId) continue
      const result = byDepot.get(other.portfolioId)!
      otherTaxable += result.taxable
      // Der Freibetrag geht zuerst auf den Rest, die Aktiengewinne bleiben übrig
      otherStockTaxable += Math.min(other.taxableStockPart, result.taxable)
    }
    if (otherTaxable < 0.5) continue
    const stockPart = Math.min(row.carryOutStock, otherStockTaxable)
    const otherPart = Math.min(row.carryOutOther, otherTaxable - stockPart)
    const offsettable = stockPart + Math.max(0, otherPart)
    if (offsettable < 0.5) continue
    lossCertificates.push({
      portfolioId: row.portfolioId,
      stockLoss: row.carryOutStock,
      otherLoss: row.carryOutOther,
      offsettable,
      saving: offsettable * rate,
    })
  }

  // Freistellungsaufträge umverteilen: versteuert bei einer Bank, frei bei einer anderen
  let reallocation: ReallocationHint | null = null
  if (taxable >= 0.5) {
    let unusedElsewhere = unassigned
    for (const row of yearRows) {
      const result = byDepot.get(row.portfolioId)!
      if (result.taxable < 0.5) unusedElsewhere += result.left
    }
    const movable = Math.min(taxable, unusedElsewhere)
    // Mehr als die geschätzte Steuer lässt sich nicht sparen (Quellensteuer schon angerechnet)
    if (movable >= 0.5) reallocation = { taxedAbove: taxable, unusedElsewhere, movable, saving: Math.min(movable * rate, tax) }
  }

  return {
    allowance,
    ordersTotal,
    unassigned,
    used,
    left,
    taxable,
    tax,
    foreignTaxCredit,
    withheld,
    carryOutStock,
    carryOutOther,
    byDepot,
    combined,
    lossCertificates,
    reallocation,
    privateShortTerm,
    privateLongTerm,
    privateLimit: privateSalesExemptionLimit(year),
  }
}
