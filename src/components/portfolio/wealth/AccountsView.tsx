// src/components/portfolio/wealth/AccountsView.tsx
// Ansicht "Konten": Salden, Buchungen, Daueraufträge und was bald ansteht.
'use client'

import React, { useMemo, useState } from 'react'
import { ArrowUpTrayIcon, CreditCardIcon, MagnifyingGlassIcon, MicrophoneIcon, PencilSquareIcon, PlusIcon, TrashIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { useSpeechInput } from '@/hooks/useSpeechInput'
import type { Wealth } from '@/hooks/useWealth'
import { detectRecurring, upcomingEntries } from '@/lib/wealth/cashflow'
import { bookingTitle, CASHFLOW_CATEGORIES, categoryOf, merchantKey } from '@/lib/wealth/categories'
import { addDays, addMonths, daysBetween, formatDay, formatDayLong, monthEnd, monthLabel, monthOf } from '@/lib/wealth/dates'
import { parseQuickBooking, type QuickBooking } from '@/lib/wealth/quickEntry'
import { ASSET_CATEGORY_LABELS, INTERVAL_LABELS, type Booking, type RecurringRule } from '@/lib/wealth/types'
import CategorySelect from './CategorySelect'
import { sparkValues, type WealthEntry, type WealthModel } from './model'
import { ASSET_ICONS, Button, Card, CashflowIcon, ConfirmDialog, Delta, EmptyState, IconButton, IconTile, inputClass, Segmented, Sparkline, useAction } from './ui'

const PAGE_SIZE = 50
const HORIZON_DAYS = 45

export interface BookingFilter {
  account: string | null
  /** Schlüssel der Kategorie oder 'ohne' */
  category: string | null
  month: string | null
}

export const NO_FILTER: BookingFilter = { account: null, category: null, month: null }

type Direction = 'all' | 'in' | 'out'

export default function AccountsView({
  wealth,
  model,
  filter,
  onFilter,
  formatCurrency,
  onAddAccount,
  onOpenEntry,
  onBook,
  onOpenBooking,
  onAddRecurring,
  onImport,
  onNotice,
}: {
  wealth: Wealth
  model: WealthModel
  filter: BookingFilter
  onFilter: (filter: BookingFilter) => void
  formatCurrency: (value: number) => string
  onAddAccount: () => void
  onOpenEntry: (id: string) => void
  onBook: (draft?: QuickBooking) => void
  onOpenBooking: (booking: Booking) => void
  onAddRecurring: () => void
  onImport: () => void
  onNotice: (message: string, action?: { label: string; run: () => Promise<unknown> }) => void
}) {
  const { today } = wealth
  const [search, setSearch] = useState('')
  const [direction, setDirection] = useState<Direction>('all')
  const [visible, setVisible] = useState(PAGE_SIZE)

  const accounts = model.accounts
  const accountNames = useMemo(() => new Map(model.entries.map(entry => [entry.asset.id, entry.asset.name])), [model.entries])
  const selected = accounts.find(entry => entry.asset.id === filter.account) ?? null
  const shown = useMemo(() => (selected ? [selected] : accounts), [selected, accounts])
  const balance = shown.reduce((sum, entry) => sum + entry.value, 0)

  const accountIds = useMemo(() => new Set(shown.map(entry => entry.asset.id)), [shown])
  const bookings = useMemo(() => wealth.bookings.filter(booking => accountIds.has(booking.asset_id)), [wealth.bookings, accountIds])
  const uncategorized = useMemo(() => bookings.filter(booking => !booking.category && booking.kind !== 'umbuchung').length, [bookings])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    // "45,90" findet auch den Betrag
    const digits = query.replace(/[^\d,]/g, '')
    return bookings.filter(booking => {
      if (direction === 'in' && booking.amount < 0) return false
      if (direction === 'out' && booking.amount > 0) return false
      if (filter.month && monthOf(booking.date) !== filter.month) return false
      if (filter.category === 'ohne') {
        if (booking.category || booking.kind === 'umbuchung') return false
      } else if (filter.category && categoryOf(booking).key !== filter.category) return false
      if (!query) return true
      const haystack = `${booking.counterparty ?? ''} ${booking.description ?? ''} ${categoryOf(booking).label}`.toLowerCase()
      return haystack.includes(query) || (digits.length > 1 && digits === query && Math.abs(booking.amount).toFixed(2).replace('.', ',').startsWith(digits))
    })
  }, [bookings, search, direction, filter.month, filter.category])

  const days = useMemo(() => {
    const list: { date: string; entries: Booking[] }[] = []
    for (const booking of filtered.slice(0, visible)) {
      const last = list[list.length - 1]
      if (last?.date === booking.date) last.entries.push(booking)
      else list.push({ date: booking.date, entries: [booking] })
    }
    return list
  }, [filtered, visible])

  // Eine Umbuchung heißt nach dem Konto auf der anderen Seite
  const transferSides = useMemo(() => {
    const sides = new Map<string, Booking[]>()
    for (const booking of wealth.bookings) {
      if (booking.transfer_id) sides.set(booking.transfer_id, [...(sides.get(booking.transfer_id) ?? []), booking])
    }
    return sides
  }, [wealth.bookings])
  const transferTitle = (booking: Booking) => {
    if (booking.kind !== 'umbuchung') return null
    const partner = transferSides.get(booking.transfer_id ?? '')?.find(entry => entry.id !== booking.id)
    const name = partner && accountNames.get(partner.asset_id)
    return name ? `${booking.amount < 0 ? 'An' : 'Von'} ${name}` : null
  }

  const recurringRules = useMemo(() => wealth.recurring.filter(rule => accountIds.has(rule.asset_id)), [wealth.recurring, accountIds])
  const recurring = useMemo(() => detectRecurring(bookings, recurringRules, today), [bookings, recurringRules, today])
  const upcoming = useMemo(() => upcomingEntries(recurring, today, addDays(today, HORIZON_DAYS)), [recurring, today])
  const endOfMonth = monthEnd(monthOf(today))
  const forecast = balance + upcoming.filter(entry => entry.date <= endOfMonth).reduce((sum, entry) => sum + entry.item.amount, 0)

  const isFiltered = !!(search.trim() || direction !== 'all' || filter.category || filter.month)
  const change = (next: Partial<BookingFilter>) => {
    setVisible(PAGE_SIZE)
    onFilter({ ...filter, ...next })
  }

  if (accounts.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-theme-primary">Konten</h1>
        <EmptyState
          icon={<CreditCardIcon className="h-5 w-5" />}
          title="Deine Konten, ohne Bankzugang"
          actions={
            <>
              <Button tone="primary" onClick={onImport}><ArrowUpTrayIcon className="h-3.5 w-3.5" />Umsätze importieren</Button>
              <Button onClick={onAddAccount}><PlusIcon className="h-3.5 w-3.5" />Konto anlegen</Button>
            </>
          }
        >
          Lade die Umsatzliste deiner Bank als CSV hoch oder leg ein Konto von Hand an. Daraus entstehen Kontostand, Verlauf und dein Cashflow.
        </EmptyState>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-theme-primary">{selected ? selected.asset.name : 'Konten'}</h1>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className={`depot-num text-[30px] font-semibold leading-none ${balance < -0.005 ? 'text-red-400' : 'text-theme-primary'}`}>{formatCurrency(balance)}</span>
            {upcoming.some(entry => entry.date <= endOfMonth) && (
              <span className="text-sm text-theme-muted">
                voraussichtlich <span className="font-medium tabular-nums text-theme-secondary">{formatCurrency(forecast)}</span> am Monatsende
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onImport}><ArrowUpTrayIcon className="h-3.5 w-3.5" />Umsätze importieren</Button>
          <Button tone="primary" onClick={() => onBook()}><PlusIcon className="h-3.5 w-3.5" />Buchung</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {accounts.map(entry => (
          <AccountCard
            key={entry.asset.id}
            entry={entry}
            today={today}
            selected={selected?.asset.id === entry.asset.id}
            formatCurrency={formatCurrency}
            onSelect={() => change({ account: selected?.asset.id === entry.asset.id ? null : entry.asset.id })}
            onDetails={() => onOpenEntry(entry.asset.id)}
          />
        ))}
        <button
          type="button"
          onClick={onAddAccount}
          className="flex min-h-[104px] items-center justify-center gap-2 rounded-xl border border-dashed border-theme p-4 text-sm text-theme-muted transition-colors hover:bg-theme-hover hover:text-theme-primary"
        >
          <PlusIcon className="h-4 w-4" />
          Konto anlegen
        </button>
      </div>

      <QuickBar wealth={wealth} accounts={shown.length === 1 ? shown : accounts} allAccounts={accounts} selectedId={selected?.asset.id ?? null} formatCurrency={formatCurrency} onEdit={onBook} onNotice={onNotice} />

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
        <Card
          flush
          className="xl:col-span-2"
          title={filter.month ? `Buchungen im ${monthLabel(filter.month)}` : 'Buchungen'}
          subtitle={
            isFiltered
              ? `${filtered.length.toLocaleString('de-DE')} von ${bookings.length.toLocaleString('de-DE')}, zusammen ${formatCurrency(filtered.reduce((sum, booking) => sum + booking.amount, 0))}`
              : `${bookings.length.toLocaleString('de-DE')} ${bookings.length === 1 ? 'Buchung' : 'Buchungen'}`
          }
          action={
            <Segmented
              label="Richtung"
              value={direction}
              onChange={next => {
                setDirection(next)
                setVisible(PAGE_SIZE)
              }}
              options={[{ key: 'all', label: 'Alle' }, { key: 'in', label: 'Eingänge' }, { key: 'out', label: 'Ausgänge' }]}
            />
          }
        >
          {bookings.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-b border-theme px-5 py-3">
              <div className="relative min-w-[180px] flex-1">
                <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-theme-muted" />
                <input
                  type="search"
                  value={search}
                  onChange={event => {
                    setSearch(event.target.value)
                    setVisible(PAGE_SIZE)
                  }}
                  placeholder="Empfänger, Text oder Betrag"
                  aria-label="Buchungen durchsuchen"
                  className={`${inputClass} pl-9`}
                />
              </div>
              <select
                aria-label="Nach Kategorie filtern"
                value={filter.category ?? ''}
                onChange={event => change({ category: event.target.value || null })}
                className={`${inputClass} w-auto max-w-[200px]`}
              >
                <option value="">Alle Kategorien</option>
                {uncategorized > 0 && <option value="ohne">Ohne Kategorie ({uncategorized})</option>}
                {CASHFLOW_CATEGORIES.map(category => <option key={category.key} value={category.key}>{category.label}</option>)}
              </select>
              {filter.month && (
                <button
                  type="button"
                  onClick={() => change({ month: null })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-theme px-2.5 py-2 text-xs text-theme-secondary hover:bg-theme-hover"
                >
                  {monthLabel(filter.month)}
                  <XMarkIcon className="h-3.5 w-3.5" aria-label="Monatsfilter entfernen" />
                </button>
              )}
            </div>
          )}

          {bookings.length === 0 ? (
            <p className="px-5 py-12 text-center text-sm text-theme-muted">
              Noch keine Buchungen. Importier die Umsätze deiner Bank oder tipp oben einfach los.
            </p>
          ) : filtered.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm text-theme-muted">Dazu passt keine Buchung.</p>
              <Button
                small
                className="mt-3"
                onClick={() => {
                  setSearch('')
                  setDirection('all')
                  onFilter({ ...NO_FILTER, account: filter.account })
                }}
              >
                Filter zurücksetzen
              </Button>
            </div>
          ) : (
            <>
              {days.map(day => (
                <div key={day.date}>
                  <div className="flex justify-between bg-theme-secondary px-5 py-1.5 text-[11px] text-theme-muted">
                    <span>{day.date === today ? 'Heute' : day.date === addDays(today, -1) ? 'Gestern' : formatDayLong(day.date, today)}</span>
                  </div>
                  <ul className="divide-y divide-theme">
                    {day.entries.map(booking => (
                      <BookingRow
                        key={booking.id}
                        booking={booking}
                        transferTitle={transferTitle(booking)}
                        accountName={selected ? null : accountNames.get(booking.asset_id) ?? null}
                        wealth={wealth}
                        formatCurrency={formatCurrency}
                        onOpen={() => onOpenBooking(booking)}
                        onNotice={onNotice}
                      />
                    ))}
                  </ul>
                </div>
              ))}
              {filtered.length > visible && (
                <button
                  type="button"
                  onClick={() => setVisible(count => count + PAGE_SIZE * 2)}
                  className="w-full border-t border-theme py-3 text-xs text-theme-secondary transition-colors hover:bg-theme-hover hover:text-theme-primary"
                >
                  Weitere anzeigen ({(filtered.length - visible).toLocaleString('de-DE')})
                </button>
              )}
            </>
          )}
        </Card>

        <div className="space-y-4">
          <Card title="Steht an" subtitle={`Die nächsten ${HORIZON_DAYS} Tage, aus Daueraufträgen und erkannten Mustern`}>
            {upcoming.length === 0 ? (
              <p className="text-xs leading-relaxed text-theme-muted">
                Nichts in Sicht. Wiederkehrende Zahlungen erkennen wir ab drei regelmäßigen Buchungen, oder du legst einen Dauerauftrag an.
              </p>
            ) : (
              <ul className="divide-y divide-theme">
                {upcoming.slice(0, 10).map(({ date, item }) => (
                  <li key={`${item.key}-${date}`} className="flex items-center gap-3 py-2 text-sm">
                    <span className="w-12 shrink-0 text-xs tabular-nums text-theme-muted">{date.slice(8, 10)}.{date.slice(5, 7)}.</span>
                    <span className="min-w-0 flex-1 truncate text-theme-primary">{item.label}</span>
                    <span className={`shrink-0 text-xs tabular-nums ${item.amount > 0 ? 'text-emerald-400' : 'text-theme-secondary'}`}>
                      {item.ruleId ? '' : 'ca. '}{item.amount > 0 ? '+' : '−'}{formatCurrency(Math.abs(item.amount))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <RecurringCard rules={recurringRules} accountNames={accountNames} wealth={wealth} formatCurrency={formatCurrency} onAdd={onAddRecurring} onNotice={onNotice} />
        </div>
      </div>
    </div>
  )
}

function AccountCard({
  entry,
  today,
  selected,
  formatCurrency,
  onSelect,
  onDetails,
}: {
  entry: WealthEntry
  today: string
  selected: boolean
  formatCurrency: (value: number) => string
  onSelect: () => void
  onDetails: () => void
}) {
  const { asset, value } = entry
  const Icon = ASSET_ICONS[asset.category]
  const from = addMonths(today, -3)
  const spark = useMemo(() => sparkValues(entry, from, today, 30), [entry, from, today])
  const moved = spark.length > 1 && Math.max(...spark) - Math.min(...spark) >= 0.005
  const daysLeft = asset.category === 'festgeld' && asset.maturity_date ? daysBetween(today, asset.maturity_date) : null
  return (
    <div className={`relative rounded-xl border bg-theme-card transition-colors ${selected ? 'border-teal-400/50' : 'border-theme'}`}>
      <button type="button" onClick={onSelect} aria-pressed={selected} className="block w-full rounded-xl p-4 text-left transition-colors hover:bg-theme-hover">
        <span className="flex items-center gap-2.5 pr-8">
          <Icon className="h-4 w-4 shrink-0 text-theme-muted" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-theme-primary">{asset.name}</span>
            <span className="block truncate text-[11px] text-theme-muted">
              {[asset.institution, ASSET_CATEGORY_LABELS[asset.category]].filter(Boolean).join(' · ')}
            </span>
          </span>
        </span>
        <span className="mt-3 flex items-end justify-between gap-2">
          <span>
            <span className={`depot-num block text-lg font-semibold ${value < -0.005 ? 'text-red-400' : 'text-theme-primary'}`}>{formatCurrency(value)}</span>
            {daysLeft !== null && (
              <span className={`block text-[11px] ${daysLeft <= 30 ? 'text-amber-400' : 'text-theme-muted'}`}>
                {daysLeft < 0 ? `abgelaufen am ${formatDay(asset.maturity_date!)}` : `läuft bis ${formatDay(asset.maturity_date!)}`}
              </span>
            )}
          </span>
          {moved && <span className="hidden sm:block"><Sparkline values={spark} width={72} /></span>}
        </span>
      </button>
      <IconButton label={`${asset.name}: Details`} onClick={onDetails} className="absolute right-2 top-2">
        <PencilSquareIcon className="h-4 w-4" />
      </IconButton>
    </div>
  )
}

/** Eine Zeile tippen statt ein Formular auszufüllen. Was gebucht wird, steht vorher darunter. */
function QuickBar({
  wealth,
  accounts,
  allAccounts,
  selectedId,
  formatCurrency,
  onEdit,
  onNotice,
}: {
  wealth: Wealth
  accounts: WealthEntry[]
  allAccounts: WealthEntry[]
  selectedId: string | null
  formatCurrency: (value: number) => string
  onEdit: (draft: QuickBooking) => void
  onNotice: (message: string, action?: { label: string; run: () => Promise<unknown> }) => void
}) {
  const [text, setText] = useState('')
  const speech = useSpeechInput(setText)
  const { busy, error, setError, run } = useAction()
  const draft = useMemo(() => {
    const parsed = parseQuickBooking(
      text,
      allAccounts.map(entry => ({ id: entry.asset.id, name: entry.asset.name, category: entry.asset.category })),
      wealth.today,
      wealth.rules,
    )
    if (!parsed) return null
    // Kein Konto genannt: das gewählte, sonst das größte Girokonto
    const fallback = selectedId ?? (accounts.find(entry => entry.asset.category === 'cash') ?? accounts[0]).asset.id
    return { ...parsed, accountId: parsed.accountId ?? fallback }
  }, [text, accounts, allAccounts, selectedId, wealth.today, wealth.rules])
  const nameOf = (id: string | null) => allAccounts.find(entry => entry.asset.id === id)?.asset.name ?? ''

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!draft) {
      if (text.trim()) setError('Ein Betrag fehlt noch, zum Beispiel „45,90 Rewe“.')
      return
    }
    const saved = await run(() =>
      draft.toAccountId
        ? wealth.addTransfer(draft.accountId, draft.toAccountId, draft.amount, draft.date, draft.description === 'Umbuchung' ? null : draft.description)
        : wealth.addBooking({ asset_id: draft.accountId, amount: draft.amount, date: draft.date, description: draft.description || null, category: draft.category }),
    )
    if (!saved) return
    setText('')
    onNotice(draft.toAccountId ? `${formatCurrency(draft.amount)} auf „${nameOf(draft.toAccountId)}“ umgebucht` : `${formatCurrency(Math.abs(draft.amount))} auf „${nameOf(draft.accountId)}“ gebucht`)
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-theme bg-theme-card p-3">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={text}
          onChange={event => {
            setText(event.target.value)
            setError(null)
          }}
          placeholder="Schnell buchen: 45,90 Rewe"
          aria-label="Schnell buchen"
          autoComplete="off"
          maxLength={200}
          className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-theme-primary placeholder:text-theme-muted focus:outline-none"
        />
        {speech.available && (
          <IconButton label={speech.recording ? 'Diktat beenden' : 'Diktieren'} onClick={speech.toggle} className={speech.recording ? '!text-red-400' : ''}>
            <MicrophoneIcon className="h-4 w-4" />
          </IconButton>
        )}
        <Button small type="submit" busy={busy} disabled={!text.trim()}>Buchen</Button>
      </div>
      {draft && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-theme px-2 pt-2 text-xs text-theme-muted">
          {draft.toAccountId ? (
            <span><span className="font-medium tabular-nums text-theme-primary">{formatCurrency(draft.amount)}</span> von „{nameOf(draft.accountId)}“ auf „{nameOf(draft.toAccountId)}“</span>
          ) : (
            <>
              <Delta value={draft.amount} format={formatCurrency} className="font-medium" />
              {draft.description && <span className="text-theme-primary">{draft.description}</span>}
              <span>· {categoryOf({ category: draft.category, amount: draft.amount, kind: 'buchung' }).label}</span>
              <span>· „{nameOf(draft.accountId)}“</span>
            </>
          )}
          <span>· {draft.date === wealth.today ? 'heute' : formatDay(draft.date)}</span>
          <button type="button" onClick={() => { onEdit(draft); setText('') }} className="ml-auto text-theme-secondary underline-offset-2 hover:underline">Anpassen</button>
        </p>
      )}
      {error && <p role="alert" className="mt-2 px-2 text-xs text-red-400">{error}</p>}
    </form>
  )
}

function BookingRow({
  booking,
  transferTitle,
  accountName,
  wealth,
  formatCurrency,
  onOpen,
  onNotice,
}: {
  booking: Booking
  transferTitle: string | null
  accountName: string | null
  wealth: Wealth
  formatCurrency: (value: number) => string
  onOpen: () => void
  onNotice: (message: string, action?: { label: string; run: () => Promise<unknown> }) => void
}) {
  const category = categoryOf(booking)
  const title = transferTitle ?? bookingTitle(booking)
  const transfer = booking.kind === 'umbuchung'
  const details = [transferTitle ? booking.description : booking.counterparty && booking.description && booking.description !== booking.counterparty ? booking.description : null, accountName].filter(Boolean)

  const assign = async (next: string) => {
    if (!next) return
    const key = merchantKey(booking.counterparty, booking.description)
    const others = key ? wealth.bookings.filter(entry => entry.id !== booking.id && entry.kind !== 'umbuchung' && entry.category !== next && merchantKey(entry.counterparty, entry.description) === key).length : 0
    try {
      await wealth.setCategory(booking, next, false)
      if (others > 0) {
        onNotice(`„${title}“ zugeordnet`, {
          label: others === 1 ? 'Auch die andere Buchung' : `Auch die ${others} anderen`,
          run: () => wealth.setCategory(booking, next, true),
        })
      }
    } catch (cause) {
      onNotice(cause instanceof Error ? cause.message : 'Das hat nicht geklappt.')
    }
  }

  return (
    <li className="group relative flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-theme-hover">
      {/* Die ganze Zeile öffnet die Buchung, die Kategorie liegt darüber */}
      <button type="button" onClick={onOpen} aria-label={`${title} öffnen`} className="absolute inset-0 focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-teal-400/50" />
      <IconTile><CashflowIcon category={category.key} /></IconTile>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-theme-primary">{title}</span>
        {(details.length > 0 || (!booking.category && !transfer)) && (
          <span className="block truncate text-[11px] text-theme-muted">
            {!booking.category && !transfer && <span className="text-amber-400 sm:hidden">Ohne Kategorie{details.length > 0 ? ' · ' : ''}</span>}
            {details.join(' · ')}
          </span>
        )}
      </span>
      <span className="relative hidden w-44 shrink-0 sm:block">
        {transfer ? (
          <span className="block truncate px-2 text-xs text-theme-muted">Umbuchung</span>
        ) : (
          <CategorySelect
            label={`Kategorie von ${title}`}
            income={booking.amount > 0}
            emptyLabel={booking.category ? undefined : 'Kategorie wählen'}
            value={booking.category ? category.key : ''}
            onChange={assign}
            className={`w-full cursor-pointer truncate rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs transition-colors hover:border-theme focus:border-theme focus:outline-none ${booking.category ? 'text-theme-muted hover:text-theme-primary' : 'text-amber-400'}`}
          />
        )}
      </span>
      <span className={`w-24 shrink-0 text-right text-sm font-medium tabular-nums ${transfer ? 'text-theme-muted' : booking.amount > 0 ? 'text-emerald-400' : 'text-theme-primary'}`}>
        {booking.amount > 0 ? '+' : '−'}{formatCurrency(Math.abs(booking.amount))}
      </span>
    </li>
  )
}

function RecurringCard({
  rules,
  accountNames,
  wealth,
  formatCurrency,
  onAdd,
  onNotice,
}: {
  rules: RecurringRule[]
  accountNames: Map<string, string>
  wealth: Wealth
  formatCurrency: (value: number) => string
  onAdd: () => void
  onNotice: (message: string) => void
}) {
  const [removing, setRemoving] = useState<RecurringRule | null>(null)
  const active = rules.filter(rule => !rule.end_date || rule.next_date <= rule.end_date)
  return (
    <Card
      title="Daueraufträge"
      subtitle="Buchen sich am Termin von selbst"
      action={<IconButton label="Dauerauftrag anlegen" onClick={onAdd} className="-mr-2 -mt-1"><PlusIcon className="h-4 w-4" /></IconButton>}
    >
      {active.length === 0 ? (
        <p className="text-xs leading-relaxed text-theme-muted">
          Miete, Gehalt oder Sparplan: einmal anlegen, danach bucht sich die Zahlung von selbst. Kommt sie später im Kontoauszug, wird sie nicht doppelt gezählt.
        </p>
      ) : (
        <ul className="divide-y divide-theme">
          {active.map(rule => (
            <li key={rule.id} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-theme-primary">{rule.description}</span>
                <span className="block truncate text-[11px] text-theme-muted">
                  {INTERVAL_LABELS[rule.interval_months]}, nächste am {formatDay(rule.next_date)} · {accountNames.get(rule.asset_id)}
                </span>
              </span>
              <span className={`shrink-0 text-xs tabular-nums ${rule.amount > 0 ? 'text-emerald-400' : 'text-theme-secondary'}`}>
                {rule.amount > 0 ? '+' : '−'}{formatCurrency(Math.abs(rule.amount))}
              </span>
              <IconButton label={`${rule.description} beenden`} onClick={() => setRemoving(rule)} className="-mr-2"><TrashIcon className="h-3.5 w-3.5" /></IconButton>
            </li>
          ))}
        </ul>
      )}
      {removing && (
        <ConfirmDialog
          title="Dauerauftrag beenden?"
          confirmLabel="Beenden"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await wealth.deleteRecurring(removing.id)
            onNotice(`„${removing.description}“ beendet`)
          }}
        >
          „{removing.description}“ bucht sich nicht mehr von selbst. Schon gebuchte Zahlungen bleiben. Bei deiner Bank ändert das nichts.
        </ConfirmDialog>
      )}
    </Card>
  )
}
