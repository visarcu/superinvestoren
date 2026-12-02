// src/components/stock/StockFinancialsClient.tsx
// Ansicht "Finanzen" im Bereich Zahlen: Gewinn- und Verlustrechnung, Bilanz und
// Kapitalflussrechnung als Tabelle, jüngste Periode links. Oben vier Werte zum
// gewählten Abschluss.
//
// Die Zahlen kommen aus /api/financials/[ticker] (rawStatements) und stehen in
// der Währung, in der das Unternehmen berichtet. Wie im Geschäftsbericht gilt
// eine Einheit für die ganze Tabelle ("in Mio. $"), nur Werte je Aktie und
// Quoten tragen ihre eigene.
//
// Ohne Premium wie bisher: die letzten fünf Geschäftsjahre, Quartale und zehn
// Jahre sind gesperrt.
'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { LockClosedIcon } from '@heroicons/react/24/solid'
import { currencySymbol } from '@/lib/displayFormat'
import { loadOwnerEarnings } from '@/lib/ownerEarningsData'
import type { OwnerEarningsYear } from '@/lib/ownerEarnings'
import { big, currencyName, dateDE, MONTHS_LONG, num, pct } from './format'
import { quarterLabel } from './metricData'
import { usePremium } from './usePremium'
import './stock.css'

type StatementKey = 'income' | 'balance' | 'cashflow'
type Period = 'annual' | 'quarterly'
type Raw = Record<string, any>
type Kind = 'money' | 'share' | 'shares' | 'pct' | 'growth' | 'ratio'

interface Line {
  label: string
  kind: Kind
  /** Wert einer Periode. lagged ist die Vergleichsperiode (Vorjahr, bei Quartalen das Vorjahresquartal). */
  get: (row: Raw, lagged: Raw | undefined) => number | null
  /** total: Zwischensumme, major: Ergebniszeile des Abschlusses */
  weight?: 'total' | 'major'
  /** Abgeleitete Zeile (Marge, Wachstum): eingerückt und gedämpft */
  derived?: boolean
  /** Entfällt, wenn sie in keiner gezeigten Periode einen Wert hat */
  optional?: boolean
}
interface Section { title: string; lines: Line[] }

const FREE_YEARS = 5

const val = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** Anteil in Prozent; null, wenn der Nenner fehlt oder nicht positiv ist */
const share = (part: number | null, whole: number | null): number | null =>
  part == null || whole == null || whole <= 0 ? null : (part / whole) * 100
/** Veränderung in Prozent. Nur definiert, wenn der Vergleichswert positiv war: Nach einem Verlust gibt es keine Rate. */
const growth = (current: number | null, previous: number | null): number | null =>
  current == null || previous == null || previous <= 0 ? null : ((current - previous) / previous) * 100
/** Was die genannten Posten von einer Summe nicht erklären. So ergeben die Zeilen eines Abschnitts immer seine Summe. */
function rest(total: number | null, ...parts: Array<number | null>): number | null {
  if (total == null) return null
  const left = total - parts.reduce<number>((sum, part) => sum + (part ?? 0), 0)
  return Math.abs(left) < Math.max(1, Math.abs(total)) * 1e-9 ? 0 : left
}

const money = (label: string, field: string, optional = false): Line => ({ label, kind: 'money', optional, get: row => val(row[field]) })
const total = (label: string, field: string): Line => ({ label, kind: 'money', weight: 'total', get: row => val(row[field]) })
const major = (label: string, field: string): Line => ({ label, kind: 'money', weight: 'major', get: row => val(row[field]) })

