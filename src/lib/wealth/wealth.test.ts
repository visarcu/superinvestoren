// npm run test:wealth
import test from 'node:test'
import assert from 'node:assert/strict'
import { niceTicks, parseAmount, toInput } from './amounts'
import { addMonths, isoDate, monthEnd, monthRange } from './dates'
import { amortize, buildTimeline, depotValueAt, explainChange, monthsToPayoff, netWorthAt, netWorthSeries, sampleDates } from './valuation'
import { bookingTitle, categorize, categoryOf, merchantKey } from './categories'
import { averageFlow, detectRecurring, findTransferPairs, moneyFlow, monthlyFlows, savingsRate, upcomingEntries } from './cashflow'
import { parseQuickAsset, parseQuickBooking } from './quickEntry'
import { guessMapping, parseBankTable, readBankTable } from './bankCsv'
import type { Booking, RecurringRule, Valuation, WealthAsset } from './types'

const TODAY = '2026-12-11'

const asset = (over: Partial<WealthAsset> = {}): WealthAsset => ({
  id: 'a',
  name: 'Giro',
  category: 'cash',
  value: 0,
  institution: null,
  interest_rate: null,
  monthly_payment: null,
  maturity_date: null,
  purchase_price: null,
  purchase_date: null,
  closed_on: null,
  created_at: '2026-01-01T08:00:00Z',
  ...over,
})
const mark = (date: string, value: number, recorded = `${date}T12:00:00Z`): Valuation => ({ id: date, asset_id: 'a', date, value, recorded_at: recorded })
let counter = 0
const booking = (date: string, amount: number, over: Partial<Booking> = {}): Booking => ({
  id: `b${++counter}`,
  asset_id: 'a',
  amount,
  description: null,
  counterparty: null,
  category: null,
  kind: 'buchung',
  date,
  created_at: `${date}T14:00:00Z`,
  external_id: null,
  transfer_id: null,
  recurring_id: null,
  ...over,
})

test('Beträge lesen', () => {
  const cases: [string, number | null][] = [
    ['1.234,56', 1234.56],
    ['1,234.56', 1234.56],
    ['1234.56', 1234.56],
    ['3.500', 3500],
    ['1.234.567', 1234567],
    ['45.90', 45.9],
    ['-12,00 €', -12],
    ['−12,00', -12],
    ['12,00-', -12],
    ['+50', 50],
    ['0,5', 0.5],
    ['(20,00)', -20],
    ['1 234,50 EUR', 1234.5],
    ['', null],
    ['abc', null],
    ['12a', null],
    ['10.12.2026', null],
  ]
  for (const [input, expected] of cases) assert.equal(parseAmount(input), expected, input)
  assert.equal(toInput(1234.5), '1234,50')
  assert.equal(parseAmount(toInput(1234.5)), 1234.5)
})

test('Monate: kurze Monate und Monatsende', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28')
  assert.equal(addMonths('2026-02-28', 1, 31), '2026-03-31')
  assert.equal(monthEnd('2028-02'), '2028-02-29')
  assert.deepEqual(monthRange('2026-11', '2027-01'), ['2026-11', '2026-12', '2027-01'])
  assert.equal(isoDate(2026, 2, 30), null)
})

test('Verlauf: fester Stand plus Buchungen, rückwärts gerechnet', () => {
  const timeline = buildTimeline(asset(), [mark('2026-12-10', 1000)], [booking('2026-11-05', 300), booking('2026-12-01', -100), booking('2026-12-11', -50)])
  assert.equal(timeline.valueAt('2026-12-11'), 950)
  assert.equal(timeline.valueAt('2026-12-10'), 1000)
  assert.equal(timeline.valueAt('2026-11-30'), 1100)
  assert.equal(timeline.valueAt('2026-11-04'), 800)
  assert.equal(timeline.firstKnown, '2026-11-05')
})

test('Verlauf: Buchung am Tag des Stands zählt nur, wenn sie später erfasst wurde', () => {
  const stamp = mark('2026-12-10', 1000, '2026-12-10T12:00:00.000500Z')
  const before = booking('2026-12-10', -10, { created_at: '2026-12-10T12:00:00.000100Z' })
  const after = booking('2026-12-10', -20, { created_at: '2026-12-10T12:00:00.000900Z' })
  assert.equal(buildTimeline(asset(), [stamp], [before]).valueAt('2026-12-10'), 1000)
  assert.equal(buildTimeline(asset(), [stamp], [after]).valueAt('2026-12-10'), 980)
})

