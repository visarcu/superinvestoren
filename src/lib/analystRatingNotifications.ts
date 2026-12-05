// src/lib/analystRatingNotifications.ts
//
// Reine Bausteine der Analysten-Meldungen (ohne Datenbank und Versand):
// FMP-Abruf, Auswahl der meldepflichtigen Bewertungen, Schlüssel für die
// Entdoppelung, Texte für Inbox/Push und die Sammelmail.
// Genutzt von /api/cron/check-analyst-ratings.
//
// Quelle ist FMP stable/grades. Das ältere api/v4/upgrades-downgrades ordnet
// Sammelartikel ("Wall Street's top analyst calls", "Midday Fly By") einzelnen
// Aktien zu: am 01.12.2026 standen dort fünf META-Herabstufungen, die zu
// anderen Aktien gehörten. stable/grades liefert nur Datum, Haus, Noten, Aktion.

import { fetchFmpJson } from '@/lib/marketData/fmpRequest'

export interface FMPGrading {
  symbol: string
  /** Tag der Bewertung, YYYY-MM-DD */
  publishedDate: string
  gradingCompany: string
  action: string
  previousGrade: string
  newGrade: string
}

interface FmpStableGrade {
  symbol?: string
  date?: string
  gradingCompany?: string
  previousGrade?: string | null
  newGrade?: string | null
  action?: string | null
}

/** FMP gestört (Limit, Serverfehler, Zeitüberschreitung): Aktie in diesem Lauf nicht als "keine Bewertung" werten */
export class FmpOutageError extends Error {}

export interface AnalystDigestItem {
  symbol: string
  label: string
  grading: FMPGrading
  gradeChange: string
}

// Only notify for actions that actually change conviction.
// "Initiated coverage", "Maintains", and "Reiterates" are too noisy for push/email.
const NOTIFY_ACTIONS = new Set(['upgrade', 'downgrade'])

export function normalizeAction(raw: string): string {
  const s = raw.toLowerCase().trim()
  if (s.includes('upgrade')) return 'upgrade'
  if (s.includes('downgrade')) return 'downgrade'
  // Match "initiated", "initiate coverage", "initialise" (British spelling FMP uses)
  if (s.includes('initiat') || s.includes('initial')) return 'initiated'
  return s
}

export function isNotifiableAction(raw: string): boolean {
  return NOTIFY_ACTIONS.has(normalizeAction(raw))
}

export function actionLabel(raw: string): string {
  const a = normalizeAction(raw)
  if (a === 'upgrade') return 'Hochgestuft'
  if (a === 'downgrade') return 'Herabgestuft'
  if (a === 'initiated') return 'Neu abgedeckt'
  return raw
}

// Eine Bewertung = Aktie, Analystenhaus, Tag der Veröffentlichung, neue Note.
// Dieselbe Normalisierung steckt in der Bereinigungs-SQL (upper/lower/btrim/left 10).
export function gradingKey(
  symbol: string,
  company: string | null | undefined,
  publishedDate: string | null | undefined,
  newGrade: string | null | undefined,
): string {
  return [
    symbol.toUpperCase(),
    (company ?? '').trim().toLowerCase(),
    (publishedDate ?? '').slice(0, 10),
    (newGrade ?? '').trim().toLowerCase(),
  ].join('|')
}

// Texte für Inbox und Push (deutsch).
export function gradingTexts(symbol: string, grading: FMPGrading) {
  const label = actionLabel(grading.action)
  const title = `${symbol}: ${label} von ${grading.gradingCompany}`
  const gradeChange =
    grading.previousGrade && grading.newGrade && grading.previousGrade !== grading.newGrade
      ? ` (${grading.previousGrade} → ${grading.newGrade})`
      : grading.newGrade
      ? ` → ${grading.newGrade}`
      : ''
  const message = `${grading.gradingCompany} hat ${symbol} ${label.toLowerCase()}${gradeChange}`
  return { label, title, message, gradeChange }
}

// Bewertungen ab dem Kalendertag von `since` (UTC). Wirft FmpOutageError bei Störung;
// eine unbekannte Aktie (403/404, leere Liste) ergibt [].
export async function fetchRecentGradings(symbol: string, since: Date, apiKey: string): Promise<FMPGrading[]> {
  const url = `https://financialmodelingprep.com/stable/grades?symbol=${encodeURIComponent(symbol)}&apikey=${apiKey}`
  const { data, outage } = await fetchFmpJson(url)
  if (outage) throw new FmpOutageError(`FMP grades outage for ${symbol}`)
  if (!Array.isArray(data)) return []

  const sinceDay = since.toISOString().slice(0, 10)
  return (data as FmpStableGrade[])
    .filter((g) => typeof g.date === 'string' && g.date.slice(0, 10) >= sinceDay && !!g.gradingCompany)
    .map((g) => ({
      symbol,
      publishedDate: g.date!.slice(0, 10),
      gradingCompany: g.gradingCompany!.trim(),
      action: g.action ?? '',
      previousGrade: g.previousGrade ?? '',
      newGrade: g.newGrade ?? '',
    }))
}

