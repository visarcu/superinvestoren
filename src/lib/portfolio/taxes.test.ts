// npm run test:taxes
//
// Die Fälle "Bank" bilden Muster aus echten Abrechnungen nach, gegen die die
// Steuer-Ansicht abgeglichen wurde: Steuerabzug ÷ 26,375 % ist die Basis, die
// die Bank versteuert hat.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceLumpSumPerShare,
  applyAllowance,
  baseRate,
  computeTaxReport,
  summarizeTaxYear,
  taxClassFor,
  walkFifo,
  yearPriceFrom,
  type DepotTaxYear,
  type FundYearPrice,
  type TaxClass,
  type TaxTransaction,
} from './taxes'

const STOCK: TaxClass = { pot: 'aktien', exemption: 0, label: 'Aktie', uncertain: false, fund: false }
const EQUITY_ETF: TaxClass = { pot: 'allgemein', exemption: 0.3, label: 'Aktien-ETF', uncertain: false, fund: true }
const MONEY_ETF: TaxClass = { pot: 'allgemein', exemption: 0, label: 'Geldmarkt-ETF', uncertain: false, fund: true }
const classes: Record<string, TaxClass> = { WORLD: EQUITY_ETF, MONEY: MONEY_ETF }
const classOf = (symbol: string) => classes[symbol.toUpperCase()] ?? STOCK

const RATE = 0.26375
const IMPORT = 'CSV-Import (Scalable Capital)'

let counter = 0
const tx = (type: string, date: string, over: Partial<TaxTransaction> = {}): TaxTransaction => ({
  id: `t${++counter}`,
  portfolio_id: 'depot',
  type,
  symbol: 'CASH',
  name: null,
  quantity: 1,
  price: null,
  total_value: 0,
  fee: 0,
  date,
  notes: null,
  ...over,
})
const buy = (symbol: string, date: string, quantity: number, total: number) =>
  tx('buy', date, { symbol, name: symbol, quantity, price: total / quantity, total_value: total })
/** Verkauf wie im Scalable-Import: Die einbehaltene Steuer steckt in fee und steht in der Notiz */
const sell = (symbol: string, date: string, quantity: number, total: number, tax = 0, refund = 0) =>
  tx('sell', date, {
    symbol,
    name: symbol,
    quantity,
    price: total / quantity,
    total_value: total,
    fee: tax,
    notes: [tax > 0 ? `Steuern: ${tax}€` : '', refund > 0 ? `Steuererstattung: ${refund}€` : '', IMPORT].filter(Boolean).join(' · '),
  })
const dividend = (symbol: string, date: string, net: number, tax = 0) =>
  tx('dividend', date, { symbol, name: symbol, total_value: net, notes: [tax > 0 ? `Steuern: ${tax}€` : '', IMPORT].filter(Boolean).join(' · ') })

