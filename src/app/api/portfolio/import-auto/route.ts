// API Route: POST /api/portfolio/import-auto
// Erkennt das Format automatisch und routet zum richtigen Parser.
//
// Unterstützte Formate (auto-erkannt):
//   .pdf               → Broker-PDF (Flatex, Smartbroker+, Trade Republic, Freedom24, ING, Trading 212)
//   .csv               → Trade Republic, Trading 212, finanzen.net zero, Scalable Capital
//                        (mehrere Dateien eines Brokers werden zusammengeführt)
//   .xlsx mit Depotumsätze-Sheet → Flatex Depotumsätze
//   .xlsx mit ExecTrades-Sheet   → Freedom24 Steuerbericht (bevorzugt)
//   .xlsx ohne ExecTrades        → Freedom24 Auftragshistorie (Fallback)
//
// Response: { format, formatLabel, transactions, errors, totalFiles?, parsedFiles? }

import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { parseScalableCSV, type ParsedTransaction } from '@/lib/scalableCSVParser'
import { parseZeroCSV, isZeroCSV } from '@/lib/zeroCSVParser'
import { parseTrading212CSV, isTrading212CSV } from '@/lib/trading212CSVParser'
import { parseTradeRepublicCSV, isTradeRepublicCSV } from '@/lib/tradeRepublicCSVParser'
import { parseFlatexPDFText, type FlatexParsedTransaction } from '@/lib/flatexPDFParser'
import { parseSmartbrokerPDFText, type SmartbrokerParsedTransaction } from '@/lib/smartbrokerPDFParser'
import { parseTradeRepublicPDFText, type TradeRepublicParsedTransaction } from '@/lib/tradeRepublicPDFParser'
import { parseFreedom24PDFText } from '@/lib/freedom24PDFParser'
import { parseFreedom24TaxXLSX } from '@/lib/freedom24TaxXLSXParser'
import { parseFreedom24XLSXRows } from '@/lib/freedom24XLSXParser'
import {
  parseFlatexDepotXLSX,
  parseFlatexDepotXLSXFiles,
  isFlatexDepotXLSX,
  isFlatexKontoXLSX,
  type FlatexDepotFile,
} from '@/lib/flatexXLSXParser'
import { describeWorkbook, looksLikeFreedom24Orders } from '@/lib/workbookFormat'
import { buildColumnPreview, readCsvTable, tableFromRows } from '@/lib/columnImport'
import { aiConfigured } from '@/lib/ai/config'
import {
  parseFreedom24TradeReport,
  parseFreedom24TradeReports,
  isFreedom24TradeReport,
  parseFreedom24CashReport,
  parseFreedom24CashReports,
  isFreedom24CashReport,
  type Freedom24ReportFile,
} from '@/lib/freedom24TradeReportParser'
import { parseIngPDFText, isIngPDF } from '@/lib/ingPDFParser'
import {
  countSkippedDocuments,
  dropRepeatedDocuments,
  MAX_UPLOAD_FILE_BYTES,
  type SkippedDocumentKind,
} from '@/lib/importUpload'
import { parseTrading212PDFText, isTrading212PDF } from '@/lib/trading212PDFParser'

export const maxDuration = 60

/**
 * Antwort mit Transaktionen. Kommt keine zustande, steht der Aufbau der Datei und
 * die Meldung im Server-Log: Ein Nutzer bekam drei Dateiformate lang "keine
 * Transaktionen", und nichts verriet, woran es lag. Keine Inhalte, nur Struktur.
 */
/** Übersprungene Zeile als Satz: "datei.csv, Zeile 7: Status: Cancelled (…)" */
function skippedToText(entry: unknown): string {
  if (typeof entry === 'string') return entry
  if (entry && typeof entry === 'object') {
    const e = entry as { file?: string; row?: number; reason?: string; data?: string }
    const where = [e.file, e.row !== undefined ? `Zeile ${e.row}` : null].filter(Boolean).join(', ')
    const detail = e.data ? ` (${String(e.data).slice(0, 80)})` : ''
    return `${where ? `${where}: ` : ''}${e.reason ?? 'übersprungen'}${detail}`
  }
  return String(entry)
}

