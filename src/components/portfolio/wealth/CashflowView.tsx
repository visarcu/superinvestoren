// src/components/portfolio/wealth/CashflowView.tsx
// Ansicht "Cashflow": Einnahmen, Ausgaben, Fixkosten und was davon ins Depot geht.
'use client'

import React, { useMemo, useState } from 'react'
import { ArrowsRightLeftIcon, ArrowUpTrayIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon } from '@heroicons/react/24/outline'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Wealth } from '@/hooks/useWealth'
import { niceTicks } from '@/lib/wealth/amounts'
import { averageFlow, categoryTotals, detectRecurring, moneyFlow, monthlyFlows, savingsRate, type MonthFlow } from '@/lib/wealth/cashflow'
import { bookingTitle, categoryOf } from '@/lib/wealth/categories'
import { formatDay, monthLabel, monthLabelShort, monthOf, shiftMonth } from '@/lib/wealth/dates'
import { INTERVAL_LABELS } from '@/lib/wealth/types'
import type { BookingFilter } from './AccountsView'
import type { WealthModel } from './model'
import MoneyFlow from './MoneyFlow'
import { useInvestments } from './useInvestments'
import { Button, Card, CashflowIcon, Delta, EmptyState, formatAxis, formatPercent, IconButton, IconTile, Segmented, Tile } from './ui'

const INCOME_COLOR = 'var(--depot-line-green, #34d399)'
const EXPENSE_COLOR = 'var(--depot-line-red, #f87171)'
const WINDOW = 12
const FIXED_PREVIEW = 8

type Period = 'month' | 'year'

