// src/components/portfolio/wealth/NetWorthChart.tsx
'use client'

import React, { useMemo } from 'react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { niceTicks } from '@/lib/wealth/amounts'
import { daysBetween, formatDay, monthLabelShort } from '@/lib/wealth/dates'
import { WEALTH_CLASSES } from '@/lib/wealth/types'
import type { NetWorthPoint } from '@/lib/wealth/valuation'
import { formatAxis } from './ui'

export type ChartMode = 'net' | 'classes'

const DEBT_COLOR = 'var(--wealth-schulden, #8b8f88)'
const NET_COLOR = 'var(--depot-line, #2dd4bf)'

/** Höchstens `max` Beschriftungen, jeweils am ersten Punkt eines Monats, Quartals oder Jahres */
function axisTicks(points: NetWorthPoint[], max = 7): string[] {
  if (points.length < 2) return points.map(point => point.date)
  const span = daysBetween(points[0].date, points[points.length - 1].date)
  if (span <= 70) {
    const step = Math.max(1, Math.round(points.length / max))
    return points.filter((_, index) => index % step === 0 && index <= points.length - step / 2).map(point => point.date)
  }
  const length = span > 900 ? 4 : 7
  const starts = points.filter((point, index) => index > 0 && point.date.slice(0, length) !== points[index - 1].date.slice(0, length))
  const step = Math.max(1, Math.ceil(starts.length / max))
  return starts.filter((_, index) => index % step === 0).map(point => point.date)
}

function tickLabel(date: string, span: number): string {
  if (span <= 70) return `${Number(date.slice(8, 10))}.${Number(date.slice(5, 7))}.`
  return span > 900 ? date.slice(0, 4) : monthLabelShort(date.slice(0, 7))
}

function ChartTooltip({
  active,
  payload,
  mode,
  formatCurrency,
}: {
  active?: boolean
  payload?: { payload?: NetWorthPoint }[]
  mode: ChartMode
  formatCurrency: (value: number) => string
}) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  return (
    <div className="terminal-glass-strong min-w-[210px] rounded-xl px-3 py-2 text-xs">
      <div className="mb-1.5 font-semibold text-theme-primary">{formatDay(point.date)}</div>
      {mode === 'classes' && (
        <div className="mb-1.5 space-y-1 border-b border-theme pb-1.5">
          {WEALTH_CLASSES.filter(group => Math.abs(point[group.key]) >= 0.005).map(group => (
            <TooltipRow key={group.key} color={group.color} label={group.label} value={formatCurrency(point[group.key])} />
          ))}
          {point.debt >= 0.005 && <TooltipRow color={DEBT_COLOR} label="Kredite" value={formatCurrency(-point.debt)} />}
        </div>
      )}
      <div className="flex justify-between gap-5">
        <span className="text-theme-secondary">Nettovermögen</span>
        <span className="font-medium tabular-nums text-theme-primary">{formatCurrency(point.net)}</span>
      </div>
    </div>
  )
}

function TooltipRow({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div className="flex justify-between gap-5">
      <span className="flex items-center gap-1.5 text-theme-secondary">
        <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: color }} />
        {label}
      </span>
      <span className="tabular-nums text-theme-primary">{value}</span>
    </div>
  )
}

export default function NetWorthChart({
  points,
  mode,
  formatCurrency,
}: {
  points: NetWorthPoint[]
  mode: ChartMode
  formatCurrency: (value: number) => string
}) {
  const { data, groups, hasDebt, scale, ticks, span } = useMemo(() => {
    const nets = points.map(point => point.net)
    const min = Math.min(...nets)
    const max = Math.max(...nets)
    const pad = Math.max((max - min) * 0.05, Math.abs(max) * 0.005, 1)
    const above = (point: NetWorthPoint) => WEALTH_CLASSES.reduce((sum, group) => sum + Math.max(0, point[group.key]), 0)
    const below = (point: NetWorthPoint) => WEALTH_CLASSES.reduce((sum, group) => sum + Math.min(0, point[group.key]), -point.debt)
    return {
      // Kredite liegen unter der Nulllinie
      data: points.map(point => ({ ...point, debtBelow: -point.debt })),
      groups: WEALTH_CLASSES.filter(group => points.some(point => Math.abs(point[group.key]) >= 0.005)),
      hasDebt: points.some(point => point.debt >= 0.005),
      scale: {
        // Die Null nur zeigen, wenn die Kurve in ihre Nähe kommt, sonst wäre sie ein Strich am oberen Rand
        net: niceTicks(min >= 0 && min < max * 0.45 ? 0 : min - pad, max + pad),
        classes: niceTicks(Math.min(0, ...points.map(below)), Math.max(1, ...points.map(above))),
      },
      ticks: axisTicks(points),
      span: points.length > 1 ? daysBetween(points[0].date, points[points.length - 1].date) : 0,
    }
  }, [points])
  const marks = scale[mode]
  const domain: [number, number] = [marks[0], marks[marks.length - 1]]

  return (
    <div>
      <div className="h-[260px] sm:h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} stackOffset="sign" margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="wealth-net" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={NET_COLOR} stopOpacity={0.2} />
                <stop offset="100%" stopColor={NET_COLOR} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="date"
              ticks={ticks}
              interval={0}
              tickFormatter={date => tickLabel(date, span)}
              tick={{ fill: 'var(--depot-tick, #737373)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-border)' }}
            />
            <YAxis
              domain={domain}
              ticks={marks}
              interval={0}
              tickFormatter={formatAxis}
              tick={{ fill: 'var(--depot-tick, #737373)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={58}
            />
            <Tooltip
              content={<ChartTooltip mode={mode} formatCurrency={formatCurrency} />}
              cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }}
              isAnimationActive={false}
            />
            {mode === 'net' ? (
              <>
                {domain[0] < 0 && domain[1] > 0 && <ReferenceLine y={0} stroke="var(--chart-axis)" />}
                <Area
                  type="linear"
                  dataKey="net"
                  stroke={NET_COLOR}
                  strokeWidth={2}
                  fill="url(#wealth-net)"
                  baseValue={domain[0]}
                  isAnimationActive={false}
                  activeDot={{ r: 4, stroke: 'var(--color-bg-card)', strokeWidth: 2, fill: NET_COLOR }}
                />
              </>
            ) : (
              <>
                {groups.map(group => (
                  <Area
                    key={group.key}
                    type="linear"
                    dataKey={group.key}
                    stackId="wealth"
                    stroke="var(--color-bg-card)"
                    strokeWidth={1.5}
                    fill={group.color}
                    fillOpacity={0.85}
                    isAnimationActive={false}
                    activeDot={false}
                  />
                ))}
                {hasDebt && (
                  <Area
                    type="linear"
                    dataKey="debtBelow"
                    stackId="wealth"
                    stroke="var(--color-bg-card)"
                    strokeWidth={1.5}
                    fill={DEBT_COLOR}
                    fillOpacity={0.55}
                    isAnimationActive={false}
                    activeDot={false}
                  />
                )}
                <ReferenceLine y={0} stroke="var(--chart-axis)" />
              </>
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {mode === 'classes' && groups.length + (hasDebt ? 1 : 0) > 1 && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-theme-muted">
          {groups.map(group => (
            <li key={group.key} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: group.color }} />
              {group.label}
            </li>
          ))}
          {hasDebt && (
            <li className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: DEBT_COLOR }} />
              Kredite
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
