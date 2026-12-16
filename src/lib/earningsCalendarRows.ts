// Hilfen für die Tabelle "SecEarningsCalendar" (NASDAQ + SEC 8-K).
//
// Verschiebt NASDAQ einen Termin, legt der Import (Upsert auf ticker+date)
// eine neue Zeile an und die alte, vorläufige bleibt liegen — z.B. TSLA Q3/26:
// vorläufig 28.10. ohne Uhrzeit, tatsächlich 21.10. nach Börsenschluss. Ohne
// Bereinigung steht die Firma dann zweimal im Kalender, oft in verschiedenen
// Wochen oder Monaten.
//
// Überholte Zeilen werden nicht gelöscht, sondern mit confirmed=false markiert.
// Der Import fasst confirmed nicht an (neue Zeilen starten mit true); über die
// Markierung entscheidet allein markSupersededEarningsRows().

import type { SupabaseClient } from '@supabase/supabase-js'

export interface EarningsRowRankFields {
  date: string
  source: string | null
  call_time: string | null
  eps_actual: number | null
  revenue_actual: number | null
  updated_at?: string | null
}

/**
 * Ist `row` eher der echte Termin als `current` (beide dasselbe Quartal)?
 *   1) NASDAQ vor SEC-8-K (ein 8-K kann auch Produktionszahlen o.ä. sein)
 *   2) mit Ist-Zahlen vor ohne — dann hat der Termin stattgefunden
 *   3) mit bestätigter Uhrzeit (vor/nach Börse) vor ohne
 *   4) zuletzt vom Import aktualisiert (vorläufige Zeilen veralten)
 *   5) späteres Datum
 */
export function isBetterEarningsRow(row: EarningsRowRankFields, current: EarningsRowRankFields): boolean {
  const keys: Array<(r: EarningsRowRankFields) => number | string> = [
    r => (r.source === 'nasdaq-public' ? 1 : 0),
    r => (r.eps_actual !== null || r.revenue_actual !== null ? 1 : 0),
    r => (r.call_time ? 1 : 0),
    r => r.updated_at ?? '',
    r => r.date,
  ]
  for (const key of keys) {
    const a = key(row)
    const b = key(current)
    if (a !== b) return a > b
  }
  return false
}

export interface DedupRow extends EarningsRowRankFields {
  id: string
  ticker: string
  fiscal_quarter: string | null
  fiscal_year: number | null
  confirmed: boolean
}

const PAGE_SIZE = 1000
const TICKER_CHUNK = 100
const UPDATE_BATCH = 100

const ROW_COLUMNS =
  'id, ticker, date, fiscal_quarter, fiscal_year, source, call_time, eps_actual, revenue_actual, updated_at, confirmed'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Tabelle ist nicht im generierten Schema
type Supabase = SupabaseClient<any, 'public', any>

export interface ConfirmedChange {
  id: string
  ticker: string
  date: string
  confirmed: boolean
}

/**
 * Welche Markierungen müssen sich ändern? Erwartet je Ticker und Quartal ALLE
 * Zeilen: Fehlt der echte Termin, gewinnt sonst ein veralteter.
 */
export function supersededChanges(rows: DedupRow[]): { changes: ConfirmedChange[]; duplicateGroups: number } {
  const groups = new Map<string, DedupRow[]>()
  for (const r of rows) {
    const key = `${r.ticker}|${r.fiscal_quarter}|${r.fiscal_year}`
    const list = groups.get(key) ?? []
    list.push(r)
    groups.set(key, list)
  }

  const changes: ConfirmedChange[] = []
  let duplicateGroups = 0
  for (const list of groups.values()) {
    if (list.length > 1) duplicateGroups++
    const winner = list.reduce((best, r) => (isBetterEarningsRow(r, best) ? r : best))
    for (const r of list) {
      const confirmed = r === winner
      if (r.confirmed !== confirmed) changes.push({ id: r.id, ticker: r.ticker, date: r.date, confirmed })
    }
  }
  return { changes, duplicateGroups }
}

async function selectPages<T>(
  build: (offset: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await build(offset)
    if (error) throw new Error(`Duplikate lesen: ${error.message}`)
    const page = (data as T[] | null) ?? []
    out.push(...page)
    if (page.length < PAGE_SIZE) return out
  }
}

/**
 * Markiert je Ticker und Quartal alle NASDAQ-Zeilen außer der besten als
 * überholt (confirmed=false) und die beste als bestätigt.
 *
 * [from, to] bestimmt nur, welche Ticker geprüft werden. Entschieden wird
 * immer über alle Zeilen dieser Ticker, auch außerhalb des Zeitraums. NASDAQ
 * schiebt manche Termine wochenlang weiter (MSS Q3/26: 28.09. gemeldet, danach
 * bis 02.11. jede Woche ein neuer vorläufiger Termin); ein Zeitfenster sähe
 * den echten Termin nicht und würde einen veralteten bestätigen.
 */
export async function markSupersededEarningsRows(
  supabase: Supabase,
  from: string,
  to: string,
  opts: { dryRun?: boolean } = {}
) {
  const inWindow = await selectPages<{ ticker: string }>(offset =>
    supabase
      .from('SecEarningsCalendar')
      .select('ticker')
      .eq('source', 'nasdaq-public')
      .not('fiscal_quarter', 'is', null)
      .gte('date', from)
      .lte('date', to)
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)
  )
  const tickers = Array.from(new Set(inWindow.map(r => r.ticker)))

  const rows: DedupRow[] = []
  for (let i = 0; i < tickers.length; i += TICKER_CHUNK) {
    const chunk = tickers.slice(i, i + TICKER_CHUNK)
    rows.push(
      ...(await selectPages<DedupRow>(offset =>
        supabase
          .from('SecEarningsCalendar')
          .select(ROW_COLUMNS)
          .eq('source', 'nasdaq-public')
          .not('fiscal_quarter', 'is', null)
          .in('ticker', chunk)
          .order('id', { ascending: true })
          .range(offset, offset + PAGE_SIZE - 1)
      ))
    )
  }

  const { changes, duplicateGroups } = supersededChanges(rows)

  if (!opts.dryRun) {
    // Erst bestätigen, dann aussortieren: so ist eine Firma zwischendurch
    // höchstens doppelt, aber nie gar nicht im Kalender.
    for (const confirmed of [true, false]) {
      const ids = changes.filter(c => c.confirmed === confirmed).map(c => c.id)
      for (let i = 0; i < ids.length; i += UPDATE_BATCH) {
        const { error } = await supabase
          .from('SecEarningsCalendar')
          .update({ confirmed })
          .in('id', ids.slice(i, i + UPDATE_BATCH))
        if (error) throw new Error(`Duplikate markieren: ${error.message}`)
      }
    }
  }

  return {
    tickers: tickers.length,
    rows: rows.length,
    duplicateGroups,
    superseded: changes.filter(c => !c.confirmed).length,
    reconfirmed: changes.filter(c => c.confirmed).length,
    ...(opts.dryRun ? { changes } : {}),
  }
}
