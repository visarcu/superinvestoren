// Leitplanken für den ING-Import. Ausführen: npm run test:ing
//
// Die Texte unten sind so aufgebaut, wie pdf-parse die ING-Belege ausgibt
// (Feldname und Wert kleben zusammen), mit erfundenen Personen und Beträgen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isIngPDF, parseIngPDFText } from './ingPDFParser'
import {
  countSkippedDocuments,
  describeSkippedDocuments,
  describeUploadFailure,
  dropRepeatedDocuments,
  mergeImportResponses,
  planUploadBatches,
  UPLOAD_BATCH_BYTES,
  UPLOAD_BATCH_FILES,
} from './importUpload'

const FOOTER = `Depotinhaber:MaxMustermann
Direkt-Depot Nr.:1234567890
Datum:18.04.2025
Seite:1 von 1
BeiFragenbesuchenSieunseinfachunterwww.ing.de/wertpapierwissen-dagibtesvieleschnelle
Antworten.
Herrn
Max Mustermann
Musterweg 1
12345 Musterstadt
ING-DiBa AG · 60628 Frankfurt am Main`

const order = (title: string, lines: string) => `

Wertpapierabrechnung${title}
Ordernummer111222333.001
ISIN (WKN)IE00B3RBWM25 (A1JX52)
WertpapierbezeichnungVanguard FTSE All-World U.ETF
Registered Shares USD Dis.oN
${lines}
Abrechnungs-IBANDE00 1234 5678 9012 3456 78
Valuta17.04.2025
${FOOTER}`

const SPARPLAN = order('Kauf aus Sparplan', `NominaleStück0,50000
KursEUR100,00
HandelsplatzXetra
Ausführungstag/ -zeit15.04.2025um 09:04:24 Uhr
KurswertEUR50,00
ZwischensummeEUR50,00
Endbetrag zu Ihren LastenEUR50,00`)

const WIEDERANLAGE = order('Kauf aus Wiederanlage einer Ausschüttung', `NominaleStück0,25000
Kurs (Festpreisgeschäft)EUR120,00
HandelsplatzDirektgeschäft Inl.
Ausführungstag/ -zeit06.07.2026um 09:04:49 Uhr
KurswertEUR30,00
Endbetrag zu Ihren LastenEUR30,00`)

const KAUF_MIT_GEBUEHR = order('Kauf', `NominaleStück10
KursEUR100,00
HandelsplatzXetra
Ausführungstag/ -zeit02.05.2025um 10:00:00 Uhr
KurswertEUR1.000,00
ProvisionEUR7,40
Endbetrag zu Ihren LastenEUR1.007,40`)

const VERKAUF = order('Verkauf', `NominaleStück4
KursEUR150,00
HandelsplatzXetra
Ausführungstag/ -zeit03.06.2025um 11:00:00 Uhr
KurswertEUR600,00
ProvisionEUR6,40
Kapitalertragsteuer 25,00 %EUR20,00
Solidaritätszuschlag 5,50 %EUR1,10
Endbetrag zu Ihren GunstenEUR572,50`)

// Altes Layout, mit einbehaltener Steuer
const ERTRAG_ALT = `

Ertragsgutschrift
ISIN (WKN)IE00B3RBWM25 (A1JX52)
WertpapierbezeichnungVanguard FTSE All-World U.ETF
Registered Shares USD Dis.oN
Nominale100,00 Stück
Ertragsausschüttung per Stück0,500000 USD
Ex-Tag12.12.2024
Zahltag27.12.2024
BruttoUSD50,00
ZwischensummeUSD50,00
Umg. z. Dev.-Kurs(1,250000)EUR40,00
Kapitalertragsteuer 25,00%EUR7,00
Solidaritätszuschlag 5,50%EUR0,38
Gesamtbetrag zu Ihren GunstenEUR32,62
Abrechnungs-IBANDE00 1234 5678 9012 3456 78
Valuta27.12.2024
Jahressteuerbescheinigung folgt.
${FOOTER}

ISIN (WKN) IE00B3RBWM25 (A1JX52)
KapSt-pflichtiger Kapitalertrag28,00EUR
Bemessungsgrundlage für KapSt28,00EUR`

