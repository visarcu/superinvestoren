// src/components/chart-builder/PresetModal.tsx
// Vorlagen: fertige Kennzahl-Zusammenstellungen für die gewählten Aktien.
// Liegt außerhalb des Kastens mit container-type (sonst wäre position: fixed
// auf ihn bezogen).
'use client'

import React, { useEffect, useRef } from 'react'
import { XMarkIcon } from '@heroicons/react/24/outline'
import { BUILT_IN_PRESETS } from './presets'
import { getMetricDefinition } from './metricRegistry'
import { GRANULARITY_LABEL } from './dataProcessing'
import type { ChartBuilderAction, ChartBuilderPreset } from './types'

const GROUPS: Array<{ key: ChartBuilderPreset['category']; label: string }> = [
  { key: 'valuation', label: 'Bewertung' },
  { key: 'profitability', label: 'Profitabilität' },
  { key: 'financial', label: 'Finanzen' },
]

interface Props {
  isOpen: boolean
  onClose: () => void
  dispatch: React.Dispatch<ChartBuilderAction>
  hasStocks: boolean
  maxMetrics: number
}

export default function PresetModal({ isOpen, onClose, dispatch, hasStocks, maxMetrics }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!isOpen) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div className="stock-ui cmp-modal" onClick={onClose}>
      <div className="cmp-dialog st-card" role="dialog" aria-modal="true" aria-label="Vorlagen" onClick={e => e.stopPropagation()}>
        <header>
          <h2>Vorlagen</h2>
          <button ref={closeRef} type="button" className="cmp-x" aria-label="Schließen" onClick={onClose}>
            <XMarkIcon />
          </button>
        </header>
        {!hasStocks && <p className="cmp-hint" style={{ margin: '-4px 16px 8px' }}>Zuerst eine Aktie wählen, dann eine Vorlage.</p>}
        <div className="cmp-presets">
          {GROUPS.map(group => (
            <div key={group.key} style={{ marginBottom: 6 }}>
              <div className="cmp-hint" style={{ margin: '6px 8px 2px', fontWeight: 600 }}>{group.label}</div>
              {BUILT_IN_PRESETS.filter(p => p.category === group.key).map(preset => {
                const tooMany = preset.metrics.length > maxMetrics
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="cmp-preset"
                    disabled={!hasStocks || tooMany}
                    onClick={() => { dispatch({ type: 'LOAD_PRESET', preset }); onClose() }}
                  >
                    <b>{preset.name}</b>
                    <span>{preset.description}</span>
                    <em>
                      {preset.metrics.map(k => getMetricDefinition(k)?.label ?? k).join(' · ')}
                      {preset.granularity ? ` · ${GRANULARITY_LABEL[preset.granularity]}` : ''}
                      {tooMany ? ' · mit Premium' : ''}
                    </em>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