const INCOME: Section[] = [
  {
    title: 'Umsatz und Rohertrag',
    lines: [
      major('Umsatz', 'revenue'),
      { label: 'Wachstum', kind: 'growth', derived: true, get: (row, lagged) => growth(val(row.revenue), val(lagged?.revenue)) },
      money('Herstellungskosten', 'costOfRevenue'),
      total('Bruttoergebnis', 'grossProfit'),
      { label: 'Bruttomarge', kind: 'pct', derived: true, get: row => share(val(row.grossProfit), val(row.revenue)) },
    ],
  },
  {
    title: 'Betrieb',
    lines: [
      money('Forschung und Entwicklung', 'researchAndDevelopmentExpenses', true),
      money('Vertrieb und Verwaltung', 'sellingGeneralAndAdministrativeExpenses'),
      {
        label: 'Sonstige betriebliche Aufwendungen', kind: 'money', optional: true,
        get: row => rest(val(row.operatingExpenses), val(row.researchAndDevelopmentExpenses), val(row.sellingGeneralAndAdministrativeExpenses)),
      },
      total('Betriebliche Aufwendungen', 'operatingExpenses'),
      major('Betriebsergebnis (EBIT)', 'operatingIncome'),
      { label: 'Betriebsmarge', kind: 'pct', derived: true, get: row => share(val(row.operatingIncome), val(row.revenue)) },
      money('EBITDA', 'ebitda'),
      money('Abschreibungen', 'depreciationAndAmortization'),
    ],
  },
  {
    title: 'Finanzergebnis und Steuern',
    lines: [
      money('Zinserträge', 'interestIncome', true),
      { label: 'Zinsaufwand', kind: 'money', optional: true, get: row => { const v = val(row.interestExpense); return v == null ? null : Math.abs(v) } },
      {
        label: 'Finanz- und sonstiges Ergebnis', kind: 'money',
        get: row => {
          const before = val(row.incomeBeforeTax)
          const operating = val(row.operatingIncome)
          return before == null || operating == null ? val(row.totalOtherIncomeExpensesNet) : before - operating
        },
      },
      total('Ergebnis vor Steuern', 'incomeBeforeTax'),
      money('Ertragsteuern', 'incomeTaxExpense'),
      { label: 'Steuerquote', kind: 'pct', derived: true, get: row => share(val(row.incomeTaxExpense), val(row.incomeBeforeTax)) },
      major('Nettogewinn', 'netIncome'),
      { label: 'Nettomarge', kind: 'pct', derived: true, get: row => share(val(row.netIncome), val(row.revenue)) },
    ],
  },
  {
    title: 'Je Aktie',
    lines: [
      { label: 'Gewinn je Aktie', kind: 'share', get: row => val(row.eps) },
      { label: 'Gewinn je Aktie, verwässert', kind: 'share', get: row => val(row.epsdiluted) ?? val(row.eps) },
      { label: 'Aktien im Durchschnitt', kind: 'shares', get: row => val(row.weightedAverageShsOut) },
      { label: 'Aktien im Durchschnitt, verwässert', kind: 'shares', get: row => val(row.weightedAverageShsOutDil) ?? val(row.weightedAverageShsOut) },
    ],
  },
]