// Neues Layout seit Oktober 2026: Adressblock zuerst, Werte in eigener Zeile
const ERTRAG_NEU = `

ING-DiBa AG · 60628 Frankfurt am Main
Herrn
Max Mustermann
Musterweg 1
12345 Musterstadt
Depotinhaber:
Max Mustermann
Direkt-Depot Nr.:1234567890
Datum:02.10.2026
Seite:1 von 2
Ertragsgutschrift
ISIN (WKN)IE00B3RBWM25 (A1JX52)
Wertpapierbezeichnung
Vanguard FTSE All-World U.ETF
Registered Shares USD Dis.oN
Nominale100,50000 Stück
Ertragsausschüttung per Stück0,500000 USD
Ex-Tag17.09.2026
Zahltag30.09.2026
BruttoUSD
50,25
ZwischensummeUSD
50,25
Umg. z. Dev.-Kurs (1,250000)EUR
40,20
Gesamtbetrag zu Ihren GunstenEUR
40,20
Abrechnungs-IBANDE00 1234 5678 9012 3456 78
Valuta30.09.2026
Jahressteuerbescheinigung folgt.`

const UEBERTRAG = `

Übertrag Eingang
nachstehende Wertpapiere haben wir Ihrem Depot gutgeschrieben:
Nominale / StückWertpapier-InformationenSchlusstagAuftragsnummer
147,00Stück17.10.20240011111111VanguardFTSEAll-WorldU.ETF
Registered Shares USD Dis.oN
ISIN (WKN):IE00B3RBWM25 (A1JX52)
WertpapierrechnungGroßbritannien
86,00Stück17.10.20240011111112Vang.FTSEA.-Wo.Hi.Di.Yi.U.ETF
Registered Shares USD Dis.oN
ISIN (WKN):IE00B8GKDB10 (A1T8FV)
WertpapierrechnungGroßbritannien
Direkt-Depot Nr.:1234567890
Datum:18.10.2024
Seite:1 von 1
ING-DiBa AG · 60628 Frankfurt am Main`

const VORABPAUSCHALE = `

Vorabpauschale
ISIN (WKN)IE00B3RBWM25 (A1JX52)
WertpapierbezeichnungVanguard FTSE All-World U.ETF
Registered Shares USD Dis.oN
Nominale147,00 Stück
Ex-Tag02.01.2025
Zahltag02.01.2025
Vorabpauschale gem. § 18 InvStGEUR0,00
KapSt-pflichtiger KapitalertragEUR0,00
Gesamtbetrag zu Ihren GunstenEUR0,00
${FOOTER}`

const DEPOTAUSZUG = `

Depotauszug per 30.09.2026
wirübersendenIhnenhiermiteineAufstellungderfürSieverwahrtenWertpapiere.
Stücke/NominaleWertpapier-InformationenKursKurswert
100,50000StückVanguard FTSE All-World U.ETF120,00 EUR12.060,00 EUR
Registered Shares USD Dis.oN
ISIN (WKN):IE00B3RBWM25 (A1JX52)
Direkt-Depot Nr.:1234567890
ING-DiBa AG   60628 Frankfurt am Main`

// Das Anschreiben nennt die Jahressteuerbescheinigung; der Titel entscheidet
const ERTRAEGNISAUFSTELLUNG = `

ING-DIBA AG
Theodor-Heuss-Allee 2
Erträgnisaufstellung
anbei erhalten Sie die Erträgnisaufstellung für das Jahr 2025.
Die Erträgnisaufstellung stellt eine ergänzende Information zur Jahres-
steuerbescheinigung im Privatvermögen dar. Die Reihenfolge der Positionen entspricht der
amtlichen Vorgabe bei der Jahressteuerbescheinigung im Privatvermögen.`

test('ING-Belege werden als ING erkannt, auch die Erträgnisaufstellung', () => {
  for (const text of [SPARPLAN, ERTRAG_ALT, ERTRAG_NEU, UEBERTRAG, DEPOTAUSZUG, ERTRAEGNISAUFSTELLUNG]) {
    assert.equal(isIngPDF(text), true)
  }
  assert.equal(isIngPDF('Trade Republic Bank GmbH Wertpapierabrechnung'), false)
})

test('Sparplan-Kauf: Stück, Kurs, Ausführungstag und voller Name', () => {
  const { transactions, errors } = parseIngPDFText(SPARPLAN, 'kauf.pdf')
  assert.deepEqual(errors, [])
  assert.equal(transactions.length, 1)
  const [tx] = transactions
  assert.equal(tx.type, 'buy')
  assert.equal(tx.isin, 'IE00B3RBWM25')
  assert.equal(tx.wkn, 'A1JX52')
  assert.equal(tx.quantity, 0.5)
  assert.equal(tx.price, 100)
  assert.equal(tx.totalValue, 50)
  assert.equal(tx.fees, 0)
  // Ausführungstag, nicht das Belegdatum aus der Fußzeile
  assert.equal(tx.date, '2025-04-15')
  // Der Name war einmal nur "V": Das Muster nahm ein einziges Zeichen
  assert.equal(tx.name, 'Vanguard FTSE All-World U.ETF Registered Shares USD Dis.oN')
  assert.match(tx.notes, /Sparplan-Kauf/)
  assert.equal(tx.externalId, 'ing:order:111222333.001')
})