test('Verlauf: Kauf, Verkauf und Kredit mit Rate', () => {
  const house = buildTimeline(asset({ category: 'immobilie', purchase_date: '2025-06-01', closed_on: '2026-10-01' }), [mark('2025-06-01', 300000)], [])
  assert.equal(house.valueAt('2025-05-31'), 0)
  assert.equal(house.valueAt('2026-09-30'), 300000)
  assert.equal(house.valueAt('2026-10-01'), 0)
  const loan = buildTimeline(asset({ category: 'kredit', interest_rate: 12, monthly_payment: 100 }), [mark('2026-01-15', 1000)], [])
  assert.equal(loan.valueAt('2026-02-14'), 1000)
  assert.equal(loan.valueAt('2026-02-15'), 910)
  assert.equal(amortize(50, 0, 100, 3), 0)
  assert.equal(monthsToPayoff(1200, 0, 100), 12)
  assert.equal(monthsToPayoff(100000, 5, 400), null)
})

test('Verlauf: ohne Buchungen gerade zwischen zwei Ständen', () => {
  const car = buildTimeline(asset({ category: 'fahrzeug' }), [mark('2026-01-01', 20000), mark('2026-01-11', 10000)], [])
  assert.deepEqual(['2025-12-31', '2026-01-01', '2026-01-06', '2026-01-11', '2026-02-01'].map(car.valueAt), [20000, 20000, 15000, 10000, 10000])
})

test('Nettovermögen: Teile ergeben die Veränderung', () => {
  const lines = [
    buildTimeline(asset(), [mark('2026-01-01', 1000), mark('2026-12-01', 2500)], []),
    buildTimeline(asset({ id: 'k', category: 'kredit' }), [mark('2026-01-01', 800), mark('2026-12-01', 500)], []),
  ]
  const depots = [{ date: '2026-01-01', value: 100 }, { date: '2026-01-11', value: 200 }]
  assert.equal(depotValueAt(depots, '2026-01-06'), 150)
  assert.equal(depotValueAt(depots, '2025-12-31'), 0)
  assert.equal(depotValueAt(depots, '2026-12-31'), 200)
  const from = netWorthAt(lines, 100, '2026-01-01')
  const to = netWorthAt(lines, 200, '2026-12-11')
  assert.equal(from.net, 300)
  assert.equal(to.net, 2200)
  assert.equal(explainChange(from, to).reduce((sum, part) => sum + part.amount, 0), to.net - from.net)
  const dates = sampleDates('2020-01-01', TODAY)
  assert.equal(dates[0], '2020-01-01')
  assert.equal(dates[dates.length - 1], TODAY)
  assert.ok(dates.length <= 183)
})

test('Nettovermögen: Reihe endet beim heutigen Stand', () => {
  const series = netWorthSeries({
    timelines: [buildTimeline(asset(), [mark('2026-12-01', 100)], [])],
    depotPoints: [{ date: '2026-12-05', value: 1000 }, { date: TODAY, value: 1 }],
    depotLive: 1600,
    credit: 200,
    from: '2026-12-03',
    to: TODAY,
  })
  assert.deepEqual([series[0].net, series[2].net, series[5].net, series.at(-1)!.net], [100, 900, 1200, 1500])
  assert.equal(series.at(-1)!.debt, 200)
})

