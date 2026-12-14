// src/components/portfolio/wealth/BookingDialog.tsx
// Buchung, Umbuchung oder Dauerauftrag erfassen und Buchungen ändern.
'use client'

import React, { useState } from 'react'
import type { Wealth } from '@/hooks/useWealth'
import { parseAmount, roundCents, toInput } from '@/lib/wealth/amounts'
import { bookingTitle, categorize, categoryLabel, merchantKey } from '@/lib/wealth/categories'
import { formatDay } from '@/lib/wealth/dates'
import type { QuickBooking } from '@/lib/wealth/quickEntry'
import { INTERVAL_LABELS, type Booking, type RecurringInterval } from '@/lib/wealth/types'
import CategorySelect from './CategorySelect'
import type { WealthEntry, WealthModel } from './model'
import { AmountInput, Button, ConfirmDialog, Dialog, ErrorNote, Field, inputClass, Segmented, useAction } from './ui'

type Kind = 'out' | 'in' | 'transfer'

/** Der letzte eingetragene Stand eines Kontos enthält alles davor schon */
function containedHint(entry: WealthEntry | undefined, date: string): string | null {
  const last = entry?.valuations[entry.valuations.length - 1]
  return last && date < last.date ? `Der Stand vom ${formatDay(last.date)} enthält diese Buchung schon, der heutige Kontostand ändert sich nicht.` : null
}