test('Wiederanlage einer Ausschüttung ist ein Kauf zum Festpreis', () => {
  const [tx] = parseIngPDFText(WIEDERANLAGE, 'wiederanlage.pdf').transactions
  assert.equal(tx.type, 'buy')
  assert.equal(tx.price, 120)
  assert.equal(tx.date, '2026-07-06')
  assert.match(tx.notes, /Wiederanlage/)
})

test('Kauf mit Provision: Gebühr aus Endbetrag und Kurswert', () => {
  const [tx] = parseIngPDFText(KAUF_MIT_GEBUEHR, 'kauf.pdf').transactions
  assert.equal(tx.type, 'buy')
  assert.equal(tx.quantity, 10)
  assert.equal(tx.totalValue, 1000)
  assert.equal(tx.fees, 7.4)
  assert.match(tx.notes, /Gebühren 7\.40€/)
})

test('Verkauf: Gebühren und Steuern getrennt in der Notiz', () => {
  const [tx] = parseIngPDFText(VERKAUF, 'verkauf.pdf').transactions
  assert.equal(tx.type, 'sell')
  assert.equal(tx.quantity, 4)
  assert.equal(tx.totalValue, 600)
  assert.equal(tx.endAmount, 572.5)
  // 600 − 572,50: 6,40 Provision + 21,10 Steuern
  assert.equal(tx.fees, 27.5)
  assert.match(tx.notes, /Verkauf · Gebühren 6\.40€ · Steuern 21\.10€/)
})

test('Ausschüttung altes Layout: Nettobetrag am Zahltag, Steuer in der Notiz', () => {
  const { transactions, errors } = parseIngPDFText(ERTRAG_ALT, 'ertrag.pdf')
  assert.deepEqual(errors, [])
  const [tx] = transactions
  assert.equal(tx.type, 'dividend')
  assert.equal(tx.date, '2024-12-27')
  assert.equal(tx.quantity, 100)
  assert.equal(tx.totalValue, 32.62)
  // lib/portfolio/taxes liest die Steuer aus der Notiz und rechnet auf brutto zurück
  assert.match(tx.notes, /(?:^|· )Steuern 7\.38€/)
  assert.equal(tx.name, 'Vanguard FTSE All-World U.ETF Registered Shares USD Dis.oN')
})

test('Ausschüttung neues Layout: Werte in der Folgezeile', () => {
  const { transactions, errors } = parseIngPDFText(ERTRAG_NEU, 'ertrag-neu.pdf')
  assert.deepEqual(errors, [])
  const [tx] = transactions
  assert.equal(tx.type, 'dividend')
  assert.equal(tx.date, '2026-09-30')
  assert.equal(tx.quantity, 100.5)
  assert.equal(tx.totalValue, 40.2)
  assert.equal(tx.name, 'Vanguard FTSE All-World U.ETF Registered Shares USD Dis.oN')
  assert.doesNotMatch(tx.notes, /Steuern/)
  assert.match(tx.notes, /100,5 Stk\./)
})

test('Depotübertrag: jede Position eine Einbuchung ohne Kurs', () => {
  const { transactions, errors } = parseIngPDFText(UEBERTRAG, 'uebertrag.pdf')
  assert.deepEqual(errors, [])
  assert.equal(transactions.length, 2)
  assert.deepEqual(
    transactions.map(tx => [tx.type, tx.isin, tx.quantity, tx.date, tx.price]),
    [
      ['transfer_in', 'IE00B3RBWM25', 147, '2024-10-17', 0],
      ['transfer_in', 'IE00B8GKDB10', 86, '2024-10-17', 0],
    ],
  )
  assert.equal(transactions[0].isFromTransfer, true)
  assert.equal(transactions[0].name, 'VanguardFTSEAll-WorldU.ETF')
  assert.notEqual(transactions[0].externalId, transactions[1].externalId)
})

test('Übertrag Ausgang ist eine Ausbuchung', () => {
  const text = UEBERTRAG
    .replace('Übertrag Eingang', 'Übertrag Ausgang')
    .replace('Ihrem Depot gutgeschrieben', 'Ihrem Depot entnommen')
  const { transactions } = parseIngPDFText(text, 'ausgang.pdf')
  assert.deepEqual(transactions.map(tx => tx.type), ['transfer_out', 'transfer_out'])
})