function escapeHtml(value: string | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

// Sammelmail: eine Mail je Konto und Lauf mit allen neuen Hoch-/Herabstufungen.
export function buildAnalystDigestEmail(
  items: AnalystDigestItem[],
  options: { testBanner?: boolean } = {},
): { subject: string; html: string } {
  const title = items.length === 1
    ? `${items[0].symbol}: ${items[0].label} von ${items[0].grading.gradingCompany}`
    : `${items.length} Analysten-Änderungen in deiner Watchlist`

  const rows = items.map(({ symbol, label, grading, gradeChange }) => {
    const actionColor = label === 'Hochgestuft' ? '#059669' : '#DC2626'
    const actionBg = label === 'Hochgestuft' ? '#f0fdf4' : '#fef2f2'
    const actionBorder = label === 'Hochgestuft' ? '#bbf7d0' : '#fecaca'
    const stockUrl = `https://finclue.de/analyse/stocks/${symbol.toLowerCase()}/ratings`
    const date = new Date(grading.publishedDate).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

    return `
      <div style="border:1px solid #e5e7eb;border-radius:8px;padding:18px;margin-bottom:14px;">
        <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:12px;">
          <div>
            <h2 style="color:#111827;font-size:18px;font-weight:700;margin:0 0 4px;">${escapeHtml(symbol)}</h2>
            <p style="color:#6b7280;font-size:13px;margin:0;">${escapeHtml(grading.gradingCompany)} · ${escapeHtml(date)}</p>
          </div>
          <div style="background:${actionBg};border:1px solid ${actionBorder};border-radius:999px;padding:6px 10px;white-space:nowrap;">
            <span style="color:${actionColor};font-size:12px;font-weight:700;">${escapeHtml(label)}</span>
          </div>
        </div>

        <div style="font-size:13px;color:#374151;line-height:1.5;margin-bottom:10px;">
          ${grading.previousGrade && grading.newGrade && grading.previousGrade !== grading.newGrade ? `
            <span style="color:#9ca3af;text-decoration:line-through;">${escapeHtml(grading.previousGrade)}</span>
            <span style="color:#d1d5db;margin:0 8px;">→</span>
            <span style="color:${actionColor};font-weight:700;">${escapeHtml(grading.newGrade)}</span>
          ` : `
            <span style="color:${actionColor};font-weight:700;">${escapeHtml(grading.newGrade || gradeChange || label)}</span>
          `}
        </div>

        <div style="display:flex;gap:14px;align-items:center;">
          <a href="${stockUrl}" style="color:#111827;font-size:13px;font-weight:600;text-decoration:underline;">In Finclue öffnen</a>
        </div>
      </div>`
  }).join('')

  const html = `<!DOCTYPE html>
<html lang="de">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)} | Finclue</title></head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">

  <div style="max-width:600px;margin:0 auto;padding:32px 20px 16px;">
    <div style="text-align:center;margin-bottom:24px;">
      <h1 style="color:#374151;margin:0;font-size:24px;font-weight:700;">Finclue</h1>
      <p style="color:#9ca3af;margin:4px 0 0;font-size:14px;">Analysten-Updates</p>
      ${options.testBanner ? '<p style="background:#fbbf24;color:#92400e;padding:6px 12px;border-radius:4px;font-size:12px;font-weight:500;margin:8px auto;display:inline-block;">🧪 TEST E-MAIL</p>' : ''}
    </div>
  </div>

  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px;box-shadow:0 1px 3px rgba(0,0,0,0.1);overflow:hidden;">
    <div style="padding:32px;">
      <h2 style="color:#111827;font-size:22px;font-weight:700;margin:0 0 8px;">${escapeHtml(title)}</h2>
      <p style="color:#6b7280;font-size:14px;line-height:1.6;margin:0 0 24px;">
        Wir schicken nur noch Hoch- und Herabstufungen. Neue Coverage ohne Rating-Änderung wird nicht mehr per Mail oder Push gesendet.
      </p>
      ${rows}
    </div>
  </div>

  <!-- Footer -->
  <div style="max-width:600px;margin:16px auto;text-align:center;">
    <p style="color:#9ca3af;font-size:12px;margin:0 0 6px;">Du erhältst diese E-Mail, weil diese Aktien in deiner Watchlist oder deinem Portfolio sind.</p>
    <a href="https://finclue.de/notifications/settings" style="color:#6b7280;font-size:12px;">Benachrichtigungen verwalten</a>
  </div>

</body></html>`

  return { subject: title, html }
}