const BALANCE: Section[] = [
  {
    title: 'Umlaufvermögen',
    lines: [
      money('Liquide Mittel', 'cashAndCashEquivalents'),
      money('Kurzfristige Anlagen', 'shortTermInvestments', true),
      money('Forderungen', 'netReceivables'),
      money('Vorräte', 'inventory', true),
      {
        label: 'Sonstiges Umlaufvermögen', kind: 'money', optional: true,
        get: row => rest(val(row.totalCurrentAssets), val(row.cashAndCashEquivalents), val(row.shortTermInvestments), val(row.netReceivables), val(row.inventory)),
      },
      total('Umlaufvermögen', 'totalCurrentAssets'),
    ],
  },
  {
    title: 'Anlagevermögen',
    lines: [
      money('Sachanlagen', 'propertyPlantEquipmentNet'),
      money('Geschäfts- oder Firmenwert', 'goodwill', true),
      money('Immaterielle Vermögenswerte', 'intangibleAssets', true),
      money('Langfristige Anlagen', 'longTermInvestments', true),
      {
        label: 'Sonstiges Anlagevermögen', kind: 'money', optional: true,
        get: row => rest(val(row.totalNonCurrentAssets), val(row.propertyPlantEquipmentNet), val(row.goodwill), val(row.intangibleAssets), val(row.longTermInvestments)),
      },
      total('Anlagevermögen', 'totalNonCurrentAssets'),
      // Banken und Versicherer gliedern nicht nach Fristen: Dann steht hier fast alles
      {
        label: 'Sonstige Vermögenswerte', kind: 'money', optional: true,
        get: row => rest(val(row.totalAssets), val(row.totalCurrentAssets), val(row.totalNonCurrentAssets)),
      },
      major('Bilanzsumme', 'totalAssets'),
    ],
  },
  {
    title: 'Kurzfristige Verbindlichkeiten',
    lines: [
      money('Verbindlichkeiten aus Lieferungen', 'accountPayables'),
      money('Kurzfristige Finanzschulden', 'shortTermDebt', true),
      money('Erhaltene Anzahlungen', 'deferredRevenue', true),
      {
        label: 'Sonstige kurzfristige Verbindlichkeiten', kind: 'money', optional: true,
        get: row => rest(val(row.totalCurrentLiabilities), val(row.accountPayables), val(row.shortTermDebt), val(row.deferredRevenue)),
      },
      total('Kurzfristige Verbindlichkeiten', 'totalCurrentLiabilities'),
    ],
  },
  {
    title: 'Langfristige Verbindlichkeiten',
    lines: [
      money('Langfristige Finanzschulden', 'longTermDebt', true),
      {
        label: 'Sonstige langfristige Verbindlichkeiten', kind: 'money', optional: true,
        get: row => rest(val(row.totalNonCurrentLiabilities), val(row.longTermDebt)),
      },
      total('Langfristige Verbindlichkeiten', 'totalNonCurrentLiabilities'),
      {
        label: 'Sonstige Verbindlichkeiten', kind: 'money', optional: true,
        get: row => rest(val(row.totalLiabilities), val(row.totalCurrentLiabilities), val(row.totalNonCurrentLiabilities)),
      },
      total('Verbindlichkeiten', 'totalLiabilities'),
    ],
  },
  {
    title: 'Eigenkapital',
    lines: [
      money('Gezeichnetes Kapital', 'commonStock', true),
      money('Gewinnrücklagen', 'retainedEarnings', true),
      {
        label: 'Sonstiges Eigenkapital', kind: 'money', optional: true,
        get: row => rest(val(row.totalStockholdersEquity), val(row.commonStock), val(row.retainedEarnings)),
      },
      major('Eigenkapital', 'totalStockholdersEquity'),
      money('Anteile anderer Gesellschafter', 'minorityInterest', true),
    ],
  },
  {
    title: 'Verschuldung',
    lines: [
      money('Finanzschulden', 'totalDebt', true),
      {
        label: 'Nettoverschuldung', kind: 'money', optional: true,
        get: row => {
          const debt = val(row.totalDebt)
          const cash = val(row.cashAndCashEquivalents)
          return val(row.netDebt) ?? (debt == null || cash == null ? null : debt - cash)
        },
      },
      {
        label: 'Verschuldungsgrad', kind: 'ratio', derived: true,
        get: row => { const debt = val(row.totalDebt); const equity = val(row.totalStockholdersEquity); return debt == null || equity == null || equity <= 0 ? null : debt / equity },
      },
    ],
  },
]