test('Kategorien aus echten Buchungstexten', () => {
  const cases: [number, string, string, string | null][] = [
    [-45.9, 'REWE Markt GmbH', 'REWE SAGT DANKE. 44710123//Koeln/DE', 'lebensmittel'],
    [-12.99, 'PayPal Europe S.a.r.l. et Cie S.C.A', '1034567/PP.1234.PP/. Spotify AB, Ihr Einkauf bei Spotify AB', 'abos'],
    [-850, 'Hausverwaltung Schmidt', 'Miete Dezember', 'wohnen'],
    [-500, 'Trade Republic Bank GmbH', 'Sparplan', 'sparen'],
    [3200, 'Muster AG', 'LOHN / GEHALT 11/2026', 'gehalt'],
    [250, 'Familienkasse', 'KINDERGELD', 'zuschuss'],
    [35.5, 'Zalando SE', 'Gutschrift Retoure', 'erstattung'],
    [29.99, 'AMAZON EU S.A R.L.', '304-1 Amazon.de', 'shopping'],
    [-60, 'Shell Deutschland', 'Kartenzahlung', 'mobilitaet'],
    [-38, 'Techniker Krankenkasse', '', 'gesundheit'],
    [-200, 'Max Muster', 'Danke', null],
    [-1000, 'Max Muster', 'Umbuchung', 'umbuchung'],
    [-80, 'DB Vertrieb GmbH', 'Fahrschein', 'mobilitaet'],
    [-9.5, 'TK MAXX KOELN', 'Kartenzahlung', 'shopping'],
  ]
  for (const [amount, counterparty, description, expected] of cases) {
    assert.equal(categorize({ amount, counterparty, description }), expected, `${counterparty} ${description}`)
  }
  assert.equal(categorize({ amount: -20, counterparty: 'Max Muster', description: 'x' }, [{ match: 'max muster', category: 'familie' }]), 'familie')
  assert.equal(merchantKey('REWE Markt GmbH Fil. 4711//KOELN/DE'), 'rewe markt fil')
  assert.equal(merchantKey('PayPal Europe', 'Ihr Einkauf bei Spotify AB'), 'spotify')
  assert.equal(bookingTitle({ counterparty: 'ALDI SUED', description: null, amount: -1 }), 'Aldi Sued')
  assert.equal(categoryOf({ amount: 5, category: 'gibtsnicht', kind: 'buchung' }).key, 'einnahme')
})

test('Monate: Umbuchungen und Sparen zählen nicht, Retouren mindern Ausgaben', () => {
  const list = [
    booking('2026-11-01', 3000, { category: 'gehalt' }),
    booking('2026-11-02', -1000, { category: 'wohnen' }),
    booking('2026-11-03', -100, { category: 'shopping' }),
    booking('2026-11-04', 40, { category: 'shopping' }),
    booking('2026-11-05', -500, { kind: 'umbuchung' }),
    booking('2026-11-06', -300, { category: 'sparen' }),
  ]
  const [october, november] = monthlyFlows(list, '2026-10', '2026-11')
  assert.equal(october.count, 0)
  assert.deepEqual([november.income, november.expenses, november.net], [3000, 1060, 1940])
  assert.equal(Math.round(savingsRate(3000, 1060)!), 65)
  assert.equal(savingsRate(0, 10), null)
  const flow = moneyFlow(list)
  const sum = (nodes: { amount: number }[]) => nodes.reduce((total, node) => total + node.amount, 0)
  assert.equal(sum(flow.left), sum(flow.right))
  assert.equal(flow.right.at(-1)!.key, 'uebrig')
  const short = moneyFlow([booking('2026-11-01', 100, { category: 'gehalt' }), booking('2026-11-01', -150, { category: 'wohnen' })])
  assert.equal(short.left.at(-1)!.key, 'ruecklagen')
  assert.equal(averageFlow([october, november], '2026-12'), null)
})

test('Fixkosten erkennen', () => {
  const monthly = ['2026-08-03', '2026-09-03', '2026-10-05', '2026-11-03', '2026-12-03'].map(date => booking(date, -12.99, { counterparty: 'Netflix', category: 'abos' }))
  const ended = ['2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01'].map(date => booking(date, -30, { counterparty: 'McFit', category: 'gesundheit' }))
  const yearly = ['2024-12-01', '2025-12-01', '2026-12-02'].map(date => booking(date, -360, { counterparty: 'HUK', category: 'versicherung' }))
  const groceries = ['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'].map(date => booking(date, -50, { counterparty: 'REWE', category: 'lebensmittel' }))
  const rule: RecurringRule = { id: 'r', asset_id: 'a', amount: -900, description: 'Miete', category: 'wohnen', interval_months: 1, anchor_day: 1, next_date: '2027-01-01', end_date: null }
  const items = detectRecurring([...monthly, ...ended, ...yearly, ...groceries], [rule], TODAY)
  assert.deepEqual(items.map(item => item.label), ['Miete', 'HUK', 'Netflix'])
  assert.equal(items[1].perMonth, -30)
  assert.equal(items[2].nextDate, '2027-01-03')
  const upcoming = upcomingEntries(items, TODAY, '2027-02-05')
  assert.deepEqual(upcoming.map(entry => `${entry.date} ${entry.item.label}`), ['2027-01-01 Miete', '2027-01-03 Netflix', '2027-02-01 Miete', '2027-02-03 Netflix'])
})

