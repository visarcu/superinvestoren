// src/components/portfolio/wealth/ImportDialog.tsx
// Kontoumsätze aus der CSV-Datei der Bank übernehmen. Gelesen wird im Browser.
'use client'

import React, { useMemo, useRef, useState } from 'react'
import { ArrowUpTrayIcon, CheckIcon, DocumentTextIcon } from '@heroicons/react/24/outline'
import { planImport, type ImportResult, type Wealth } from '@/hooks/useWealth'
import { parseAmount, roundCents, toInput } from '@/lib/wealth/amounts'
import {
  decodeBankFile,
  guessMapping,
  mappingComplete,
  parseBankTable,
  readBankTable,
  type BankField,
  type BankMapping,
  type BankTable,
} from '@/lib/wealth/bankCsv'
import { bookingTitle, categorize, categoryLabel } from '@/lib/wealth/categories'
import { addDays, formatDay } from '@/lib/wealth/dates'
import type { WealthModel } from './model'
import { AmountInput, Button, Delta, Dialog, ErrorNote, Field, inputClass, useAction } from './ui'

const MAX_BYTES = 10 * 1024 * 1024
const NEW_ACCOUNT = 'neu'
const PREVIEW_ROWS = 8
/** Ein so frischer Auszug gibt den heutigen Kontostand vor, ein älterer nur einen früheren */
const FRESH_DAYS = 31

const MAPPING_FIELDS: { key: BankField; label: string }[] = [
  { key: 'date', label: 'Datum' },
  { key: 'amount', label: 'Betrag' },
  { key: 'debit', label: 'Soll (Ausgang)' },
  { key: 'credit', label: 'Haben (Eingang)' },
  { key: 'counterparty', label: 'Empfänger oder Absender' },
  { key: 'description', label: 'Verwendungszweck' },
  { key: 'balance', label: 'Saldo' },
]

const plural = (count: number, one: string, many: string) => `${count.toLocaleString('de-DE')} ${count === 1 ? one : many}`