const CASHFLOW: Section[] = [
  {
    title: 'Laufendes Geschäft',
    lines: [
      money('Nettogewinn', 'netIncome'),
      money('Abschreibungen', 'depreciationAndAmortization'),
      money('Aktienbasierte Vergütung', 'stockBasedCompensation', true),
      money('Latente Steuern', 'deferredIncomeTax', true),
      money('Veränderung des Working Capital', 'changeInWorkingCapital'),
      {
        label: 'Sonstiges', kind: 'money', optional: true,
        get: row => rest(
          val(row.netCashProvidedByOperatingActivities), val(row.netIncome), val(row.depreciationAndAmortization),
          val(row.stockBasedCompensation), val(row.deferredIncomeTax), val(row.changeInWorkingCapital),
        ),
      },
      total('Operativer Cashflow', 'netCashProvidedByOperatingActivities'),
    ],
  },
  {
    title: 'Investitionen',
    lines: [
      money('Investitionen in Sachanlagen', 'capitalExpenditure'),
      money('Übernahmen', 'acquisitionsNet', true),
      money('Kauf von Wertpapieren', 'purchasesOfInvestments', true),
      money('Verkauf von Wertpapieren', 'salesMaturitiesOfInvestments', true),
      {
        label: 'Sonstiges', kind: 'money', optional: true,
        get: row => rest(
          val(row.netCashUsedForInvestingActivites), val(row.capitalExpenditure), val(row.acquisitionsNet),
          val(row.purchasesOfInvestments), val(row.salesMaturitiesOfInvestments),
        ),
      },
      total('Cashflow aus Investitionen', 'netCashUsedForInvestingActivites'),
    ],
  },
  {
    title: 'Finanzierung',
    lines: [
      money('Dividenden', 'dividendsPaid', true),
      money('Aktienrückkäufe', 'commonStockRepurchased', true),
      money('Ausgabe von Aktien', 'commonStockIssued', true),
      money('Aufnahme und Tilgung von Schulden', 'debtRepayment', true),
      {
        label: 'Sonstiges', kind: 'money', optional: true,
        get: row => rest(
          val(row.netCashUsedProvidedByFinancingActivities), val(row.dividendsPaid), val(row.commonStockRepurchased),
          val(row.commonStockIssued), val(row.debtRepayment),
        ),
      },
      total('Cashflow aus Finanzierung', 'netCashUsedProvidedByFinancingActivities'),
    ],
  },
  {
    title: 'Ergebnis',
    lines: [
      money('Wechselkurseffekte', 'effectOfForexChangesOnCash', true),
      major('Veränderung der liquiden Mittel', 'netChangeInCash'),
      total('Free Cash Flow', 'freeCashFlow'),
      { label: 'Operativer Cashflow je Nettogewinn', kind: 'pct', derived: true, get: row => share(val(row.netCashProvidedByOperatingActivities), val(row.netIncome)) },
    ],
  },
]

const STATEMENTS: Array<{ key: StatementKey; name: string; short: string; sections: Section[] }> = [
  { key: 'income', name: 'Gewinn- und Verlustrechnung', short: 'Gewinn und Verlust', sections: INCOME },
  { key: 'balance', name: 'Bilanz', short: 'Bilanz', sections: BALANCE },
  { key: 'cashflow', name: 'Kapitalflussrechnung', short: 'Cashflow', sections: CASHFLOW },
]

/** Eine Einheit für die ganze Tabelle, gewählt nach dem größten Betrag */
interface Scale { divisor: number; digits: number; name: string }
function scaleFor(max: number): Scale {
  if (max >= 1e12) return { divisor: 1e9, digits: 1, name: 'Mrd.' }
  if (max >= 1e9) return { divisor: 1e6, digits: 0, name: 'Mio.' }
  if (max >= 1e7) return { divisor: 1e6, digits: 1, name: 'Mio.' }
  return { divisor: 1e3, digits: 0, name: 'Tsd.' }
}

const signed = (rate: number | null | undefined): string => pct(rate, 1, true)
const dash = <span className="text-theme-muted">–</span>

/** rowMax: größter Betrag der Zeile, damit alle Spalten einer Zeile gleich viele Stellen tragen */
function cell(kind: Kind, value: number | null, scale: Scale, rowMax = 0): React.ReactNode {
  if (value == null) return dash
  if (kind === 'money') return value === 0 ? dash : num(value / scale.divisor, scale.digits)
  if (kind === 'share') return num(value, 2)
  if (kind === 'shares') return num(value / 1e6, rowMax >= 1e9 ? 0 : 1)
  if (kind === 'pct') return pct(value, 1)
  if (kind === 'growth') return <span className={value > 0 ? 'st-up' : value < 0 ? 'st-down' : ''}>{signed(value)}</span>
  return num(value, 2)
}

