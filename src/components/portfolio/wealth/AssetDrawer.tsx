// src/components/portfolio/wealth/AssetDrawer.tsx
// Ein Eintrag im Detail: Verlauf, Angaben, frühere Stände.
'use client'

import React, { useMemo, useState } from 'react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import { TrashIcon, XMarkIcon } from '@heroicons/react/24/outline'
import type { Wealth } from '@/hooks/useWealth'
import { formatPlain, parseAmount } from '@/lib/wealth/amounts'
import { addMonths, daysBetween, formatDay, monthLabel } from '@/lib/wealth/dates'
import { ASSET_CATEGORY_LABELS, isAccount } from '@/lib/wealth/types'
import { monthsToPayoff, sampleDates } from '@/lib/wealth/valuation'
import { staleSince, type WealthEntry } from './model'
import { AmountInput, ASSET_ICONS, Button, ConfirmDialog, Delta, Drawer, ErrorNote, Field, formatPercent, IconButton, IconTile, inputClass, useAction } from './ui'

const LINE = 'var(--depot-line, #2dd4bf)'

export default function AssetDrawer({
  entry,
  wealth,
  formatCurrency,
  onClose,
  onEdit,
  onOpenBookings,
  onNotice,
}: {
  entry: WealthEntry
  wealth: Wealth
  formatCurrency: (value: number) => string
  onClose: () => void
  onEdit: () => void
  onOpenBookings: () => void
  onNotice: (message: string) => void
}) {
  const { asset, timeline, valuations, bookings } = entry
  const { today } = wealth
  const account = isAccount(asset.category)
  const loan = asset.category === 'kredit'
  const card = asset.category === 'kreditkarte'
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [closeDate, setCloseDate] = useState(today)
  const [dialog, setDialog] = useState<'delete' | 'close' | null>(null)
  const { busy, error, setError, run } = useAction()
  const removal = useAction()

  const points = useMemo(() => {
    const start = [timeline.firstKnown, asset.purchase_date].filter((d): d is string => !!d).sort()[0]
    const end = asset.closed_on && asset.closed_on < today ? asset.closed_on : today
    if (daysBetween(start, end) < 2) return []
    const marks = valuations.map(valuation => valuation.date).filter(day => day >= start && day <= end)
    const dates = [...new Set([...sampleDates(start, end, 140), ...marks])].sort()
    return dates.map(day => ({ date: day, value: timeline.valueAt(day) }))
  }, [timeline, valuations, asset.purchase_date, asset.closed_on, today])

  const saveValue = async (event: React.FormEvent) => {
    event.preventDefault()
    const parsed = parseAmount(amount)
    if (parsed === null) {
      setError('Gib einen Betrag ein, zum Beispiel 1.250,50.')
      return
    }
    if (!account && parsed < 0) {
      setError('Ein Wert unter null geht hier nicht.')
      return
    }
    if (await run(() => wealth.setAssetValues([{ id: asset.id, value: card ? -parsed : parsed }], date || today))) {
      setAmount('')
      onNotice(`Stand vom ${formatDay(date || today)} gespeichert`)
    }
  }

  const gain = asset.purchase_price ? entry.value - asset.purchase_price : null
  const payoffMonths = loan && asset.monthly_payment ? monthsToPayoff(entry.value, asset.interest_rate ?? 0, asset.monthly_payment) : null
  const facts: [string, React.ReactNode][] = []
  if (asset.institution) facts.push([asset.category === 'vorsorge' ? 'Anbieter' : 'Bank', asset.institution])
  if (asset.interest_rate !== null) facts.push(['Zinssatz', formatPercent(asset.interest_rate, 2)])
  if (asset.interest_rate && entry.value !== 0) {
    facts.push([loan || entry.value < 0 ? 'Zinskosten pro Jahr' : 'Zinsen pro Jahr', `etwa ${formatCurrency(Math.abs(entry.value) * (asset.interest_rate / 100))}`])
  }
  if (asset.monthly_payment) facts.push(['Monatsrate', formatCurrency(asset.monthly_payment)])
  if (loan && asset.monthly_payment) {
    facts.push(['Abbezahlt', payoffMonths === null ? 'Rate deckt die Zinsen nicht' : `etwa ${monthLabel(addMonths(today, payoffMonths).slice(0, 7))}`])
  }
  if (asset.maturity_date) facts.push([loan ? 'Zinsbindung bis' : 'Läuft bis', formatDay(asset.maturity_date)])
  if (asset.purchase_date) facts.push(['Gekauft am', formatDay(asset.purchase_date)])
  if (asset.purchase_price) facts.push(['Kaufpreis', formatCurrency(asset.purchase_price)])
  if (gain !== null && !entry.closed) {
    facts.push(['Seit dem Kauf', <Delta key="gain" value={gain} percent={(gain / asset.purchase_price!) * 100} format={formatCurrency} />])
  }
  if (entry.closed && asset.closed_on) facts.push(['Nicht mehr im Bestand seit', formatDay(asset.closed_on)])
  const stale = entry.closed ? null : staleSince(entry, today)

  const Icon = ASSET_ICONS[asset.category]
  const markDays = new Set(valuations.length <= 24 ? valuations.map(valuation => valuation.date) : [])
  const history = [...valuations].sort((a, b) => b.date.localeCompare(a.date))
  const values = points.map(point => point.value)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const pad = Math.max((high - low) * 0.15, 1)

  return (
    <Drawer label={asset.name} onClose={onClose}>
      <div className="flex items-start gap-3 border-b border-theme px-5 py-4">
        <IconTile size={36}><Icon className="h-[18px] w-[18px]" /></IconTile>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-theme-primary">{asset.name}</h2>
          <p className="text-xs text-theme-muted">{ASSET_CATEGORY_LABELS[asset.category]}</p>
        </div>
        <Button small onClick={onEdit}>Bearbeiten</Button>
        <IconButton label="Schließen" onClick={onClose} className="-mr-1.5"><XMarkIcon className="h-5 w-5" /></IconButton>
      </div>

      <div className="space-y-6 px-5 py-5">
        <div>
          <p className="text-xs text-theme-muted">{loan ? 'Restschuld' : card ? 'Offener Betrag' : account ? 'Kontostand' : 'Wert'}</p>
          <p className={`depot-num mt-0.5 text-2xl font-semibold ${loan || (entry.value < 0 && !card) ? 'text-red-400' : 'text-theme-primary'}`}>
            {formatCurrency(card ? -entry.value : entry.value)}
          </p>
          {stale && <p className="mt-1 text-xs text-amber-400">Zuletzt am {formatDay(stale)} aktualisiert</p>}
        </div>

        {points.length > 2 ? (
          <div>
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={points} margin={{ top: 6, right: 6, bottom: 4, left: 6 }}>
                  <defs>
                    <linearGradient id={`wealth-asset-${asset.id}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={LINE} stopOpacity={0.18} />
                      <stop offset="100%" stopColor={LINE} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <YAxis hide domain={[low - pad, high + pad]} />
                  <Tooltip
                    isAnimationActive={false}
                    cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }}
                    content={({ active, payload }) => {
                      const point = payload?.[0]?.payload as { date: string; value: number } | undefined
                      if (!active || !point) return null
                      return (
                        <div className="terminal-glass-strong rounded-xl px-3 py-2 text-xs">
                          <p className="text-theme-secondary">{formatDay(point.date)}</p>
                          <p className="font-medium tabular-nums text-theme-primary">{formatCurrency(card ? -point.value : point.value)}</p>
                        </div>
                      )
                    }}
                  />
                  <Area
                    type="linear"
                    dataKey="value"
                    stroke={LINE}
                    strokeWidth={2}
                    fill={`url(#wealth-asset-${asset.id})`}
                    baseValue={low - pad}
                    isAnimationActive={false}
                    // Nur an eingetragenen Ständen ein Punkt: dort ist der Wert belegt
                    dot={({ key, cx, cy, payload }: { key?: string; cx?: number; cy?: number; payload?: { date: string } }) =>
                      markDays.has(payload?.date ?? '') ? (
                        <circle key={key} cx={cx} cy={cy} r={3} fill={LINE} stroke="var(--color-bg-card)" strokeWidth={1.5} />
                      ) : (
                        <g key={key} />
                      )
                    }
                    activeDot={{ r: 4, stroke: 'var(--color-bg-card)', strokeWidth: 2, fill: LINE }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <div className="flex justify-between text-[11px] tabular-nums text-theme-muted">
              <span>{formatDay(points[0].date)}</span>
              <span>{formatDay(points[points.length - 1].date)}</span>
            </div>
          </div>
        ) : (
          !entry.closed && (
            <p className="rounded-lg bg-theme-secondary px-3 py-2.5 text-xs leading-relaxed text-theme-muted">
              Einen Verlauf gibt es, sobald du einen früheren Stand nachträgst{account ? ' oder Umsätze importierst' : ''}.
            </p>
          )
        )}

        {facts.length > 0 && (
          <dl className="divide-y divide-theme text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-xs text-theme-muted">{label}</dt>
                <dd className="text-right tabular-nums text-theme-primary">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        {account && !entry.closed && (
          <Button onClick={onOpenBookings} className="w-full">
            {bookings.length > 0 ? `${bookings.length.toLocaleString('de-DE')} Buchungen ansehen` : 'Buchungen und Import'}
          </Button>
        )}

        {!entry.closed && (
          <form onSubmit={saveValue} noValidate className="space-y-3">
            <h3 className="text-xs font-semibold text-theme-primary">Stand eintragen</h3>
            <div className="grid grid-cols-2 gap-3">
              <Field label={card ? 'Offener Betrag' : 'Betrag'}>
                {id => <AmountInput id={id} value={amount} onChange={setAmount} placeholder={formatPlain(card ? -entry.value : entry.value)} signed={account && !card} />}
              </Field>
              <Field label="Am">
                {id => <input id={id} type="date" max={today} value={date} onChange={event => setDate(event.target.value)} className={inputClass} />}
              </Field>
            </div>
            {bookings.length > 0 && date < today && (
              <p className="text-[11px] leading-relaxed text-theme-muted">Buchungen nach diesem Tag rechnen wir dazu, bis zum nächsten eingetragenen Stand.</p>
            )}
            <ErrorNote>{error}</ErrorNote>
            <Button type="submit" busy={busy} disabled={!amount.trim()} className="w-full">Stand speichern</Button>
          </form>
        )}

        {history.length > 0 && (
          <div>
            <h3 className="mb-1 text-xs font-semibold text-theme-primary">Eingetragene Stände</h3>
            <ul className="divide-y divide-theme">
              {history.map((valuation, index) => {
                const older = history[index + 1]
                return (
                  <li key={valuation.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className="w-24 shrink-0 text-xs tabular-nums text-theme-muted">{formatDay(valuation.date)}</span>
                    <span className="flex-1 text-right tabular-nums text-theme-primary">{formatCurrency(card ? -valuation.value : valuation.value)}</span>
                    <span className="w-24 shrink-0 text-right text-xs">
                      {older && <Delta value={valuation.value - older.value} format={formatCurrency} inverse={loan} />}
                    </span>
                    {/* Ohne einen einzigen Stand bliebe nur die Summe der Buchungen */}
                    {history.length > 1 ? (
                      <IconButton
                        label={`Stand vom ${formatDay(valuation.date)} löschen`}
                        disabled={removal.busy}
                        onClick={() => removal.run(() => wealth.deleteValuation(valuation.id))}
                        className="-mr-2"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                      </IconButton>
                    ) : (
                      <span className="w-6" />
                    )}
                  </li>
                )
              })}
            </ul>
            <ErrorNote>{removal.error}</ErrorNote>
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-t border-theme pt-5">
          {entry.closed ? (
            <Button small busy={removal.busy} onClick={async () => {
              if (await removal.run(() => wealth.closeAsset(asset.id, null))) onNotice(`„${asset.name}“ zählt wieder mit`)
            }}>
              Wieder aufnehmen
            </Button>
          ) : (
            <Button small onClick={() => setDialog('close')}>{loan ? 'Abbezahlt' : account ? 'Konto aufgelöst' : 'Verkauft oder weg'}</Button>
          )}
          <Button small tone="danger" onClick={() => setDialog('delete')}>Löschen</Button>
        </div>
      </div>

      {dialog === 'close' && (
        <ConfirmDialog
          title={loan ? 'Kredit abbezahlt' : account ? 'Konto aufgelöst' : 'Nicht mehr im Bestand'}
          confirmLabel="Aus dem Vermögen nehmen"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await wealth.closeAsset(asset.id, closeDate || today)
            onNotice(`„${asset.name}“ zählt ab ${formatDay(closeDate || today)} nicht mehr mit`)
            onClose()
          }}
        >
          <p className="mb-4">
            „{asset.name}“ zählt ab diesem Tag nicht mehr zu deinem Vermögen. Der Verlauf davor bleibt erhalten.
            {!loan && !account && ' Trag den Erlös auf dem Konto ein, auf dem er gelandet ist.'}
          </p>
          <Field label="Ab dem">
            {id => <input id={id} type="date" max={today} value={closeDate} onChange={event => setCloseDate(event.target.value)} className={`${inputClass} max-w-[180px]`} />}
          </Field>
        </ConfirmDialog>
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title={`„${asset.name}“ löschen?`}
          confirmLabel="Endgültig löschen"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await wealth.deleteAsset(asset.id)
            onNotice(`„${asset.name}“ gelöscht`)
            onClose()
          }}
        >
          <p>
            {bookings.length > 0 ? `Damit verschwinden auch ${bookings.length.toLocaleString('de-DE')} ${bookings.length === 1 ? 'Buchung' : 'Buchungen'} und der ganze Verlauf.` : 'Damit verschwindet auch der ganze Verlauf.'}{' '}
            Das lässt sich nicht rückgängig machen.
          </p>
          <p className="mt-2">Hast du es nur verkauft oder aufgelöst? Dann nimm es stattdessen aus dem Bestand, so stimmt dein Verlauf weiter.</p>
        </ConfirmDialog>
      )}
    </Drawer>
  )
}