test('Umbuchungspaare: nur zwischen Konten und ohne fremde Kategorie', () => {
  const out = booking('2026-12-01', -500)
  const into = booking('2026-12-02', 500, { asset_id: 'b' })
  const rent = booking('2026-12-01', -500, { category: 'wohnen' })
  const sameAccount = booking('2026-12-01', 500)
  assert.deepEqual(findTransferPairs([rent, sameAccount, out, into]).map(pair => pair.map(entry => entry.id)), [[out.id, into.id]])
})

test('Schnelleingabe: Buchungen', () => {
  const accounts = [
    { id: 'giro', name: 'Girokonto DKB', category: 'cash' as const },
    { id: 'tg', name: 'Tagesgeld ING', category: 'tagesgeld' as const },
  ]
  const run = (text: string) => parseQuickBooking(text, accounts, TODAY)
  const rent = run('500 Miete vom Girokonto')!
  assert.deepEqual([rent.amount, rent.description, rent.accountId, rent.category], [-500, 'Miete', 'giro', 'wohnen'])
  const salary = run('Gehalt 3.500 aufs Girokonto')!
  assert.deepEqual([salary.amount, salary.accountId, salary.category], [3500, 'giro', 'gehalt'])
  const shop = run('gestern 45,90 Rewe')!
  assert.deepEqual([shop.amount, shop.date, shop.description, shop.category, shop.accountId], [-45.9, '2026-12-10', 'Rewe', 'lebensmittel', null])
  const move = run('300 vom Giro aufs Tagesgeld')!
  assert.deepEqual([move.amount, move.accountId, move.toAccountId, move.category], [300, 'giro', 'tg', 'umbuchung'])
  const dated = run('12,50 Döner am 3.12.')!
  assert.deepEqual([dated.amount, dated.date, dated.description], [-12.5, '2026-12-03', 'Döner'])
  const lastYear = run('80 Geschenk am 24. Dezember')!
  assert.equal(lastYear.date, '2025-12-24')
  assert.equal(run('+20 Pfand')!.amount, 20)
  assert.equal(run('15k Bonus')!.amount, 15000)
  assert.equal(run('Miete'), null)
})

test('Schnelleingabe: Vermögenswerte', () => {
  assert.deepEqual(parseQuickAsset('Tagesgeld ING 5.000'), { name: 'Tagesgeld ING', category: 'tagesgeld', value: 5000 })
  assert.deepEqual(parseQuickAsset('Wohnung Köln 320k'), { name: 'Wohnung Köln', category: 'immobilie', value: 320000 })
  assert.deepEqual(parseQuickAsset('Haus 1,5 Mio'), { name: 'Haus', category: 'immobilie', value: 1500000 })
  assert.deepEqual(parseQuickAsset('Autokredit 12.000 €'), { name: 'Autokredit', category: 'kredit', value: 12000 })
  assert.equal(parseQuickAsset('5000'), null)
})

