// src/lib/importUpload.ts — Upload der Import-Dateien in Paketen.
//
// Vercel nimmt je Anfrage höchstens 4,5 MB an und antwortet darüber mit
// "413 Request Entity Too Large" als reinem Text, noch bevor die Route läuft.
// Ein ING-Depot kommt als Dutzende PDFs zu je 250 KB: 46 Dateien waren 11 MB,
// und im Import stand nur "Unbekannter Fehler". PDFs liest der Server einzeln,
// sie lassen sich deshalb auf mehrere Anfragen verteilen. Die Antworten werden
// hier wieder zu einer zusammengeführt.
//
// Ohne Browser- oder Server-Abhängigkeiten, damit Modal, Route und Tests
// dieselben Regeln nutzen.

/** Größte Datei, die eine Anfrage noch trägt (4,5 MB abzüglich Formular-Rahmen) */
export const MAX_UPLOAD_FILE_BYTES = 4 * 1024 * 1024
/** Größe eines Pakets. Kleiner als die Grenze, damit jedes Paket zügig gelesen ist */
export const UPLOAD_BATCH_BYTES = 3 * 1024 * 1024
/** Dateien je Paket: viele kleine PDFs brauchen Lesezeit, nicht Platz */
export const UPLOAD_BATCH_FILES = 40
/** Geschätzter Formular-Rahmen je Datei (Trennzeile, Dateiname, Typ) */
const PART_OVERHEAD_BYTES = 400

export interface UploadFile {
  name: string
  size: number
}

const megabytes = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1).replace('.', ',')
const isPdf = (file: UploadFile) => file.name.toLowerCase().endsWith('.pdf')

export interface UploadPlan<T extends UploadFile> {
  batches: T[][]
  /** Der Upload kann so nicht stattfinden */
  error?: string
}

/**
 * Dateien auf Anfragen verteilen. Nur reine PDF-Uploads werden geteilt: CSV- und
 * XLSX-Dateien eines Brokers führt der Server über alle Dateien zusammen
 * (doppelte Zeilen, Splits), sie müssen in einer Anfrage ankommen.
 */
export function planUploadBatches<T extends UploadFile>(files: T[]): UploadPlan<T> {
  if (files.length === 0) return { batches: [] }

  const tooLarge = files.find(file => file.size > MAX_UPLOAD_FILE_BYTES)
  if (tooLarge) {
    return {
      batches: [],
      error: `"${tooLarge.name}" ist mit ${megabytes(tooLarge.size)} MB zu groß. Eine Datei darf höchstens ${megabytes(MAX_UPLOAD_FILE_BYTES)} MB haben.`,
    }
  }

  const sizeOf = (file: T) => file.size + PART_OVERHEAD_BYTES

  if (!files.every(isPdf)) {
    const total = files.reduce((sum, file) => sum + sizeOf(file), 0)
    if (total > MAX_UPLOAD_FILE_BYTES) {
      return {
        batches: [],
        error: `Die Dateien sind zusammen ${megabytes(total)} MB groß, je Upload gehen höchstens ${megabytes(MAX_UPLOAD_FILE_BYTES)} MB. Bitte lade sie in mehreren Schritten hoch. Was schon im Depot steht, wird dabei nicht doppelt übernommen.`,
      }
    }
    return { batches: [files] }
  }

  const batches: T[][] = []
  let current: T[] = []
  let currentBytes = 0
  for (const file of files) {
    const size = sizeOf(file)
    if (current.length > 0 && (currentBytes + size > UPLOAD_BATCH_BYTES || current.length >= UPLOAD_BATCH_FILES)) {
      batches.push(current)
      current = []
      currentBytes = 0
    }
    current.push(file)
    currentBytes += size
  }
  if (current.length > 0) batches.push(current)
  return { batches }
}

/** Meldung, wenn der Server den Upload ablehnt. `body`: die Antwort, falls sie JSON war */
export function describeUploadFailure(status: number, body: { error?: unknown } | null): string {
  if (body && typeof body.error === 'string' && body.error) return body.error
  if (status === 413) {
    return 'Die Dateien sind für eine Übertragung zu groß. Bitte lade weniger Dateien auf einmal hoch.'
  }
  if (status === 504 || status === 408) {
    return 'Das Lesen der Dateien hat zu lange gedauert. Bitte lade weniger Dateien auf einmal hoch.'
  }
  return `Der Server hat den Upload nicht angenommen (Fehler ${status}). Bitte versuche es noch einmal.`
}

// ─── Dokumente ohne Buchung ────────────────────────────────────────────────

/** Art eines Dokuments, das keine Buchung enthält (Depotauszug, Kostenaufstellung, …) */
export interface SkippedDocumentKind {
  kind: string
  singular: string
  plural: string
}

