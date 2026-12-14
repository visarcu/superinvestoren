// src/components/portfolio/wealth/AssetDialog.tsx
// Vermögenswert, Konto oder Kredit anlegen und bearbeiten.
'use client'

import React, { useMemo, useState } from 'react'
import { MicrophoneIcon } from '@heroicons/react/24/outline'
import { useSpeechInput } from '@/hooks/useSpeechInput'
import type { AssetInput, Wealth } from '@/hooks/useWealth'
import { parseAmount, toInput } from '@/lib/wealth/amounts'
import { addMonths, monthLabel } from '@/lib/wealth/dates'
import { parseQuickAsset } from '@/lib/wealth/quickEntry'
import { ACCOUNT_CATEGORIES, ASSET_CATEGORIES, ASSET_CATEGORY_LABELS, isAccount, type AssetCategory } from '@/lib/wealth/types'
import { monthsToPayoff } from '@/lib/wealth/valuation'
import type { WealthEntry } from './model'
import { AmountInput, ASSET_ICONS, Button, Dialog, ErrorNote, Field, IconButton, inputClass, useAction } from './ui'

const NAME_EXAMPLES: Record<AssetCategory, string> = {
  cash: 'Girokonto',
  tagesgeld: 'Tagesgeld',
  festgeld: 'Festgeld 12 Monate',
  kreditkarte: 'Visa-Karte',
  depot_extern: 'Depot bei der Hausbank',
  vorsorge: 'Riester-Vertrag',
  immobilie: 'Eigentumswohnung',
  fahrzeug: 'Auto',
  krypto: 'Bitcoin',
  edelmetall: 'Goldmünzen',
  sonstiges: 'Uhrensammlung',
  kredit: 'Baufinanzierung',
}

/** Kategorien, bei denen Kaufpreis und Kaufdatum etwas aussagen */
const BOUGHT: AssetCategory[] = ['immobilie', 'fahrzeug', 'krypto', 'edelmetall', 'sonstiges', 'depot_extern']