// Aufbau der Exporte nach den Kopfzeilen der Banken, Buchungen erfunden
const FILES: Record<string, { csv: string; rows: [string, number, string | null][]; balance: [number, string] | null; skipped?: number }> = {
  sparkasse: {
    csv: `"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Sammlerreferenz";"Lastschrift Ursprungsbetrag";"Auslagenersatz Ruecklastschrift";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"
"DE00";"04.12.26";"04.12.26";"KARTENZAHLUNG";"REWE SAGT DANKE";"";"";"";"";"";"";"REWE MARKT";"DE01";"X";"-45,90";"EUR";"Umsatz gebucht"
"DE00";"03.12.26";"03.12.26";"GUTSCHR. UEBERW.";"Gehalt 11";"";"";"";"";"";"";"Muster AG";"DE02";"X";"3.200,00";"EUR";"Umsatz gebucht"
"DE00";"05.12.26";"05.12.26";"KARTENZAHLUNG";"Tankstelle";"";"";"";"";"";"";"ARAL";"DE01";"X";"-60,00";"EUR";"Umsatz vorgemerkt"`,
    rows: [['2026-12-04', -45.9, 'REWE MARKT'], ['2026-12-03', 3200, 'Muster AG']],
    balance: null,
    skipped: 1,
  },
  dkb: {
    csv: `"Girokonto";"DE00"
"Zeitraum:";"01.12.2026 - 10.12.2026"
"Kontostand vom 10.12.2026:";"1.234,56 €"
""
"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"
"04.12.26";"04.12.26";"Gebucht";"ISSUER";"Netflix";"Abo";"Ausgang";"DE01";"-12,99";"";"";""
"01.12.26";"01.12.26";"Gebucht";"Muster AG";"Max";"Lohn";"Eingang";"DE02";"3.200";"";"";""`,
    rows: [['2026-12-04', -12.99, 'Netflix'], ['2026-12-01', 3200, 'Muster AG']],
    balance: [1234.56, '2026-12-10'],
  },
  ing: {
    csv: `Umsatzanzeige;Datei erstellt am: 10.12.2026 12:00

IBAN;DE00
Kontoname;Girokonto
Bank;ING
Kunde;Max
Zeitraum;01.12.2026 - 10.12.2026
Saldo;1.187,57;EUR

Sortierung;Datum absteigend

In der CSV-Datei finden Sie alle bereits gebuchten Umsätze.

Buchung;Wertstellungsdatum;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung
04.12.2026;04.12.2026;VISA LIDL;Lastschrift;NR XXXX KOELN;1.187,57;EUR;-12,43;EUR
02.12.2026;02.12.2026;Muster AG;Gehalt/Rente;Lohn;1.200,00;EUR;1.200,00;EUR`,
    rows: [['2026-12-04', -12.43, 'VISA LIDL'], ['2026-12-02', 1200, 'Muster AG']],
    balance: [1187.57, '2026-12-04'],
  },
  comdirect: {
    csv: `;
"Umsätze Girokonto ";"Zeitraum: 30 Tage";
"Neuer Kontostand";"1.000,00 EUR";

"Buchungstag";"Wertstellung (Valuta)";"Vorgang";"Buchungstext";"Umsatz in EUR";
"offen";"04.12.2026";"Kartenverfügung";"Buchungstext: SHELL";"-50,00";
"03.12.2026";"03.12.2026";"Lastschrift / Belastung";" Auftraggeber: Vodafone GmbH Buchungstext: Rechnung 123 Ref. ABC/1 ";"-39,99";
"01.12.2026";"01.12.2026";"Übertrag / Überweisung";"Empfänger: Max MusterKto/IBAN: DE00 BLZ/BIC: X  Buchungstext: Danke Ref. X/2";"-20,00";
"Alter Kontostand";"1.059,99 EUR";`,
    rows: [['2026-12-03', -39.99, 'Vodafone GmbH'], ['2026-12-01', -20, 'Max Muster']],
    balance: [1000, '2026-12-03'],
    skipped: 1,
  },
  n26: {
    csv: `"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"
2026-12-03,2026-12-03,"Spotify",,Presentment,,"Main Account",-10.99,10.99,EUR,1
2026-12-01,2026-12-01,"Muster AG",DE00,"Credit Transfer","Gehalt","Main Account",2500.0,,,`,
    rows: [['2026-12-03', -10.99, 'Spotify'], ['2026-12-01', 2500, 'Muster AG']],
    balance: null,
  },
  vr: {
    csv: `Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung;Bemerkung;Gekennzeichneter Umsatz;Glaeubiger ID;Mandatsreferenz
Giro;DE00;X;Volksbank;04.12.2026;04.12.2026;Stadtwerke;DE01;X;Basislastschrift;Abschlag;-80,00;EUR;920,00;;;;
Giro;DE00;X;Volksbank;02.12.2026;02.12.2026;Max;DE01;X;Gutschrift;Test;1.000,00;EUR;1.000,00;;;;`,
    rows: [['2026-12-04', -80, 'Stadtwerke'], ['2026-12-02', 1000, 'Max']],
    balance: [920, '2026-12-04'],
  },
  commerzbank: {
    csv: `Buchungstag;Wertstellung;Umsatzart;Buchungstext;Betrag;Währung;IBAN Kontoinhaber;Kategorie
04.12.2026;04.12.2026;Lastschrift;Telekom Deutschland GmbH Rechnung;-39,95;EUR;DE00;Telefon`,
    rows: [['2026-12-04', -39.95, null]],
    balance: null,
  },
  postbank: {
    csv: `Umsätze
Konto;Filial-/Kontonummer;IBAN;Währung
Giro;123;DE00;EUR

1.12.2026 - 10.12.2026
Letzter Kontostand;;;;500,00;EUR
Vorgemerkte und noch nicht gebuchte Umsätze sind nicht Bestandteil dieser Übersicht.
Buchungstag;Wert;Umsatzart;Begünstigter / Auftraggeber;Verwendungszweck;IBAN / Kontonummer;BIC;Kundenreferenz;Mandatsreferenz;Gläubiger ID;Fremde Gebühren;Betrag;Abweichender Empfänger;Anzahl der Aufträge;Anzahl der Schecks;Soll;Haben;Währung
4.12.2026;4.12.2026;SEPA Lastschrift;HUK-COBURG;Beitrag;DE01;X;;;;;-30,00;;;;-30,00;;EUR
Kontostand;10.12.2026;;;470,00;EUR`,
    rows: [['2026-12-04', -30, 'HUK-COBURG']],
    balance: [470, '2026-12-10'],
  },
  revolut: {
    csv: `Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-12-01 10:00:00,2026-12-02 08:00:00,Uber,-12.00,0.50,EUR,COMPLETED,87.50
CARD_PAYMENT,Current,2026-12-03 10:00:00,,Bolt,-5.00,0.00,EUR,PENDING,
TRANSFER,Current,2026-12-04 10:00:00,2026-12-04 10:00:00,Payment from Max,20.00,0.00,USD,COMPLETED,20.00`,
    rows: [['2026-12-02', -12.5, null]],
    balance: [87.5, '2026-12-02'],
    skipped: 2,
  },
  sollHaben: {
    csv: `Datum;Text;Soll;Haben
04.12.2026;Einkauf;12,50;
05.12.2026;Gehalt;;1.000,00
06.12.2026;Kaffee;2,50;
06.12.2026;Kaffee;2,50;`,
    rows: [['2026-12-04', -12.5, null], ['2026-12-05', 1000, null], ['2026-12-06', -2.5, null], ['2026-12-06', -2.5, null]],
    balance: null,
  },
  sollHabenKennzeichen: {
    csv: `Buchungstag;Empfänger/Zahlungspflichtiger;Verwendungszweck;Währung;Umsatz;S/H
04.12.2026;Rewe;Einkauf;EUR;12,50;S
05.12.2026;Muster AG;Gehalt;EUR;1.000,00;H`,
    rows: [['2026-12-04', -12.5, 'Rewe'], ['2026-12-05', 1000, 'Muster AG']],
    balance: null,
  },
}