export default function ImportDialog({
  wealth,
  model,
  defaultAccount,
  formatCurrency,
  onClose,
  onDone,
}: {
  wealth: Wealth
  model: WealthModel
  defaultAccount: string | null
  formatCurrency: (value: number) => string
  onClose: () => void
  onDone: (accountId: string) => void
}) {
  const { today } = wealth
  const accounts = model.accounts
  const [accountId, setAccountId] = useState(defaultAccount ?? (accounts.find(entry => entry.asset.category === 'cash') ?? accounts[0])?.asset.id ?? NEW_ACCOUNT)
  const [newName, setNewName] = useState('Girokonto')
  const [table, setTable] = useState<BankTable | null>(null)
  const [fileName, setFileName] = useState('')
  const [mapping, setMapping] = useState<BankMapping>({})
  const [showMapping, setShowMapping] = useState(false)
  // null: Vorschlag aus der Datei, sonst die Eingabe des Nutzers
  const [balanceText, setBalanceText] = useState<string | null>(null)
  const [balanceDate, setBalanceDate] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<(ImportResult & { accountId: string; accountName: string }) | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const { busy, error, setError, run } = useAction()

  const readFile = async (file: File) => {
    setFileError(null)
    setError(null)
    if (/\.(pdf|xlsx?|numbers)$/i.test(file.name)) {
      setFileError('Wir lesen hier CSV-Dateien. Wähl im Onlinebanking beim Export der Umsätze das Format CSV.')
      return
    }
    if (file.size > MAX_BYTES) {
      setFileError('Die Datei ist größer als 10 MB. Exportier einen kürzeren Zeitraum.')
      return
    }
    try {
      const parsed = readBankTable(decodeBankFile(await file.arrayBuffer()))
      if (!parsed) {
        setFileError('In der Datei haben wir keine Umsätze gefunden. Exportier im Onlinebanking die Umsatzliste deines Kontos als CSV.')
        return
      }
      const guessed = guessMapping(parsed.header)
      setTable(parsed)
      setFileName(file.name)
      setMapping(guessed)
      setShowMapping(!mappingComplete(guessed))
      setBalanceText(null)
      setBalanceDate(null)
    } catch {
      setFileError('Die Datei ließ sich nicht lesen. Exportier sie noch einmal und versuch es erneut.')
    }
  }

  const parsed = useMemo(() => (table && mappingComplete(mapping) ? parseBankTable(table, mapping, today) : null), [table, mapping, today])
  const isNew = accountId === NEW_ACCOUNT
  const entry = accounts.find(candidate => candidate.asset.id === accountId)
  const plan = useMemo(() => (parsed ? planImport(parsed.rows, entry?.bookings ?? []) : null), [parsed, entry])

  const dates = parsed?.rows.map(row => row.date).sort() ?? []
  const income = parsed?.rows.reduce((sum, row) => sum + Math.max(0, row.amount), 0) ?? 0
  const expenses = parsed?.rows.reduce((sum, row) => sum - Math.min(0, row.amount), 0) ?? 0

  const balanceInput = balanceText ?? toInput(parsed?.balance?.value)
  const balanceValue = balanceInput.trim() ? parseAmount(balanceInput) : null
  const balanceDay = balanceDate ?? parsed?.balance?.date ?? today
  const balanceInvalid = !!balanceInput.trim() && balanceValue === null
  const laterMarks = entry?.valuations.filter(valuation => valuation.date > balanceDay) ?? []
  const fresh = balanceDay >= addDays(today, -FRESH_DAYS)
  const unknown = plan ? plan.fresh.filter(row => categorize(row, wealth.rules) === null).length : 0
  const nothingNew = !!plan && plan.fresh.length === 0 && plan.matched.length === 0
  const balanceHelps = balanceValue !== null && (!entry || Math.abs(entry.timeline.valueAt(balanceDay) - balanceValue) >= 0.005)

  const submit = async () => {
    setError(null)
    if (!parsed || !plan) return
    if (balanceInvalid) {
      setError('Der Kontostand ist nicht lesbar. Schreib ihn zum Beispiel als 1.250,50.')
      return
    }
    if (isNew && !newName.trim()) {
      setError('Gib dem neuen Konto einen Namen.')
      return
    }
    setProgress(0)
    await run(async () => {
      let id = accountId
      if (isNew) {
        // Ohne Kontostand beginnt das Konto vor der ersten Buchung bei null
        id = await wealth.createAsset({
          name: newName.trim().slice(0, 60),
          category: 'cash',
          value: balanceValue ?? roundCents(income - expenses),
          institution: null,
          interest_rate: null,
          monthly_payment: null,
          maturity_date: null,
          purchase_price: null,
          purchase_date: null,
        })
        // Scheitert der Import danach, legt ein zweiter Versuch kein zweites Konto an
        setAccountId(id)
      }
      const outcome = await wealth.importBookings(
        id,
        plan,
        balanceValue !== null
          ? { value: balanceValue, date: balanceDay, replaceLater: isNew || (fresh && laterMarks.length > 0) }
          : isNew
            ? { value: roundCents(income - expenses), date: today, replaceLater: false }
            : null,
        setProgress,
      )
      setResult({ ...outcome, accountId: id, accountName: isNew ? newName.trim() : entry!.asset.name })
    })
  }

  if (result) {
    return (
      <Dialog
        title="Umsätze übernommen"
        onClose={onClose}
        footer={<Button tone="primary" onClick={() => { onDone(result.accountId); onClose() }}>Buchungen ansehen</Button>}
      >
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400"><CheckIcon className="h-5 w-5" /></span>
          <ul className="space-y-1 text-sm leading-relaxed text-theme-secondary">
            <li className="font-medium text-theme-primary">{plural(result.added, 'neue Buchung', 'neue Buchungen')} auf „{result.accountName}“</li>
            {result.matched > 0 && <li>{plural(result.matched, 'Buchung', 'Buchungen')} hattest du schon von Hand erfasst, sie sind ergänzt</li>}
            {result.known > 0 && <li>{plural(result.known, 'Zeile war', 'Zeilen waren')} aus einem früheren Import bekannt</li>}
            {result.transfers > 0 && <li>{plural(result.transfers, 'Umbuchung', 'Umbuchungen')} zwischen deinen Konten erkannt</li>}
          </ul>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog
      wide={!!parsed}
      title="Umsätze importieren"
      subtitle="Die Datei bleibt auf deinem Gerät. Gespeichert werden nur die Buchungen."
      onClose={busy ? () => {} : onClose}
      onSubmit={submit}
      footer={
        <>
          {table && !busy && <Button onClick={() => fileInput.current?.click()} className="mr-auto">Andere Datei</Button>}
          <Button onClick={onClose} disabled={busy}>Abbrechen</Button>
          <Button type="submit" tone="primary" busy={busy} disabled={!plan || plan.fresh.length + plan.matched.length + plan.known === 0 || (nothingNew && !balanceHelps)}>
            {busy
              ? `${Math.round(progress * 100)} %`
              : plan && plan.fresh.length > 0
                ? `${plural(plan.fresh.length, 'Buchung', 'Buchungen')} übernehmen`
                : 'Übernehmen'}
          </Button>
        </>
      }
    >
      <input
        ref={fileInput}
        type="file"
        accept=".csv,.txt,text/csv"
        className="hidden"
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) readFile(file)
        }}
      />
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Auf welches Konto?">
            {id => (
              <select id={id} value={accountId} disabled={busy} onChange={event => setAccountId(event.target.value)} className={inputClass}>
                {accounts.map(candidate => <option key={candidate.asset.id} value={candidate.asset.id}>{candidate.asset.name}</option>)}
                <option value={NEW_ACCOUNT}>Neues Konto anlegen</option>
              </select>
            )}
          </Field>
          {isNew && (
            <Field label="Name des Kontos">
              {id => <input id={id} type="text" value={newName} maxLength={60} disabled={busy} onChange={event => setNewName(event.target.value)} className={inputClass} />}
            </Field>
          )}
        </div>

        {!table && (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            onDragOver={event => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => {
              event.preventDefault()
              setDragging(false)
              const file = event.dataTransfer.files[0]
              if (file) readFile(file)
            }}
            className={`flex w-full flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
              dragging ? 'border-teal-400/60 bg-theme-hover' : 'border-theme hover:bg-theme-hover'
            }`}
          >
            <ArrowUpTrayIcon className="h-6 w-6 text-theme-muted" />
            <span className="text-sm font-medium text-theme-primary">CSV-Datei deiner Bank auswählen</span>
            <span className="max-w-sm text-xs leading-relaxed text-theme-muted">
              Im Onlinebanking bei den Umsätzen auf Export und dann CSV. Passt für Sparkasse, Volksbank, DKB, ING, comdirect, Commerzbank, Postbank, N26, Revolut und viele mehr.
            </span>
          </button>
        )}
        <ErrorNote>{fileError}</ErrorNote>

        {table && (
          <div className="flex items-center gap-2 text-xs text-theme-muted">
            <DocumentTextIcon className="h-4 w-4 shrink-0" />
            <span className="truncate">{fileName}</span>
            <button type="button" onClick={() => setShowMapping(open => !open)} aria-expanded={showMapping} className="ml-auto shrink-0 text-theme-secondary underline-offset-2 hover:underline">
              Spalten zuordnen
            </button>
          </div>
        )}

        {table && showMapping && (
          <div className="rounded-xl border border-theme p-4">
            <p className="mb-3 text-xs leading-relaxed text-theme-muted">
              {mappingComplete(mapping) ? 'So haben wir die Spalten verstanden. Korrigier sie, wenn die Vorschau nicht stimmt.' : 'Diese Datei kennen wir noch nicht. Sag uns, in welcher Spalte Datum und Betrag stehen.'}
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {MAPPING_FIELDS.map(field => (
                <Field key={field.key} label={field.label}>
                  {id => (
                    <select
                      id={id}
                      value={mapping[field.key] ?? ''}
                      onChange={event => {
                        const next = { ...mapping }
                        if (event.target.value === '') delete next[field.key]
                        else next[field.key] = Number(event.target.value)
                        setMapping(next)
                      }}
                      className={inputClass}
                    >
                      <option value="">Keine</option>
                      {table.header.map((name, index) => <option key={index} value={index}>{name || `Spalte ${index + 1}`}</option>)}
                    </select>
                  )}
                </Field>
              ))}
            </div>
          </div>
        )}

        {parsed && parsed.rows.length === 0 && (
          <p className="rounded-lg bg-theme-secondary px-3 py-2.5 text-xs text-theme-secondary">Mit dieser Zuordnung finden wir keine Buchung. Prüf oben die Spalten für Datum und Betrag.</p>
        )}

        {parsed && plan && parsed.rows.length > 0 && (
          <>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                ['Zeitraum', `${formatDay(dates[0])} bis ${formatDay(dates[dates.length - 1])}`],
                ['Neu', `${plural(plan.fresh.length, 'Buchung', 'Buchungen')}`],
                ['Eingänge', `+${formatCurrency(income)}`],
                ['Ausgänge', `−${formatCurrency(expenses)}`],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[11px] text-theme-muted">{label}</dt>
                  <dd className="mt-0.5 text-sm font-medium tabular-nums text-theme-primary">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="overflow-hidden rounded-xl border border-theme">
              <table className="w-full table-fixed text-xs">
                <thead className="sr-only"><tr><th>Datum</th><th>Buchung</th><th>Kategorie</th><th>Betrag</th></tr></thead>
                <tbody className="divide-y divide-theme">
                  {parsed.rows.slice(0, PREVIEW_ROWS).map(row => {
                    const category = categorize(row, wealth.rules)
                    return (
                      <tr key={row.externalId}>
                        <td className="w-[84px] px-3 py-2 tabular-nums text-theme-muted">{formatDay(row.date)}</td>
                        <td className="truncate px-1 py-2 text-theme-primary">{bookingTitle(row)}</td>
                        <td className="hidden w-44 truncate px-1 py-2 text-theme-muted sm:table-cell">{category ? categoryLabel(category) : 'Ohne Kategorie'}</td>
                        <td className="w-28 px-3 py-2 text-right"><Delta value={row.amount} format={formatCurrency} className={row.amount < 0 ? '!text-theme-primary' : ''} /></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {parsed.rows.length > PREVIEW_ROWS && (
                <p className="border-t border-theme px-3 py-2 text-[11px] text-theme-muted">und {plural(parsed.rows.length - PREVIEW_ROWS, 'weitere Zeile', 'weitere Zeilen')}</p>
              )}
            </div>

            <ul className="space-y-1 text-xs text-theme-muted">
              {plan.known > 0 && <li>{plan.known === 1 ? 'Eine Zeile ist schon importiert und wird' : `${plan.known.toLocaleString('de-DE')} Zeilen sind schon importiert und werden`} übersprungen.</li>}
              {plan.matched.length > 0 && <li>{plural(plan.matched.length, 'Buchung', 'Buchungen')} hast du schon von Hand oder als Dauerauftrag erfasst. Wir ergänzen das, statt doppelt zu buchen.</li>}
              {parsed.skipped.map(entry => <li key={entry.reason}>{plural(entry.count, 'Zeile', 'Zeilen')} übersprungen: {entry.reason}.</li>)}
              {unknown > 0 && <li>{plural(unknown, 'Buchung', 'Buchungen')} ohne erkannte Kategorie kannst du danach zuordnen.</li>}
            </ul>

            <div className="rounded-xl border border-theme p-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Kontostand (optional)" error={balanceInvalid ? 'Nicht lesbar' : null}>
                  {id => <AmountInput id={id} value={balanceInput} onChange={setBalanceText} signed placeholder="Laut Bank" />}
                </Field>
                <Field label="Am">
                  {id => <input id={id} type="date" max={today} value={balanceDay} onChange={event => setBalanceDate(event.target.value || null)} className={inputClass} />}
                </Field>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-theme-muted">
                {parsed.balance && balanceText === null ? 'Der Kontostand steht in der Datei. ' : !parsed.balance ? 'In der Datei steht kein Kontostand. Trag ihn ein, dann stimmen Stand und Verlauf. ' : ''}
                {balanceValue !== null && laterMarks.length > 0 && !isNew
                  ? fresh
                    ? `Er ersetzt deinen eingetragenen Stand vom ${formatDay(laterMarks[laterMarks.length - 1].date)}.`
                    : 'Dein heutiger Stand bleibt, der Verlauf davor wird genauer.'
                  : balanceValue === null && isNew
                    ? 'Ohne Angabe beginnt das Konto vor der ersten Buchung bei 0 €.'
                    : ''}
              </p>
            </div>
          </>
        )}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Dialog>
  )
}