test('Dokumente ohne Buchung werden nach ihrem Titel eingeordnet', () => {
  const kindOf = (text: string) => {
    const result = parseIngPDFText(text, 'dokument.pdf')
    assert.deepEqual(result.transactions, [])
    assert.deepEqual(result.errors, [])
    return result.skipped?.kind
  }
  assert.equal(kindOf(DEPOTAUSZUG), 'depotauszug')
  assert.equal(kindOf(VORABPAUSCHALE), 'vorabpauschale')
  // galt als Jahressteuerbescheinigung, weil das Anschreiben sie nennt
  assert.equal(kindOf(ERTRAEGNISAUFSTELLUNG), 'ertraegnisaufstellung')
  assert.equal(kindOf('ING-DIBA AG\nSteuerbescheinigung\nBescheinigung für alle Privatkonten'), 'steuerbescheinigung')
  assert.equal(kindOf('Extra-Konto Nummer 1234567890\nKontoauszug 2025\nING-DiBa AG'), 'kontoauszug')
  assert.equal(kindOf('Kostenaufstellung zu Ihrem Direkt-Depot 1234567890 für das Jahr 2025\nING-DiBa AG'), 'kostenaufstellung')
})

test('Vorabpauschale mit Betrag wird genannt, nicht still übergangen', () => {
  const text = VORABPAUSCHALE.replace('InvStGEUR0,00', 'InvStGEUR12,34')
  const result = parseIngPDFText(text, 'vorab.pdf')
  assert.deepEqual(result.transactions, [])
  assert.equal(result.skipped, undefined)
  assert.match(result.errors[0], /Vorabpauschale über 12,34 €/)
})

test('Storno-Beleg wird nicht als Buchung übernommen', () => {
  const result = parseIngPDFText(SPARPLAN.replace('WertpapierabrechnungKauf aus Sparplan', 'WertpapierabrechnungKauf aus Sparplan\nStorno'), 'storno.pdf')
  assert.deepEqual(result.transactions, [])
  assert.match(result.errors[0], /Storno-Beleg/)
})

test('unvollständige Abrechnung meldet einen Fehler statt einer halben Buchung', () => {
  const result = parseIngPDFText(SPARPLAN.replace('KursEUR100,00\n', ''), 'kaputt.pdf')
  assert.deepEqual(result.transactions, [])
  assert.match(result.errors[0], /unvollständig/)
})

// ─── Belege, die doppelt in der Postbox-Auswahl liegen ─────────────────────

test('derselbe Beleg aus zwei Dateien zählt einmal', () => {
  const first = parseIngPDFText(ERTRAG_NEU, 'Ertragsabrechnung(2).pdf').transactions
  const second = parseIngPDFText(ERTRAG_NEU, 'Ertragsabrechnung(3).pdf').transactions
  const { transactions, repeated } = dropRepeatedDocuments([...first, ...second])
  assert.equal(transactions.length, 1)
  assert.deepEqual(repeated, ['Ertragsabrechnung(3).pdf: derselbe Beleg wie Ertragsabrechnung(2).pdf, nur einmal übernommen'])
})

test('zwei Positionen eines Übertrags bleiben beide erhalten', () => {
  const { transactions, repeated } = dropRepeatedDocuments(parseIngPDFText(UEBERTRAG, 'uebertrag.pdf').transactions)
  assert.equal(transactions.length, 2)
  assert.deepEqual(repeated, [])
})

test('Buchungen ohne Kennung werden nie zusammengelegt', () => {
  const rows: { name: string; externalId?: string }[] = [{ name: 'a' }, { name: 'a' }]
  assert.equal(dropRepeatedDocuments(rows).transactions.length, 2)
})

// ─── Upload in Paketen ─────────────────────────────────────────────────────

const pdf = (i: number, size: number) => ({ name: `beleg-${i}.pdf`, size })

test('46 ING-PDFs zu je 250 KB passen nicht in eine Anfrage und werden verteilt', () => {
  const files = Array.from({ length: 46 }, (_, i) => pdf(i, 250_000))
  const { batches, error } = planUploadBatches(files)
  assert.equal(error, undefined)
  assert.ok(batches.length > 1)
  assert.equal(batches.flat().length, 46)
  // Reihenfolge bleibt, nichts doppelt
  assert.deepEqual(batches.flat(), files)
  for (const batch of batches) {
    assert.ok(batch.reduce((sum, file) => sum + file.size, 0) <= UPLOAD_BATCH_BYTES)
    assert.ok(batch.length <= UPLOAD_BATCH_FILES)
  }
})