function respond(
  // Die CSV-Parser melden Übersprungenes als Objekte, die anderen als Text
  payload: { format: string; transactions: unknown[]; errors?: unknown[] } & Record<string, unknown>,
  structure: Record<string, unknown> = {},
) {
  if (payload.transactions.length === 0) {
    console.warn('[import-auto] keine Transaktionen', JSON.stringify({
      format: payload.format,
      // Die CSV-Parser melden Übersprungenes als Objekte {row, reason, data}, die
      // Oberfläche rendert die Liste als Text: Ein Objekt ließ React abstürzen
      // ("Objects are not valid as a React child"), sobald eine Datei nur
      // stornierte oder nicht unterstützte Zeilen enthielt.
      errors: (payload.errors ?? []).map(skippedToText),
      ...structure,
    }))
  }
  return NextResponse.json(payload)
}

function kontoumsaetzeError(fileName: string): string {
  return (
    `"${fileName}" ist der Kontoumsätze-Export (Geldbewegungen). Für die Wertpapiere brauchst du ` +
    `die Depotumsätze: Konto/Depot → Depotumsätze → XLSX-Export.`
  )
}

function unknownWorkbookError(fileName: string, description: string): string {
  return (
    `"${fileName}": Format nicht erkannt (${description}). Unterstützt werden der XLSX-Export der ` +
    `Flatex-Depotumsätze und die Freedom24-Berichte (Handelsbericht, Ein-/Auszahlungen, Steuerbericht, ` +
    `Auftragshistorie). Schick uns die Datei an team@finclue.de, dann bauen wir deinen Broker ein.`
  )
}

/**
 * Unbekanntes Format, aber eine lesbare Tabelle: Statt einer Fehlermeldung
 * bekommt der Nutzer den Zuordnungsschritt (Spalten-Import). Die Meldung steht
 * im Server-Log und im Upload-Schritt, falls er dorthin zurückgeht.
 */
function columnImportHint(fileName: string, description: string): string {
  return `"${fileName}": Format nicht erkannt (${description}). Du kannst die Spalten selbst zuordnen.`
}

/**
 * Scalable-Export: date;time;status;reference;description;assetType;type;isin;…
 * Ohne diese Spalten ist eine CSV, aus der Scalable nichts liest, eine andere Datei.
 */
function looksLikeScalableCSV(firstLine: string): boolean {
  const lower = firstLine.toLowerCase()
  return ['date', 'status', 'reference', 'isin', 'shares'].every(key => lower.includes(key))
}

function getSupabaseClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

type CsvFormat = 'traderepublic_csv' | 'trading212' | 'zero' | 'scalable'

interface CsvParseOutput {
  transactions: ParsedTransaction[]
  uniqueISINs: string[]
  skipped: unknown[]
  stockSplits?: unknown[]
  tickerRenames?: unknown[]
}

const CSV_PARSERS: Record<CsvFormat, { label: string; parse: (text: string) => CsvParseOutput }> = {
  traderepublic_csv: { label: 'Trade Republic (CSV)', parse: parseTradeRepublicCSV },
  trading212: { label: 'Trading 212', parse: parseTrading212CSV },
  zero: { label: 'finanzen.net zero', parse: parseZeroCSV },
  scalable: { label: 'Scalable Capital', parse: parseScalableCSV },
}

function detectCsvFormat(text: string): CsvFormat | null {
  if (isTradeRepublicCSV(text)) return 'traderepublic_csv'
  if (isTrading212CSV(text)) return 'trading212'
  if (isZeroCSV(text)) return 'zero'
  if (looksLikeScalableCSV(text.split('\n')[0] || '')) return 'scalable'
  return null
}

/** Kennung einer Buchung für den Abgleich zwischen Dateien */
function csvRowKey(tx: ParsedTransaction): string {
  if (tx.externalId) return `id:${tx.externalId}`
  return [tx.date, tx.time ?? '', tx.type, tx.isin || tx.symbol || tx.name, tx.quantity, tx.totalValue].join('|')
}

/**
 * Mehrere CSV-Dateien eines Brokers zusammenführen.
 *
 * Trade Republic und Trading 212 bieten im Import die Mehrfachauswahl an,
 * gelesen wurde aber nur die erste Datei: Die zweite fiel still weg und mit
 * ihr ein Teil der Buchungen. Zeiträume dürfen sich überschneiden; was in
 * einer vorigen Datei schon stand, wird nur einmal übernommen (Schlüssel:
 * Kennung des Brokers, sonst Datum, Uhrzeit, Art, ISIN, Stück und Betrag;
 * innerhalb einer Datei ist jede Zeile eine eigene Buchung). Der
 * Spalten-Import bleibt bei einer Datei je Upload.
 */
