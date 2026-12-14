// src/components/portfolio/wealth/MoneyFlow.tsx
// Geldfluss: links, woher das Geld kam, rechts, wohin es ging. Jeder Strang ist
// so dick wie sein Betrag, beide Seiten sind zusammen gleich hoch.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { FlowNode } from '@/lib/wealth/cashflow'
import { formatPercent } from './ui'

const NODE_WIDTH = 6
const BODY = 230
const SLOT_MIN = 34
const GAP = 4
/** Darunter entfällt die linke Spalte: ein Strang "Einnahmen" statt der Einzelquellen */
const NARROW = 560

const COLORS: Record<FlowNode['kind'], string> = {
  income: 'var(--depot-line-green, #34d399)',
  reserve: 'var(--depot-line-amber, #f59e0b)',
  expense: 'var(--depot-line-red, #f87171)',
  rest: 'var(--depot-line, #2dd4bf)',
}

interface Placed {
  node: FlowNode
  /** Lage am Rand */
  y: number
  height: number
  /** Lage am mittleren Balken */
  middle: number
}

function place(nodes: FlowNode[], total: number, height: number): Placed[] {
  const sizes = nodes.map(node => Math.max(1.5, (node.amount / total) * BODY))
  const slots = sizes.map(size => Math.max(size, SLOT_MIN))
  const used = slots.reduce((sum, slot) => sum + slot, 0) + GAP * (nodes.length - 1)
  let y = (height - used) / 2
  let middle = (height - BODY) / 2
  return nodes.map((node, index) => {
    const placed = { node, y: y + (slots[index] - sizes[index]) / 2, height: sizes[index], middle }
    y += slots[index] + GAP
    middle += (node.amount / total) * BODY
    return placed
  })
}

function ribbon(x1: number, y1: number, x2: number, y2: number, height1: number, height2: number): string {
  const mid = (x1 + x2) / 2
  return `M${x1},${y1}C${mid},${y1} ${mid},${y2} ${x2},${y2}L${x2},${y2 + height2}C${mid},${y2 + height2} ${mid},${y1 + height1} ${x1},${y1 + height1}Z`
}

export default function MoneyFlow({
  left,
  right,
  total,
  formatCurrency,
  onSelect,
}: {
  left: FlowNode[]
  right: FlowNode[]
  total: number
  formatCurrency: (value: number) => string
  /** Klick auf eine Kategorie zeigt ihre Buchungen */
  onSelect: (category: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [hovered, setHovered] = useState<string | null>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(entries => setWidth(Math.floor(entries[0].contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const narrow = width < NARROW
  const height = useMemo(() => {
    const needed = (nodes: FlowNode[]) => nodes.reduce((sum, node) => sum + Math.max((node.amount / total) * BODY, SLOT_MIN), 0) + GAP * (nodes.length - 1)
    return Math.ceil(Math.max(BODY, needed(right), narrow ? 0 : needed(left))) + 8
  }, [left, right, total, narrow])

  const labelLeft = narrow ? 0 : 150
  const labelRight = narrow ? 150 : 190
  const middleX = narrow ? 0 : labelLeft + (width - labelLeft - labelRight) / 2 - NODE_WIDTH / 2
  const rightX = width - labelRight - NODE_WIDTH
  const sources = place(left, total, height)
  const targets = place(right, total, height)
  const top = (height - BODY) / 2
  const clickable = (node: FlowNode) => !node.key.endsWith('-rest') && node.key !== 'uebrig' && node.key !== 'ruecklagen'

  const label = (entry: Placed, side: 'left' | 'right') => {
    const { node } = entry
    const percent = (node.amount / total) * 100
    const share = percent < 1 ? 'unter 1 %' : formatPercent(percent, 0)
    const content = (
      <>
        <span className={`block truncate text-xs ${hovered === node.key ? 'text-theme-primary' : 'text-theme-secondary'}`}>{node.label}</span>
        <span className="block truncate text-[11px] tabular-nums text-theme-muted">{formatCurrency(node.amount)} · {share}</span>
      </>
    )
    const style: React.CSSProperties = {
      top: entry.y + entry.height / 2 - 16,
      height: 32,
      ...(side === 'left' ? { left: 0, width: labelLeft - 10, textAlign: 'right' } : { right: 0, width: labelRight - 10, textAlign: 'left' }),
    }
    const shared = {
      style,
      className: 'absolute flex flex-col justify-center leading-tight',
      onMouseEnter: () => setHovered(node.key),
      onMouseLeave: () => setHovered(null),
    }
    return clickable(node) ? (
      <button key={node.key} type="button" {...shared} onClick={() => onSelect(node.key)} onFocus={() => setHovered(node.key)} onBlur={() => setHovered(null)}>
        <span className="block w-full" style={{ textAlign: style.textAlign }}>{content}</span>
      </button>
    ) : (
      <div key={node.key} {...shared}>{content}</div>
    )
  }

  const strand = (entry: Placed, side: 'left' | 'right') => {
    const { node } = entry
    const thickness = (node.amount / total) * BODY
    const path =
      side === 'left'
        ? ribbon(labelLeft + NODE_WIDTH, entry.y, middleX, entry.middle, entry.height, thickness)
        : ribbon(middleX + NODE_WIDTH, entry.middle, rightX, entry.y, thickness, entry.height)
    return (
      <g
        key={node.key}
        onMouseEnter={() => setHovered(node.key)}
        onMouseLeave={() => setHovered(null)}
        onClick={clickable(node) ? () => onSelect(node.key) : undefined}
        style={{ cursor: clickable(node) ? 'pointer' : undefined }}
      >
        <path d={path} fill={COLORS[node.kind]} opacity={hovered === null ? 0.2 : hovered === node.key ? 0.42 : 0.1} style={{ transition: 'opacity 120ms' }} />
        <rect x={side === 'left' ? labelLeft : rightX} y={entry.y} width={NODE_WIDTH} height={entry.height} rx={Math.min(2, entry.height / 2)} fill={COLORS[node.kind]} />
      </g>
    )
  }

  return (
    <div ref={ref} className="relative w-full" style={{ height: width > 0 ? height : BODY }}>
      {width > 0 && (
        <>
          <svg width={width} height={height} aria-hidden="true">
            {!narrow && sources.map(entry => strand(entry, 'left'))}
            {targets.map(entry => strand(entry, 'right'))}
            <rect x={middleX} y={top} width={NODE_WIDTH} height={BODY} rx={2} fill="var(--depot-line-green, #34d399)" />
          </svg>
          {!narrow && sources.map(entry => label(entry, 'left'))}
          {targets.map(entry => label(entry, 'right'))}
        </>
      )}
    </div>
  )
}
