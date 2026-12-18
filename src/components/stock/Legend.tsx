// src/components/stock/Legend.tsx
// Legenden-Zeichen und Premium-Hinweis, geteilt von den Tabs Prognosen und
// Investoren. Die Zeichen entsprechen den Marken in den Charts.
'use client'

import React from 'react'
import Link from 'next/link'
import { LockClosedIcon } from '@heroicons/react/24/solid'

export type KeyMark =
  | 'bar' | 'b' | 'c' | 'est' | 'span' | 'ring' | 'dot' | 'pt' | 'line' | 'dash' | 'thin'
  | 'up' | 'down' | 'barUp' | 'barDown'

/** Kleines Zeichen mit Text für die Legenden der Felder */
export function Key({ mark, children }: { mark: KeyMark; children: React.ReactNode }) {
  const shape = {
    bar: <rect x={1} y={1} width={8} height={8} rx={2} fill="var(--st-a)" />,
    b: <rect x={1} y={1} width={8} height={8} rx={2} fill="var(--st-b)" />,
    c: <rect x={1} y={1} width={8} height={8} rx={2} fill="var(--st-c)" />,
    barUp: <rect x={1} y={1} width={8} height={8} rx={2} fill="var(--st-up)" />,
    barDown: <rect x={1} y={1} width={8} height={8} rx={2} fill="var(--st-down)" />,
    est: <rect x={1.5} y={1.5} width={7} height={7} rx={1.5} fill="none" stroke="var(--st-b)" strokeDasharray="2 1.5" />,
    span: <path d="M5 1V9M2.5 1H7.5M2.5 9H7.5" fill="none" stroke="var(--st-a)" strokeWidth={1.25} strokeLinecap="round" />,
    ring: <circle cx={5} cy={5} r={3.5} fill="none" stroke="var(--st-b)" strokeWidth={1.5} />,
    dot: <circle cx={5} cy={5} r={3.5} fill="var(--st-up)" />,
    pt: <circle cx={5} cy={5} r={2.75} fill="var(--st-b)" fillOpacity={0.7} />,
    line: <path d="M0 5H10" stroke="var(--st-a)" strokeWidth={1.75} />,
    dash: <path d="M0 5H10" stroke="var(--st-a)" strokeWidth={1.5} strokeDasharray="4 2" />,
    thin: <path d="M0 5H10" stroke="var(--st-c)" strokeWidth={1} strokeDasharray="2.5 2" />,
    up: <path d="M5 1.2 9.4 8.8H.6Z" fill="var(--st-up)" />,
    down: <path d="M5 8.8 9.4 1.2H.6Z" fill="var(--st-down)" />,
  }[mark]
  return (
    <span className="st-key">
      <svg width={10} height={10} viewBox="0 0 10 10" aria-hidden="true" className="flex-none">{shape}</svg>
      {children}
    </span>
  )
}

/** Verweis auf die Preisseite mit kleinem Schloss */
export function PremiumLink({ children }: { children: React.ReactNode }) {
  return (
    <Link href="/pricing" className="inline-flex items-center gap-1 whitespace-nowrap transition-colors hover:text-theme-primary">
      <LockClosedIcon className="h-2.5 w-2.5" />{children}
    </Link>
  )
}

/** Schloss in einer Tabellenzelle, die ohne Premium gesperrt ist */
export function LockedCell() {
  return (
    <Link href="/pricing" title="Mit Premium verfügbar" aria-label="Mit Premium verfügbar" className="inline-flex text-theme-muted transition-colors hover:text-theme-primary">
      <LockClosedIcon className="h-3 w-3" />
    </Link>
  )
}