async function parseMultipleCsv(files: File[]) {
  const transactions: ParsedTransaction[] = []
  const errors: unknown[] = []
  const isins = new Set<string>()
  const stockSplits: unknown[] = []
  const tickerRenames: unknown[] = []
  const formats = new Set<CsvFormat>()
  const knownRows = new Map<string, number>()
  let parsedFiles = 0
  let duplicateRows = 0

  for (const file of files) {
    const text = (await file.text()).replace(/^\uFEFF/, '')
    const format = detectCsvFormat(text)
    if (!format) {
      errors.push(
        `"${file.name}": Format nicht erkannt. Für den Spalten-Import (Zuordnung der Spalten von Hand) lade bitte eine Datei auf einmal hoch.`,
      )
      continue
    }
    formats.add(format)
    const result = CSV_PARSERS[format].parse(text)
    parsedFiles++

    const fileRows = new Map<string, number>()
    for (const tx of result.transactions) {
      const key = csvRowKey(tx)
      const occurrence = (fileRows.get(key) ?? 0) + 1
      fileRows.set(key, occurrence)
      // Schon in einer vorigen Datei enthalten?
      if (occurrence <= (knownRows.get(key) ?? 0)) {
        duplicateRows++
        continue
      }
      transactions.push(tx)
    }
    for (const [key, count] of fileRows) knownRows.set(key, Math.max(knownRows.get(key) ?? 0, count))

    result.uniqueISINs.forEach(isin => isins.add(isin))
    // Die CSV-Parser melden Übersprungenes als Objekte, Trading 212 als Text
    errors.push(...result.skipped.map(entry => (typeof entry === 'string' ? `${file.name}: ${entry}` : { file: file.name, ...(entry as object) })))
    stockSplits.push(...(result.stockSplits ?? []))
    tickerRenames.push(...(result.tickerRenames ?? []))
  }

  if (formats.size > 1) {
    const labels = [...formats].map(format => CSV_PARSERS[format].label).join(', ')
    return respond({
      format: 'unknown_csv',
      formatLabel: 'Tabellendatei',
      transactions: [],
      errors: [`Die Dateien stammen von verschiedenen Brokern (${labels}). Bitte lade je Import nur die Dateien eines Brokers hoch.`],
      totalFiles: files.length,
    }, { files: files.length, formats: [...formats] })
  }

  const format = [...formats][0]
  const label = format ? CSV_PARSERS[format].label : 'Tabellendatei'
  return respond({
    format: format ?? 'unknown_csv',
    formatLabel: parsedFiles > 1 ? `${label} (${parsedFiles} Dateien)` : label,
    transactions,
    errors,
    uniqueISINs: [...isins],
    stockSplits,
    tickerRenames,
    totalFiles: files.length,
    parsedFiles,
    duplicateRows,
  }, { files: files.length, formats: [...formats], duplicateRows })
}

let _pdfParse: ((buf: Buffer) => Promise<{ text: string; numpages: number }>) | null = null
function getPdfParse() {
  if (!_pdfParse) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    _pdfParse = require(/* webpackIgnore: true */ 'pdf-parse/lib/pdf-parse')
  }
  return _pdfParse!
}

function detectBroker(text: string): 'flatex' | 'smartbroker' | 'traderepublic' | 'freedom24' | 'ing' | 'trading212' | 'unknown' {
  const lower = text.toLowerCase()
  // ING muss VOR Flatex geprüft werden, da ING-PDFs auch das Wort "Wertpapier" enthalten
  if (isIngPDF(text)) return 'ing'
  // Trading 212 vor Trade Republic (beide enthalten "Trade")
  if (isTrading212PDF(text)) return 'trading212'
  if (lower.includes('freedom24') || lower.includes('freedom 24') || lower.includes('handelsbericht für den zeitraum')) return 'freedom24'
  if (lower.includes('trade republic') || lower.includes('traderepublic')) return 'traderepublic'
  if (lower.includes('smartbroker') || lower.includes('baader bank')) return 'smartbroker'
  if (lower.includes('flatex') || lower.includes('degiro')) return 'flatex'
  if (lower.includes('wertpapier') || lower.includes('sammelabrechnung')) return 'flatex'
  return 'unknown'
}

