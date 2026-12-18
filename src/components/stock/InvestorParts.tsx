// src/components/stock/InvestorParts.tsx
// Gemeinsame Teile der vier Ansichten im Tab Investoren (Superinvestoren,
// Insider, Kongress, Eigentümer): Kopf, Kennzahlen-Leiste, Zeile der rechten
// Spalte, Platzhalter und das Laden von Kursverlauf und JSON.
'use client'

import React from 'react'
import { fmpPriceToTickerCurrency } from '@/lib/fmp'
import { Tri } from './Marks'
import { dayToIso } from './format'
import type { PricePoint } from './StockTargetChart'

export const DAY_MS = 86_400_000
export const todayNumber = () => Math.floor(Date.now() / DAY_MS)

export async function fetchJson(url: string): Promise<any> {
  try {
    const res = await fetch(url)
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

/** Schlusskurse ab einem Tag, Londoner Titel in Pfund statt Pence */
export async function loadHistory(ticker: string, fromDay: number): Promise<PricePoint[]> {
  const json = await fetchJson(`/api/historical/${ticker}?from=${dayToIso(fromDay)}`)
  const rows: any[] = Array.isArray(json?.historical) ? json.historical : []
  return rows
    .filter(h => typeof h?.date === 'string' && typeof h?.close === 'number' && Number.isFinite(h.close))
    .map(h => ({ date: String(h.date).slice(0, 10), close: fmpPriceToTickerCurrency(ticker, h.close) }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** Schlusskurs am Tag oder am letzten Handelstag davor (höchstens zehn Tage) */
export function closeOn(history: PricePoint[], iso: string): number | null {
  let found: PricePoint | null = null
  for (const point of history) {
    if (point.date > iso) break
    found = point
  }
  if (!found) return null
  const gap = (Date.parse(iso) - Date.parse(found.date)) / DAY_MS
  return gap <= 10 ? found.close : null
}

export function SectionHead({ title, caption, children }: { title: string; caption: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="st-sechead">
      <h2>{title}</h2>
      <span className="text-xs text-theme-muted">{caption}</span>
      {children && <div className="st-ctrls">{children}</div>}
    </div>
  )
}

export interface Tile { label: string; value: React.ReactNode; sub: React.ReactNode; tone?: string }

export function KpiStrip({ tiles, label }: { tiles: Tile[]; label: string }) {
  return (
    <section className="st-card st-kpis st-gkpis" aria-label={label}>
      {tiles.map(tile => (
        <div key={tile.label} className="st-kpi">
          <div className="st-kpi-l">{tile.label}</div>
          <div className={`st-kpi-v st-num ${tile.tone ?? ''}`}>{tile.value}</div>
          <div className="st-kpi-s">{tile.sub}</div>
        </div>
      ))}
    </section>
  )
}

/** Zeile der rechten Spalte: Name links, Handlung rechts, Unterzeile darunter */
export function RailRow({ name, action, tone, sub }: { name: React.ReactNode; action: React.ReactNode; tone: 'up' | 'down' | null; sub: React.ReactNode }) {
  return (
    <li className="st-rail-row">
      <span className="min-w-0 break-words font-medium text-theme-primary">{name}</span>
      <span className={`st-num inline-flex items-center justify-end gap-1.5 whitespace-nowrap text-xs font-medium ${tone === 'up' ? 'st-up' : tone === 'down' ? 'st-down' : 'text-theme-primary'}`}>
        {tone && <Tri dir={tone} />}{action}
      </span>
      <span className="col-span-2 text-[11.5px] text-theme-muted">{sub}</span>
    </li>
  )
}

export function RailHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-[20px] items-center gap-2">
      <h3 className="whitespace-nowrap text-[13px] font-semibold text-theme-primary">{title}</h3>
      {children}
    </div>
  )
}

/** Hinweis an Stelle des Inhalts (laden, keine Daten) */
export function NoticeCard({ children, tall = false }: { children: React.ReactNode; tall?: boolean }) {
  return (
    <section className={`st-card flex ${tall ? 'h-64' : 'h-40'} items-center justify-center px-4 text-center text-[13px] text-theme-muted`}>
      {children}
    </section>
  )
}

/** Kleines Porträt mit Initialen als Rückfall, wenn das Bild fehlt */
export function Avatar({ src, name, size = 24 }: { src: string | null | undefined; name: string; size?: number }) {
  const [failed, setFailed] = React.useState(false)
  React.useEffect(() => setFailed(false), [src])
  const initials = name
    .split(/\s+/)
    .filter(part => /^[A-Za-zÄÖÜäöü]/.test(part))
    .map(part => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        width={size}
        height={size}
        className="flex-none rounded-full border border-[var(--color-border)] object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex flex-none items-center justify-center rounded-full bg-[var(--color-bg-tertiary)] font-semibold text-theme-muted"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {initials}
    </span>
  )
}