export interface SkippedDocumentCount extends SkippedDocumentKind {
  count: number
}

export function countSkippedDocuments(kinds: SkippedDocumentKind[]): SkippedDocumentCount[] {
  const counts = new Map<string, SkippedDocumentCount>()
  for (const kind of kinds) {
    const entry = counts.get(kind.kind)
    if (entry) entry.count++
    else counts.set(kind.kind, { ...kind, count: 1 })
  }
  return [...counts.values()]
}

/** "20 Dokumente ohne Buchung übersprungen: 8 Depotauszüge, 2 Kostenaufstellungen" */
export function describeSkippedDocuments(counts: SkippedDocumentCount[]): string | null {
  const total = counts.reduce((sum, entry) => sum + entry.count, 0)
  if (total === 0) return null
  const parts = [...counts]
    .sort((a, b) => b.count - a.count)
    .map(entry => `${entry.count} ${entry.count === 1 ? entry.singular : entry.plural}`)
  return `${total} ${total === 1 ? 'Dokument' : 'Dokumente'} ohne Buchung übersprungen: ${parts.join(', ')}`
}

// ─── Belege, die mehrfach hochgeladen wurden ───────────────────────────────

interface DocumentBooking {
  externalId?: string
  sourceFile?: string
}

/**
 * Denselben Beleg nur einmal zählen. Wer eine Abrechnung zweimal aus der
 * Postbox lädt ("Ertragsabrechnung(2).pdf"), hat zwei Dateien mit derselben
 * Kennung. Mehrere Buchungen EINES Belegs (Depotübertrag mit zwei Positionen)
 * bleiben erhalten: Als doppelt gilt nur, was aus einer anderen Datei kommt.
 */
export function dropRepeatedDocuments<T extends DocumentBooking>(
  transactions: T[],
  /** Kennung → Datei, die sie zuerst geliefert hat. Über mehrere Aufrufe weiterreichen */
  seen: Map<string, string> = new Map(),
): { transactions: T[]; repeated: string[] } {
  const kept: T[] = []
  const repeatedFiles = new Map<string, string>()
  for (const tx of transactions) {
    const key = tx.externalId
    const file = tx.sourceFile ?? ''
    if (!key) {
      kept.push(tx)
      continue
    }
    const first = seen.get(key)
    if (first === undefined) {
      seen.set(key, file)
      kept.push(tx)
    } else if (first === file) {
      kept.push(tx)
    } else {
      repeatedFiles.set(file, first)
    }
  }
  const repeated = [...repeatedFiles].map(
    ([file, first]) => `${file}: derselbe Beleg wie ${first}, nur einmal übernommen`,
  )
  return { transactions: kept, repeated }
}

// ─── Antworten zusammenführen ──────────────────────────────────────────────

/** Antwort von /api/portfolio/import-auto, soweit das Zusammenführen sie braucht */
export interface ImportAutoResponse {
  format: string
  formatLabel?: string
  transactions: unknown[]
  errors?: unknown[]
  notices?: string[]
  warnings?: string[]
  totalFiles?: number
  parsedFiles?: number
  skippedDocuments?: SkippedDocumentCount[]
  [key: string]: unknown
}

/**
 * Antworten mehrerer Pakete zu einer zusammenführen. Belege, die in zwei
 * Paketen stecken, zählen nur einmal.
 */
export function mergeImportResponses(responses: ImportAutoResponse[]): ImportAutoResponse {
  if (responses.length === 1) return responses[0]

  const lead = responses.find(r => r.transactions.length > 0 && r.format !== 'pdf_unknown')
    ?? responses.find(r => r.format !== 'pdf_unknown')
    ?? responses[0]

  const seen = new Map<string, string>()
  const transactions: unknown[] = []
  const errors: unknown[] = []
  const notices = new Set<string>()
  const warnings = new Set<string>()
  const skipped = new Map<string, SkippedDocumentCount>()
  let totalFiles = 0
  let parsedFiles = 0

  for (const response of responses) {
    const unique = dropRepeatedDocuments(response.transactions as DocumentBooking[], seen)
    transactions.push(...unique.transactions)
    errors.push(...(response.errors ?? []), ...unique.repeated)
    response.notices?.forEach(notice => notices.add(notice))
    response.warnings?.forEach(warning => warnings.add(warning))
    totalFiles += response.totalFiles ?? 0
    parsedFiles += response.parsedFiles ?? 0
    for (const entry of response.skippedDocuments ?? []) {
      const known = skipped.get(entry.kind)
      if (known) known.count += entry.count
      else skipped.set(entry.kind, { ...entry })
    }
  }

  return {
    ...lead,
    transactions,
    errors,
    notices: [...notices],
    warnings: [...warnings],
    totalFiles,
    parsedFiles,
    skippedDocuments: [...skipped.values()],
  }
}
