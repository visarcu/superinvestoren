// Bausteine der Superinvestor-Unterseiten (Käufe und Verkäufe, Insider-Käufe, Alle Investoren)
// im Stil der Übersicht: große Instrument-Sans-Überschriften mit grauer zweiter Zeile, Linien
// statt Kästen, Zahlen und Kürzel in JetBrains Mono. Ohne Hooks, also in Server- und
// Client-Komponenten nutzbar.

import React from 'react'
import InvestorAvatar from '@/components/InvestorAvatar'
import QuarterMark from '@/components/landing/QuarterMark'
import { DISPLAY, MONO } from '@/components/landing/landingFonts'

export const CONTAINER = 'mx-auto max-w-7xl px-4 sm:px-6 lg:px-8'
export { DISPLAY, MONO }

// ── Zahlen ────────────────────────────────────────────────────────────────

export const nf = (v: number, digits = 0) =>
  v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** 2_100_000 → "2,1 Mio. $", 173_000 → "173 Tsd. $", 304_200_000_000 → "304,2 Mrd. $" */
export function usd(v: number): string {
  const a = Math.abs(v)
  if (a >= 1e12) return `${nf(v / 1e12, 2)} Bio. $`
  if (a >= 1e9) return `${nf(v / 1e9, 1)} Mrd. $`
  if (a >= 1e6) return `${nf(v / 1e6, a >= 1e8 ? 0 : 1)} Mio. $`
  if (a >= 1e3) return `${nf(v / 1e3, 0)} Tsd. $`
  return `${nf(v, 0)} $`
}

/** "2026-11-16" → "16.11." */
export const dayMonth = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : '')

/** Plus oder echtes Minus */
export const sign = (v: number) => (v >= 0 ? '+' : '−')

/** Link auf die öffentliche Aktienseite (immer klein, siehe Tabs-Fehler bei großem Kürzel) */
export const stockHref = (ticker: string) => `/aktie/${ticker.toLowerCase()}`

// ── Überschriften ─────────────────────────────────────────────────────────

export function Eyebrow({ mark, children, light = false }: { mark: { only?: number; filled?: number }; children: React.ReactNode; light?: boolean }) {
  return (
    <p className={`flex items-center gap-2.5 text-[15px] ${light ? 'text-[#4B4D46]' : 'text-[#9A9C94]'}`}>
      <QuarterMark {...mark} light={light} />
      <span>{children}</span>
    </p>
  )
}

/** Seitentitel: erste Zeile hell, zweite grau */
export function PageTitle({ first, second, compact = false }: { first: string; second: string; compact?: boolean }) {
  return (
    <h1
      className={`mt-6 max-w-[900px] text-[2.4rem] font-semibold leading-[1.02] tracking-[-0.035em] text-[#ECEDE8] sm:text-6xl ${
        compact ? 'xl:text-[3.5rem]' : 'xl:text-[4rem]'
      }`}
      style={DISPLAY}
    >
      {first}
      <span className="block text-[#7C7F76]">{second}</span>
    </h1>
  )
}

export function Lead({ children }: { children: React.ReactNode }) {
  return <p className="mt-5 max-w-xl text-lg leading-relaxed text-[#B4B6AE]">{children}</p>
}

export function SectionTitle({ children, light = false }: { children: React.ReactNode; light?: boolean }) {
  return (
    <h2 className={`text-3xl font-semibold leading-[1.05] tracking-[-0.025em] md:text-5xl ${light ? 'text-[#111210]' : 'text-[#ECEDE8]'}`} style={DISPLAY}>
      {children}
    </h2>
  )
}

export function SectionLead({ children, light = false }: { children: React.ReactNode; light?: boolean }) {
  return <p className={`mt-4 max-w-2xl text-base leading-relaxed ${light ? 'text-[#4B4D46]' : 'text-[#9A9C94]'}`}>{children}</p>
}

// ── Kennzahlen ────────────────────────────────────────────────────────────

export function Stats({ items }: { items: { label: string; value: string; note?: string }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-5 gap-y-7 lg:grid-cols-4 lg:gap-8">
      {items.map(item => (
        <div key={item.label} className="flex flex-col gap-1.5 border-t border-[#3A3D36] pt-4">
          <dt className="text-[13.5px] text-[#9A9C94]">{item.label}</dt>
          <dd className="text-[26px] font-medium leading-tight tracking-[-0.02em] text-[#ECEDE8] md:text-[32px]" style={MONO}>
            {item.value}
          </dd>
          {item.note && <dd className="text-[12.5px] text-[#8E9088]">{item.note}</dd>}
        </div>
      ))}
    </dl>
  )
}

// ── Personen ──────────────────────────────────────────────────────────────

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(w => /^[A-ZÄÖÜ]/.test(w))
    .slice(0, 2)
    .map(w => w[0])
    .join('') || name.slice(0, 2).toUpperCase()

/** Zeichnung des Investors, sonst ruhige Initialen statt bunter Verläufe */
export function Face({ name, image, large = false }: { name: string; image: string | null; large?: boolean }) {
  if (image) return <InvestorAvatar name={name} imageUrl={image} size={large ? 'md' : 'sm'} className="shrink-0 ring-1 ring-[#3A3D36]" />
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full bg-[#1A1C18] font-semibold text-[#B4B6AE] ring-1 ring-[#3A3D36] ${
        large ? 'h-12 w-12 text-sm' : 'h-8 w-8 text-[11px]'
      }`}
    >
      {initials(name)}
    </span>
  )
}

/** Das Depot als kleine Skyline: ein Balken je Position, voll = 40 % des Depots (wie auf der Übersicht) */
export function MiniSkyline({ bars, height = 'h-7' }: { bars: number[]; height?: string }) {
  if (bars.length === 0) return null
  return (
    <span aria-hidden className={`flex ${height} shrink-0 items-end gap-[2px]`}>
      {bars.map((weight, i) => (
        <span
          key={i}
          className={`w-[4px] rounded-[1px] ${i < 3 ? 'bg-[#ECEDE8]' : 'bg-[#4B4E46]'}`}
          style={{ height: `${Math.max(6, Math.min(100, (weight / 40) * 100))}%` }}
        />
      ))}
    </span>
  )
}
