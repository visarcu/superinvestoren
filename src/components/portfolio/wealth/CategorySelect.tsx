// src/components/portfolio/wealth/CategorySelect.tsx
'use client'

import React from 'react'
import { CASHFLOW_CATEGORIES, type CategoryGroup } from '@/lib/wealth/categories'
import { inputClass } from './ui'

const GROUPS: { key: CategoryGroup; label: string }[] = [
  { key: 'expense', label: 'Ausgaben' },
  { key: 'income', label: 'Einnahmen' },
  { key: 'neutral', label: 'Zählt weder noch' },
]

/** Echtes Auswahlfeld: am Handy öffnet sich die gewohnte Liste des Systems */
export default function CategorySelect({
  id,
  value,
  onChange,
  income,
  emptyLabel,
  label,
  className = inputClass,
  disabled,
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  /** Bei Eingängen stehen die Einnahmen oben */
  income: boolean
  /** Erste Zeile ohne Kategorie, sonst ist die Auswahl Pflicht */
  emptyLabel?: string
  label?: string
  className?: string
  disabled?: boolean
}) {
  const order = income ? [GROUPS[1], GROUPS[0], GROUPS[2]] : GROUPS
  return (
    <select id={id} aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value)} className={className}>
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {order.map(group => (
        <optgroup key={group.key} label={group.label}>
          {CASHFLOW_CATEGORIES.filter(category => category.group === group.key).map(category => (
            <option key={category.key} value={category.key}>{category.label}</option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}