for (const [bank, file] of Object.entries(FILES)) {
  test(`Bank-Export: ${bank}`, () => {
    const table = readBankTable(file.csv)
    assert.ok(table, 'Kopfzeile gefunden')
    const result = parseBankTable(table!, guessMapping(table!.header), TODAY)
    assert.deepEqual(result.rows.map(row => [row.date, row.amount, row.counterparty]), file.rows)
    assert.deepEqual(result.balance ? [result.balance.value, result.balance.date] : null, file.balance)
    assert.equal(result.skipped.reduce((sum, entry) => sum + entry.count, 0), file.skipped ?? 0, JSON.stringify(result.skipped))
    assert.equal(new Set(result.rows.map(row => row.externalId)).size, result.rows.length, 'Schlüssel eindeutig')
  })
}

test('Bank-Export: gleiche Datei ergibt gleiche Schlüssel, keine Tabelle ergibt null', () => {
  const table = readBankTable(FILES.n26.csv)!
  const keys = () => parseBankTable(table, guessMapping(table.header), TODAY).rows.map(row => row.externalId)
  assert.deepEqual(keys(), keys())
  assert.equal(readBankTable('nur ein Text\nohne Tabelle'), null)
})

test('Achsenwerte: rund, gleichmäßig und um die Daten herum', () => {
  assert.deepEqual(niceTicks(0, 3800), [0, 1000, 2000, 3000, 4000])
  assert.deepEqual(niceTicks(195_800, 247_500), [180_000, 200_000, 220_000, 240_000, 260_000])
  assert.deepEqual(niceTicks(-173_000, 412_000), [-200_000, 0, 200_000, 400_000, 600_000])
  assert.deepEqual(niceTicks(0, 0), [0, 0.25, 0.5, 0.75, 1])
})