export default function AssetDialog({
  wealth,
  entry,
  accountsOnly = false,
  onClose,
  onSaved,
}: {
  wealth: Wealth
  /** Vorhandener Eintrag, sonst wird neu angelegt */
  entry?: WealthEntry
  /** Von der Seite "Konten" aus: nur Konto-Arten anbieten */
  accountsOnly?: boolean
  onClose: () => void
  onSaved: (message: string, assetId: string) => void
}) {
  const asset = entry?.asset
  const [quick, setQuick] = useState('')
  const [category, setCategory] = useState<AssetCategory>(asset?.category ?? 'cash')
  const [name, setName] = useState(asset?.name ?? '')
  const [initialValue] = useState(() =>
    entry ? toInput(Math.round((entry.asset.category === 'kreditkarte' ? -entry.value : entry.value) * 100) / 100) : '',
  )
  const [value, setValue] = useState(initialValue)
  const [institution, setInstitution] = useState(asset?.institution ?? '')
  const [rate, setRate] = useState(toInput(asset?.interest_rate))
  const [payment, setPayment] = useState(toInput(asset?.monthly_payment))
  const [maturity, setMaturity] = useState(asset?.maturity_date ?? '')
  const [purchasePrice, setPurchasePrice] = useState(toInput(asset?.purchase_price))
  const [purchaseDate, setPurchaseDate] = useState(asset?.purchase_date ?? '')
  const [touched, setTouched] = useState(false)
  const { busy, error, setError, run } = useAction()

  const applyQuick = (text: string) => {
    setQuick(text)
    const parsed = parseQuickAsset(text)
    if (!parsed) return
    setName(parsed.name)
    setValue(toInput(parsed.value))
    if (!accountsOnly || isAccount(parsed.category)) setCategory(parsed.category)
  }
  const speech = useSpeechInput(applyQuick)

  const account = isAccount(category)
  const loan = category === 'kredit'
  const card = category === 'kreditkarte'
  const amount = parseAmount(value)
  const rateValue = rate.trim() ? parseAmount(rate) : null
  const paymentValue = payment.trim() ? parseAmount(payment) : null
  const priceValue = purchasePrice.trim() ? parseAmount(purchasePrice) : null

  const errors = {
    name: !name.trim() ? 'Gib einen Namen ein.' : null,
    value:
      amount === null
        ? 'Gib einen Betrag ein, zum Beispiel 1.250,50.'
        : !account && amount < 0
          ? loan
            ? 'Gib die Restschuld ohne Minus ein.'
            : 'Ein Wert unter null geht hier nicht. Schulden trägst du als Kredit ein.'
          : Math.abs(amount) > 1_000_000_000
            ? 'Der Betrag ist zu groß.'
            : null,
    rate: rate.trim() && (rateValue === null || rateValue < 0 || rateValue > 100) ? 'Gib einen Zinssatz zwischen 0 und 100 ein.' : null,
    payment: payment.trim() && (paymentValue === null || paymentValue < 0) ? 'Gib die Rate als Betrag ein.' : null,
    price: purchasePrice.trim() && (priceValue === null || priceValue < 0) ? 'Gib den Kaufpreis als Betrag ein.' : null,
    purchaseDate: purchaseDate && purchaseDate > wealth.today ? 'Das Kaufdatum liegt in der Zukunft.' : null,
  }
  const invalid = Object.values(errors).some(Boolean)
  const show = (key: keyof typeof errors) => (touched ? errors[key] : null)

  const payoff = useMemo(() => {
    if (!loan || !amount || !paymentValue) return null
    const months = monthsToPayoff(amount, rateValue ?? 0, paymentValue)
    if (months === null) return 'Die Rate deckt die Zinsen nicht, die Schuld würde wachsen.'
    const years = months / 12
    const duration = months < 24 ? `${months} Monaten` : `${years.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Jahren`
    return `Damit ist der Kredit in etwa ${duration} abbezahlt (${monthLabel(addMonths(wealth.today, months).slice(0, 7))}).`
  }, [loan, amount, paymentValue, rateValue, wealth.today])

  const save = async () => {
    setTouched(true)
    setError(null)
    if (invalid || amount === null) return
    const bought = BOUGHT.includes(category)
    const input: AssetInput = {
      name: name.trim().slice(0, 60),
      category,
      value: card ? -amount : amount,
      institution: institution.trim().slice(0, 60) || null,
      interest_rate: account || loan ? rateValue : null,
      monthly_payment: loan ? paymentValue : null,
      maturity_date: category === 'festgeld' || loan ? maturity || null : null,
      purchase_price: bought ? priceValue : null,
      purchase_date: bought ? purchaseDate || null : null,
    }
    let id = asset?.id ?? ''
    const saved = await run(async () => {
      if (asset) await wealth.updateAsset(asset.id, input, value !== initialValue || category !== asset.category)
      else id = await wealth.createAsset(input)
    })
    if (!saved) return
    onSaved(asset ? `„${input.name}“ gespeichert` : `„${input.name}“ angelegt`, id)
    onClose()
  }

  const choices = accountsOnly ? ACCOUNT_CATEGORIES : ASSET_CATEGORIES
  const valueLabel = loan ? 'Restschuld heute' : card ? 'Offener Betrag' : account ? 'Kontostand heute' : 'Wert heute'

  return (
    <Dialog
      title={asset ? `${asset.name} bearbeiten` : accountsOnly ? 'Konto anlegen' : 'Vermögenswert eintragen'}
      subtitle={asset ? undefined : 'Nur du siehst diese Angaben.'}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>Abbrechen</Button>
          <Button type="submit" tone="primary" busy={busy}>{asset ? 'Speichern' : 'Anlegen'}</Button>
        </>
      }
    >
      <div className="space-y-5">
        {!asset && (
          <Field label="In einem Satz" hint="Füllt die Felder darunter aus. Du kannst auch gleich dort anfangen.">
            {id => (
              <div className="relative">
                <input
                  id={id}
                  type="text"
                  value={quick}
                  onChange={event => applyQuick(event.target.value)}
                  placeholder={accountsOnly ? 'Tagesgeld ING 5.000' : 'Wohnung in Köln 320k'}
                  autoComplete="off"
                  maxLength={200}
                  data-autofocus
                  className={`${inputClass} ${speech.available ? 'pr-10' : ''}`}
                />
                {speech.available && (
                  <IconButton
                    label={speech.recording ? 'Diktat beenden' : 'Diktieren'}
                    onClick={speech.toggle}
                    className={`absolute inset-y-0 right-1 my-auto ${speech.recording ? '!text-red-400' : ''}`}
                  >
                    <MicrophoneIcon className="h-4 w-4" />
                  </IconButton>
                )}
              </div>
            )}
          </Field>
        )}

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-theme-secondary">Art</legend>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {choices.map(key => {
              const Icon = ASSET_ICONS[key]
              const selected = category === key
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setCategory(key)}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                    selected ? 'border-teal-400/50 bg-theme-hover text-theme-primary' : 'border-theme text-theme-secondary hover:bg-theme-hover'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${selected ? 'text-teal-300' : 'text-theme-muted'}`} />
                  <span className="truncate">{ASSET_CATEGORY_LABELS[key]}</span>
                </button>
              )
            })}
          </div>
        </fieldset>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Name" error={show('name')}>
            {id => (
              <input id={id} type="text" value={name} onChange={event => setName(event.target.value)} maxLength={60} placeholder={NAME_EXAMPLES[category]} className={inputClass} />
            )}
          </Field>
          <Field
            label={valueLabel}
            error={show('value')}
            hint={card ? 'Was du der Bank schuldest, ohne Minus.' : undefined}
          >
            {id => <AmountInput id={id} value={value} onChange={setValue} signed={account && !card} />}
          </Field>

          {(account || loan || category === 'vorsorge' || category === 'depot_extern') && (
            <Field label={category === 'vorsorge' ? 'Anbieter (optional)' : 'Bank (optional)'}>
              {id => (
                <input id={id} type="text" value={institution} onChange={event => setInstitution(event.target.value)} maxLength={60} className={inputClass} />
              )}
            </Field>
          )}
          {(account || loan) && (
            <Field label={card ? 'Sollzins pro Jahr (optional)' : 'Zinssatz pro Jahr (optional)'} error={show('rate')}>
              {id => <AmountInput id={id} value={rate} onChange={setRate} suffix="%" placeholder="0" />}
            </Field>
          )}
          {loan && (
            <Field label="Rate pro Monat (optional)" error={show('payment')} hint="Damit läuft die Restschuld von selbst weiter nach unten.">
              {id => <AmountInput id={id} value={payment} onChange={setPayment} />}
            </Field>
          )}
          {(category === 'festgeld' || loan) && (
            <Field label={loan ? 'Zinsbindung bis (optional)' : 'Läuft bis (optional)'}>
              {id => <input id={id} type="date" value={maturity} onChange={event => setMaturity(event.target.value)} className={inputClass} />}
            </Field>
          )}
          {BOUGHT.includes(category) && (
            <>
              <Field label="Kaufpreis (optional)" error={show('price')}>
                {id => <AmountInput id={id} value={purchasePrice} onChange={setPurchasePrice} />}
              </Field>
              <Field label="Gekauft am (optional)" error={show('purchaseDate')} hint="Davor zählt der Wert nicht zu deinem Vermögen.">
                {id => <input id={id} type="date" max={wealth.today} value={purchaseDate} onChange={event => setPurchaseDate(event.target.value)} className={inputClass} />}
              </Field>
            </>
          )}
        </div>
        {payoff && <p className="text-xs text-theme-muted">{payoff}</p>}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Dialog>
  )
}
