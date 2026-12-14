// src/components/portfolio/wealth/UpdateValuesDialog.tsx
// Alle Stände auf einmal aktualisieren, zum Beispiel einmal im Monat.
'use client'

import React, { useState } from 'react'
import type { Wealth } from '@/hooks/useWealth'
import { formatPlain, parseAmount } from '@/lib/wealth/amounts'
import { formatDay } from '@/lib/wealth/dates'
import { ASSET_CATEGORY_LABELS } from '@/lib/wealth/types'
import { staleSince, type WealthModel } from './model'
import { AmountInput, ASSET_ICONS, Button, Delta, Dialog, ErrorNote, Field, IconTile, inputClass, useAction } from './ui'

export default function UpdateValuesDialog({
  wealth,
  model,
  formatCurrency,
  onClose,
  onSaved,
}: {
  wealth: Wealth
  model: WealthModel
  formatCurrency: (value: number) => string
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [date, setDate] = useState(wealth.today)
  const { busy, error, setError, run } = useAction()

  const rows = model.active.map(entry => {
    // Der offene Betrag einer Kreditkarte wird ohne Minus eingegeben
    const sign = entry.asset.category === 'kreditkarte' ? -1 : 1
    const current = entry.timeline.valueAt(date)
    const text = inputs[entry.asset.id] ?? ''
    const parsed = text.trim() ? parseAmount(text) : null
    return { entry, sign, current, text, invalid: !!text.trim() && parsed === null, next: parsed === null ? null : parsed * sign }
  })
  const changed = rows.filter(row => row.next !== null)

  const save = async () => {
    if (rows.some(row => row.invalid)) {
      setError('Ein Betrag ist nicht lesbar. Schreib ihn zum Beispiel als 1.250,50.')
      return
    }
    if (changed.length === 0) return
    const saved = await run(() => wealth.setAssetValues(changed.map(row => ({ id: row.entry.asset.id, value: row.next! })), date))
    if (!saved) return
    onSaved(changed.length === 1 ? 'Stand gespeichert' : `${changed.length} Stände gespeichert`)
    onClose()
  }

  return (
    <Dialog
      title="Stände aktualisieren"
      subtitle="Leere Felder bleiben, wie sie sind. Depots aktualisieren sich selbst."
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>Abbrechen</Button>
          <Button type="submit" tone="primary" busy={busy} disabled={changed.length === 0 && !rows.some(row => row.invalid)}>
            {changed.length > 1 ? `${changed.length} Stände speichern` : 'Speichern'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Stand vom" className="max-w-[180px]">
          {id => <input id={id} type="date" max={wealth.today} value={date} onChange={event => setDate(event.target.value || wealth.today)} className={inputClass} />}
        </Field>
        <ul className="divide-y divide-theme">
          {rows.map(({ entry, sign, current, text, invalid, next }, index) => {
            const Icon = ASSET_ICONS[entry.asset.category]
            const stale = staleSince(entry, wealth.today)
            return (
              <li key={entry.asset.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <IconTile><Icon className="h-4 w-4" /></IconTile>
                <div className="min-w-[130px] flex-1">
                  <p className="truncate text-sm text-theme-primary">{entry.asset.name}</p>
                  <p className="text-[11px] text-theme-muted">
                    {formatCurrency(current)}
                    {stale ? <span className="text-amber-400"> · zuletzt am {formatDay(stale)}</span> : ` · ${ASSET_CATEGORY_LABELS[entry.asset.category]}`}
                  </p>
                </div>
                <div className="w-full sm:w-40">
                  <AmountInput
                    label={`Neuer Stand von ${entry.asset.name}`}
                    value={text}
                    onChange={value => setInputs(previous => ({ ...previous, [entry.asset.id]: value }))}
                    placeholder={formatPlain(current * sign)}
                    autoFocus={index === 0}
                  />
                  <p className="mt-1 h-4 text-right text-[11px]">
                    {invalid ? (
                      <span className="text-red-400">nicht lesbar</span>
                    ) : next !== null ? (
                      <Delta value={next - current} format={formatCurrency} inverse={entry.asset.category === 'kredit'} />
                    ) : null}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Dialog>
  )
}