export default function BookingDialog({
  wealth,
  model,
  booking,
  draft,
  defaultAccount,
  startRecurring = false,
  formatCurrency,
  onClose,
  onSaved,
}: {
  wealth: Wealth
  model: WealthModel
  booking?: Booking
  /** Vorschlag aus der Schnelleingabe */
  draft?: QuickBooking | null
  defaultAccount?: string | null
  startRecurring?: boolean
  formatCurrency: (value: number) => string
  onClose: () => void
  onSaved: (message: string) => void
}) {
  // Eine Buchung auf einem aufgelösten Konto bleibt bearbeitbar
  const accounts = model.accounts.some(entry => entry.asset.id === booking?.asset_id) || !booking
    ? model.accounts
    : [...model.accounts, ...model.entries.filter(entry => entry.asset.id === booking.asset_id)]
  // Ohne gewähltes Konto das Girokonto, dort laufen die meisten Buchungen
  const fallback = (accounts.find(entry => entry.asset.id === defaultAccount) ?? accounts.find(entry => entry.asset.category === 'cash') ?? accounts[0])?.asset.id ?? ''
  const [kind, setKind] = useState<Kind>(() => (draft?.toAccountId ? 'transfer' : (booking?.amount ?? draft?.amount ?? -1) > 0 ? 'in' : 'out'))
  const [accountId, setAccountId] = useState(booking?.asset_id ?? draft?.accountId ?? fallback)
  const [targetId, setTargetId] = useState(draft?.toAccountId ?? accounts.find(entry => entry.asset.id !== fallback)?.asset.id ?? '')
  const [amount, setAmount] = useState(toInput(Math.abs(booking?.amount ?? draft?.amount ?? NaN)))
  const [date, setDate] = useState(booking?.date ?? draft?.date ?? wealth.today)
  const [text, setText] = useState(booking?.description ?? draft?.description ?? '')
  const [category, setCategory] = useState(booking?.category ?? draft?.category ?? '')
  const [categoryTouched, setCategoryTouched] = useState(!!booking?.category)
  const [applyAll, setApplyAll] = useState(false)
  const [repeat, setRepeat] = useState<'' | `${RecurringInterval}`>(startRecurring ? '1' : '')
  const [endDate, setEndDate] = useState('')
  const [touched, setTouched] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { busy, error, setError, run } = useAction()

  const transfer = kind === 'transfer'
  const recurring = !booking && !transfer && repeat !== ''
  const parsed = parseAmount(amount)
  const signed = parsed === null ? null : roundCents(Math.abs(parsed)) * (kind === 'in' ? 1 : -1)
  const account = accounts.find(entry => entry.asset.id === accountId)

  // Solange niemand eine Kategorie gewählt hat, folgt sie der Beschreibung
  const suggested = signed ? categorize({ amount: signed, counterparty: booking?.counterparty ?? text, description: booking ? text : null }, wealth.rules) : null
  const effectiveCategory = categoryTouched ? category : suggested ?? ''

  // Gleicher Empfänger: Kategorie auf alle übertragen
  const key = booking ? merchantKey(booking.counterparty, booking.description) : ''
  const others = key
    ? wealth.bookings.filter(entry => entry.id !== booking!.id && entry.kind !== 'umbuchung' && merchantKey(entry.counterparty, entry.description) === key).length
    : 0
  const categoryChanged = !!booking && effectiveCategory !== '' && effectiveCategory !== (booking.category ?? '')

  const errors = {
    amount: parsed === null || parsed === 0 ? 'Gib einen Betrag ein, zum Beispiel 45,90.' : Math.abs(parsed) > 100_000_000 ? 'Der Betrag ist zu groß.' : null,
    account: !accountId ? 'Wähl ein Konto.' : null,
    target: transfer && (!targetId || targetId === accountId) ? 'Wähl ein anderes Konto.' : null,
    date: !date ? 'Gib ein Datum ein.' : !recurring && date > wealth.today ? 'Das Datum liegt in der Zukunft. Für kommende Buchungen wähl eine Wiederholung.' : null,
    text: recurring && !text.trim() ? 'Gib der Zahlung einen Namen.' : null,
    endDate: recurring && endDate && endDate < date ? 'Das Ende liegt vor dem ersten Termin.' : null,
  }
  const show = (field: keyof typeof errors) => (touched ? errors[field] : null)

  const save = async () => {
    setTouched(true)
    setError(null)
    if (Object.values(errors).some(Boolean) || signed === null) return
    const description = text.trim().slice(0, 120) || null
    const saved = await run(async () => {
      if (transfer) {
        await wealth.addTransfer(accountId, targetId, Math.abs(signed), date, description)
      } else if (recurring) {
        await wealth.addRecurring({
          asset_id: accountId,
          amount: signed,
          description: description!,
          category: effectiveCategory || null,
          interval_months: Number(repeat) as RecurringInterval,
          first_date: date,
          end_date: endDate || null,
        })
      } else {
        const input = { asset_id: accountId, amount: signed, date, description: booking?.counterparty ? text.trim().slice(0, 300) || null : description, category: effectiveCategory || null }
        if (!booking) await wealth.addBooking(input)
        else {
          await wealth.updateBooking(booking.id, input)
          if (applyAll && categoryChanged) await wealth.setCategory({ ...booking, description: input.description }, effectiveCategory, true)
        }
      }
    })
    if (!saved) return
    onSaved(
      transfer
        ? `${formatCurrency(Math.abs(signed))} umgebucht`
        : recurring
          ? `„${description}“ läuft ab jetzt ${INTERVAL_LABELS[Number(repeat) as RecurringInterval]}`
          : booking
            ? 'Buchung gespeichert'
            : `${formatCurrency(Math.abs(signed))} gebucht`,
    )
    onClose()
  }

  const accountOptions = accounts.map(entry => (
    <option key={entry.asset.id} value={entry.asset.id}>{entry.asset.name}</option>
  ))
  const note = recurring ? null : containedHint(account, date) ?? (transfer ? containedHint(accounts.find(entry => entry.asset.id === targetId), date) : null)

  // Eine Umbuchung hat zwei Seiten: ändern hieße beide anfassen, löschen und neu buchen ist klarer
  if (booking?.transfer_id) {
    const partner = wealth.bookings.find(entry => entry.transfer_id === booking.transfer_id && entry.id !== booking.id)
    const nameOf = (id?: string) => model.entries.find(entry => entry.asset.id === id)?.asset.name ?? 'gelöschtes Konto'
    const [source, target] = booking.amount < 0 ? [booking.asset_id, partner?.asset_id] : [partner?.asset_id, booking.asset_id]
    return (
      <>
      <Dialog
        title="Umbuchung"
        subtitle={formatDay(booking.date)}
        onClose={onClose}
        footer={
          <>
            {/* Importierte Buchungen kämen beim nächsten Import zurück, trennen ist hier richtig */}
            <Button
              busy={busy}
              onClick={async () => {
                const own = categorize(booking, wealth.rules)
                if (await run(() => wealth.setCategory(booking, own && own !== 'umbuchung' ? own : booking.amount > 0 ? 'einnahme' : 'sonstiges', false))) {
                  onSaved('Als getrennte Buchungen gespeichert')
                  onClose()
                }
              }}
            >
              Keine Umbuchung
            </Button>
            <Button tone="danger" disabled={busy} onClick={() => setConfirmDelete(true)}>Löschen</Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="depot-num text-2xl font-semibold text-theme-primary">{formatCurrency(Math.abs(booking.amount))}</p>
          <p className="text-sm text-theme-secondary">Von „{nameOf(source)}“ auf „{nameOf(target)}“</p>
          {booking.description && <p className="break-words text-xs text-theme-muted">{booking.description}</p>}
          <p className="text-xs leading-relaxed text-theme-muted">Umbuchungen zählen im Cashflow weder als Einnahme noch als Ausgabe.</p>
          <ErrorNote>{error}</ErrorNote>
        </div>
      </Dialog>
      {confirmDelete && (
        <ConfirmDialog
          title="Umbuchung löschen?"
          confirmLabel="Löschen"
          onClose={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await wealth.deleteBooking(booking)
            onSaved('Umbuchung gelöscht')
            onClose()
          }}
        >
          Beide Seiten werden gelöscht, auch auf dem anderen Konto.
        </ConfirmDialog>
      )}
      </>
    )
  }

  return (
    <>
      <Dialog
        title={booking ? bookingTitle(booking) : startRecurring ? 'Dauerauftrag anlegen' : 'Buchung erfassen'}
        subtitle={booking ? (booking.external_id ? 'Aus dem Kontoauszug importiert' : booking.recurring_id ? 'Aus einem Dauerauftrag' : 'Von Hand erfasst') : undefined}
        onClose={onClose}
        onSubmit={save}
        footer={
          <>
            {booking && <Button tone="danger" disabled={busy} onClick={() => setConfirmDelete(true)} className="mr-auto">Löschen</Button>}
            <Button onClick={onClose} disabled={busy}>Abbrechen</Button>
            <Button type="submit" tone="primary" busy={busy}>{booking ? 'Speichern' : transfer ? 'Umbuchen' : recurring ? 'Anlegen' : 'Buchen'}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Segmented
            label="Art der Buchung"
            value={kind}
            onChange={setKind}
            options={[
              { key: 'out', label: 'Ausgabe' },
              { key: 'in', label: 'Einnahme' },
              ...(!booking && !startRecurring && accounts.length > 1 ? [{ key: 'transfer' as const, label: 'Umbuchung' }] : []),
            ]}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Betrag" error={show('amount')}>
              {id => <AmountInput id={id} value={amount} onChange={setAmount} autoFocus={!draft} />}
            </Field>
            <Field label={recurring ? 'Erster Termin' : 'Datum'} error={show('date')} hint={recurring && date < wealth.today ? 'Vergangene Termine buchen wir gleich mit.' : undefined}>
              {id => <input id={id} type="date" max={recurring ? undefined : wealth.today} value={date} onChange={event => setDate(event.target.value)} className={inputClass} />}
            </Field>
            <Field label={transfer ? 'Von' : 'Konto'} error={show('account')}>
              {id => <select id={id} value={accountId} onChange={event => setAccountId(event.target.value)} className={inputClass}>{accountOptions}</select>}
            </Field>
            {transfer ? (
              <Field label="Auf" error={show('target')}>
                {id => <select id={id} value={targetId} onChange={event => setTargetId(event.target.value)} className={inputClass}>{accountOptions}</select>}
              </Field>
            ) : (
              <Field label="Kategorie" hint={!categoryTouched && effectiveCategory ? 'Aus der Beschreibung erkannt' : undefined}>
                {id => (
                  <CategorySelect
                    id={id}
                    income={kind === 'in'}
                    emptyLabel="Ohne Kategorie"
                    value={effectiveCategory}
                    onChange={next => {
                      setCategory(next)
                      setCategoryTouched(true)
                    }}
                  />
                )}
              </Field>
            )}
          </div>
          <Field label={booking?.counterparty ? 'Verwendungszweck' : recurring ? 'Name' : 'Beschreibung (optional)'} error={show('text')}>
            {id => (
              <input
                id={id}
                type="text"
                value={text}
                maxLength={booking?.counterparty ? 300 : 120}
                onChange={event => setText(event.target.value)}
                placeholder={transfer ? 'Notgroschen' : kind === 'in' ? 'Gehalt' : 'Miete'}
                className={inputClass}
              />
            )}
          </Field>

          {categoryChanged && others > 0 && (
            <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-theme-secondary">
              <input type="checkbox" checked={applyAll} onChange={event => setApplyAll(event.target.checked)} className="mt-0.5 h-4 w-4 accent-teal-500" />
              Auch die {others === 1 ? 'andere Buchung' : `${others} anderen Buchungen`} von „{key}“ als „{categoryLabel(effectiveCategory)}“ führen, ebenso künftige Importe
            </label>
          )}

          {!booking && !transfer && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Wiederholung">
                {id => (
                  <select id={id} value={repeat} onChange={event => setRepeat(event.target.value as typeof repeat)} className={inputClass}>
                    {!startRecurring && <option value="">Einmalig</option>}
                    {([1, 2, 3, 6, 12] as RecurringInterval[]).map(interval => (
                      <option key={interval} value={interval}>{INTERVAL_LABELS[interval]}</option>
                    ))}
                  </select>
                )}
              </Field>
              {recurring && (
                <Field label="Endet am (optional)" error={show('endDate')}>
                  {id => <input id={id} type="date" min={date} value={endDate} onChange={event => setEndDate(event.target.value)} className={inputClass} />}
                </Field>
              )}
            </div>
          )}
          {note && <p className="text-[11px] leading-relaxed text-theme-muted">{note}</p>}
          <ErrorNote>{error}</ErrorNote>
        </div>
      </Dialog>
      {confirmDelete && booking && (
        <ConfirmDialog
          title="Buchung löschen?"
          confirmLabel="Löschen"
          onClose={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await wealth.deleteBooking(booking)
            onSaved('Buchung gelöscht')
            onClose()
          }}
        >
          „{bookingTitle(booking)}“ über {formatCurrency(Math.abs(booking.amount))} vom {formatDay(booking.date)} verschwindet. Der Kontostand wird neu gerechnet.
          {booking.external_id ? ' Importierst du denselben Auszug noch einmal, kommt sie zurück.' : ''}
        </ConfirmDialog>
      )}
    </>
  )
}