export default function CashflowView({
  wealth,
  model,
  formatCurrency,
  onImport,
  onAddAccount,
  onShowBookings,
}: {
  wealth: Wealth
  model: WealthModel
  formatCurrency: (value: number) => string
  onImport: () => void
  onAddAccount: () => void
  onShowBookings: (filter: Partial<BookingFilter>) => void
}) {
  const { today } = wealth
  const current = monthOf(today)
  const accountIds = useMemo(() => new Set(model.entries.filter(entry => entry.asset.category !== 'kredit').map(entry => entry.asset.id)), [model.entries])
  const bookings = useMemo(() => wealth.bookings.filter(booking => accountIds.has(booking.asset_id)), [wealth.bookings, accountIds])
  const counted = useMemo(() => bookings.filter(booking => categoryOf(booking).group !== 'neutral'), [bookings])

  // Vor dem ersten Geldeingang sagt der laufende Monat wenig: dann mit dem letzten Monat davor beginnen
  const latest = useMemo(() => {
    const months = counted.map(booking => monthOf(booking.date))
    if (counted.some(booking => booking.amount > 0 && monthOf(booking.date) === current)) return current
    return months.filter(entry => entry < current).sort().pop() ?? current
  }, [counted, current])
  const earliest = useMemo(() => counted.reduce((min, booking) => (booking.date < min ? booking.date : min), today).slice(0, 7), [counted, today])
  const [picked, setPicked] = useState<string | null>(null)
  const [period, setPeriod] = useState<Period>('month')
  const [side, setSide] = useState<'expense' | 'income'>('expense')
  const [openCategory, setOpenCategory] = useState<string | null>(null)
  const [allFixed, setAllFixed] = useState(false)
  const month = picked ?? latest

  const investments = useInvestments(model.depots.map(depot => depot.id))

  // Fenster des Diagramms: die letzten zwölf Monate, bei älterer Auswahl rund um sie
  const windowEnd = month >= shiftMonth(current, -(WINDOW - 1)) || period === 'year' ? current : shiftMonth(month, 5)
  const flows = useMemo(() => monthlyFlows(bookings, earliest < shiftMonth(windowEnd, -24) ? earliest : shiftMonth(windowEnd, -24), current), [bookings, earliest, windowEnd, current])
  const windowFlows = flows.filter(flow => flow.month <= windowEnd).slice(-WINDOW)
  const yearStart = shiftMonth(current, -(WINDOW - 1))

  const inPeriod = useMemo(
    () => bookings.filter(booking => (period === 'month' ? monthOf(booking.date) === month : monthOf(booking.date) >= yearStart)),
    [bookings, period, month, yearStart],
  )
  const totals = useMemo(() => {
    const months = period === 'month' ? flows.filter(flow => flow.month === month) : flows.filter(flow => flow.month >= yearStart)
    const income = months.reduce((sum, flow) => sum + flow.income, 0)
    const expenses = months.reduce((sum, flow) => sum + flow.expenses, 0)
    return { income, expenses, net: income - expenses, rate: savingsRate(income, expenses) }
  }, [flows, period, month, yearStart])
  const average = useMemo(() => averageFlow(flows, period === 'month' ? month : current), [flows, period, month, current])

  const flow = useMemo(() => moneyFlow(inPeriod), [inPeriod])
  const categories = useMemo(() => categoryTotals(inPeriod, side), [inPeriod, side])
  // Üblicher Betrag je Kategorie aus denselben Monaten wie der Gesamtschnitt
  const usual = useMemo(() => {
    if (period !== 'month' || !average) return null
    const from = shiftMonth(month, -average.months)
    const rows = categoryTotals(bookings.filter(booking => monthOf(booking.date) >= from && monthOf(booking.date) < month), side)
    return new Map(rows.map(row => [row.category.key, row.total / average.months]))
  }, [period, average, bookings, month, side])
  const uncategorized = inPeriod.filter(booking => !booking.category && booking.kind !== 'umbuchung')

  const recurring = useMemo(() => detectRecurring(bookings, wealth.recurring, today), [bookings, wealth.recurring, today])
  const fixed = recurring.filter(item => item.amount < 0 && item.category.group === 'expense')
  const fixedPerMonth = -fixed.reduce((sum, item) => sum + item.perMonth, 0)
  const usualIncome = averageFlow(flows, current)?.income ?? null

  const periodLabel = period === 'month' ? monthLabel(month) : 'Letzte 12 Monate'
  const hasBookings = counted.length > 0

  if (!hasBookings) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-theme-primary">Cashflow</h1>
        <EmptyState
          icon={<ArrowsRightLeftIcon className="h-5 w-5" />}
          title="Was kommt rein, was geht raus?"
          actions={
            <>
              <Button tone="primary" onClick={onImport}><ArrowUpTrayIcon className="h-3.5 w-3.5" />Umsätze importieren</Button>
              {model.accounts.length === 0 && <Button onClick={onAddAccount}><PlusIcon className="h-3.5 w-3.5" />Konto anlegen</Button>}
            </>
          }
        >
          Lade die Umsatzliste deiner Bank als CSV hoch. Wir sortieren die Buchungen nach Kategorien und zeigen dir Sparquote, Fixkosten und den Weg deines Geldes.
        </EmptyState>
        <InvestedCard investments={investments} from={current} to={current} label={`im ${monthLabel(current)}`} today={today} formatCurrency={formatCurrency} />
      </div>
    )
  }

  // Ein halber Monat gegen einen vollen Schnitt wäre ein Scheinvergleich
  const running = period === 'month' && month === current
  const compare = (value: number, usualValue: number | undefined, inverse: boolean) =>
    period === 'year' ? (
      // Nur volle Monate, der angebrochene würde den Schnitt drücken
      usualValue !== undefined ? <>Ø {formatCurrency(usualValue)} je vollem Monat</> : null
    ) : running && usualValue !== undefined ? (
      <>üblich sind {formatCurrency(usualValue)}</>
    ) : usualValue !== undefined ? (
      <>
        <Delta value={value - usualValue} format={formatCurrency} inverse={inverse} /> zum Schnitt
      </>
    ) : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-theme-primary">Cashflow</h1>
          <p className="mt-1 text-sm text-theme-muted">
            {running ? 'Der Monat läuft noch' : 'Umbuchungen und Sparraten zählen nicht als Ausgabe'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {period === 'month' && (
            <div className="flex items-center rounded-lg border border-theme">
              <IconButton label="Monat zurück" disabled={month <= earliest} onClick={() => setPicked(shiftMonth(month, -1))}><ChevronLeftIcon className="h-4 w-4" /></IconButton>
              <span className="min-w-[128px] text-center text-[13px] font-medium text-theme-primary" aria-live="polite">{monthLabel(month)}</span>
              <IconButton label="Monat vor" disabled={month >= current} onClick={() => setPicked(shiftMonth(month, 1))}><ChevronRightIcon className="h-4 w-4" /></IconButton>
            </div>
          )}
          <Segmented label="Zeitraum" value={period} onChange={setPeriod} options={[{ key: 'month', label: 'Monat' }, { key: 'year', label: '12 Monate' }]} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Einnahmen" value={formatCurrency(totals.income)} valueClass="text-emerald-400">{compare(totals.income, average?.income, false)}</Tile>
        <Tile label="Ausgaben" value={formatCurrency(totals.expenses)}>{compare(totals.expenses, average?.expenses, true)}</Tile>
        <Tile label={totals.net >= 0 ? 'Übrig' : 'Mehr ausgegeben'} value={formatCurrency(Math.abs(totals.net))} valueClass={totals.net >= 0 ? 'text-theme-primary' : 'text-red-400'}>
          {compare(totals.net, average ? average.income - average.expenses : undefined, false)}
        </Tile>
        <Tile label="Sparquote" value={totals.rate === null ? '–' : formatPercent(totals.rate, 0)} valueClass={totals.rate !== null && totals.rate < 0 ? 'text-red-400' : 'text-theme-primary'}>
          {totals.rate === null ? 'Ohne Einnahmen nicht zu rechnen' : 'Anteil der Einnahmen, der übrig bleibt'}
        </Tile>
      </div>

      <Card
        title="Einnahmen und Ausgaben"
        subtitle={period === 'month' ? 'Klick auf einen Monat zeigt ihn im Detail' : 'Letzte 12 Monate'}
        action={
          <ul className="flex gap-4 text-[11px] text-theme-muted">
            <li className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: INCOME_COLOR }} />Einnahmen</li>
            <li className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: EXPENSE_COLOR }} />Ausgaben</li>
          </ul>
        }
      >
        <MonthBars
          flows={windowFlows}
          selected={period === 'month' ? month : null}
          formatCurrency={formatCurrency}
          onSelect={next => {
            setPicked(next)
            setPeriod('month')
          }}
        />
      </Card>

      {flow.total > 0 ? (
        <Card title="Wohin dein Geld geht" subtitle={periodLabel}>
          <MoneyFlow {...flow} formatCurrency={formatCurrency} onSelect={category => onShowBookings({ category, month: period === 'month' ? month : null })} />
        </Card>
      ) : (
        <Card>
          <p className="py-6 text-center text-sm text-theme-muted">Im {monthLabel(month)} gibt es keine Buchungen.</p>
        </Card>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
        <Card
          flush
          className="lg:col-span-3"
          title="Nach Kategorien"
          subtitle={usual && !running ? `${periodLabel}, verglichen mit deinem Schnitt` : periodLabel}
          action={<Segmented label="Seite" value={side} onChange={next => { setSide(next); setOpenCategory(null) }} options={[{ key: 'expense', label: 'Ausgaben' }, { key: 'income', label: 'Einnahmen' }]} />}
        >
          {uncategorized.length > 0 && (
            <button
              type="button"
              onClick={() => onShowBookings({ category: 'ohne', month: period === 'month' ? month : null })}
              className="flex w-full items-center justify-between gap-3 border-b border-theme px-5 py-2.5 text-left text-xs text-amber-400 transition-colors hover:bg-theme-hover"
            >
              {uncategorized.length === 1 ? 'Eine Buchung hat' : `${uncategorized.length} Buchungen haben`} noch keine Kategorie
              <span className="shrink-0 underline-offset-2 hover:underline">Zuordnen</span>
            </button>
          )}
          {categories.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-theme-muted">Keine {side === 'expense' ? 'Ausgaben' : 'Einnahmen'} in diesem Zeitraum.</p>
          ) : (
            <ul className="divide-y divide-theme">
              {categories.map(({ category, total, count }) => {
                const open = openCategory === category.key
                const max = Math.max(...categories.map(row => Math.abs(row.total)), 1)
                const normal = usual?.get(category.key) ?? 0
                const top = open ? inPeriod.filter(booking => categoryOf(booking).key === category.key).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 5) : []
                return (
                  <li key={category.key}>
                    <button type="button" aria-expanded={open} onClick={() => setOpenCategory(open ? null : category.key)} className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-theme-hover">
                      <IconTile><CashflowIcon category={category.key} /></IconTile>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="truncate text-theme-primary">{category.label}</span>
                          <span className="shrink-0 font-medium tabular-nums text-theme-primary">{formatCurrency(total)}</span>
                        </span>
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-theme-secondary" aria-hidden="true">
                          <span className="block h-full rounded-full" style={{ width: `${(Math.max(0, total) / max) * 100}%`, backgroundColor: side === 'expense' ? EXPENSE_COLOR : INCOME_COLOR }} />
                        </span>
                        <span className="mt-1 flex justify-between gap-3 text-[11px] text-theme-muted">
                          <span>{count} {count === 1 ? 'Buchung' : 'Buchungen'}</span>
                          {usual && (running ? <span>üblich {formatCurrency(normal)}</span> : <span><Delta value={total - normal} format={formatCurrency} inverse={side === 'expense'} /> zum Schnitt</span>)}
                        </span>
                      </span>
                      <ChevronDownIcon className={`h-4 w-4 shrink-0 text-theme-muted transition-transform ${open ? 'rotate-180' : ''}`} />
                    </button>
                    {open && (
                      <div className="px-5 pb-4 pl-16">
                        <ul className="space-y-1.5 text-xs">
                          {top.map(booking => (
                            <li key={booking.id} className="flex items-baseline gap-3">
                              <span className="w-[72px] shrink-0 tabular-nums text-theme-muted">{formatDay(booking.date)}</span>
                              <span className="min-w-0 flex-1 truncate text-theme-secondary">{bookingTitle(booking)}</span>
                              <span className="shrink-0 tabular-nums text-theme-primary">{formatCurrency(Math.abs(booking.amount))}</span>
                            </li>
                          ))}
                        </ul>
                        <Button small className="mt-3" onClick={() => onShowBookings({ category: category.key, month: period === 'month' ? month : null })}>
                          {count > top.length ? `Alle ${count} Buchungen` : 'Bei den Buchungen ansehen'}
                        </Button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-4 lg:col-span-2">
          <Card title="Fixkosten" subtitle="Daueraufträge und Zahlungen, die regelmäßig wiederkommen">
            {fixed.length === 0 ? (
              <p className="text-xs leading-relaxed text-theme-muted">Noch nichts erkannt. Dafür brauchen wir drei regelmäßige Buchungen an denselben Empfänger.</p>
            ) : (
              <>
                <p className="depot-num text-lg font-semibold text-theme-primary">
                  {formatCurrency(fixedPerMonth)} <span className="text-xs font-normal text-theme-muted">im Monat</span>
                </p>
                <p className="mt-0.5 text-xs text-theme-muted">
                  {formatCurrency(fixedPerMonth * 12)} im Jahr{usualIncome ? `, ${formatPercent((fixedPerMonth / usualIncome) * 100, 0)} deiner Einnahmen` : ''}
                </p>
                <ul className="mt-3 divide-y divide-theme border-t border-theme">
                  {(allFixed ? fixed : fixed.slice(0, FIXED_PREVIEW)).map(item => (
                    <li key={item.key} className="flex items-center gap-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-theme-primary">{item.label}</span>
                        <span className="block truncate text-[11px] text-theme-muted">{INTERVAL_LABELS[item.interval]}, {item.ruleId ? '' : 'etwa '}am {formatDay(item.nextDate)}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm tabular-nums text-theme-primary">{formatCurrency(-item.amount)}</span>
                        {item.interval > 1 && <span className="block text-[11px] tabular-nums text-theme-muted">{formatCurrency(-item.perMonth)} im Monat</span>}
                      </span>
                    </li>
                  ))}
                </ul>
                {fixed.length > FIXED_PREVIEW && (
                  <button type="button" onClick={() => setAllFixed(open => !open)} className="mt-2 text-xs text-theme-secondary underline-offset-2 hover:underline">
                    {allFixed ? 'Weniger anzeigen' : `Alle ${fixed.length} anzeigen`}
                  </button>
                )}
              </>
            )}
          </Card>
          <InvestedCard
            investments={investments}
            from={period === 'month' ? month : yearStart}
            to={period === 'month' ? month : current}
            label={period === 'month' ? `im ${monthLabel(month)}` : 'in 12 Monaten'}
            today={today}
            formatCurrency={formatCurrency}
          />
        </div>
      </div>
    </div>
  )
}

function MonthBars({
  flows,
  selected,
  formatCurrency,
  onSelect,
}: {
  flows: MonthFlow[]
  selected: string | null
  formatCurrency: (value: number) => string
  onSelect: (month: string) => void
}) {
  const marks = niceTicks(0, Math.max(1, ...flows.map(flow => Math.max(flow.income, flow.expenses))))
  return (
    <div className="h-[220px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={flows}
          barGap={2}
          barCategoryGap="28%"
          margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
          onClick={state => {
            const month = state?.activeLabel
            if (typeof month === 'string') onSelect(month)
          }}
          style={{ cursor: 'pointer' }}
        >
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis
            dataKey="month"
            tickFormatter={month => monthLabelShort(month)}
            tick={{ fill: 'var(--depot-tick, #737373)', fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--color-border)' }}
            minTickGap={6}
          />
          <YAxis domain={[0, marks[marks.length - 1]]} ticks={marks} interval={0} tickFormatter={formatAxis} tick={{ fill: 'var(--depot-tick, #737373)', fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            isAnimationActive={false}
            cursor={{ fill: 'var(--depot-cursor, rgba(255,255,255,0.04))' }}
            content={({ active, payload }) => {
              const flow = payload?.[0]?.payload as MonthFlow | undefined
              if (!active || !flow) return null
              return (
                <div className="terminal-glass-strong min-w-[190px] rounded-xl px-3 py-2 text-xs">
                  <p className="mb-1.5 font-semibold text-theme-primary">{monthLabel(flow.month)}</p>
                  {[['Einnahmen', flow.income, INCOME_COLOR], ['Ausgaben', flow.expenses, EXPENSE_COLOR]].map(([label, value, color]) => (
                    <p key={label as string} className="flex justify-between gap-5">
                      <span className="flex items-center gap-1.5 text-theme-secondary"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: color as string }} />{label}</span>
                      <span className="tabular-nums text-theme-primary">{formatCurrency(value as number)}</span>
                    </p>
                  ))}
                  <p className="mt-1.5 flex justify-between gap-5 border-t border-theme pt-1.5">
                    <span className="text-theme-secondary">{flow.net >= 0 ? 'Übrig' : 'Mehr ausgegeben'}</span>
                    <span className="font-medium tabular-nums text-theme-primary">{formatCurrency(Math.abs(flow.net))}</span>
                  </p>
                </div>
              )
            }}
          />
          <Bar dataKey="income" maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {flows.map(flow => <Cell key={flow.month} fill={INCOME_COLOR} fillOpacity={selected && selected !== flow.month ? 0.4 : 1} />)}
          </Bar>
          <Bar dataKey="expenses" maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {flows.map(flow => <Cell key={flow.month} fill={EXPENSE_COLOR} fillOpacity={selected && selected !== flow.month ? 0.4 : 1} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function InvestedCard({
  investments,
  from,
  to,
  label,
  today,
  formatCurrency,
}: {
  investments: ReturnType<typeof useInvestments>
  /** Zeitraum der großen Zahl, erster und letzter Monat */
  from: string
  to: string
  label: string
  today: string
  formatCurrency: (value: number) => string
}) {
  const years = useMemo(() => {
    const byYear = new Map<string, number>()
    for (const [key, value] of investments.byMonth) byYear.set(key.slice(0, 4), (byYear.get(key.slice(0, 4)) ?? 0) + value)
    return [...byYear.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [investments.byMonth])
  if (investments.status === 'error') {
    return <Card title="Ins Depot investiert"><p className="text-xs text-theme-muted">Deine Käufe ließen sich gerade nicht laden. Lade die Seite neu.</p></Card>
  }
  if (investments.status === 'loading' || years.length === 0) return null
  const max = Math.max(...years.map(([, value]) => Math.abs(value)), 1)
  const inRange = [...investments.byMonth.entries()].reduce((sum, [key, value]) => (key >= from && key <= to ? sum + value : sum), 0)
  return (
    <Card title="Ins Depot investiert" subtitle="Käufe minus Verkäufe aus allen Depots">
      <p className="depot-num text-lg font-semibold text-theme-primary">
        {formatCurrency(inRange)} <span className="text-xs font-normal text-theme-muted">{label}</span>
      </p>
      <ul className="mt-3 space-y-2.5">
        {years.slice(0, 8).map(([year, value]) => (
          <li key={year} className="flex items-center gap-3 text-xs">
            <span className="w-9 shrink-0 tabular-nums text-theme-muted">{year}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-theme-secondary" aria-hidden="true">
              <span className={`block h-full rounded-full ${value >= 0 ? 'bg-teal-400' : 'bg-red-400'}`} style={{ width: `${(Math.abs(value) / max) * 100}%` }} />
            </span>
            <span className="w-24 shrink-0 text-right tabular-nums text-theme-primary">{formatCurrency(value)}</span>
          </li>
        ))}
      </ul>
      {years[0][0] === today.slice(0, 4) && <p className="mt-3 text-[11px] text-theme-muted">{years[0][0]} bis heute</p>}
    </Card>
  )
}
