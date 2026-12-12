// src/lib/newYorkTime.ts
// FMP nennt Veröffentlichungszeiten von Nachrichten als New Yorker Ortszeit ohne
// Zeitzone ("2026-12-07 04:10:02"). Der Browser las das als eigene Ortszeit:
// In Deutschland erschien jede Meldung sechs Stunden älter, als sie war.

const FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

/** Versatz von New York gegen UTC in Millisekunden zu diesem Zeitpunkt (Winter −5 h, Sommer −4 h) */
function offsetAt(utcMs: number): number {
  const parts = FORMAT.formatToParts(new Date(utcMs))
  const part = (type: string) => Number(parts.find(p => p.type === type)?.value)
  return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second')) - utcMs
}

/** "2026-12-07 04:10:02" (New York) → "2026-12-07T09:10:02.000Z"; null, wenn die Angabe nicht lesbar ist */
export function newYorkTimeToIso(local: unknown): string | null {
  if (typeof local !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim())
  if (!m) return null
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0))
  // Zweiter Schritt mit dem Versatz des Ergebnisses, damit die Tage der Zeitumstellung stimmen
  const utc = wall - offsetAt(wall - offsetAt(wall))
  return Number.isFinite(utc) ? new Date(utc).toISOString() : null
}
