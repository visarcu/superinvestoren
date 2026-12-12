// src/lib/estimateRows.ts
// Zeilen für die Tabelle "Umsatz und Gewinn" im Prognosen-Tab: gemeldete
// Geschäftsjahre mit ihren Ist-Zahlen, danach die Jahre, für die es nur
// Schätzungen gibt.
//
// Vorher entschied das Kalenderjahr des Stichtags: Ein Geschäftsjahr, das im
// September endete und im Oktober gemeldet war, hieß bis Silvester "Prognose",
// und alle Jahre davor zeigten als "Historisch" die alte Schätzung statt des
// gemeldeten Werts (Apple 2024: 400,4 Mrd. $ statt 391,0). Dazu reichte die
// Liste lückenhaft bis 1996 zurück, die Wachstumsrate sprang über fehlende
// Jahre (+1.000 %).

export interface AnnualActual {
  /** Stichtag des Geschäftsjahres (ISO) */
  date: string
  revenue: number | null
  /** Verwässertes Ergebnis je Aktie */
  eps: number | null
}

export interface AnnualEstimate {
  date: string
  revenue: number | null
  eps: number | null
  revenueAnalysts: number | null
  epsAnalysts: number | null
}

export interface EstimateRow {
  /** Jahr des Stichtags, so heißt das Geschäftsjahr in der Tabelle */
  year: number
  date: string
  kind: 'actual' | 'estimate'
  revenue: number | null
  eps: number | null
  /** Veränderung gegen das Geschäftsjahr davor in Prozent; null, wenn es fehlt */
  revenueGrowth: number | null
  epsGrowth: number | null
  revenueAnalysts: number | null
  epsAnalysts: number | null
}

const DAY = 86_400_000
/** Eine Schätzung gilt als offen, wenn ihr Stichtag so weit hinter dem letzten gemeldeten Jahr liegt */
const SAME_YEAR_DAYS = 45
/** Abstand zweier aufeinanderfolgender Geschäftsjahre (52 oder 53 Wochen, mit Spielraum) */
const MIN_YEAR_DAYS = 300
const MAX_YEAR_DAYS = 430

const time = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)
const validDate = (iso: unknown): iso is string => typeof iso === 'string' && Number.isFinite(time(iso))
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

function growth(current: number | null, previous: number | null): number | null {
  // Gegen null oder einen Verlust gibt es keine sinnvolle Rate
  if (current == null || previous == null || previous <= 0) return null
  return ((current - previous) / previous) * 100
}

/**
 * @param historyYears so viele gemeldete Jahre stehen in der Tabelle
 * @param today        nur für den Fall ohne Ist-Zahlen: Schätzungen ab hier gelten als offen
 */
export function buildEstimateRows(
  estimates: AnnualEstimate[],
  actuals: AnnualActual[],
  options: { historyYears?: number; today?: string } = {},
): EstimateRow[] {
  const historyYears = options.historyYears ?? 5
  const reported = actuals
    .filter(row => validDate(row.date) && (finite(row.revenue) != null || finite(row.eps) != null))
    .sort((a, b) => time(a.date) - time(b.date))
  const lastReported = reported.length ? time(reported[reported.length - 1].date) : null

  // Ohne Ist-Zahlen lässt sich nicht sagen, welches Jahr schon gemeldet ist.
  // Dann zählen nur Geschäftsjahre, die noch laufen oder höchstens ein Quartal
  // zurückliegen; alte Schätzungen als Vergangenheit zu zeigen wäre der alte Fehler.
  const todayTime = time(options.today ?? new Date().toISOString())
  const openFrom = lastReported != null ? lastReported + SAME_YEAR_DAYS * DAY : todayTime - 100 * DAY

  const open = estimates
    .filter(row => validDate(row.date) && time(row.date) > openFrom && (finite(row.revenue) != null || finite(row.eps) != null))
    .sort((a, b) => time(a.date) - time(b.date))

  const all: Array<Omit<EstimateRow, 'revenueGrowth' | 'epsGrowth'>> = [
    ...reported.map(row => ({
      year: Number(row.date.slice(0, 4)),
      date: row.date.slice(0, 10),
      kind: 'actual' as const,
      revenue: finite(row.revenue),
      eps: finite(row.eps),
      revenueAnalysts: null,
      epsAnalysts: null,
    })),
    ...open.map(row => ({
      year: Number(row.date.slice(0, 4)),
      date: row.date.slice(0, 10),
      kind: 'estimate' as const,
      revenue: finite(row.revenue),
      eps: finite(row.eps),
      revenueAnalysts: finite(row.revenueAnalysts),
      epsAnalysts: finite(row.epsAnalysts),
    })),
  ]

  const rows: EstimateRow[] = all.map((row, index) => {
    const previous = all[index - 1]
    const gap = previous ? (time(row.date) - time(previous.date)) / DAY : null
    const consecutive = gap != null && gap >= MIN_YEAR_DAYS && gap <= MAX_YEAR_DAYS
    return {
      ...row,
      revenueGrowth: consecutive ? growth(row.revenue, previous.revenue) : null,
      epsGrowth: consecutive ? growth(row.eps, previous.eps) : null,
    }
  })

  const firstEstimate = rows.findIndex(row => row.kind === 'estimate')
  const actualCount = firstEstimate === -1 ? rows.length : firstEstimate
  return rows.slice(Math.max(0, actualCount - historyYears))
}