function smartbrokerToFlatex(tx: SmartbrokerParsedTransaction): FlatexParsedTransaction {
  return { type: tx.type, name: tx.name, isin: tx.isin, wkn: tx.wkn, quantity: tx.quantity, price: tx.price, totalValue: tx.totalValue, fees: tx.fees, endAmount: tx.endAmount, date: tx.date, currency: tx.currency, exchange: tx.exchange, notes: tx.notes }
}
function tradeRepublicToFlatex(tx: TradeRepublicParsedTransaction): FlatexParsedTransaction {
  return { type: tx.type, name: tx.name, isin: tx.isin, wkn: '', quantity: tx.quantity, price: tx.price, totalValue: tx.totalValue, fees: tx.fees, endAmount: tx.endAmount, date: tx.date, currency: tx.currency, exchange: tx.exchange, notes: tx.notes }
}

/**
 * Mehrere XLSX-Dateien in einem Rutsch parsen und zusammenführen.
 *
 * Freedom24 exportiert Handel und Geldbewegungen getrennt ("Handelsbericht" und
 * "Cash In Out"). Beide gehören zum selben Depot: Ohne den Cash-Export fehlen
 * die Einzahlungen und die Kapital-Linie im Chart bleibt falsch.
 *
 * Ein Flatex-Export endete nach genau 100 Zeilen mitten in einer Ausschüttung. Ein
 * längeres Depot kommt deshalb in mehreren Dateien, deren Zeiträume sich
 * überschneiden dürfen.
 *
 * Das führende Format bestimmt die Datei mit den Wertpapier-Transaktionen —
 * daran hängt die weitere Verarbeitung im Import-Wizard.
 */