test('viele kleine PDFs: höchstens 40 je Paket', () => {
  const { batches } = planUploadBatches(Array.from({ length: 100 }, (_, i) => pdf(i, 20_000)))
  assert.deepEqual(batches.map(batch => batch.length), [40, 40, 20])
})

test('eine einzelne Datei bleibt eine Anfrage', () => {
  assert.equal(planUploadBatches([pdf(1, 250_000)]).batches.length, 1)
  assert.equal(planUploadBatches([{ name: 'export.csv', size: 90_000 }]).batches.length, 1)
})

test('CSV- und XLSX-Dateien gehen zusammen in eine Anfrage', () => {
  // Der Server führt sie über alle Dateien zusammen (doppelte Zeilen, Splits)
  const files = [{ name: 'a.xlsx', size: 900_000 }, { name: 'b.xlsx', size: 900_000 }]
  assert.deepEqual(planUploadBatches(files).batches, [files])
})

test('zu große Uploads werden vor dem Senden abgelehnt, mit Grund', () => {
  const single = planUploadBatches([pdf(1, 6_000_000)])
  assert.deepEqual(single.batches, [])
  assert.match(single.error ?? '', /beleg-1\.pdf.*zu groß/)

  const tables = planUploadBatches([{ name: 'a.csv', size: 3_000_000 }, { name: 'b.csv', size: 3_000_000 }])
  assert.deepEqual(tables.batches, [])
  assert.match(tables.error ?? '', /mehreren Schritten/)
})

test('Ablehnung ohne JSON-Antwort bekommt eine verständliche Meldung', () => {
  // So sah der Vorfall aus: 413 als reiner Text, im Import stand "Unbekannter Fehler"
  assert.match(describeUploadFailure(413, null), /zu groß/)
  assert.match(describeUploadFailure(504, null), /zu lange gedauert/)
  assert.match(describeUploadFailure(500, null), /Fehler 500/)
  assert.equal(describeUploadFailure(400, { error: 'Keine Datei empfangen' }), 'Keine Datei empfangen')
})

test('Antworten mehrerer Pakete: Buchungen zusammen, doppelte Belege einmal', () => {
  const batchA = parseIngPDFText(ERTRAG_NEU, 'a.pdf').transactions
  const batchB = [...parseIngPDFText(ERTRAG_NEU, 'b.pdf').transactions, ...parseIngPDFText(SPARPLAN, 'c.pdf').transactions]
  const depotauszug = { kind: 'depotauszug', singular: 'Depotauszug', plural: 'Depotauszüge' }
  const merged = mergeImportResponses([
    { format: 'pdf_ing', formatLabel: 'ING', transactions: batchA, errors: [], totalFiles: 3, parsedFiles: 1, skippedDocuments: countSkippedDocuments([depotauszug, depotauszug]) },
    { format: 'pdf_ing', formatLabel: 'ING', transactions: batchB, errors: ['x.pdf: unlesbar'], totalFiles: 3, parsedFiles: 2, skippedDocuments: countSkippedDocuments([depotauszug]) },
  ])
  assert.equal(merged.format, 'pdf_ing')
  assert.equal(merged.transactions.length, 2)
  assert.equal(merged.totalFiles, 6)
  assert.equal(merged.parsedFiles, 3)
  assert.deepEqual(merged.errors, ['x.pdf: unlesbar', 'b.pdf: derselbe Beleg wie a.pdf, nur einmal übernommen'])
  assert.equal(describeSkippedDocuments(merged.skippedDocuments ?? []), '3 Dokumente ohne Buchung übersprungen: 3 Depotauszüge')
})

test('Paket nur mit Informationsdokumenten bestimmt nicht das Format', () => {
  const merged = mergeImportResponses([
    { format: 'pdf_unknown', transactions: [] },
    { format: 'pdf_ing', formatLabel: 'ING', transactions: parseIngPDFText(SPARPLAN, 'c.pdf').transactions },
  ])
  assert.equal(merged.format, 'pdf_ing')
  assert.equal(merged.formatLabel, 'ING')
})

test('Sammelzeile für übersprungene Dokumente', () => {
  assert.equal(describeSkippedDocuments([]), null)
  const one = { kind: 'kontoauszug', singular: 'Kontoauszug', plural: 'Kontoauszüge' }
  assert.equal(describeSkippedDocuments(countSkippedDocuments([one])), '1 Dokument ohne Buchung übersprungen: 1 Kontoauszug')
})