const rowOf = (rows: readonly DepotTaxYear[], year: number, portfolioId = 'depot') => {
  const row = rows.find(entry => entry.year === year && entry.portfolioId === portfolioId)
  assert.ok(row, `Zeile ${portfolioId} ${year} fehlt`)
  return row
}
const near = (actual: number, expected: number, tolerance = 0.005) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} statt ${expected}`)

// ─── Vorabpauschale ────────────────────────────────────────────────────────

test('Basiszins: bekannte Jahre, unbekannte bleiben offen', () => {
  assert.equal(baseRate(2025), 2.53)
  assert.equal(baseRate(2026), 3.2)
  assert.equal(baseRate(2099), null)
})

test('Vorabpauschale je Anteil: Basisertrag, Deckel beim Wertzuwachs, Ausschüttungen', () => {
  // 100 € × 2,53 % × 70 %
  near(advanceLumpSumPerShare(2025, { start: 100, end: 110 }, 0), 1.771)
  // Wertzuwachs kleiner als der Basisertrag
  near(advanceLumpSumPerShare(2025, { start: 100, end: 101 }, 0), 1)
  // Verlustjahr
  assert.equal(advanceLumpSumPerShare(2025, { start: 100, end: 95 }, 0), 0)
  // Ausschüttung mindert, eine hohe hebt sie ganz auf
  near(advanceLumpSumPerShare(2025, { start: 100, end: 110 }, 0.5), 1.271)
  assert.equal(advanceLumpSumPerShare(2025, { start: 100, end: 110 }, 3), 0)
  // Negativer Basiszins (2021) und unbekanntes Jahr
  assert.equal(advanceLumpSumPerShare(2021, { start: 100, end: 120 }, 0), 0)
  assert.equal(advanceLumpSumPerShare(2099, { start: 100, end: 120 }, 0), 0)
})

test('Jahreskurse: Vorjahresschluss als Anfang, ersatzweise erster Januarkurs', () => {
  const points = [
    { date: '2024-12-27', close: 6.64 },
    { date: '2024-12-30', close: 6.57 },
    { date: '2025-01-02', close: 6.68 },
    { date: '2025-06-30', close: 6.39 },
    { date: '2025-12-29', close: 7.14 },
    { date: '2025-12-30', close: 7.17 },
  ]
  assert.deepEqual(yearPriceFrom(points, 2025), { start: 6.57, end: 7.17 })
  // Ohne Vorjahr zählt der erste Kurs im Januar
  assert.deepEqual(yearPriceFrom(points.slice(2), 2025), { start: 6.68, end: 7.17 })
  // Ohne Jahresendkurs keine Schätzung
  assert.equal(yearPriceFrom(points.slice(0, 4), 2025), null)
  assert.equal(yearPriceFrom(points, 2026), null)
})

test('Vorabpauschale: Zwölftel im Kaufjahr, Ertrag im Folgejahr, Abzug beim Verkauf', () => {
  const prices: Record<string, FundYearPrice> = { 'WORLD|2025': { start: 100, end: 110 } }
  const fundYear = (symbol: string, year: number) => prices[`${symbol}|${year}`] ?? null
  const transactions = [
    buy('WORLD', '2024-05-10', 10, 900),
    // Kauf im März: 10 von 12 Monaten
    buy('WORLD', '2025-03-03', 12, 1200),
    sell('WORLD', '2026-02-10', 22, 2640),
  ]
  const fifo = walkFifo(transactions, { fundYear: (symbol, year) => (classOf(symbol).fund ? fundYear(symbol, year) : undefined), advanceThroughYear: 2025 })
  // 2024 fehlt der Kurs: ausgewiesen, aber ohne Betrag
  assert.deepEqual(fifo.advances.map(entry => [entry.year, entry.amount === null]), [[2024, true], [2025, false]])
  // 10 Stück volles Jahr, 12 Stück zu 10/12
  const expected = 1.771 * 10 + 1.771 * (10 / 12) * 12
  near(fifo.advances[1].amount!, expected)

  const report = computeTaxReport(transactions, classOf, ['depot'], 2026, { fundYear })
  const row = rowOf(report.rows, 2026)
  near(row.advanceLumpSum, expected * 0.7)
  // Verkaufsgewinn 2640 − 2100, abzüglich der versteuerten Vorabpauschale, davon 70 %
  near(row.otherGains, (540 - expected) * 0.7)
  near(row.taxableBeforeAllowance, expected * 0.7 + (540 - expected) * 0.7)
  const advance = report.advances.find(entry => entry.forYear === 2025)
  assert.ok(advance)
  assert.equal(advance.year, 2026)
  near(advance.taxable!, expected * 0.7)
  // Im Jahr 2025 selbst zählt sie noch nicht
  assert.equal(rowOf(report.rows, 2025).advanceLumpSum, 0)
})

test('Vorabpauschale: Ausschüttung im Jahr mindert sie je Anteil', () => {
  const fundYear = (symbol: string, year: number) => (symbol === 'WORLD' && year === 2025 ? { start: 100, end: 110 } : null)
  const transactions = [buy('WORLD', '2024-01-15', 10, 900), dividend('WORLD', '2025-06-16', 5)]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2026, { fundYear })
  // 0,50 € je Anteil ausgeschüttet: 1,771 − 0,50
  near(rowOf(report.rows, 2026).advanceLumpSum, 1.271 * 10 * 0.7)
})

test('Ohne Kursquelle bleibt alles wie ohne Vorabpauschale', () => {
  const transactions = [buy('WORLD', '2024-05-10', 10, 900), sell('WORLD', '2026-02-10', 10, 1200)]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2026)
  assert.equal(report.advances.length, 0)
  near(rowOf(report.rows, 2026).taxableBeforeAllowance, 300 * 0.7)
})

// ─── Einordnung ────────────────────────────────────────────────────────────

test('Immobilien-ETF läuft ohne Teilfreistellung', () => {
  const etf = { art: 'ETF' as const, klasse: 'Aktien' as const, unsicher: false }
  const reit = taxClassFor('HPRD.SW', etf, 'HSBC FTSE EPRA NAREIT Developed UCITS ETF')
  assert.equal(reit.exemption, 0)
  assert.equal(reit.label, 'Immobilien-ETF')
  assert.equal(reit.fund, true)
  assert.equal(taxClassFor('VGWL.DE', etf, 'Vanguard FTSE All-World UCITS ETF').exemption, 0.3)
  // Eine Aktie mit "Property" im Namen bleibt eine Aktie
  assert.equal(taxClassFor('SPG', { art: 'Aktie', klasse: null, unsicher: false }, 'Simon Property Group').pot, 'aktien')
})

// ─── Abgleich mit den Steuerabzügen der Bank ───────────────────────────────

test('Bank: Steuerabzug über unserem Gewinn hebt den Gewinn an', () => {
  // Einstand 333,88, Erlös 345,44, die Bank versteuert 51,22 (steuerfreie Ausschüttungen senkten ihren Einstand)
  const transactions = [buy('WOHN', '2023-03-01', 16, 333.88), sell('WOHN', '2026-05-25', 16, 345.44, 13.51)]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2026)
  const row = rowOf(report.rows, 2026)
  near(row.taxableBeforeAllowance, 13.51 / RATE)
  near(row.bankAdjustStock, 13.51 / RATE - 11.56)
  const sale = report.sales[0]
  assert.equal(sale.bankAligned, true)
  near(sale.gain!, 11.56)
  near(sale.taxableGain!, 13.51 / RATE)
})

test('Bank: Steuerabzug unter unserem Gewinn ändert nichts (Freistellungsauftrag, Verlusttopf)', () => {
  const transactions = [buy('AAA', '2025-03-01', 10, 1000), sell('AAA', '2026-05-25', 10, 1500, 20)]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2026)
  near(rowOf(report.rows, 2026).taxableBeforeAllowance, 500)
  assert.equal(rowOf(report.rows, 2026).bankAdjustStock, 0)
  assert.equal(report.sales[0].bankAligned, false)
})

test('Bank: Erstattung beim Verlustverkauf vergrößert den Verlust', () => {
  // Übertragenes Stück, eingebucht mit 260,95: Die Bank erstattet 20,63 € (Verlust 78,22)
  const transactions = [
    buy('GAIN', '2025-01-10', 1, 100),
    sell('GAIN', '2026-02-27', 1, 300),
    tx('transfer_in', '2025-08-14', { symbol: 'UEB', name: 'UEB', quantity: 1, price: 260.95, total_value: 260.95 }),
    sell('UEB', '2026-06-01', 1, 203.97, 0, 20.63),
  ]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2026)
  const row = rowOf(report.rows, 2026)
  near(row.taxableBeforeAllowance, 200 - 20.63 / RATE)
  const sale = report.sales.find(entry => entry.symbol === 'UEB')!
  assert.equal(sale.bankAligned, true)
  near(sale.taxableGain!, -20.63 / RATE)
})

test('Bank: Versteuerter Verkauf belegt einen leeren Verlusttopf', () => {
  // Unsere Buchungen ergeben 300 € Verlustvortrag, die Bank versteuert vom
  // Gewinn 143,81 trotzdem 95,51: Ihr Topf war kleiner.
  const transactions = [
    buy('LOSS', '2024-02-01', 10, 1000),
    sell('LOSS', '2025-01-02', 10, 700),
    buy('GEW', '2024-03-01', 5, 300),
    sell('GEW', '2026-02-27', 5, 443.81, 25.19),
    buy('LATE', '2025-05-01', 1, 100),
    sell('LATE', '2026-07-31', 1, 131.32),
  ]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2026)
  near(rowOf(report.rows, 2025).carryOutStock, 300)
  const row = rowOf(report.rows, 2026)
  near(row.carryInStock, 300)
  // Nach dem versteuerten Verkauf steht der Lauf bei 95,51, danach kommen 31,32 dazu
  near(row.taxableBeforeAllowance, 25.19 / RATE + 31.32)
  near(row.bankAdjustStock, 25.19 / RATE - (143.81 - 300))
  assert.equal(row.carryOutStock, 0)
})

test('Bank: Reihenfolge der Orders eines Tages spielt keine Rolle', () => {
  // Verlustvortrag 95, am selben Tag ein unversteuerter und ein versteuerter Gewinn
  const transactions = [
    buy('LOSS', '2023-02-01', 1, 195),
    sell('LOSS', '2023-06-01', 1, 100),
    buy('ERST', '2023-03-01', 15, 247),
    buy('ZWEI', '2023-03-01', 5, 480.7),
    sell('ERST', '2024-08-16', 15, 427.2, 32.94),
    sell('ZWEI', '2024-08-16', 5, 578.4),
  ]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2024)
  const row = rowOf(report.rows, 2024)
  // −95 + 180,20 + 97,70 liegt über den versteuerten 124,89: kein Abgleich
  assert.equal(row.bankAdjustStock, 0)
  near(row.taxableBeforeAllowance, 182.9)
})

test('Bank: Nach einem Depotübertrag belegt ein Steuerabzug keinen leeren Topf', () => {
  const moved = ['AA1', 'AA2', 'AA3'].flatMap(symbol => [
    buy(symbol, '2024-02-01', 1, 100),
    tx('transfer_out', '2025-12-05', { symbol, name: symbol, quantity: 1, price: 100, total_value: 100 }),
    tx('transfer_in', '2025-12-06', { symbol, name: symbol, quantity: 1, price: 100, total_value: 100 }),
  ])
  const transactions = [
    ...moved,
    buy('LOSS', '2024-02-01', 10, 1000),
    sell('LOSS', '2025-01-02', 10, 700),
    buy('KLEIN', '2025-02-01', 1, 150),
    // Kleingewinn kurz nach dem Umzug: versteuert, obwohl der Topf noch 300 € hält
    sell('KLEIN', '2025-12-11', 1, 152.23, 0.59),
  ]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2025)
  const row = rowOf(report.rows, 2025)
  assert.equal(row.bankAdjustStock, 0)
  near(row.carryOutStock, 300 - 2.23)
})

// ─── Dividenden ────────────────────────────────────────────────────────────

test('Zurückgebuchte Dividende zählt nicht doppelt', () => {
  const transactions = [
    buy('DIV', '2025-01-10', 8, 900),
    dividend('DIV', '2026-07-20', 8.91, 1.57),
    // Rückbuchung ohne Namen und ohne Bezug zum Papier, danach die Neubuchung
    tx('cash_withdrawal', '2026-07-21', { total_value: 8.91, notes: IMPORT }),
    dividend('DIV', '2026-07-21', 10.48),
  ]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2026)
  const row = rowOf(report.rows, 2026)
  near(row.dividends, 10.48)
  assert.equal(row.foreignTax, 0)
})

test('Gewöhnliche Auszahlung in Höhe einer Dividende bleibt eine Auszahlung', () => {
  const transactions = [
    buy('DIV', '2025-01-10', 8, 900),
    dividend('DIV', '2026-07-20', 50),
    // Mit Namen: Überweisung aufs Girokonto
    tx('cash_withdrawal', '2026-07-21', { total_value: 50, name: 'Auszahlung', notes: IMPORT }),
    // Zu spät für eine Rückbuchung
    tx('cash_withdrawal', '2026-08-21', { total_value: 50, notes: IMPORT }),
  ]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2026)
  near(rowOf(report.rows, 2026).dividends, 50)
})

test('Quellensteuer: erkannt aus dem Anteil des Steuerabzugs', () => {
  const transactions = [
    buy('US', '2025-01-10', 10, 1000),
    buy('DE', '2025-01-10', 10, 1000),
    buy('WORLD', '2025-01-10', 10, 1000),
    // 15 %: nur Quellensteuer, der Freistellungsauftrag deckt den Rest
    dividend('US', '2026-03-10', 85, 15),
    // 25,55 %: Quellensteuer plus deutsche Reststeuer
    dividend('US', '2026-06-10', 74.45, 25.55),
    // 26,375 %: nur deutsche Steuer
    dividend('DE', '2026-05-10', 73.63, 26.37),
    // Fonds: Quellensteuer nicht anrechenbar
    dividend('WORLD', '2026-05-10', 85, 15),
  ]
  const report = computeTaxReport(transactions, classOf, ['depot'], 2026)
  const row = rowOf(report.rows, 2026)
  near(row.foreignTax, 30)
  // Brutto: 100 + 100 + 100 und 70 % von 100
  near(row.dividends, 370)
})

test('Quellensteuer mindert die Steuer, nicht den verbrauchten Freibetrag', () => {
  const row = { ...rowOf(computeTaxReport([], classOf, ['depot'], 2026).rows, 2026), taxableBeforeAllowance: 1100, foreignTax: 15 }
  const result = applyAllowance(row, 1000, 0)
  assert.equal(result.used, 1000)
  assert.equal(result.left, 0)
  assert.equal(result.taxable, 100)
  // (100 − 4 × 15) / 4 = 10 € Kapitalertragsteuer, dazu 5,5 % Soli
  near(result.tax, 10.55)
  near(result.foreignTaxCredit, 100 * RATE - 10.55)
  // Mit 9 % Kirchensteuer: (100 − 60) / 4,09
  near(applyAllowance(row, 1000, 9).tax, (40 / 4.09) * 1.145)
  // Mehr Quellensteuer als Steuer: Der Überhang verfällt
  near(applyAllowance({ ...row, foreignTax: 80 }, 1000, 0).tax, 0)
  // Innerhalb des Freibetrags fällt keine Steuer an, der Freibetrag ist trotzdem verbraucht
  const within = applyAllowance({ ...row, taxableBeforeAllowance: 400 }, 1000, 0)
  assert.equal(within.used, 400)
  assert.equal(within.tax, 0)
  assert.equal(within.foreignTaxCredit, 0)
})

test('Jahressumme: Steuer je Depot nach Quellensteuer zusammengezählt', () => {
  const base = rowOf(computeTaxReport([], classOf, ['a', 'b'], 2026).rows, 2026, 'a')
  const rows: DepotTaxYear[] = [
    { ...base, portfolioId: 'a', taxableBeforeAllowance: 1100, foreignTax: 15 },
    { ...base, portfolioId: 'b', taxableBeforeAllowance: 200, foreignTax: 0 },
  ]
  const summary = summarizeTaxYear(rows, 2026, { joint: false, churchTax: 0, exemptionOrders: { a: 1000 } })
  assert.equal(summary.used, 1000)
  assert.equal(summary.taxable, 300)
  near(summary.tax, 10.55 + 200 * RATE)
  near(summary.foreignTaxCredit, 100 * RATE - 10.55)
})

test('Ohne Freistellungsauftrag: der ganze Freibetrag über alle Banken', () => {
  const base = rowOf(computeTaxReport([], classOf, ['a', 'b'], 2026).rows, 2026, 'a')
  const rows: DepotTaxYear[] = [
    { ...base, portfolioId: 'a', taxableBeforeAllowance: 1100, foreignTax: 15 },
    { ...base, portfolioId: 'b', taxableBeforeAllowance: 200, foreignTax: 0 },
  ]
  const none = summarizeTaxYear(rows, 2026, { joint: false, churchTax: 0, exemptionOrders: {} })
  // Je Bank gerechnet wäre nichts genutzt und alles versteuert
  assert.equal(none.ordersTotal, 0)
  assert.equal(none.used, 0)
  assert.equal(none.taxable, 1300)
  // Über alle Banken: 1.300 € Erträge, 1.000 € Freibetrag, 300 € darüber
  assert.equal(none.combined.income, 1300)
  assert.equal(none.combined.used, 1000)
  assert.equal(none.combined.left, 0)
  assert.equal(none.combined.taxable, 300)
  // (300 − 4 × 15) / 4 = 60 € Kapitalertragsteuer, dazu 5,5 % Soli
  near(none.combined.tax, 63.3)
  near(none.combined.foreignTaxCredit, 300 * RATE - 63.3)

  // Unter dem Freibetrag bleibt ein Rest frei und es fällt keine Steuer an
  const small = summarizeTaxYear(rows.map(row => ({ ...row, taxableBeforeAllowance: 300 })), 2026, { joint: false, churchTax: 0, exemptionOrders: {} })
  assert.equal(small.combined.income, 600)
  assert.equal(small.combined.left, 400)
  assert.equal(small.combined.taxable, 0)
  assert.equal(small.combined.tax, 0)

  // Zusammen veranlagt gilt der doppelte Freibetrag, die Verteilung ändert die Gesamtsicht nicht
  const joint = summarizeTaxYear(rows, 2026, { joint: true, churchTax: 0, exemptionOrders: { a: 1000 } })
  assert.equal(joint.combined.used, 1300)
  assert.equal(joint.combined.left, 700)
  assert.equal(joint.combined.tax, 0)
})
