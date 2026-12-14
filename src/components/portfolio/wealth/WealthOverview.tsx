// src/components/portfolio/wealth/WealthOverview.tsx
// Ansicht "Vermögen": Nettovermögen, Verlauf, Aufteilung und alle Einträge.
'use client'

import React, { useMemo, useState } from 'react'
import { ArrowPathIcon, ChevronRightIcon, PlusIcon, WalletIcon } from '@heroicons/react/24/outline'
import { DepotIcon } from '@/components/portfolio/DepotList'
import type { Holding } from '@/hooks/usePortfolio'
import type { Wealth } from '@/hooks/useWealth'
import { averageFlow, monthlyFlows } from '@/lib/wealth/cashflow'
import { addDays, addMonths, daysBetween, formatDay, monthLabel, monthOf, shiftMonth } from '@/lib/wealth/dates'
import { ASSET_CATEGORY_LABELS, classOf, LIQUIDITY_LABELS, WEALTH_CLASSES, type Liquidity, type WealthClass } from '@/lib/wealth/types'
import { explainChange, monthsToPayoff, netWorthSeries } from '@/lib/wealth/valuation'
import { sparkValues, staleSince, type WealthEntry, type WealthModel } from './model'
import NetWorthChart, { type ChartMode } from './NetWorthChart'
import { useDepotHistory } from './useDepotHistory'
import { ASSET_ICONS, Button, Card, Delta, EmptyState, formatPercent, IconTile, Segmented, Skeleton, Sparkline, Tile } from './ui'

type Range = '1M' | '6M' | 'YTD' | '1J' | 'MAX'

const RANGES: { key: Range; label: string; phrase: string }[] = [
  { key: '1M', label: '1M', phrase: 'in einem Monat' },
  { key: '6M', label: '6M', phrase: 'in sechs Monaten' },
  { key: 'YTD', label: 'YTD', phrase: 'seit Jahresbeginn' },
  { key: '1J', label: '1J', phrase: 'in einem Jahr' },
  { key: 'MAX', label: 'Max', phrase: 'seit Beginn' },
]
const MAX_DAYS = 5475

const CHANGE_LABELS: Record<WealthClass | 'schulden', string> = {
  depots: 'Depots',
  konten: 'Konten',
  sachwerte: 'Sachwerte & Vorsorge',
  alternativ: 'Krypto & Edelmetalle',
  schulden: 'Kredite',
}

const LIQUIDITY_ORDER: Liquidity[] = ['sofort', 'tage', 'gebunden']

function rangeStart(range: Range, today: string): string {
  if (range === '1M') return addMonths(today, -1)
  if (range === '6M') return addMonths(today, -6)
  if (range === '1J') return addMonths(today, -12)
  if (range === 'YTD') return `${Number(today.slice(0, 4)) - 1}-12-31`
  return addDays(today, -MAX_DAYS)
}