async function parseMultipleWorkbooks(files: File[]) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const XLSX = require(/* webpackIgnore: true */ 'xlsx')

  const transactions: unknown[] = []
  const errors: string[] = []
  const stockSplits: unknown[] = []
  const labels: string[] = []
  let leadFormat: string | null = null
  let leadLabel: string | null = null
  // Erst nach der Schleife geparst: Doppelte Buchungen, Splits und Ausschüttungen
  // lassen sich nur über alle Dateien zusammen zählen.
  const flatexFiles: FlatexDepotFile[] = []
  const tradeReports: Freedom24ReportFile[] = []
  const cashReports: Freedom24ReportFile[] = []
  // Aufbau nicht erkannter Dateien, für das Log
  const structures: string[] = []

  for (const file of files) {
    try {
      const buffer = Buffer.from(await file.arrayBuffer())
      const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true })
      const sheets: Record<string, Record<string, unknown>[]> = {}
      for (const sheetName of workbook.SheetNames) {
        sheets[sheetName] = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' })
      }

      if (isFreedom24TradeReport(workbook.SheetNames)) {
        tradeReports.push({ sheets, fileName: file.name })
        leadFormat = 'freedom24_report'
        leadLabel = 'Freedom24 Handelsbericht'
        labels.push('Handelsbericht')
        continue
      }

      if (isFreedom24CashReport(workbook.SheetNames)) {
        cashReports.push({ sheets, fileName: file.name })
        labels.push('Ein-/Auszahlungen')
        if (!leadFormat) {
          leadFormat = 'freedom24_cash'
          leadLabel = 'Freedom24 Ein-/Auszahlungen'
        }
        continue
      }

      const rawRows: unknown[][] = XLSX.utils.sheet_to_json(
        workbook.Sheets[workbook.SheetNames[0]], { header: 1 }
      )
      if (isFlatexDepotXLSX(workbook.SheetNames, rawRows)) {
        flatexFiles.push({ rows: rawRows, fileName: file.name })
        continue
      }

      if (isFlatexKontoXLSX(workbook.SheetNames, rawRows)) {
        errors.push(kontoumsaetzeError(file.name))
        continue
      }

      errors.push(unknownWorkbookError(file.name, describeWorkbook(workbook.SheetNames, rawRows)))
      structures.push(describeWorkbook(workbook.SheetNames, rawRows))
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      errors.push(`"${file.name}" konnte nicht gelesen werden: ${msg}`)
    }
  }

  // Der Spalten-Import braucht eine Datei; bei mehreren weiß niemand, welche gemeint ist
  if (structures.length === files.length) {
    errors.push('Für den Spalten-Import (Zuordnung der Spalten von Hand) lade bitte eine Datei auf einmal hoch.')
  }

  const freedom24Label = labels.length > 1 ? `Freedom24 (${labels.join(' + ')})` : leadLabel

  try {
    const trades = parseFreedom24TradeReports(tradeReports)
    const cash = parseFreedom24CashReports(cashReports, tradeReports)
    transactions.push(...trades.transactions, ...cash.transactions)
    errors.push(...trades.errors, ...cash.errors)
    stockSplits.push(...trades.stockSplits)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    errors.push(`Die Freedom24-Dateien konnten nicht gelesen werden: ${msg}`)
  }

  if (flatexFiles.length > 0) {
    const result = parseFlatexDepotXLSXFiles(flatexFiles)
    transactions.push(...result.transactions)
    errors.push(...result.errors)
    const flatexLabel = flatexFiles.length > 1
      ? `Flatex Depotumsätze (${flatexFiles.length} Dateien)`
      : 'Flatex Depotumsätze'

    return respond({
      // Eine reine Cash-Datei enthält keine Wertpapiere, dann führt Flatex
      format: leadFormat === 'freedom24_report' ? leadFormat : 'flatex_depot',
      formatLabel: [flatexLabel, freedom24Label].filter(Boolean).join(' + '),
      transactions,
      errors,
      notices: result.notices,
      warnings: result.warnings,
      stockSplits,
      totalFiles: files.length,
    }, { files: files.length, flatex: result.diagnostics, freedom24: tradeReports.length + cashReports.length, unknown: structures })
  }

  return respond({
    format: leadFormat || (structures.length === files.length ? 'unknown_xlsx' : 'freedom24_report'),
    formatLabel: freedom24Label || 'Tabellendatei',
    transactions,
    errors,
    stockSplits,
    totalFiles: files.length,
  }, { files: files.length, freedom24: tradeReports.length + cashReports.length, unknown: structures })
}

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get('authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const token = authHeader.replace('Bearer ', '')
    const supabase = getSupabaseClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    // KI-Vorschlag im Zuordnungsschritt (Opt-in im Modal, lib/ai/columnMapping.ts);
    // die Datenschutzerklärung nennt die Übertragung unter /privacy#ki
    const aiSuggestAvailable = aiConfigured()

    const formData = await request.formData()
    const files = formData.getAll('files') as File[]

    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'Keine Datei empfangen' }, { status: 400 })
    }

    if (files.length > 200) {
      return NextResponse.json({ error: 'Höchstens 200 Dateien je Import.' }, { status: 400 })
    }

    // Größer kommt live ohnehin nicht an: Vercel lehnt Anfragen über 4,5 MB ab,
    // bevor die Route läuft. Viele PDFs schickt das Modal deshalb in Paketen
    // (lib/importUpload.ts).
    for (const f of files) {
      if (f.size > MAX_UPLOAD_FILE_BYTES) {
        return NextResponse.json({ error: `"${f.name}" ist zu groß (max. 4 MB je Datei).` }, { status: 400 })
      }
    }

    const firstFile = files[0]
    const ext = firstFile.name.toLowerCase().split('.').pop() ?? ''

    // ===== CSV → TR / Scalable Capital / finanzen.net Zero / Trading 212 =====
    if (ext === 'csv') {
      // Mehrere Dateien (Trade Republic, Trading 212 je Zeitraum) zusammenführen
      const csvFiles = files.filter(f => f.name.toLowerCase().endsWith('.csv'))
      if (csvFiles.length > 1) {
        return await parseMultipleCsv(csvFiles)
      }

      const text = (await firstFile.text()).replace(/^\uFEFF/, '')

      // Auto-Detection über Header — Trade Republic CSV (seit April 2026)
      if (isTradeRepublicCSV(text)) {
        const result = parseTradeRepublicCSV(text)
        return respond({
          format: 'traderepublic_csv',
          formatLabel: 'Trade Republic (CSV)',
          transactions: result.transactions,
          errors: result.skipped,
          uniqueISINs: result.uniqueISINs,
          stockSplits: result.stockSplits,
          tickerRenames: result.tickerRenames,
        })
      }

      if (isTrading212CSV(text)) {
        const result = parseTrading212CSV(text)
        return respond({
          format: 'trading212',
          formatLabel: 'Trading 212',
          transactions: result.transactions,
          errors: result.skipped,
          uniqueISINs: result.uniqueISINs,
        })
      }

      if (isZeroCSV(text)) {
        const result = parseZeroCSV(text)
        return respond({
          format: 'zero',
          formatLabel: 'finanzen.net zero',
          transactions: result.transactions,
          errors: result.skipped,
          uniqueISINs: result.uniqueISINs,
        })
      }

      // Flatex Order-CSV erkennen (Semikolon-CSV mit "Kategorie;Bezeichnung;ISIN / WKN;Art;Handelsplatz")
      // Diese CSV enthält keinen Kaufkurs pro Stück — nur Ordervolumen. Nicht importierbar.
      const firstLine = text.split('\n')[0] || ''
      if (firstLine.includes('Kategorie') && firstLine.includes('ISIN') && firstLine.includes('Handelsplatz')) {
        return respond({
          format: 'flatex_csv',
          formatLabel: 'Flatex Order-CSV',
          transactions: [],
          errors: [
            'Flatex Order-CSV erkannt. Diese Datei enthält leider keinen Kaufkurs pro Stück und kann nicht importiert werden.',
            'Bitte exportiere stattdessen die Depotumsätze als XLSX: Konto/Depot → Depotumsätze → XLSX-Export.',
          ],
        })
      }

      // Fallback: Scalable (hat semikolon-CSV mit englischen Spalten)
      const result = parseScalableCSV(text)

      // Keine Scalable-Datei und nichts gelesen: die Tabelle einer anderen Bank.
      // Kopf und Beispielzeilen gehen mit, der Nutzer ordnet die Spalten selbst zu.
      if (result.transactions.length === 0 && !looksLikeScalableCSV(firstLine)) {
        const table = buildColumnPreview(readCsvTable(text), firstFile.name)
        return respond({
          format: 'unknown_csv',
          formatLabel: 'Tabellendatei',
          transactions: [],
          errors: [columnImportHint(firstFile.name, `Spalten: ${table.header.join(', ')}`)],
          table,
          aiSuggestAvailable,
        }, { ext, header: table.header, delimiter: table.delimiter, rows: table.rowCount })
      }

      return respond({
        format: 'scalable',
        formatLabel: 'Scalable Capital',
        transactions: result.transactions,
        errors: result.skipped,
        uniqueISINs: result.uniqueISINs,
        stockSplits: result.stockSplits,
        tickerRenames: result.tickerRenames,
      })
    }

    // ===== PDF → Broker-Auto-Erkennung =====
    if (ext === 'pdf' || files.every(f => f.name.toLowerCase().endsWith('.pdf'))) {
      const allTransactions: FlatexParsedTransaction[] = []
      const allErrors: string[] = []
      let parsedCount = 0
      const brokersSeen = new Set<string>()
      // Dokumente ohne Buchung (ING: Depotauszug, Kostenaufstellung, …). Als
      // Zahl je Art gemeldet statt als eine Zeile je Datei.
      const skippedKinds: SkippedDocumentKind[] = []

      for (const file of files) {
        if (!file.name.toLowerCase().endsWith('.pdf')) {
          allErrors.push(`"${file.name}" ist keine PDF-Datei.`)
          continue
        }
        try {
          const buffer = Buffer.from(await file.arrayBuffer())
          const pdfData = await getPdfParse()(buffer)
          const text = pdfData.text

          if (!text || text.trim().length < 50) {
            allErrors.push(`"${file.name}" enthält keinen lesbaren Text.`)
            continue
          }

          const broker = detectBroker(text)
          brokersSeen.add(broker)

          if (broker === 'unknown') {
            allErrors.push(`"${file.name}" konnte keinem Broker zugeordnet werden.`)
            continue
          }

          if (broker === 'freedom24') {
            const r = parseFreedom24PDFText(text, file.name)
            allErrors.push(...r.errors)
            allTransactions.push(...r.transactions)
            if (r.transactions.length > 0) parsedCount++
          } else if (broker === 'traderepublic') {
            const r = parseTradeRepublicPDFText(text, file.name)
            allErrors.push(...r.errors)
            allTransactions.push(...r.transactions.map(tradeRepublicToFlatex))
            if (r.transactions.length > 0) parsedCount++
          } else if (broker === 'smartbroker') {
            const r = parseSmartbrokerPDFText(text, file.name)
            allErrors.push(...r.errors)
            allTransactions.push(...r.transactions.map(smartbrokerToFlatex))
            if (r.transactions.length > 0) parsedCount++
          } else if (broker === 'ing') {
            const r = parseIngPDFText(text, file.name)
            allErrors.push(...r.errors)
            if (r.skipped) skippedKinds.push(r.skipped)
            // ING hat zusätzlich 'transfer_in' / 'transfer_out', die FlatexParsedTransaction
            // nicht im Type hat — aber JSON-serialized geht das durch den Client-Mapper
            allTransactions.push(...(r.transactions as unknown as FlatexParsedTransaction[]))
            if (r.transactions.length > 0) parsedCount++
          } else if (broker === 'trading212') {
            const r = parseTrading212PDFText(text, file.name)
            allErrors.push(...r.errors)
            // Trading 212 liefert auch cash_deposit/cash_withdrawal als eigene Typen
            // → Cast über 'unknown', damit TS nicht wegen type-Union meckert.
            allTransactions.push(...(r.transactions as unknown as FlatexParsedTransaction[]))
            if (r.transactions.length > 0) parsedCount++
          } else {
            const r = parseFlatexPDFText(text, file.name)
            allErrors.push(...r.errors)
            allTransactions.push(...r.transactions)
            if (r.transactions.length > 0) parsedCount++
          }
        } catch (err) {
          allErrors.push(`Fehler beim Lesen von "${file.name}": ${err instanceof Error ? err.message : 'Unbekannter Fehler'}`)
        }
      }

      const brokerLabel: Record<string, string> = {
        flatex: 'Flatex',
        smartbroker: 'Smartbroker+',
        traderepublic: 'Trade Republic',
        freedom24: 'Freedom24',
        ing: 'ING',
        trading212: 'Trading 212',
        unknown: 'Unbekannter Broker',
      }
      const mainBroker = [...brokersSeen].filter(b => b !== 'unknown')[0] ?? 'unknown'

      // Derselbe Beleg, zweimal aus der Postbox geladen, zählt nur einmal
      const unique = dropRepeatedDocuments(allTransactions as (FlatexParsedTransaction & { externalId?: string; sourceFile?: string })[])
      allErrors.push(...unique.repeated)
      const skippedDocuments = countSkippedDocuments(skippedKinds)

      return respond({
        format: `pdf_${mainBroker}`,
        formatLabel: brokerLabel[mainBroker] ?? 'Broker PDF',
        transactions: unique.transactions,
        errors: allErrors,
        skippedDocuments,
        totalFiles: files.length,
        parsedFiles: parsedCount,
      }, { files: files.length, brokers: [...brokersSeen], skipped: skippedDocuments.map(d => `${d.count} ${d.kind}`) })
    }

    // ===== XLSX → Freedom24 Steuerbericht oder Auftragshistorie =====
    if (ext === 'xlsx' || ext === 'xls') {
      // Mehrere Tabellen zusammenführen. Bei Freedom24 liegen Handel und
      // Geldbewegungen in getrennten Exporten: Wer beide hochlädt, verlor bisher
      // die zweite Datei kommentarlos — und damit die Einzahlungen, auf denen
      // die Kapital-Linie beruht.
      const workbookFiles = files.filter(f => /\.xlsx?$/i.test(f.name))
      if (workbookFiles.length > 1) {
        return await parseMultipleWorkbooks(workbookFiles)
      }

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const XLSX = require(/* webpackIgnore: true */ 'xlsx')
      const buffer = Buffer.from(await firstFile.arrayBuffer())
      const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true })

      // Sheet-Namen prüfen → Flatex Depotumsätze vs. Freedom24
      const rawRows: unknown[][] = XLSX.utils.sheet_to_json(
        workbook.Sheets[workbook.SheetNames[0]], { header: 1 }
      )
      if (isFlatexDepotXLSX(workbook.SheetNames, rawRows)) {
        const result = parseFlatexDepotXLSX(rawRows, firstFile.name)
        return respond({
          format: 'flatex_depot',
          formatLabel: 'Flatex Depotumsätze',
          transactions: result.transactions,
          errors: result.errors,
          notices: result.notices,
          warnings: result.warnings,
          totalRows: rawRows.length - 1,
        }, { ext, sheets: workbook.SheetNames, flatex: result.diagnostics })
      }

      if (isFlatexKontoXLSX(workbook.SheetNames, rawRows)) {
        return respond({
          format: 'flatex_konto',
          formatLabel: 'Flatex Kontoumsätze',
          transactions: [],
          errors: [kontoumsaetzeError(firstFile.name)],
        }, { ext, workbook: describeWorkbook(workbook.SheetNames, rawRows) })
      }

      // Freedom24 Handelsbericht (hat "Trades ..." Sheet mit Transaktionsdatum)
      if (isFreedom24TradeReport(workbook.SheetNames)) {
        const sheets: Record<string, Record<string, unknown>[]> = {}
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName]
          sheets[sheetName] = XLSX.utils.sheet_to_json(sheet, { defval: '' })
        }
        const result = parseFreedom24TradeReport(sheets, firstFile.name)
        return respond({
          format: 'freedom24_report',
          formatLabel: 'Freedom24 Handelsbericht',
          transactions: result.transactions,
          errors: result.errors,
          stockSplits: result.stockSplits,
        })
      }

      // Freedom24 separate Cash-Datei ("Cash In Out …", ohne Trades-Sheet):
      // liefert nur Ein-/Auszahlungen für das Cash-Ledger / die Kapital-Linie.
      if (isFreedom24CashReport(workbook.SheetNames)) {
        const sheets: Record<string, Record<string, unknown>[]> = {}
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName]
          sheets[sheetName] = XLSX.utils.sheet_to_json(sheet, { defval: '' })
        }
        const result = parseFreedom24CashReport(sheets, firstFile.name)
        return respond({
          format: 'freedom24_cash',
          formatLabel: 'Freedom24 Ein-/Auszahlungen',
          transactions: result.transactions,
          errors: result.errors,
        })
      }

      const hasExecTrades = workbook.SheetNames.some((n: string) => n.startsWith('ExecTrades'))

      if (hasExecTrades) {
        // Freedom24 Steuerbericht
        const sheets: Record<string, Record<string, unknown>[]> = {}
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName]
          sheets[sheetName] = XLSX.utils.sheet_to_json(sheet, { defval: '' })
        }
        const result = parseFreedom24TaxXLSX(sheets, firstFile.name)
        return respond({
          format: 'freedom24_tax',
          formatLabel: 'Freedom24 Steuerbericht',
          transactions: result.transactions,
          errors: result.errors,
        })
      } else {
        // Freedom24 Auftragshistorie
        const sheetName = workbook.SheetNames[0]
        const sheet = workbook.Sheets[sheetName]
        const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: '' })

        if (!rows || rows.length === 0) {
          return respond({
            format: 'freedom24_trades',
            formatLabel: 'Freedom24 Auftragshistorie',
            transactions: [],
            errors: [`Keine Daten in "${firstFile.name}" gefunden.`],
          }, { ext, workbook: describeWorkbook(workbook.SheetNames, rawRows) })
        }

        // Alles Unbekannte lief bisher als Auftragshistorie und scheiterte mit
        // Freedom24-Meldungen, auch der Export einer Hausbank.
        if (!looksLikeFreedom24Orders(rows)) {
          const description = describeWorkbook(workbook.SheetNames, rawRows)
          // Kopf und Beispielzeilen für den Zuordnungsschritt
          const table = buildColumnPreview(tableFromRows(rawRows, { sheet: workbook.SheetNames[0] }), firstFile.name)
          return respond({
            format: 'unknown_xlsx',
            formatLabel: 'Tabellendatei',
            transactions: [],
            errors: [columnImportHint(firstFile.name, description)],
            table,
            aiSuggestAvailable,
          }, { ext, workbook: description, rows: table.rowCount })
        }

        const result = parseFreedom24XLSXRows(rows, firstFile.name)
        return respond({
          format: 'freedom24_trades',
          formatLabel: 'Freedom24 Auftragshistorie',
          transactions: result.transactions,
          errors: result.errors,
          totalRows: rows.length,
        }, { ext, sheets: workbook.SheetNames, rows: rows.length })
      }
    }

    return NextResponse.json(
      { error: `Dateiformat nicht unterstützt: .${ext}. Unterstützt: PDF, CSV, XLSX` },
      { status: 400 }
    )
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    console.error('Auto-import error:', msg)
    return NextResponse.json({ error: `Fehler beim Import: ${msg}` }, { status: 500 })
  }
}
