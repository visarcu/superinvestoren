// src/components/stock/Marks.tsx
// Kleine Zeichen der Aktienseite: das Vierfeld-Motiv aus dem Logo (als Anzeige
// für Quartal oder Score) und das Dreieck für Kauf und Verkauf.

import React from 'react'

/**
 * Vier Felder wie im Finclue-Logo. `only` hebt genau ein Feld hervor (das
 * Quartal), `filled` füllt die ersten n Felder (Score in Vierteln).
 */
export function FourMark({
  filled = 0,
  only = 0,
  size = 10,
  on = 'var(--color-text-secondary)',
  off = 'var(--color-text-faint, var(--color-border))',
  x,
  y,
}: {
  filled?: number
  only?: number
  size?: number
  on?: string
  off?: string
  /** Nur innerhalb eines anderen SVG nötig */
  x?: number
  y?: number
}) {
  const cells: Array<[number, number]> = [[0, 0], [7, 0], [0, 7], [7, 7]]
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} x={x} y={y} aria-hidden="true" className="inline-block flex-none">
      {cells.map(([cx, cy], index) => (
        <rect
          key={index}
          x={cx}
          y={cy}
          width={5}
          height={5}
          rx={1.2}
          fill={(only ? index + 1 === only : index < filled) ? on : off}
        />
      ))}
    </svg>
  )
}

/** Dreieck nach oben für Käufe und Anstiege, nach unten für Verkäufe und Rückgänge */
export function Tri({ dir, size = 8 }: { dir: 'up' | 'down'; size?: number }) {
  return (
    <svg viewBox="0 0 10 10" width={size} height={size} aria-hidden="true" className="inline-block flex-none">
      <path d={dir === 'up' ? 'M5 1.2 9.4 8.8H.6Z' : 'M5 8.8 9.4 1.2H.6Z'} fill={dir === 'up' ? 'var(--st-up)' : 'var(--st-down)'} />
    </svg>
  )
}