export default function WealthOverview({
  wealth,
  model,
  holdings,
  depotsReady,
  sampleExcluded,
  formatCurrency,
  onAdd,
  onUpdateValues,
  onOpenEntry,
  onOpenDepot,
  onOpenAccounts,
}: {
  wealth: Wealth
  model: WealthModel
  /** Positionen aller eigenen Depots, für den Verlauf */
  holdings: Holding[]
  depotsReady: boolean
  /** Es gibt nur das Beispieldepot, es zählt hier nicht */
  sampleExcluded: boolean
  formatCurrency: (value: number) => string
  onAdd: () => void
  onUpdateValues: () => void
  onOpenEntry: (id: string) => void
  onOpenDepot: (id: string) => void
  onOpenAccounts: () => void
}) {
  const { today } = wealth
  const [range, setRange] = useState<Range>('1J')
  const [mode, setMode] = useState<ChartMode>('net')
  const [showClosed, setShowClosed] = useState(false)

  const wantedStart = rangeStart(range, today)
  const history = useDepotHistory({
    enabled: depotsReady,
    portfolioIds: model.depots.map(depot => depot.id),
    holdings,
    cash: model.depots.reduce((sum, depot) => sum + depot.cash, 0),
    today,
    days: daysBetween(wantedStart, today),
  })

  // Kredite und Konten ohne frühere Angabe: erster bekannter Tag aller Einträge
  const firstEntry = useMemo(
    () => wealth.assets.length === 0 ? null : model.entries.map(entry => entry.timeline.firstKnown).sort()[0],
    [model.entries, wealth.assets.length],
  )
  const firstDepot = history.points[0]?.date ?? null
  const start = useMemo(() => {
    if (range !== 'MAX') return wantedStart
    const first = [firstEntry, firstDepot].filter((date): date is string => !!date).sort()[0] ?? today
    // Ein Fenster von wenigen Tagen ergibt keine Kurve
    return first > addDays(today, -30) ? addDays(today, -30) : first
  }, [range, wantedStart, firstEntry, firstDepot, today])

  const series = useMemo(
    () =>
      netWorthSeries({
        timelines: model.entries.map(entry => entry.timeline),
        depotPoints: history.points,
        depotLive: model.depotValue,
        credit: model.credit,
        from: start,
        to: today,
      }),
    [model, history.points, start, today],
  )
  const first = series[0]
  const last = series[series.length - 1]
  const chartReady = depotsReady && !history.loading && !history.failed
  const change = chartReady ? last.net - first.net : null
  const changeParts = useMemo(() => (chartReady ? explainChange(first, last) : []), [chartReady, first, last])

  // Einträge, die es laut Angaben erst später gibt, rechnen wir davor mit dem ersten Stand
  const assumed = model.active.filter(entry => !entry.asset.purchase_date && entry.timeline.firstKnown > start)
  const nothingKnownBefore = model.depots.length === 0 && (firstEntry ?? today) >= addDays(today, -1)
  const stale = model.active.filter(entry => staleSince(entry, today))

  const expenses = useMemo(() => {
    const accounts = new Set(model.accounts.map(entry => entry.asset.id))
    const month = monthOf(today)
    const flows = monthlyFlows(wealth.bookings.filter(booking => accounts.has(booking.asset_id)), shiftMonth(month, -12), month)
    return averageFlow(flows, month)
  }, [wealth.bookings, model.accounts, today])
  const liquid = model.liquidity.sofort
  const reserveMonths = expenses && expenses.expenses > 0 && liquid > 0 ? liquid / expenses.expenses : null

  const groups = useMemo(() => {
    const of = (key: WealthClass) => model.active.filter(entry => classOf(entry.asset.category) === key)
    return WEALTH_CLASSES.map(group => {
      const entries = of(group.key)
      const total = entries.reduce((sum, entry) => sum + entry.value, 0) + (group.key === 'depots' ? model.depotValue : 0)
      return { ...group, entries, total }
    }).filter(group => group.entries.length > 0 || (group.key === 'depots' && model.depots.length > 0))
  }, [model])
  const loans = model.active.filter(entry => classOf(entry.asset.category) === 'schulden')
  const positiveTotal = groups.reduce((sum, group) => sum + Math.max(0, group.total), 0)

  if (!depotsReady) {
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <div className="h-4 w-32 animate-pulse rounded bg-theme-secondary" />
          <div className="h-8 w-56 animate-pulse rounded bg-theme-secondary" />
        </div>
        <Skeleton className="h-[380px]" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24" />)}</div>
        <Skeleton className="h-64" />
      </div>
    )
  }

  const empty = model.depots.length === 0 && model.entries.length === 0

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-theme-primary">Vermögen</h1>
          {!empty && (
            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="depot-num text-[30px] font-semibold leading-none text-theme-primary">{formatCurrency(model.net)}</span>
              {change !== null && !nothingKnownBefore && (
                <span className="text-sm text-theme-muted">
                  {RANGES.find(option => option.key === range)!.phrase}{' '}
                  <Delta
                    value={change}
                    percent={first.net > 0 ? (change / first.net) * 100 : null}
                    format={formatCurrency}
                    className="font-medium"
                  />
                </span>
              )}
            </div>
          )}
        </div>
        {!empty && (
          <div className="flex flex-wrap gap-2">
            {model.active.length > 0 && <Button onClick={onUpdateValues}>Stände aktualisieren</Button>}
            <Button tone="primary" onClick={onAdd}>
              <PlusIcon className="h-3.5 w-3.5" />
              Vermögenswert
            </Button>
          </div>
        )}
      </div>

      {sampleExcluded && (
        <p className="text-xs text-theme-muted">Dein Beispieldepot zählt hier nicht mit, es ist nicht dein Geld.</p>
      )}

      {empty ? (
        <EmptyState
          icon={<WalletIcon className="h-5 w-5" />}
          title="Alles, was dir gehört, an einem Ort"
          actions={
            <Button tone="primary" onClick={onAdd}>
              <PlusIcon className="h-3.5 w-3.5" />
              Ersten Wert eintragen
            </Button>
          }
        >
          Trag Konten, Immobilien, Altersvorsorge und Kredite ein. Zusammen mit deinen Depots siehst du dein Nettovermögen und wie es sich entwickelt.
        </EmptyState>
      ) : (
        <>
          <Card
            title={mode === 'net' ? 'Nettovermögen' : 'Woraus es besteht'}
            subtitle={mode === 'net' ? 'Alles, was dir gehört, minus Schulden' : 'Nach Klassen, Kredite unter der Nulllinie'}
            action={
              <div className="flex flex-wrap gap-2">
                <Segmented
                  label="Darstellung"
                  value={mode}
                  onChange={setMode}
                  options={[{ key: 'net', label: 'Gesamt' }, { key: 'classes', label: 'Klassen' }]}
                />
                <Segmented label="Zeitraum" value={range} onChange={setRange} options={RANGES} />
              </div>
            }
          >
            {history.loading ? (
              <div className="flex h-[260px] items-center justify-center sm:h-[300px]">
                <ArrowPathIcon className="h-6 w-6 animate-spin text-theme-muted" aria-label="Verlauf wird geladen" />
              </div>
            ) : history.failed ? (
              <div className="flex h-[260px] flex-col items-center justify-center gap-3 text-center sm:h-[300px]">
                <p className="text-sm text-theme-muted">Der Verlauf deiner Depots ließ sich gerade nicht laden.</p>
                <Button small onClick={history.retry}>Erneut versuchen</Button>
              </div>
            ) : nothingKnownBefore ? (
              <div className="flex h-[200px] flex-col items-center justify-center gap-1 text-center">
                <p className="text-sm font-medium text-theme-primary">Dein Verlauf beginnt heute</p>
                <p className="max-w-sm text-sm text-theme-muted">
                  Klick unten auf einen Eintrag und trag frühere Stände nach, dann entsteht die Kurve sofort.
                </p>
              </div>
            ) : (
              <NetWorthChart points={series} mode={mode} formatCurrency={formatCurrency} />
            )}

            {chartReady && !nothingKnownBefore && changeParts.length > 0 && (
              <div className="mt-4 flex flex-wrap items-baseline gap-x-5 gap-y-2 border-t border-theme pt-4 text-xs">
                <span className="w-full text-theme-muted sm:w-auto">Veränderung {RANGES.find(option => option.key === range)!.phrase}</span>
                {changeParts.map(part => (
                  <span key={part.key} className="flex items-baseline gap-1.5">
                    <span className="text-theme-secondary">{CHANGE_LABELS[part.key]}</span>
                    <Delta value={part.amount} format={formatCurrency} className="font-medium" />
                  </span>
                ))}
              </div>
            )}
            {chartReady && !nothingKnownBefore && assumed.length > 0 && (
              <p className="mt-3 text-[11px] leading-relaxed text-theme-muted">
                {assumed.length === 1
                  ? `Für „${assumed[0].asset.name}“ kennen wir vor dem ${formatDay(assumed[0].timeline.firstKnown)} keinen Stand und rechnen davor mit dem ersten.`
                  : `Für ${assumed.length} Einträge kennen wir am Anfang des Zeitraums noch keinen Stand und rechnen dort mit dem ersten.`}{' '}
                Trag frühere Stände nach, dann wird die Kurve genau.
              </p>
            )}
          </Card>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Tile label="Bruttovermögen" value={formatCurrency(model.gross)}>
              {model.depots.length + model.active.length - loans.length} {model.depots.length + model.active.length - loans.length === 1 ? 'Eintrag' : 'Einträge'}
            </Tile>
            <Tile label="Schulden" value={formatCurrency(model.debts)}>
              {model.debts < 0.005 ? 'Schuldenfrei' : model.gross > 0 ? `${formatPercent((model.debts / model.gross) * 100)} vom Bruttovermögen` : 'Ohne Gegenwert'}
            </Tile>
            <Tile label="Sofort verfügbar" value={formatCurrency(liquid)} onClick={onOpenAccounts}>
              {reserveMonths !== null
                ? `deckt ${reserveMonths.toLocaleString('de-DE', { maximumFractionDigits: reserveMonths < 10 ? 1 : 0 })} × deine Monatsausgaben`
                : 'Giro, Tagesgeld, Kreditkarte'}
            </Tile>
            <Tile
              label="Zinsen pro Jahr"
              value={model.interest.earned === 0 && model.interest.paid === 0 ? '–' : <Delta value={model.interest.earned - model.interest.paid} format={formatCurrency} />}
            >
              {model.interest.earned === 0 && model.interest.paid === 0
                ? 'Zinssatz bei Konten oder Krediten eintragen'
                : model.interest.paid > 0
                  ? `${formatCurrency(model.interest.earned)} erhalten, ${formatCurrency(model.interest.paid)} gezahlt`
                  : 'aus deinen Konten, vor Steuern'}
            </Tile>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card title="Aufteilung" subtitle="Anteil am Vermögen vor Schulden" className="lg:col-span-2">
              {positiveTotal > 0 && (
                <div className="mb-4 flex h-3 gap-0.5 overflow-hidden rounded-md" aria-hidden="true">
                  {groups.filter(group => group.total > 0).map(group => (
                    <div key={group.key} style={{ width: `${(group.total / positiveTotal) * 100}%`, minWidth: 3, backgroundColor: group.color }} />
                  ))}
                </div>
              )}
              <ul className="divide-y divide-theme">
                {groups.map(group => {
                  const delta = chartReady && !nothingKnownBefore ? last[group.key] - first[group.key] : null
                  return (
                    <li key={group.key} className="flex items-center gap-3 py-2.5 text-sm">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: group.color }} />
                      <span className="min-w-0 flex-1 truncate text-theme-secondary">{group.label}</span>
                      <span className="hidden w-32 text-right text-xs sm:block">{delta !== null && Math.abs(delta) >= 0.005 && <Delta value={delta} format={formatCurrency} />}</span>
                      <span className="w-14 text-right text-xs tabular-nums text-theme-muted">{group.total > 0 ? formatPercent((group.total / positiveTotal) * 100) : ''}</span>
                      <span className="w-28 text-right font-medium tabular-nums text-theme-primary">{formatCurrency(group.total)}</span>
                    </li>
                  )
                })}
              </ul>
            </Card>

            <Card title="Verfügbarkeit" subtitle="Wie schnell du an dein Geld kommst">
              <ul className="space-y-4">
                {LIQUIDITY_ORDER.map(key => {
                  const value = model.liquidity[key]
                  const total = LIQUIDITY_ORDER.reduce((sum, entry) => sum + Math.max(0, model.liquidity[entry]), 0)
                  const share = total > 0 ? (Math.max(0, value) / total) * 100 : 0
                  return (
                    <li key={key}>
                      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-xs">
                        <span className="text-theme-secondary">{LIQUIDITY_LABELS[key]}</span>
                        <span className="tabular-nums text-theme-primary">
                          {formatCurrency(value)} <span className="ml-1 text-theme-muted">{formatPercent(share, 0)}</span>
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-theme-secondary" aria-hidden="true">
                        <div className="h-full rounded-full bg-teal-400" style={{ width: `${share}%` }} />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </Card>
          </div>

          <Card
            flush
            title="Alle Werte"
            subtitle={`Verlauf und Veränderung ${RANGES.find(option => option.key === range)!.phrase}`}
            action={
              stale.length > 0 ? (
                <button type="button" onClick={onUpdateValues} className="text-xs text-amber-400 underline-offset-2 hover:underline">
                  {stale.length === 1 ? '1 Stand ist älter als 90 Tage' : `${stale.length} Stände sind älter als 90 Tage`}
                </button>
              ) : undefined
            }
          >
            {groups.map(group => (
              <div key={group.key}>
                <GroupHeader color={group.color} label={group.label} total={formatCurrency(group.total)} />
                {group.key === 'depots' &&
                  model.depots.map(depot => (
                    <Row
                      key={depot.id}
                      onClick={() => onOpenDepot(depot.id)}
                      icon={<DepotIcon depot={depot.portfolio} size={32} />}
                      title={depot.label}
                      subtitle={`${depot.positions} Position${depot.positions === 1 ? '' : 'en'}${depot.credit > 0 ? ` · ${formatCurrency(depot.credit)} Wertpapierkredit` : ''}`}
                      middle={depot.dayGain !== null && <Delta value={depot.dayGain} format={formatCurrency} />}
                      middleNote={depot.dayGain !== null ? 'letzter Handelstag' : undefined}
                      value={formatCurrency(depot.securities + depot.cash)}
                    />
                  ))}
                {group.entries.map(entry => (
                  <EntryRow key={entry.asset.id} entry={entry} from={start} today={today} formatCurrency={formatCurrency} onOpen={() => onOpenEntry(entry.asset.id)} />
                ))}
              </div>
            ))}
            {(loans.length > 0 || model.credit > 0) && (
              <div>
                <GroupHeader color="var(--wealth-schulden, #8b8f88)" label="Kredite" total={formatCurrency(-(loans.reduce((sum, entry) => sum + entry.value, 0) + model.credit))} />
                {loans.map(entry => (
                  <EntryRow key={entry.asset.id} entry={entry} from={start} today={today} formatCurrency={formatCurrency} onOpen={() => onOpenEntry(entry.asset.id)} />
                ))}
                {model.depots.filter(depot => depot.credit > 0).map(depot => (
                  <Row
                    key={depot.id}
                    onClick={() => onOpenDepot(depot.id)}
                    icon={<DepotIcon depot={depot.portfolio} size={32} />}
                    title={`Wertpapierkredit ${depot.label}`}
                    subtitle="aus dem Depot übernommen"
                    value={formatCurrency(-depot.credit)}
                  />
                ))}
              </div>
            )}
            {model.closed.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowClosed(open => !open)}
                  aria-expanded={showClosed}
                  className="flex w-full items-center gap-2 border-t border-theme px-5 py-3 text-xs text-theme-muted transition-colors hover:bg-theme-hover hover:text-theme-primary"
                >
                  <ChevronRightIcon className={`h-3.5 w-3.5 transition-transform ${showClosed ? 'rotate-90' : ''}`} />
                  Nicht mehr im Bestand ({model.closed.length})
                </button>
                {showClosed &&
                  model.closed.map(entry => {
                    const Icon = ASSET_ICONS[entry.asset.category]
                    return (
                      <Row
                        key={entry.asset.id}
                        onClick={() => onOpenEntry(entry.asset.id)}
                        icon={<IconTile><Icon className="h-4 w-4" /></IconTile>}
                        title={entry.asset.name}
                        subtitle={ASSET_CATEGORY_LABELS[entry.asset.category]}
                        value={<span className="text-xs font-normal text-theme-muted">bis {formatDay(entry.asset.closed_on!)}</span>}
                      />
                    )
                  })}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  )
}

function GroupHeader({ color, label, total }: { color: string; label: string; total: string }) {
  return (
    <div className="flex items-center gap-2 border-t border-theme bg-theme-secondary px-5 py-2 text-[11px] font-medium text-theme-muted first:border-t-0">
      <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: color }} />
      <span className="flex-1">{label}</span>
      <span className="tabular-nums">{total}</span>
    </div>
  )
}

