// src/lib/sec/secFinancialService.ts
// SEC XBRL Financial Data Service
// Holt standardisierte Finanzdaten direkt von der SEC XBRL API.
// Komplett unabhängig von FMP – eigener, sauberer Datenservice.

import { getCIK, getXbrlUrl } from './cikMapping'

// ─── XBRL Concept Mapping ────────────────────────────────────────────────────
// Mapped standardisierte US-GAAP XBRL-Tags auf lesbare Feldnamen.
// Manche Konzepte haben sich über die Jahre geändert – Fallbacks sind definiert.

// `latestFilingFirst`: Melden mehrere Tags dieselbe Periode, entscheidet die jüngste
// Einreichung statt des Tags mit den meisten Jahren (siehe extractConcept).
// `noQuarterDiff`: Die Größe lässt sich nicht aus aufgelaufenen Werten zurückrechnen
// (Durchschnitte), ein Quartal gibt es nur als gemeldeten Dreimonatswert.
const XBRL_CONCEPTS: Record<string, { primary: string; fallbacks?: string[]; latestFilingFirst?: boolean; noQuarterDiff?: boolean }> = {
  revenue:            { primary: 'Revenues', fallbacks: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet', 'SalesRevenueGoodsNet'], latestFilingFirst: true },
  netIncome:          { primary: 'NetIncomeLoss' },
  grossProfit:        { primary: 'GrossProfit' },
  operatingIncome:    { primary: 'OperatingIncomeLoss', fallbacks: ['OperatingIncomeLossFromContinuingOperations'] },
  costOfRevenue:      { primary: 'CostOfGoodsAndServicesSold', fallbacks: ['CostOfRevenue', 'CostOfGoodsSold', 'ProductionAndDistributionCosts'] },
  eps:                { primary: 'EarningsPerShareDiluted' },
  epsBasic:           { primary: 'EarningsPerShareBasic' },
  totalAssets:        { primary: 'Assets' },
  totalLiabilities:   { primary: 'Liabilities' },
  shareholdersEquity: { primary: 'StockholdersEquity', fallbacks: ['StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'] },
  cash:               { primary: 'CashAndCashEquivalentsAtCarryingValue', fallbacks: ['CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'] },
  longTermDebt:       { primary: 'LongTermDebtNoncurrent', fallbacks: ['LongTermDebt'] },
  shortTermDebt:      { primary: 'LongTermDebtCurrent' },
  // totalDebt hat kein eigenes Tag, es entsteht aus den Bilanzposten (siehe totalDebtOf)
  operatingCashFlow:  { primary: 'NetCashProvidedByUsedInOperatingActivities', fallbacks: ['NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'] },
  capex:              { primary: 'PaymentsToAcquirePropertyPlantAndEquipment', fallbacks: ['PaymentsToAcquireProductiveAssets', 'CapitalExpenditures'] },
  dividendPerShare:   { primary: 'CommonStockDividendsPerShareDeclared', fallbacks: ['CommonStockDividendsPerShareCashPaid'] },
  sharesOutstanding:  { primary: 'CommonStockSharesOutstanding', fallbacks: ['WeightedAverageNumberOfDilutedSharesOutstanding'], noQuarterDiff: true },
  rd:                 { primary: 'ResearchAndDevelopmentExpense', fallbacks: ['ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost', 'TechnologyAndDevelopmentExpense'] },
  sga:                { primary: 'SellingGeneralAndAdministrativeExpense', fallbacks: ['GeneralAndAdministrativeExpense'] },
  depreciation:       { primary: 'DepreciationDepletionAndAmortization', fallbacks: ['DepreciationAndAmortization', 'Depreciation'] },
  dividendsPaid:      { primary: 'PaymentsOfDividends', fallbacks: ['PaymentsOfDividendsCommonStock'] },
  shareRepurchase:    { primary: 'PaymentsForRepurchaseOfCommonStock', fallbacks: ['StockRepurchasedAndRetiredDuringPeriodValue'] },
  incomeTax:          { primary: 'IncomeTaxExpenseBenefit' },
  interestExpense:    { primary: 'InterestExpense', fallbacks: ['InterestExpenseDebt'] },
  ebit:               { primary: 'OperatingIncomeLoss' }, // EBIT ≈ Operating Income in XBRL
  inventory:          { primary: 'InventoryNet', fallbacks: ['InventoryFinishedGoods'] },
  accountsReceivable: { primary: 'AccountsReceivableNetCurrent' },
  accountsPayable:    { primary: 'AccountsPayableCurrent' },
  goodwill:           { primary: 'Goodwill' },
  // Seit ASC 842 melden u.a. Amazon, Meta und Alphabet Sachanlagen inkl. Finance-Lease-Nutzungsrechten
  // unter einem eigenen Tag — ohne Fallback fehlen dort ganze Jahre (Owner-Earnings-Schätzung braucht sie).
  propertyPlantEquip: { primary: 'PropertyPlantAndEquipmentNet', fallbacks: ['PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization'] },
}

// ─── Types ───────────────────────────────────────────────────────────────────

interface XbrlFactEntry {
  val: number
  accn: string
  fy: number
  fp: string       // 'FY', 'Q1', 'Q2', 'Q3', 'Q4'
  form: string     // '10-K', '10-Q'
  filed: string    // '2024-10-31'
  frame?: string   // 'CY2024Q3I', 'CY2024'
  start?: string
  end?: string
}

interface XbrlCompanyFacts {
  cik: number
  entityName: string
  facts: {
    'us-gaap'?: Record<string, {
      label: string
      description?: string
      units: Record<string, XbrlFactEntry[]>
    }>
    'ifrs-full'?: Record<string, {
      label: string
      description?: string
      units: Record<string, XbrlFactEntry[]>
    }>
    dei?: Record<string, any>
  }
}

const DAY_MS = 86_400_000
/** Stichtage in den ersten 15 Januartagen zählen noch zum alten Geschäftsjahr */
const FISCAL_YEAR_SHIFT_DAYS = 15

/**
 * Jahr, unter dem ein Geschäftsjahr mit diesem Stichtag geführt wird: das
 * Kalenderjahr des Stichtags, nur Stichtage bis zum 15. Januar zählen noch zum
 * alten Jahr.
 *
 * Firmen mit 52/53-Wochen-Jahr schließen mal Ende Dezember, mal Anfang Januar
 * ab (Johnson & Johnson: 01.01.2023 und 31.12.2023). Mit dem bloßen Kalenderjahr
 * fielen dort zwei Geschäftsjahre auf denselben Schlüssel: eines ging verloren,
 * das Jahr davor fehlte, und alle früheren standen ein Jahr zu spät. Die Grenze
 * liegt Mitte Januar, weil dort kaum jemand abschließt (die einen spätestens am
 * 4. Januar, der Einzelhandel frühestens um den 25. Januar).
 *
 * Die Zahl ist NICHT die Bezeichnung der Firma: Home Depot nennt das Jahr bis
 * 01.02.2026 "2025", hier heißt es 2026. Wer SEC-Perioden mit fremden Zeilen
 * zusammenführt (FMP), schickt deren Stichtag durch dieselbe Funktion und
 * verlässt sich nicht auf deren Jahresbezeichnung.
 */
export function fiscalYearOfPeriodEnd(isoDate: string | null | undefined): number | null {
  const t = Date.parse(`${String(isoDate ?? '').slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(t)) return null
  return new Date(t - FISCAL_YEAR_SHIFT_DAYS * DAY_MS).getUTCFullYear()
}

export interface SecFinancialPeriod {
  period: string          // "2024" oder "Q3 2024"; Jahr wie Quartal nach Geschäftsjahr (fiscalYearOfPeriodEnd)
  fiscalYear: number
  fiscalPeriod: string    // "FY", "Q1", "Q2", "Q3", "Q4"; Quartale sind Einzelquartale
  filed: string           // Wann bei SEC eingereicht
  /** Stichtag der Periode (ISO). Nur bei frischem SEC-Abruf, der DB-Cache speichert ihn nicht. */
  periodEnd?: string
  // Income Statement
  revenue: number | null
  netIncome: number | null
  grossProfit: number | null
  operatingIncome: number | null
  costOfRevenue: number | null
  eps: number | null
  epsBasic: number | null
  rd: number | null
  sga: number | null
  incomeTax: number | null
  interestExpense: number | null
  depreciation: number | null
  // Balance Sheet
  totalAssets: number | null
  totalLiabilities: number | null
  shareholdersEquity: number | null
  cash: number | null
  longTermDebt: number | null
  shortTermDebt: number | null
  totalDebt: number | null
  inventory: number | null
  accountsReceivable: number | null
  accountsPayable: number | null
  goodwill: number | null
  propertyPlantEquip: number | null
  sharesOutstanding: number | null
  // Cash Flow
  operatingCashFlow: number | null
  capex: number | null
  freeCashFlow: number | null    // Berechnet: operatingCashFlow - capex
  dividendPerShare: number | null
  dividendsPaid: number | null
  shareRepurchase: number | null
  // Meta
  source: 'sec-xbrl' | 'finclue-manual'
}

export type FinancialDataSource = 'sec-xbrl' | 'finclue-manual' | 'no-data'

export interface SecFinancialResponse {
  ticker: string
  entityName: string
  cik: string
  periods: SecFinancialPeriod[]
  availableMetrics: string[]
  totalPeriodsAvailable: number
  source: FinancialDataSource
  fetchedAt: string
  /** Nur gesetzt wenn source='no-data' oder 'finclue-manual': erklärender Hinweis für das UI */
  notice?: string
}

// ─── Cache ───────────────────────────────────────────────────────────────────

interface CacheEntry {
  data: XbrlCompanyFacts
  timestamp: number
}

const cache = new Map<string, CacheEntry>()
const CACHE_TTL = 60 * 60 * 1000 // 1 Stunde

function getCached(cik: string): XbrlCompanyFacts | null {
  const entry = cache.get(cik)
  if (!entry) return null
  if (Date.now() - entry.timestamp > CACHE_TTL) {
    cache.delete(cik)
    return null
  }
  return entry.data
}

// ─── Core Functions ──────────────────────────────────────────────────────────

async function fetchCompanyFacts(cik: string): Promise<XbrlCompanyFacts> {
  const cached = getCached(cik)
  if (cached) return cached

  const url = getXbrlUrl(cik)
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Finclue research@finclue.de' },
  })

  if (!res.ok) {
    throw new Error(`SEC XBRL API failed: ${res.status} for CIK ${cik}`)
  }

  const data: XbrlCompanyFacts = await res.json()

  cache.set(cik, { data, timestamp: Date.now() })
  return data
}

// 10-K = US-Unternehmen Annual, 20-F = Foreign Private Issuers Annual
const ANNUAL_FORMS = ['10-K', '20-F']
const QUARTERLY_FORMS = ['10-Q', '6-K']

// IFRS-Mapping: Gleiche Feldnamen, andere XBRL-Tags
const IFRS_MAP: Record<string, string[]> = {
  revenue: ['Revenue', 'RevenueFromContractsWithCustomers'],
  netIncome: ['ProfitLoss', 'ProfitLossAttributableToOwnersOfParent'],
  grossProfit: ['GrossProfit'],
  operatingIncome: ['ProfitLossFromOperatingActivities'],
  costOfRevenue: ['CostOfSales'],
  eps: ['BasicEarningsLossPerShare'],
  epsBasic: ['BasicEarningsLossPerShare'],
  totalAssets: ['Assets'],
  totalLiabilities: ['Liabilities'],
  shareholdersEquity: ['Equity', 'EquityAttributableToOwnersOfParent'],
  cash: ['CashAndCashEquivalents'],
  longTermDebt: ['NoncurrentFinancialLiabilities', 'NoncurrentLiabilities'],
  shortTermDebt: ['CurrentFinancialLiabilities', 'CurrentLiabilities'],
  operatingCashFlow: ['CashFlowsFromUsedInOperatingActivities'],
  capex: ['PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities'],
  dividendsPaid: ['DividendsPaid', 'DividendsPaidClassifiedAsFinancingActivities'],
  dividendPerShare: ['DividendsPaidOrdinarySharesPerShare'],
  rd: ['ResearchAndDevelopmentExpense'],
  sga: ['SellingGeneralAndAdministrativeExpense'],
  incomeTax: ['IncomeTaxExpenseContinuingOperations', 'IncomeTaxExpense'],
  interestExpense: ['FinanceCosts', 'InterestExpense'],
  goodwill: ['Goodwill'],
  propertyPlantEquip: ['PropertyPlantAndEquipment'],
  accountsReceivable: ['TradeAndOtherCurrentReceivables'],
  accountsPayable: ['TradeAndOtherCurrentPayables'],
  inventory: ['Inventories'],
  depreciation: ['DepreciationAndAmortisationExpense'],
  shareRepurchase: ['PurchaseOfTreasuryShares'],
}

// ─── Finanzschulden ──────────────────────────────────────────────────────────
// Ein Tag für die gesamten Finanzschulden meldet kaum eine Firma. Bis Dezember 2026
// stand hier `LongTermDebt` mit `DebtInstrumentCarryingAmount` als Ersatz, und das
// ging dreifach schief:
//  - Viele Firmen melden `LongTermDebt` gar nicht oder nur in manchen Jahren
//    (Verizon, UnitedHealth, Procter & Gamble, Merck nie; Pfizer in zwei von zehn
//    Jahren, davon 2020 mit 4,0 statt 39,8 Mrd. $). Wer den fehlenden Wert als
//    "keine Schulden" liest, hält Verizon für schuldenfrei.
//  - Wo das Tag steht, fehlen die kurzfristigen Kredite: Apple 2025 ohne 8 Mrd. $
//    Commercial Paper, Honeywell ohne 5,9 Mrd. $.
//  - `DebtInstrumentCarryingAmount` gehört zu einzelnen Anleihen, nicht zur Bilanz.
// Deshalb wird aus den Bilanzposten gerechnet: langfristiger Teil plus kurzfristiger
// Teil. Leasingverbindlichkeiten zählen nur mit, wo die Firma sie im selben Posten
// ausweist; FMP rechnet sie immer dazu und liegt dort entsprechend höher.
//
// Geprüft im Dezember 2026 an 162 Firmen und 1568 Jahreswerten gegen die
// Gesamtschulden von FMP (mit und ohne Leasing, 10 % Abstand): vorher 1024 Werte,
// davon 827 passend; jetzt 1458 Werte, davon 1352 passend. Im jüngsten Jahr fehlte
// der Wert bei 51 Firmen, jetzt bei 10.

/** Die Bilanzposten, jeder für sich: Sie vertreten einander nicht, sie addieren sich */
const DEBT_TAGS = [
  // langfristiger Teil
  'LongTermDebtNoncurrent',
  'LongTermDebtAndCapitalLeaseObligations',
  // fälliger Anteil der langfristigen Schulden
  'LongTermDebtCurrent',
  'LongTermDebtAndCapitalLeaseObligationsCurrent',
  // kurzfristige Kredite
  'ShortTermBorrowings',
  'CommercialPaper',
  'OtherShortTermBorrowings',
  // kurzfristige Schulden insgesamt (Kredite samt fälligem Anteil)
  'DebtCurrent',
  // langfristige Schulden samt fälligem Anteil
  'LongTermDebt',
  'LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities',
  // alle Schulden in einer Zahl
  'DebtLongtermAndShorttermCombinedAmount',
  'DebtAndCapitalLeaseObligations',
  // Wandelanleihen und unbesicherte Anleihen, wenn eine Firma nur diese ausweist
  'ConvertibleDebtNoncurrent',
  'ConvertibleLongTermNotesPayable',
  'UnsecuredLongTermDebt',
  'ConvertibleDebtCurrent',
  'ConvertibleNotesPayableCurrent',
  'UnsecuredDebtCurrent',
]

type ConceptDef = { primary: string; fallbacks?: string[]; latestFilingFirst?: boolean; noQuarterDiff?: boolean }

/** Definition zu einem Feldnamen aus XBRL_CONCEPTS oder zu einem einzelnen Schulden-Tag */
function conceptDefOf(conceptKey: string): ConceptDef | undefined {
  return XBRL_CONCEPTS[conceptKey] ?? (DEBT_TAGS.includes(conceptKey) ? { primary: conceptKey } : undefined)
}

/**
 * Finanzschulden einer Periode aus ihren Bilanzposten. `tag` liefert den Wert eines
 * Tags zum Stichtag oder null. Ohne einen dieser Posten bleibt das Ergebnis null.
 *
 *  1. Langfristiger Teil plus kurzfristiger Teil. Für den kurzfristigen gilt
 *     `DebtCurrent` (die Bilanzzeile "kurzfristige Schulden einschließlich fälliger
 *     Anteile"), sonst die Summe aus fälligem Anteil der langfristigen Schulden und
 *     kurzfristigen Krediten.
 *  2. Ohne langfristigen Posten `LongTermDebt` plus kurzfristiger Teil. Das Tag meint
 *     laut Taxonomie die langfristigen Schulden samt fälligem Anteil, Tesla und Adobe
 *     führen darunter aber nur den langfristigen Teil und daneben `DebtCurrent`.
 *     Als Untergrenze neben Schritt 1 taugt es nicht: Roblox meldet darunter die
 *     künftigen Zahlungen samt Zinsen (1,17 statt 0,99 Mrd. $), Pfizer 2020 eine
 *     einzelne Emission.
 *  3. Ohne beides die Wandelanleihen und unbesicherten Anleihen (ServiceNow, Datadog,
 *     Cloudflare, Palo Alto Networks weisen nur diese aus).
 *  4. Ein Tag für alle Schulden in einer Zahl, wenn es mehr ausweist als die Summe
 *     oder die Summe fehlt (Air Products meldet nur dieses). Mehr deshalb, weil
 *     Honeywell darunter die Anleihen ohne Commercial Paper führt (28,7 statt 34,6
 *     Mrd. $).
 *
 * Grenzen: Die SEC liefert hier nur Fakten ohne Segment. Caterpillar, Deere, Ford und
 * General Motors melden die Schulden getrennt nach Sparten, sie fehlen ganz oder zum
 * Teil (Caterpillar 36,2 statt 43,3 Mrd. $). Chevron führt unter `DebtCurrent` den
 * Betrag vor Umgliederung in die langfristigen Schulden, dort ist die Summe rund ein
 * Viertel zu hoch. Banken, Berkshire Hathaway und Realty Income weisen ihre
 * Schulden in eigenen Posten aus, die hier nicht vorkommen.
 */
function totalDebtOf(tag: (name: string) => number | null): number | null {
  const first = (...names: string[]): number | null => {
    for (const name of names) {
      const value = tag(name)
      if (value !== null) return value
    }
    return null
  }
  const sum = (a: number | null, b: number | null): number | null =>
    a === null && b === null ? null : (a ?? 0) + (b ?? 0)
  const larger = (a: number | null, b: number | null): number | null =>
    a === null ? b : b === null ? a : Math.max(a, b)

  const noncurrent = first('LongTermDebtNoncurrent', 'LongTermDebtAndCapitalLeaseObligations')
  const currentMaturities = first('LongTermDebtCurrent', 'LongTermDebtAndCapitalLeaseObligationsCurrent')
  const borrowings = tag('ShortTermBorrowings') ?? sum(tag('CommercialPaper'), tag('OtherShortTermBorrowings'))
  const debtCurrent = tag('DebtCurrent')
  const longTermDebt = first('LongTermDebt', 'LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities')

  // Die Sammelzeile kann nicht kleiner sein als der fällige Anteil, den sie enthält
  // (Dollar Tree 2025: DebtCurrent 0 neben 1,0 Mrd. $ fälligem Anteil)
  const dueWithinYear = debtCurrent !== null
    ? Math.max(debtCurrent, tag('LongTermDebtCurrent') ?? 0)
    : sum(currentMaturities, borrowings)

  let total: number | null = null
  if (noncurrent !== null) {
    total = noncurrent + (dueWithinYear ?? 0)
  } else if (longTermDebt !== null) {
    total = longTermDebt + (debtCurrent ?? borrowings ?? 0)
  } else {
    const notes = sum(
      first('ConvertibleDebtNoncurrent', 'ConvertibleLongTermNotesPayable', 'UnsecuredLongTermDebt'),
      first('ConvertibleDebtCurrent', 'ConvertibleNotesPayableCurrent', 'UnsecuredDebtCurrent')
    )
    if (notes !== null) total = notes + (borrowings ?? 0)
  }

  const combined = larger(tag('DebtLongtermAndShorttermCombinedAmount'), tag('DebtAndCapitalLeaseObligations'))
  return larger(total, combined)
}

/** Die Tags eines Konzepts in beiden Taxonomien, in der Reihenfolge ihrer Geltung */
function conceptSources(
  facts: XbrlCompanyFacts,
  conceptKey: string
): { source: Record<string, any>; conceptNames: string[] }[] {
  const conceptDef = conceptDefOf(conceptKey)
  if (!conceptDef) return []

  const gaap = facts.facts['us-gaap']
  const ifrs = facts.facts['ifrs-full']
  const sources: { source: Record<string, any>; conceptNames: string[] }[] = []

  if (gaap && Object.keys(gaap).length > 0) {
    sources.push({ source: gaap, conceptNames: [conceptDef.primary, ...(conceptDef.fallbacks || [])] })
  }
  if (ifrs && Object.keys(ifrs).length > 0) {
    const ifrsNames = IFRS_MAP[conceptKey]
    if (ifrsNames) sources.push({ source: ifrs, conceptNames: ifrsNames })
  }
  return sources
}

// ─── Quartale ────────────────────────────────────────────────────────────────
// Ein 10-Q meldet die Gewinn- und Verlustrechnung für drei Monate UND seit
// Jahresbeginn, die Kapitalflussrechnung nur seit Jahresbeginn, und zu beidem die
// Vorjahreswerte. Alle Fakten einer Einreichung tragen deren `fy`/`fp`, auch die
// Vergleichswerte. Wer ein Quartal über `fp` sucht, bekommt deshalb für Q2 und Q3
// den Sechs- und Neunmonatswert und als Bilanzwert den Stand zum letzten
// Geschäftsjahresende (so stand es hier bis Dezember 2026). Ein viertes Quartal
// meldet niemand: Der 10-K nennt nur das ganze Jahr.
//
// Deshalb zählt nur der Zeitraum eines Fakts (`start` bis `end`):
//  1. Aus den Jahresberichten entsteht der Kalender der Geschäftsjahre.
//  2. Stichtage, an denen ein seit Jahresbeginn laufender Wert endet, sind die
//     Quartalsenden. Ihre Lage im Geschäftsjahr ergibt die Nummer des Quartals.
//  3. Je Quartal gilt der gemeldete Dreimonatswert. Fehlt er, die Differenz der
//     aufgelaufenen Werte; Q4 ist damit das Jahr minus neun Monate.
// Die Bezeichnung folgt dem Geschäftsjahr wie bei den Jahresperioden: Microsofts
// Quartal bis 30.09.2026 ist "Q1 2027", die vier Quartale eines Jahres ergeben
// zusammen die Jahresperiode gleichen Namens.

/** Der Jahresbeginn eines aufgelaufenen Werts darf so viele Tage vom Geschäftsjahr abweichen */
const YEAR_START_TOLERANCE_DAYS = 7
/**
 * Dauer eines einzelnen Quartals in Tagen. Üblich sind 12 bis 14 Wochen; Kroger
 * beginnt mit 16 Wochen, Costco endet mit 16 oder 17.
 */
const QUARTER_MIN_DAYS = 60
const QUARTER_MAX_DAYS = 135
/**
 * Bis so viele Tage nach dem Stichtag gilt ein Jahreswert als der des eigenen
 * Jahresberichts. Der nächste Jahresbericht folgt ein Jahr später.
 */
const OWN_ANNUAL_REPORT_DAYS = 200
/** Ab dieser Abweichung gilt ein später gemeldeter Wert als umgestellt */
const RESTATEMENT_TOLERANCE = 0.005
/** Drei Quartalswerte je Aktie dürfen so weit von den neun Monaten abweichen */
const PER_SHARE_ROUNDING = 0.05
/** Konzepte, deren Zeiträume das Geschäftsjahr und seine Quartale abstecken */
const CALENDAR_CONCEPTS = ['revenue', 'netIncome', 'operatingCashFlow']

interface FiscalYearSpan {
  start: number   // erster Tag (ms, UTC)
  end: number     // Stichtag (ms, UTC); beim laufenden Jahr eine obere Grenze
  label: number   // wie die Jahresperioden: fiscalYearOfPeriodEnd(Stichtag)
  closed: boolean // false: noch kein Jahresbericht
}

interface QuarterSlot {
  key: string         // "2026-Q3"
  fiscalYear: number
  quarter: number     // 1 bis 4
  yearStart: number   // Beginn des Geschäftsjahres (ms, UTC)
}

interface FiscalCalendar {
  /** Stichtag (ISO) → Geschäftsquartal */
  quarterEnds: Map<string, QuarterSlot>
}

function dayMs(isoDate: string): number {
  return Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`)
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

const calendarCache = new WeakMap<XbrlCompanyFacts, FiscalCalendar>()

function getFiscalCalendar(facts: XbrlCompanyFacts): FiscalCalendar {
  const cached = calendarCache.get(facts)
  if (cached) return cached

  // Zeiträume der Kernkonzepte, je (Beginn, Ende) einmal
  const spans = new Map<string, { start: number; end: number; annualFacts: number; facts: number }>()
  for (const conceptKey of CALENDAR_CONCEPTS) {
    for (const { source, conceptNames } of conceptSources(facts, conceptKey)) {
      for (const conceptName of conceptNames) {
        const concept = source[conceptName]
        if (!concept) continue
        for (const entry of Object.values(concept.units).flat() as XbrlFactEntry[]) {
          if (!entry.start || !entry.end) continue
          const isAnnualForm = ANNUAL_FORMS.includes(entry.form)
          if (!isAnnualForm && !QUARTERLY_FORMS.includes(entry.form)) continue
          const id = `${entry.start}|${entry.end}`
          const span = spans.get(id) ?? { start: dayMs(entry.start), end: dayMs(entry.end), annualFacts: 0, facts: 0 }
          span.facts++
          if (isAnnualForm && entry.fp === 'FY') span.annualFacts++
          spans.set(id, span)
        }
      }
    }
  }

  // 1. Geschäftsjahre: volle Jahre aus den Jahresberichten
  const yearCandidates = Array.from(spans.values())
    .filter(span => {
      const days = (span.end - span.start) / DAY_MS
      return span.annualFacts > 0 && days >= 300 && days <= 380
    })
    .sort((a, b) => a.end - b.end || b.annualFacts - a.annualFacts)

  const years: FiscalYearSpan[] = []
  const support: number[] = []
  for (const candidate of yearCandidates) {
    const last = years[years.length - 1]
    // Zwei Jahresenden dichter als 300 Tage: Nur das besser belegte ist ein Geschäftsjahr
    if (last && candidate.end - last.end < 300 * DAY_MS) {
      if (candidate.annualFacts <= support[support.length - 1]) continue
      years.pop()
      support.pop()
    }
    years.push({
      start: candidate.start,
      end: candidate.end,
      label: fiscalYearOfPeriodEnd(isoDay(candidate.end)) ?? new Date(candidate.end).getUTCFullYear(),
      closed: true,
    })
    support.push(candidate.annualFacts)
  }

  // Ganz ohne Jahresbericht (neu registrierte Gesellschaft; Exxon meldet seit 2026
  // unter neuer Nummer und hat dort erst zwei 10-Q) zeigen die Halbjahres- und
  // Neunmonatswerte der Quartalsberichte, wann das Geschäftsjahr beginnt.
  if (years.length === 0) {
    const starts = new Set<number>()
    for (const span of spans.values()) {
      const days = (span.end - span.start) / DAY_MS + 1
      if (days > QUARTER_MAX_DAYS && days < 300) starts.add(span.start)
    }
    for (const start of Array.from(starts).sort((a, b) => a - b)) {
      const last = years[years.length - 1]
      if (last && start - last.start < 300 * DAY_MS) continue
      const end = start + 364 * DAY_MS
      years.push({
        start,
        end,
        label: fiscalYearOfPeriodEnd(isoDay(end)) ?? new Date(end).getUTCFullYear(),
        closed: false,
      })
    }
  }

  // Fehlt dazwischen ein Jahresbericht, füllen volle Jahre die Lücke.
  // Rumpfjahre nach einem Wechsel des Geschäftsjahres bleiben ohne Quartale.
  const calendarYears: FiscalYearSpan[] = []
  for (const year of years) {
    const previous = calendarYears[calendarYears.length - 1]
    if (previous) {
      let cursor = previous.end + DAY_MS
      while (year.start - cursor >= 300 * DAY_MS) {
        const end = cursor + 364 * DAY_MS
        calendarYears.push({
          start: cursor,
          end,
          label: fiscalYearOfPeriodEnd(isoDay(end)) ?? new Date(end).getUTCFullYear(),
          closed: false,
        })
        cursor = end + DAY_MS
      }
    }
    calendarYears.push(year)
  }

  // Das laufende Jahr schließt an den letzten Jahresbericht an
  const lastYear = calendarYears[calendarYears.length - 1]
  if (lastYear) {
    calendarYears.push({
      start: lastYear.end + DAY_MS,
      end: lastYear.end + 380 * DAY_MS,
      label: lastYear.label + 1,
      closed: false,
    })
  }

  // 2. Quartalsenden: Stichtage der Werte, die mit dem Geschäftsjahr beginnen
  const endSupport = new Map<string, Map<string, number>>() // Schlüssel → Stichtag → Belege
  const slots = new Map<string, QuarterSlot>()
  for (const span of spans.values()) {
    const year = calendarYears.find(y => span.end >= y.start && span.end <= y.end + 3 * DAY_MS)
    if (!year) continue
    if (Math.abs(span.start - year.start) > YEAR_START_TOLERANCE_DAYS * DAY_MS) continue

    const yearDays = year.closed ? (year.end - year.start) / DAY_MS + 1 : 365
    const position = ((span.end - year.start) / DAY_MS + 1) / (yearDays / 4)
    const quarter = Math.round(position)
    if (quarter < 1 || quarter > 4 || Math.abs(position - quarter) > 0.3) continue
    // Das vierte Quartal endet mit dem Geschäftsjahr
    if (quarter === 4 && year.closed && Math.abs(span.end - year.end) > 3 * DAY_MS) continue

    const key = `${year.label}-Q${quarter}`
    const ends = endSupport.get(key) ?? new Map<string, number>()
    const end = isoDay(span.end)
    ends.set(end, (ends.get(end) ?? 0) + span.facts)
    endSupport.set(key, ends)
    slots.set(key, { key, fiscalYear: year.label, quarter, yearStart: year.start })
  }

  const quarterEnds = new Map<string, QuarterSlot>()
  for (const [key, ends] of endSupport) {
    // Mehrere Stichtage für dasselbe Quartal: Der am häufigsten gemeldete gilt
    const [bestEnd] = Array.from(ends.entries()).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]
    quarterEnds.set(bestEnd, slots.get(key)!)
  }

  const calendar: FiscalCalendar = { quarterEnds }
  calendarCache.set(facts, calendar)
  return calendar
}

/** Der Eintrag, dessen Einreichung dem Datum am nächsten liegt; bei Gleichstand der jüngere */
function closestFiled(entries: XbrlFactEntry[], filed: string): XbrlFactEntry | undefined {
  const target = dayMs(filed)
  let best: XbrlFactEntry | undefined
  for (const entry of entries) {
    if (!best) { best = entry; continue }
    const distance = Math.abs(dayMs(entry.filed) - target)
    const bestDistance = Math.abs(dayMs(best.filed) - target)
    if (distance < bestDistance || (distance === bestDistance && entry.filed > best.filed)) best = entry
  }
  return best
}

/** Die älteste Einreichung; bei gleichem Datum bleibt die erste */
function earliestFiled(entries: XbrlFactEntry[]): XbrlFactEntry | undefined {
  let best: XbrlFactEntry | undefined
  for (const entry of entries) {
    if (!best || entry.filed < best.filed) best = entry
  }
  return best
}

/** Die jüngste Einreichung; bei gleichem Datum bleibt die erste */
function latestFiled(entries: XbrlFactEntry[]): XbrlFactEntry | undefined {
  let best: XbrlFactEntry | undefined
  for (const entry of entries) {
    if (!best || entry.filed > best.filed) best = entry
  }
  return best
}

/**
 * Einzelquartale eines Tags. Der zurückgegebene Eintrag trägt den Wert des
 * Quartals, `fy`/`fp` nach dem Geschäftsjahr sowie Stichtag und Einreichung des
 * Fakts, mit dem das Quartal endet (bei Q4 die des Jahresberichts).
 */
function extractQuarters(
  entries: XbrlFactEntry[],
  calendar: FiscalCalendar,
  additive: boolean
): Map<string, XbrlFactEntry> {
  // Je Quartal alle Fassungen: Stichtagswert (Bilanz), aufgelaufener Wert seit
  // Jahresbeginn, Dreimonatswert
  interface Parts {
    slot: QuarterSlot
    instant: XbrlFactEntry[]
    toDate: XbrlFactEntry[]
    single: XbrlFactEntry[]
  }
  const partsByYear = new Map<number, Map<number, Parts>>()

  for (const entry of entries) {
    if (!entry.end) continue
    if (!ANNUAL_FORMS.includes(entry.form) && !QUARTERLY_FORMS.includes(entry.form)) continue
    const slot = calendar.quarterEnds.get(entry.end)
    if (!slot) continue

    const yearParts = partsByYear.get(slot.fiscalYear) ?? new Map<number, Parts>()
    const parts = yearParts.get(slot.quarter) ?? { slot, instant: [], toDate: [], single: [] }
    yearParts.set(slot.quarter, parts)
    partsByYear.set(slot.fiscalYear, yearParts)

    if (!entry.start) {
      parts.instant.push(entry)
      continue
    }
    const start = dayMs(entry.start)
    if (Math.abs(start - slot.yearStart) <= YEAR_START_TOLERANCE_DAYS * DAY_MS) {
      parts.toDate.push(entry)
      continue
    }
    const days = (dayMs(entry.end) - start) / DAY_MS + 1
    if (days >= QUARTER_MIN_DAYS && days <= QUARTER_MAX_DAYS) parts.single.push(entry)
  }

  // Q1 bis Q3 stehen im Quartalsbericht, das Jahresende im Jahresbericht. Der
  // jeweils andere Bericht zählt nur, wenn dieser fehlt: Die Quartalsübersicht im
  // Anhang eines 10-K ist ungeprüft (Amazon hat dort 2012 die Quartale von 2011
  // und 2012 vertauscht).
  const fromOwnReport = (versions: XbrlFactEntry[], quarter: number): XbrlFactEntry[] => {
    const own = versions.filter(entry => QUARTERLY_FORMS.includes(entry.form) !== (quarter === 4))
    return own.length > 0 ? own : versions
  }

  const results = new Map<string, XbrlFactEntry>()

  const annualVersionsOf = (fiscalYear: number): XbrlFactEntry[] =>
    (partsByYear.get(fiscalYear)?.get(4)?.toDate ?? []).filter(entry => ANNUAL_FORMS.includes(entry.form))
  const quarterlyVersionsOf = (fiscalYear: number, quarter: number, kind: 'toDate' | 'single'): XbrlFactEntry[] =>
    (partsByYear.get(fiscalYear)?.get(quarter)?.[kind] ?? []).filter(entry => QUARTERLY_FORMS.includes(entry.form))
  /** Verhältnis eines später gemeldeten Werts zu seiner früheren Fassung; 1 = unverändert */
  const change = (now: XbrlFactEntry | undefined, before: XbrlFactEntry | undefined): number =>
    now && before && before.val !== 0 ? now.val / before.val : 1

  for (const [fiscalYear, yearParts] of partsByYear) {
    // Solange ein Geschäftsjahr nur in seinem eigenen Jahresbericht steht, tragen
    // die Quartalsberichte des Folgejahres schon Vergleichswerte, die jünger sind
    // als der Jahreswert. Beide passen nur zusammen, wenn sie auf demselben Stand
    // stehen. Ob der Jahresbericht selbst die Zahlen umgestellt hat, zeigt das
    // Vorjahr: Er nennt es anders als der Bericht davor, der Bericht zum dritten
    // Quartal aber noch nicht.
    //  - Nicht umgestellt: Es gelten die Quartalsberichte des Jahres selbst.
    //    Spätere Vergleichswerte tragen Umstellungen, die der Jahreswert erst mit
    //    dem nächsten Jahresbericht bekommt.
    //  - Umgestellt (Occidental 2025: Chemiesparte im 10-K herausgerechnet): Es
    //    gelten die Vergleichswerte des Folgejahres, sobald sie bis zum dritten
    //    Quartal vorliegen und untereinander aufgehen. Tun sie das nicht, liegt
    //    eine weitere Umstellung dazwischen (Honeywell 2025: neun Monate im Oktober
    //    2026 von 30,6 auf 14,7 Mrd. $ gekürzt, Jahresumsatz 37,4). Dann bleibt Q4
    //    leer, statt 22,7 Mrd. $ zu melden.
    let upToAnnualFiled: string | null = null
    let fourthQuarter = true

    const annual = latestFiled(annualVersionsOf(fiscalYear))
    const onlyOwnReport = !!annual?.end
      && dayMs(annual.filed) - dayMs(annual.end) <= OWN_ANNUAL_REPORT_DAYS * DAY_MS
    if (annual && onlyOwnReport) {
      // Um wie viel der Jahresbericht das Vorjahr verschiebt, und um wie viel es
      // schon der Bericht zum dritten Quartal tat (Citigroup 2025: beide um 0,5 %,
      // der Jahresbericht bringt also nichts Neues)
      const priorAnnual = annualVersionsOf(fiscalYear - 1)
      const annualChange = change(
        priorAnnual.find(entry => entry.accn === annual.accn),
        latestFiled(priorAnnual.filter(entry => entry.filed < annual.filed))
      )
      const ownNineMonths = earliestFiled(
        quarterlyVersionsOf(fiscalYear, 3, 'toDate').filter(entry => entry.filed <= annual.filed)
      )
      const priorNineMonths = quarterlyVersionsOf(fiscalYear - 1, 3, 'toDate')
      const thirdQuarterChange = change(
        ownNineMonths && priorNineMonths.find(entry => entry.accn === ownNineMonths.accn),
        earliestFiled(priorNineMonths)
      )
      const annualRestates = Math.abs(annualChange - 1) > RESTATEMENT_TOLERANCE
        && Math.abs(annualChange - thirdQuarterChange) > RESTATEMENT_TOLERANCE

      let followingYearFits = false
      if (annualRestates) {
        const later = (quarter: number, kind: 'toDate' | 'single'): XbrlFactEntry | undefined =>
          latestFiled(quarterlyVersionsOf(fiscalYear, quarter, kind).filter(entry => entry.filed > annual.filed))
        const first = later(1, 'toDate') ?? later(1, 'single')
        const second = later(2, 'single')
        const third = later(3, 'single')
        const nineMonths = later(3, 'toDate')
        const complete = !!first && !!nineMonths && (!!second || !!later(2, 'toDate'))
        // Die drei Quartale müssen die neun Monate ergeben. Je Aktie weichen sie
        // durch Rundung um Cents ab, Stückzahlen addieren sich nicht.
        let addsUp = true
        if (additive && first && second && third && nineMonths) {
          const gap = Math.abs(first.val + second.val + third.val - nineMonths.val)
          addsUp = gap <= Math.max(Math.abs(nineMonths.val) * RESTATEMENT_TOLERANCE, PER_SHARE_ROUNDING)
        }
        followingYearFits = complete && addsUp
        if (!followingYearFits) fourthQuarter = false
      }
      if (!followingYearFits) upToAnnualFiled = annual.filed
    }

    const upToAnnual = (versions: XbrlFactEntry[]): XbrlFactEntry[] => {
      if (!upToAnnualFiled) return versions
      const known = versions.filter(entry => entry.filed <= upToAnnualFiled!)
      return known.length > 0 ? known : versions
    }

    // Aufgelaufener Wert bis zum Vorquartal in seiner jüngsten Fassung, und seit
    // wann dieser Wert so gemeldet wird. Bricht ab, sobald ein Quartal fehlt.
    let previous: { val: number; since: string; end?: string } | null = { val: 0, since: '' }

    for (let quarter = 1; quarter <= 4; quarter++) {
      const parts = yearParts.get(quarter)
      if (!parts) {
        previous = null
        continue
      }

      const instant = latestFiled(fromOwnReport(parts.instant, quarter))
      if (instant) {
        results.set(parts.slot.key, { ...instant, fy: parts.slot.fiscalYear, fp: `Q${quarter}` })
        continue
      }

      const toDateVersions = upToAnnual(fromOwnReport(parts.toDate, quarter))
      const toDate = latestFiled(toDateVersions)
      const singleVersions = upToAnnual(fromOwnReport(parts.single, quarter))
      const single = latestFiled(singleVersions)

      // Aufgelaufener Wert minus Vorquartale. Beide Werte liegen nach Anpassungen
      // in mehreren Fassungen vor und müssen aus derselben stammen: Vom Vorquartal
      // gilt die jüngste, vom laufenden die, deren Einreichung ihr am nächsten
      // liegt. Pfizer 2019: Die neun Monate stehen unverändert seit November 2019,
      // der Jahresumsatz wurde im Februar 2021 um Upjohn gekürzt (51,8 auf 41,2
      // Mrd. $). Jahr minus neun Monate stimmt nur mit der ersten Fassung.
      let difference: XbrlFactEntry | null = null
      if (additive && previous && quarter > 1 && toDateVersions.length > 0) {
        const matching: XbrlFactEntry = closestFiled(toDateVersions, previous.since)!
        const val: number = matching.val - previous.val
        const exact: boolean = Number.isInteger(matching.val) && Number.isInteger(previous.val)
        difference = {
          ...matching,
          val: exact ? val : Math.round(val * 1e4) / 1e4,
          start: previous.end ? isoDay(dayMs(previous.end) + DAY_MS) : undefined,
        }
      }

      let value: XbrlFactEntry | null
      if (quarter === 1) {
        value = toDate ?? single ?? null
      } else if (!additive) {
        value = single ?? null
      } else if (quarter === 4) {
        // Jahr minus neun Monate. Einen Dreimonatswert für Q4 nennt nur die
        // Quartalsübersicht im Anhang, und die ist fehleranfällig (Oracle hat dort
        // 2020 den Jahresumsatz als Quartal ausgezeichnet).
        value = fourthQuarter ? difference : null
      } else {
        // Dreimonatswert aus dem Quartalsbericht, sonst die Differenz
        value = single && QUARTERLY_FORMS.includes(single.form) ? single : difference ?? single ?? null
      }

      if (toDate) {
        const sameValue = toDateVersions.filter(entry => entry.val === toDate.val)
        const since = sameValue.reduce((first, entry) => (entry.filed < first ? entry.filed : first), toDate.filed)
        previous = { val: toDate.val, since, end: toDate.end }
      } else if (additive && previous && value) {
        previous = {
          val: previous.val + value.val,
          since: value.filed > previous.since ? value.filed : previous.since,
          end: value.end,
        }
      } else {
        previous = null
      }

      if (value) {
        results.set(parts.slot.key, { ...value, fy: parts.slot.fiscalYear, fp: `Q${quarter}` })
      }
    }
  }

  return results
}

/**
 * Extrahiert Werte für ein XBRL-Konzept aus den CompanyFacts.
 *
 * WICHTIG: Jede 10-K enthält Vergleichsdaten der Vorjahre!
 * MSFT's FY2025 10-K hat z.B. 3 Revenue-Einträge: CY2023, CY2024, CY2025.
 * Deshalb nutzen wir das `end`-Datum als Period-Key, NICHT `fy`.
 * Bei mehreren Einträgen für die gleiche Periode gewinnt der neueste Filing.
 *
 * Schlüssel: "2025-FY" bei Jahreswerten, "2025-Q3" bei Quartalen, beide nach
 * Geschäftsjahr (fiscalYearOfPeriodEnd). Quartale sind Einzelquartale, siehe
 * extractQuarters.
 */
function extractConcept(
  facts: XbrlCompanyFacts,
  conceptKey: string,
  formFilter: 'annual' | 'quarterly'
): Map<string, XbrlFactEntry> {
  const conceptDef = conceptDefOf(conceptKey)
  if (!conceptDef) return new Map()

  // Bestimme welche Taxonomie(n) vorhanden sind
  const taxonomies = conceptSources(facts, conceptKey)
  if (taxonomies.length === 0) return new Map()

  // Sammle Einträge von ALLEN Konzepten, nimm das mit der besten Abdeckung.
  // Grund: Manche Unternehmen wechseln XBRL-Tags (z.B. Mastercard: "Revenues"
  // hat 17 Jahre, "RevenueFromContractWithCustomer..." nur 4 Jahre).
  const candidateMaps: Map<string, XbrlFactEntry>[] = []
  const quartersByConcept = new Map<object, Map<string, XbrlFactEntry>>()

  for (const taxonomy of taxonomies) {
  for (const conceptName of taxonomy.conceptNames) {
    const concept = taxonomy.source[conceptName]
    if (!concept) continue

    if (formFilter === 'quarterly') {
      const quarters = extractQuarters(
        Object.values(concept.units).flat() as XbrlFactEntry[],
        getFiscalCalendar(facts),
        !conceptDef.noQuarterDiff
      )
      if (quarters.size > 0) {
        candidateMaps.push(quarters)
        quartersByConcept.set(concept, quarters)
      }
      continue
    }

    const conceptResults = new Map<string, XbrlFactEntry>()

    for (const [, entries] of Object.entries(concept.units) as [string, XbrlFactEntry[]][]) {
      for (const entry of entries) {
        if (!ANNUAL_FORMS.includes(entry.form)) continue
        if (entry.fp !== 'FY') continue

        const endDate = entry.end
        if (!endDate) continue

        // Full-Year Filter: nur Einträge ≥300 Tage (filtert Quartals-Breakdowns)
        if (entry.start) {
          const days = (new Date(endDate).getTime() - new Date(entry.start).getTime()) / 86400000
          if (days < 300) continue
        }

        // Jahresperioden nach Geschäftsjahr, nicht nach Kalenderjahr des Stichtags
        // (sonst kollidieren 52/53-Wochen-Jahre, siehe fiscalYearOfPeriodEnd)
        const key = `${fiscalYearOfPeriodEnd(endDate) ?? endDate.slice(0, 4)}-FY`

        const existing = conceptResults.get(key)
        if (!existing || entry.filed > existing.filed) {
          conceptResults.set(key, entry)
        }
      }
    }

    if (conceptResults.size > 0) {
      candidateMaps.push(conceptResults)
    }
  } // end conceptName loop
  } // end taxonomy loop

  const results = mergeCandidates(candidateMaps, !!conceptDef.latestFilingFirst)
  if (formFilter !== 'quarterly') return results

  // Die Quartale eines Geschäftsjahres nehmen das Tag, das auch die Jahresperiode
  // trägt (im laufenden Jahr das des Vorjahres). Sonst wählte die Abdeckung für
  // Jahr und Quartal verschiedene Tags: Home Depots Abschreibungen ergäben über
  // vier Quartale 1,71 Mrd. $ neben 1,81 im Jahr, Costcos Eigenkapital zum
  // Jahresende zwei verschiedene Zahlen.
  // Meldet dieses Tag in dem Jahr keine Quartale, gilt das Tag, das in der
  // Zusammenführung die meisten Quartale des Jahres stellt. Je Quartal einzeln
  // gewählt, mischte sie Tags innerhalb eines Jahres: Microsoft 2016 bekam Q1 bis
  // Q3 aus dem Gesamtumsatz und Q4 aus den Produktumsätzen (14,0 statt 20,6 Mrd. $).
  const annual = extractConcept(facts, conceptKey, 'annual')
  const yearOfAnnualEntry = new Map<XbrlFactEntry, number>()
  for (const [key, entry] of annual) yearOfAnnualEntry.set(entry, parseInt(key))

  const annualConcept = new Map<number, object>()
  for (const concept of quartersByConcept.keys()) {
    for (const entry of Object.values((concept as any).units).flat() as XbrlFactEntry[]) {
      const year = yearOfAnnualEntry.get(entry)
      if (year !== undefined) annualConcept.set(year, concept)
    }
  }

  const fiscalYears = new Set<number>()
  for (const entry of results.values()) fiscalYears.add(entry.fy)

  for (const year of fiscalYears) {
    const keys = [1, 2, 3, 4].map(quarter => `${year}-Q${quarter}`)
    const reports = (concept: object | undefined): boolean =>
      !!concept && keys.some(key => quartersByConcept.get(concept)!.has(key))

    let owner = annual.has(`${year}-FY`) ? annualConcept.get(year) : annualConcept.get(year - 1)
    if (!reports(owner)) {
      owner = undefined
      let most = 0
      for (const [concept, quarters] of quartersByConcept) {
        const chosen = keys.filter(key => quarters.has(key) && quarters.get(key) === results.get(key)).length
        if (chosen > most) {
          most = chosen
          owner = concept
        }
      }
    }
    if (!owner) continue

    const own = quartersByConcept.get(owner)!
    for (const key of keys) {
      const entry = own.get(key)
      if (entry) results.set(key, entry)
    }
  }

  return results
}

/**
 * Führt die Ergebnisse der einzelnen Tags eines Konzepts zusammen
 * (Schlüssel wie in extractConcept).
 */
function mergeCandidates(
  candidateMaps: Map<string, XbrlFactEntry>[],
  latestFilingFirst: boolean
): Map<string, XbrlFactEntry> {
  const results = new Map<string, XbrlFactEntry>()

  // Wähle das Konzept mit der besten Abdeckung, fülle Lücken aus den anderen.
  // Grund: Mastercard hat 2007-2014 unter "Revenues", 2015-2016 unter
  // "SalesRevenueNet", 2017-2025 wieder unter "Revenues". Nur mergen
  // liefert die volle Historie.
  if (candidateMaps.length === 0) return results

  // Umsatz: Die Firmen wechseln das Tag, und dasselbe Tag meint nicht in jedem Jahr
  // dasselbe. Pfizer führt unter "RevenueFromContractWithCustomer..." bis 2020 den
  // Gesamtumsatz, ab 2021 nur die Produktumsätze (2023: 50,9 Mrd. $); der Gesamtumsatz
  // steht seitdem unter "Revenues" (59,6 Mrd. $). Das Tag mit den meisten Jahren war
  // das erste, die Aktienseite zeigte drei Jahre lang 9 bis 15 % zu wenig Umsatz.
  // Deshalb zählt hier je Periode:
  //  1. Die jüngste Einreichung. So wird schon innerhalb eines Tags gewählt, hier gilt
  //     es auch zwischen den Tags: Spätere Berichte tragen das aktuelle Tag und die
  //     angepassten Vorjahre.
  //  2. In derselben Einreichung die Reihenfolge aus XBRL_CONCEPTS (Gesamtumsatz vor
  //     Teilumsatz). Ein späteres Tag verdrängt ein früheres nur, wenn es mehr Jahre
  //     abdeckt UND den größeren Wert trägt: General Mills und BlackRock melden unter
  //     "Revenues" nur einen Teil, der Gesamtumsatz steht im Vertrags-Tag.
  //     Mehr Jahre allein reichen nicht (Pfizer, Lyft, Honeywell: das Tag mit der
  //     längeren Reihe ist der Teil), der größere Wert allein auch nicht (Mastercard
  //     meldet im Vertrags-Tag den Umsatz vor Rabatten, Dominion in manchen Jahren
  //     mehr Vertragsumsatz als Gesamtumsatz).
  // Geprüft im Dezember 2026 an 297 Firmen gegen FMP: 55 Jahreswerte besser, 8 schlechter.
  if (latestFilingFirst) {
    const coverage = new Map<string, number>()
    for (const candidate of candidateMaps) {
      for (const [key, entry] of candidate) {
        const chosen = results.get(key)
        const replaces = !chosen
          || entry.filed > chosen.filed
          || (entry.filed === chosen.filed
            && candidate.size > (coverage.get(key) ?? 0)
            && entry.val > chosen.val)
        if (replaces) {
          results.set(key, entry)
          coverage.set(key, candidate.size)
        }
      }
    }
    return results
  }

  // Sortiere: meiste Perioden zuerst
  candidateMaps.sort((a, b) => b.size - a.size)

  // Beste Quelle als Basis, Lücken aus den anderen füllen
  for (const [key, entry] of candidateMaps[0]) {
    results.set(key, entry)
  }

  // Lücken aus den restlichen Quellen auffüllen
  for (let i = 1; i < candidateMaps.length; i++) {
    for (const [key, entry] of candidateMaps[i]) {
      if (!results.has(key)) {
        results.set(key, entry)
      }
    }
  }

  return results
}

/**
 * Baut ein Period-Key Set auf aus den verfügbaren Daten.
 * Revenue ist der Anchor – nur Perioden mit Revenue werden zurückgegeben.
 */
function buildPeriodKeys(
  facts: XbrlCompanyFacts,
  mode: 'annual' | 'quarterly',
  years: number
): string[] {
  const formFilter = mode === 'annual' ? 'annual' : 'quarterly'
  const revenueData = extractConcept(facts, 'revenue', formFilter)

  // Sortiere nach Fiscal Year und Period
  const keys = Array.from(revenueData.keys()).sort((a, b) => {
    const [fyA, fpA] = a.split('-')
    const [fyB, fpB] = b.split('-')
    if (fyA !== fyB) return parseInt(fyA) - parseInt(fyB)
    return fpA.localeCompare(fpB)
  })

  // Limitiere auf gewünschte Anzahl Jahre
  const maxEntries = mode === 'annual' ? years : years * 4
  return keys.slice(-maxEntries)
}

// ─── Main API ────────────────────────────────────────────────────────────────

export async function getSecFinancials(
  ticker: string,
  options: { years?: number; period?: 'annual' | 'quarterly' } = {}
): Promise<SecFinancialResponse> {
  const { years = 10, period = 'annual' } = options

  const cik = await getCIK(ticker)
  if (!cik) {
    throw new Error(`Kein CIK-Mapping für Ticker: ${ticker}.`)
  }

  const facts = await fetchCompanyFacts(cik)
  const formFilter = period === 'annual' ? 'annual' : 'quarterly'

  // Alle Konzepte extrahieren
  const conceptData: Record<string, Map<string, XbrlFactEntry>> = {}
  for (const key of Object.keys(XBRL_CONCEPTS)) {
    conceptData[key] = extractConcept(facts, key, formFilter)
  }
  // Schuldenposten einzeln, nur für die Summe (siehe totalDebtOf)
  const debtData: Record<string, Map<string, XbrlFactEntry>> = {}
  for (const tag of DEBT_TAGS) {
    debtData[tag] = extractConcept(facts, tag, formFilter)
  }

  // Perioden aufbauen (basierend auf Revenue als Anchor)
  const periodKeys = buildPeriodKeys(facts, period, years)

  // Perioden zusammenbauen
  const periods: SecFinancialPeriod[] = periodKeys.map(key => {
    const [endYear, fp] = key.split('-')
    const fiscalYear = parseInt(endYear)
    const fiscalPeriod = fp

    // Revenue-Eintrag als Referenz für `filed` Datum und End-Datum
    const revenueEntry = conceptData.revenue?.get(key)
    const endDate = revenueEntry?.end || ''

    const getValue = (conceptKey: string): number | null => {
      const entry = conceptData[conceptKey]?.get(key)
      return entry ? entry.val : null
    }

    const operatingCF = getValue('operatingCashFlow')
    const capexVal = getValue('capex')

    // Dividend per Share: direkt aus XBRL oder berechnet aus Total / Shares
    let dividendPS = getValue('dividendPerShare')
    if (dividendPS === null) {
      const totalDiv = getValue('dividendsPaid')
      const shares = getValue('sharesOutstanding')
      if (totalDiv !== null && shares !== null && shares > 0) {
        dividendPS = Math.abs(totalDiv) / shares
        // Auf 2 Dezimalstellen runden
        dividendPS = Math.round(dividendPS * 100) / 100
      }
    }

    return {
      // Die Bezeichnung folgt dem Schlüssel: das Geschäftsjahr aus fiscalYearOfPeriodEnd,
      // bei Quartalen das Jahr, zu dem sie gehören (nicht das Kalenderjahr des Stichtags).
      period: fiscalPeriod === 'FY' ? endYear : `${fp} ${endYear}`,
      fiscalYear,
      fiscalPeriod,
      filed: revenueEntry?.filed || '',
      ...(endDate && { periodEnd: endDate }),
      // Income Statement
      revenue: getValue('revenue'),
      netIncome: getValue('netIncome'),
      // GrossProfit: direkt aus XBRL, oder berechnet aus Revenue - CostOfRevenue
      grossProfit: getValue('grossProfit') ?? (
        getValue('revenue') !== null && getValue('costOfRevenue') !== null
          ? getValue('revenue')! - getValue('costOfRevenue')!
          : null
      ),
      operatingIncome: getValue('operatingIncome'),
      costOfRevenue: getValue('costOfRevenue'),
      eps: getValue('eps'),
      epsBasic: getValue('epsBasic'),
      rd: getValue('rd'),
      sga: getValue('sga'),
      incomeTax: getValue('incomeTax'),
      interestExpense: getValue('interestExpense'),
      depreciation: getValue('depreciation'),
      // Balance Sheet
      totalAssets: getValue('totalAssets'),
      totalLiabilities: getValue('totalLiabilities'),
      shareholdersEquity: getValue('shareholdersEquity'),
      cash: getValue('cash'),
      longTermDebt: getValue('longTermDebt'),
      shortTermDebt: getValue('shortTermDebt'),
      totalDebt: totalDebtOf(tag => debtData[tag]?.get(key)?.val ?? null),
      inventory: getValue('inventory'),
      accountsReceivable: getValue('accountsReceivable'),
      accountsPayable: getValue('accountsPayable'),
      goodwill: getValue('goodwill'),
      propertyPlantEquip: getValue('propertyPlantEquip'),
      sharesOutstanding: getValue('sharesOutstanding'),
      // Cash Flow
      operatingCashFlow: operatingCF,
      capex: capexVal,
      freeCashFlow: operatingCF !== null && capexVal !== null
        ? operatingCF - Math.abs(capexVal)
        : null,
      dividendPerShare: dividendPS,
      dividendsPaid: getValue('dividendsPaid'),
      shareRepurchase: getValue('shareRepurchase'),
      // Meta
      source: 'sec-xbrl',
    }
  })

  // Verfügbare Metriken ermitteln
  const availableMetrics = [...Object.keys(XBRL_CONCEPTS), 'totalDebt'].filter(key =>
    periods.some(p => (p as any)[key] !== null)
  )

  return {
    ticker: ticker.toUpperCase(),
    entityName: facts.entityName || ticker,
    cik,
    periods,
    availableMetrics,
    totalPeriodsAvailable: periodKeys.length,
    source: 'sec-xbrl',
    fetchedAt: new Date().toISOString(),
  }
}