export default function StockFinancialsClient({ ticker }: { ticker: string }) {
  const { isPremium, loading: premiumLoading } = usePremium()
  const [statement, setStatement] = useState<StatementKey>('income')
  const [period, setPeriod] = useState<Period>('annual')
  // null: noch nichts gewählt. Mit Premium gelten dann zehn Jahre, ohne ein zweites Laden beim Start.
  const [span, setSpan] = useState<number | null>(null)
  const [raw, setRaw] = useState<Record<StatementKey, Raw[]> | null>(null)
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [reloadKey, setReloadKey] = useState(0)
  // Owner Earnings (Buffett) für die Kapitalflussrechnung, je Geschäftsjahr. Leer, wenn nicht schätzbar.
  const [ownerEarnings, setOwnerEarnings] = useState<Map<string, OwnerEarningsYear>>(new Map())

  // Ohne Premium bleibt es bei Jahren und fünf Geschäftsjahren, egal was gewählt ist
  const shownPeriod: Period = isPremium ? period : 'annual'
  const shownYears = isPremium ? span ?? 10 : FREE_YEARS
  // Vergleichsperiode: das Vorjahr, bei Quartalen das Vorjahresquartal (nicht das Vorquartal)
  const lag = shownPeriod === 'quarterly' ? 4 : 1
  const count = shownYears * (shownPeriod === 'quarterly' ? 4 : 1)

  useEffect(() => {
    if (premiumLoading) return
    let cancelled = false
    setPhase('loading')
    // Eine Vergleichsperiode mehr laden, als gezeigt wird, damit auch die älteste Spalte ein Wachstum hat
    fetch(`/api/financials/${ticker}?period=${shownPeriod}&limit=${count + lag}`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(json => {
        if (cancelled) return
        const statements = json?.rawStatements
        const list = (rows: unknown): Raw[] => (Array.isArray(rows) ? rows.filter(row => row && typeof row.date === 'string') : [])
        setRaw({ income: list(statements?.income), balance: list(statements?.balance), cashflow: list(statements?.cashflow) })
        setPhase('ready')
      })
      .catch(() => { if (!cancelled) { setRaw(null); setPhase('failed') } })
    return () => { cancelled = true }
  }, [ticker, shownPeriod, count, lag, premiumLoading, reloadKey])

  useEffect(() => {
    if (statement !== 'cashflow' || shownPeriod !== 'annual') return
    let cancelled = false
    setOwnerEarnings(new Map())
    loadOwnerEarnings(ticker).then(load => {
      // Bei ADRs steht diese Tabelle in Berichtswährung, Owner Earnings aber in Kurswährung.
      // Beides in einer Tabelle wäre falsch, der Tab Bewertung zeigt sie dort.
      if (cancelled || load.status !== 'ok' || load.convertedFrom) return
      setOwnerEarnings(new Map(load.years.map(year => [year.period, year])))
    })
    return () => { cancelled = true }
  }, [ticker, statement, shownPeriod])

  const current = STATEMENTS.find(item => item.key === statement) ?? STATEMENTS[0]
  const all = raw?.[statement] ?? []
  const rows = all.slice(0, count)
  const laggedOf = (index: number): Raw | undefined => all[index + lag]

  const sections = current.sections
    .map(section => ({
      title: section.title,
      lines: section.lines
        .map(line => ({ line, values: rows.map((row, index) => line.get(row, laggedOf(index))) }))
        // Posten, die es bei dieser Firma nicht gibt (keine Vorräte, keine Forschung), bleiben weg
        .filter(entry => !entry.line.optional || entry.values.some(value => value != null && value !== 0)),
    }))
    .filter(section => section.lines.length > 0)
  let largest = 0
  for (const section of sections) {
    for (const entry of section.lines) {
      if (entry.line.kind !== 'money') continue
      for (const value of entry.values) if (value != null) largest = Math.max(largest, Math.abs(value))
    }
  }
  const scale = scaleFor(largest)

  const currency: string = typeof rows[0]?.reportedCurrency === 'string' && rows[0].reportedCurrency ? rows[0].reportedCurrency : 'USD'
  const symbol = currencySymbol(currency)
  const labelOf = (row: Raw): string => (shownPeriod === 'annual' ? String(row.calendarYear || String(row.date).slice(0, 4)) : quarterLabel(String(row.date)))
  const latest = rows[0]
  const previous = laggedOf(0)
  const latestName = latest ? (shownPeriod === 'annual' ? `GJ ${labelOf(latest)}` : labelOf(latest)) : ''
  const versus = shownPeriod === 'annual' ? 'ggü. Vorjahr' : 'ggü. Vorjahresquartal'
  const before = shownPeriod === 'annual' ? 'Vorjahr' : 'Vorjahresquartal'
  // Ende des Geschäftsjahres: bei Jahren der Stichtag, bei Quartalen der des vierten Quartals
  const yearEnd = shownPeriod === 'annual' ? raw?.income[0]?.date : raw?.income.find(row => row.period === 'Q4')?.date
  const fiscalMonth = typeof yearEnd === 'string' ? MONTHS_LONG[Number(yearEnd.slice(5, 7)) - 1] : null
  // Vermutlich ein ADR: an einer US-Börse notiert, berichtet aber in anderer Währung
  const reportsAbroad = !ticker.includes('.') && currency !== 'USD'

  const lockedLink = (label: string) => (
    <Link href="/pricing" title="Mit Premium verfügbar" className="inline-flex h-[26px] items-center gap-1 rounded-md px-2 text-xs font-medium text-theme-muted transition-colors hover:text-theme-primary">
      <LockClosedIcon className="h-3 w-3" />{label}
    </Link>
  )

  const head = (
    <div className="st-sechead">
      <h2>Finanzen</h2>
      <span className="text-xs text-theme-muted">
        {phase === 'ready' && rows.length > 0
          ? `${fiscalMonth ? `Geschäftsjahr endet im ${fiscalMonth}, ` : ''}Angaben in ${scale.name} ${currencyName(currency)}${reportsAbroad ? ', wie berichtet' : ''}`
          : ''}
      </span>
      <div className="st-ctrls">
        <div className="st-seg" role="group" aria-label="Abschluss">
          {STATEMENTS.map(item => (
            <button key={item.key} type="button" aria-pressed={statement === item.key} onClick={() => setStatement(item.key)}>{item.short}</button>
          ))}
        </div>
        <div className="st-seg" role="group" aria-label="Periode">
          <button type="button" aria-pressed={shownPeriod === 'annual'} onClick={() => setPeriod('annual')}>Jahr</button>
          {isPremium
            ? <button type="button" aria-pressed={shownPeriod === 'quarterly'} onClick={() => setPeriod('quarterly')}>Quartal</button>
            : lockedLink('Quartal')}
        </div>
        <div className="st-seg" role="group" aria-label="Zeitraum">
          <button type="button" aria-pressed={shownYears === 5} onClick={() => setSpan(5)}>5{' '}J.</button>
          {isPremium
            ? <button type="button" aria-pressed={shownYears === 10} onClick={() => setSpan(10)}>10{' '}J.</button>
            : lockedLink('10 J.')}
        </div>
      </div>
    </div>
  )

  if (phase !== 'ready' || premiumLoading || rows.length === 0) {
    const loading = phase === 'loading' || premiumLoading
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <section className="st-card flex h-64 flex-col items-center justify-center gap-3 px-4 text-center text-[13px] text-theme-muted">
          {loading
            ? 'Zahlen laden'
            : phase === 'failed'
              ? `Die Abschlüsse von ${ticker} konnten nicht geladen werden.`
              : `Für ${ticker} liegt keine ${current.name} vor.`}
          {!loading && phase === 'failed' && (
            <button type="button" className="st-chip" onClick={() => setReloadKey(key => key + 1)}>Erneut versuchen</button>
          )}
        </section>
      </div>
    )
  }

  // ── Vier Werte zum gewählten Abschluss ─────────────────────────────────────
  const at = (row: Raw | undefined, field: string): number | null => (row ? val(row[field]) : null)
  /** Unterzeile mit Wachstum; nach einem Verlust in der Vergleichsperiode gibt es keine Rate */
  const changeNote = (field: string): string => {
    const rate = growth(at(latest, field), at(previous, field))
    if (rate != null) return `${latestName}, ${signed(rate)} ${versus}`
    const base = at(previous, field)
    return base != null && base <= 0 ? `${latestName}, ${before} nicht positiv` : latestName
  }
  const marginNote = (part: string, whole: string): string => {
    const earlier = share(at(previous, part), at(previous, whole))
    return earlier == null ? latestName : `${before} ${pct(earlier, 1)}`
  }

  let tiles: Array<{ label: string; value: string; sub: string }>
  if (statement === 'income') {
    tiles = [
      { label: 'Umsatz', value: big(at(latest, 'revenue'), symbol), sub: changeNote('revenue') },
      { label: 'Nettogewinn', value: big(at(latest, 'netIncome'), symbol), sub: changeNote('netIncome') },
      { label: 'Bruttomarge', value: pct(share(at(latest, 'grossProfit'), at(latest, 'revenue')), 1), sub: marginNote('grossProfit', 'revenue') },
      { label: 'Nettomarge', value: pct(share(at(latest, 'netIncome'), at(latest, 'revenue')), 1), sub: marginNote('netIncome', 'revenue') },
    ]
  } else if (statement === 'balance') {
    const debt = at(latest, 'totalDebt')
    const cash = at(latest, 'cashAndCashEquivalents')
    const equity = at(latest, 'totalStockholdersEquity')
    const netDebt = at(latest, 'netDebt') ?? (debt == null || cash == null ? null : debt - cash)
    tiles = [
      { label: 'Bilanzsumme', value: big(at(latest, 'totalAssets'), symbol), sub: `Stichtag ${dateDE(String(latest.date))}` },
      { label: 'Eigenkapital', value: big(equity, symbol), sub: changeNote('totalStockholdersEquity') },
      {
        label: 'Nettoverschuldung',
        value: big(netDebt, symbol),
        sub: netDebt != null && netDebt < 0 ? 'mehr liquide Mittel als Finanzschulden' : 'Finanzschulden abzüglich liquider Mittel',
      },
      {
        label: 'Verschuldungsgrad',
        value: debt == null || equity == null || equity <= 0 ? '–' : num(debt / equity, 2),
        sub: equity != null && equity <= 0 ? 'Eigenkapital nicht positiv' : 'Finanzschulden je Eigenkapital',
      },
    ]
  } else {
    const operating = at(latest, 'netCashProvidedByOperatingActivities')
    const income = at(latest, 'netIncome')
    const capex = at(latest, 'capitalExpenditure')
    const conversion = share(operating, income)
    const capexShare = capex == null ? null : share(Math.abs(capex), operating)
    tiles = [
      { label: 'Operativer Cashflow', value: big(operating, symbol), sub: changeNote('netCashProvidedByOperatingActivities') },
      { label: 'Free Cash Flow', value: big(at(latest, 'freeCashFlow'), symbol), sub: changeNote('freeCashFlow') },
      {
        label: 'Cash Conversion',
        value: pct(conversion, 0),
        sub: conversion == null && income != null && income <= 0 ? 'bei Verlust nicht aussagekräftig' : 'operativer Cashflow je Nettogewinn',
      },
      {
        label: 'Investitionen',
        value: capex == null ? '–' : big(Math.abs(capex), symbol),
        sub: capexShare == null ? 'in Sachanlagen' : `${pct(capexShare, 0)} vom operativen Cashflow`,
      },
    ]
  }

  // ── Owner Earnings nach Buffett, nur bei Jahren ────────────────────────────
  const ownerOf = (row: Raw) => ownerEarnings.get(String(row.calendarYear))
  const showOwner = statement === 'cashflow' && shownPeriod === 'annual' && rows.some(row => ownerOf(row)?.ownerEarnings != null)

  const unitOf = (kind: Kind): string => (kind === 'share' ? ` (${symbol})` : kind === 'shares' ? ' (Mio.)' : '')
  const rowClass = (line: Line): string | undefined =>
    line.weight === 'major' ? 'st-fin-major' : line.weight === 'total' ? 'st-fin-total' : line.derived ? 'st-fin-sub' : undefined

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}

      <section className="st-card st-kpis st-gkpis" aria-label={`${current.name} in Kürze`}>
        {tiles.map(tile => (
          <div key={tile.label} className="st-kpi">
            <div className="st-kpi-l">{tile.label}</div>
            <div className="st-kpi-v st-num">{tile.value}</div>
            <div className="st-kpi-s">{tile.sub}</div>
          </div>
        ))}
      </section>

      <section className="st-card st-tablewrap">
        <table className="st-nums st-fin st-num text-theme-primary">
          <caption className="sr-only">
            {current.name} von {ticker}, {shownPeriod === 'annual' ? 'je Geschäftsjahr' : 'je Quartal'}, jüngste Periode links, Beträge in {scale.name} {currencyName(currency)}
          </caption>
          <thead>
            <tr>
              <th scope="col">{current.name}, in {scale.name}{' '}{symbol}</th>
              {rows.map(row => (
                <th key={String(row.date)} scope="col" title={`Stichtag ${dateDE(String(row.date))}`}>{labelOf(row)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map(section => (
              <React.Fragment key={section.title}>
                <tr className="st-fin-sec">
                  <th scope="rowgroup">{section.title}</th>
                  <td colSpan={rows.length} />
                </tr>
                {section.lines.map(({ line, values }) => {
                  const rowMax = values.reduce<number>((max, value) => (value == null ? max : Math.max(max, Math.abs(value))), 0)
                  return (
                    <tr key={line.label} className={rowClass(line)}>
                      <td>{line.label}{unitOf(line.kind)}</td>
                      {values.map((value, index) => <td key={String(rows[index].date)}>{cell(line.kind, value, scale, rowMax)}</td>)}
                    </tr>
                  )
                })}
              </React.Fragment>
            ))}
            {showOwner && (
              <>
                <tr className="st-fin-sec">
                  <th scope="rowgroup">
                    Owner Earnings nach Buffett, geschätzt
                    <Link href={`/analyse/stocks/${ticker.toLowerCase()}/valuation`} className="ml-2.5 font-normal text-theme-secondary transition-colors hover:text-theme-primary">Herleitung →</Link>
                  </th>
                  <td colSpan={rows.length} />
                </tr>
                <tr>
                  <td>Erhaltungs-Investitionen</td>
                  {rows.map(row => {
                    const value = ownerOf(row)?.maintenanceCapex
                    return <td key={String(row.date)}>{cell('money', value == null ? null : -value, scale)}</td>
                  })}
                </tr>
                <tr className="st-fin-total">
                  <td>Owner Earnings</td>
                  {rows.map(row => <td key={String(row.date)}>{cell('money', ownerOf(row)?.ownerEarnings ?? null, scale)}</td>)}
                </tr>
              </>
            )}
          </tbody>
        </table>
      </section>

      <p className="text-xs leading-relaxed text-theme-muted">
        {shownPeriod === 'annual'
          ? 'Spalten sind Geschäftsjahre, das jüngste steht links.'
          : 'Spalten sind Quartale nach dem Kalender, das jüngste steht links.'}
        {' '}Wachstum vergleicht mit {shownPeriod === 'annual' ? 'dem Vorjahr' : 'dem Quartal ein Jahr zuvor'}; nach einer nicht positiven Vergleichszahl gibt es keine Rate.
        {' '}Zeilen mit "Sonstige" sind der Rest zur jeweiligen Summe. Ein Strich steht, wo ein Wert fehlt oder null ist.
        {reportsAbroad ? ` ${ticker} berichtet in ${currencyName(currency)}: Hier stehen die Zahlen in dieser Währung, Überblick und Wachstum rechnen in die Kurswährung um.` : ''}
        {!isPremium && (
          <>
            {' '}Ohne Premium siehst du die letzten fünf Geschäftsjahre.{' '}
            <Link href="/pricing" className="text-theme-secondary transition-colors hover:text-theme-primary">Quartale und ganze Historie freischalten →</Link>
          </>
        )}
      </p>
    </div>
  )
}