function Row({
  onClick,
  icon,
  title,
  subtitle,
  spark,
  middle,
  middleNote,
  value,
}: {
  onClick: () => void
  icon: React.ReactNode
  title: string
  subtitle: React.ReactNode
  spark?: React.ReactNode
  middle?: React.ReactNode
  middleNote?: string
  value: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 border-t border-theme px-5 py-3 text-left transition-colors hover:bg-theme-hover focus-visible:bg-theme-hover focus-visible:outline-none"
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-theme-primary">{title}</span>
        <span className="block truncate text-[11px] text-theme-muted">{subtitle}</span>
      </span>
      <span className="hidden md:block">{spark}</span>
      <span className="hidden w-36 text-right text-xs sm:block">
        {middle}
        {middle && middleNote && <span className="block text-[10px] text-theme-muted">{middleNote}</span>}
      </span>
      <span className="w-28 shrink-0 text-right text-sm font-medium tabular-nums text-theme-primary">
        {value}
        {middle && <span className="block text-[11px] font-normal sm:hidden">{middle}</span>}
      </span>
    </button>
  )
}

function EntryRow({
  entry,
  from,
  today,
  formatCurrency,
  onOpen,
}: {
  entry: WealthEntry
  from: string
  today: string
  formatCurrency: (value: number) => string
  onOpen: () => void
}) {
  const { asset, timeline, value } = entry
  const loan = asset.category === 'kredit'
  const Icon = ASSET_ICONS[asset.category]
  const stale = staleSince(entry, today)
  const spark = useMemo(() => sparkValues(entry, from, today), [entry, from, today])
  const change = value - timeline.valueAt(from)
  const payoff = loan && asset.monthly_payment ? monthsToPayoff(value, asset.interest_rate ?? 0, asset.monthly_payment) : null
  const details = [
    ASSET_CATEGORY_LABELS[asset.category],
    asset.institution,
    asset.interest_rate ? formatPercent(asset.interest_rate, 2) : null,
    payoff ? `abbezahlt ${monthLabel(addMonths(today, payoff).slice(0, 7))}` : null,
    asset.category === 'festgeld' && asset.maturity_date ? `bis ${formatDay(asset.maturity_date)}` : null,
  ].filter(Boolean)
  return (
    <Row
      onClick={onOpen}
      icon={<IconTile><Icon className="h-4 w-4" /></IconTile>}
      title={asset.name}
      subtitle={
        <>
          {details.join(' · ')}
          {stale && <span className="text-amber-400"> · Stand {formatDay(stale)}</span>}
        </>
      }
      // Eine Linie ohne Bewegung sagt nichts
      spark={spark.length > 1 && Math.max(...spark) - Math.min(...spark) >= 0.005 ? <Sparkline values={spark} /> : null}
      middle={Math.abs(change) >= 0.005 ? <Delta value={change} format={formatCurrency} inverse={loan} /> : null}
      value={formatCurrency(loan ? -value : value)}
    />
  )
}
