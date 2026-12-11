// src/components/portfolio/ShareDepotModal.tsx
// Dialog "Depot teilen": öffentlichen Link für ein Depot erstellen, anpassen
// oder abschalten. Der Link zeigt nur Prozentwerte (siehe lib/depotShare).
'use client'

import React, { useEffect, useState } from 'react'
import { ArrowTopRightOnSquareIcon, CheckIcon, ClipboardDocumentIcon, XMarkIcon } from '@heroicons/react/24/outline'
import type { ShareChange } from '@/hooks/useDepotShares'
import { SHARE_TITLE_MAX, sharedDepotPath, type DepotShare } from '@/lib/depotShare'
import { mainSiteHref } from '@/lib/siteHosts'

interface ShareDepotModalProps {
  /** Depot, um das es geht; null = Dialog zu */
  depot: { id: string; name: string } | null
  share: DepotShare | null
  /** Zur Wahl stehende Depots, wenn der Dialog aus "Alle Depots" kommt; ab zwei erscheint die Auswahl */
  choices?: { id: string; name: string; shared: boolean }[]
  onChoose?: (depotId: string) => void
  onSave: (change: ShareChange) => Promise<DepotShare | null>
  onClose: () => void
}

/** Vollständige Adresse der öffentlichen Seite (liegt auf der Hauptseite, nicht auf depot.finclue.de) */
function shareUrl(token: string): string {
  const path = sharedDepotPath(token)
  const href = mainSiteHref(path)
  return /^https?:/.test(href) ? href : `${window.location.origin}${path}`
}

const VISIBLE = ['Positionen mit Namen', 'Gewichtung in Prozent', 'Überschneidung mit Superinvestoren']
const HIDDEN = ['Eurobeträge und Depotwert', 'Stückzahlen und Buchungen', 'Bargeld', 'Dein Name und deine E-Mail-Adresse']

export default function ShareDepotModal({ depot, share, choices, onChoose, onSave, onClose }: ShareDepotModalProps) {
  const [title, setTitle] = useState('')
  const [showPerformance, setShowPerformance] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  // Beim Öffnen: Angaben der bestehenden Freigabe, sonst der Depotname als Vorschlag
  const depotId = depot?.id
  useEffect(() => {
    if (!depotId) return
    setTitle(share ? (share.title ?? '') : (depot?.name ?? ''))
    setShowPerformance(share ? share.showPerformance : true)
    setError(null)
    setCopied(false)
    // Nur beim Öffnen und wenn die Freigabe entsteht oder endet, nicht bei jedem Speichern
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depotId, share?.token])

  useEffect(() => {
    if (!depotId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [depotId, onClose])

  if (!depot) return null

  const url = share ? shareUrl(share.token) : ''
  const pick = choices && choices.length > 1 && onChoose ? choices : null
  const changed = !!share && ((share.title ?? '') !== title.trim() || share.showPerformance !== showPerformance)

  const run = async (change: Omit<ShareChange, 'portfolioId'>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onSave({ portfolioId: depot.id, ...change })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Das hat nicht geklappt. Bitte versuche es noch einmal.')
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Kopieren hat nicht geklappt. Markiere den Link und kopiere ihn von Hand.')
    }
  }

  const disable = () => {
    if (!confirm('Link wirklich abschalten? Er funktioniert dann nicht mehr. Ein neuer Link bekommt eine neue Adresse.')) return
    run({ enabled: false })
  }

  const settings = (
    <div className="space-y-3">
      <div>
        <label htmlFor="share-title" className="mb-1.5 block text-xs text-theme-secondary">
          Überschrift der öffentlichen Seite
        </label>
        <input
          id="share-title"
          type="text"
          value={title}
          onChange={e => setTitle(e.target.value)}
          maxLength={SHARE_TITLE_MAX}
          placeholder="Geteiltes Depot"
          className="w-full rounded-lg border border-theme bg-theme-input px-3 py-2 text-[13px] text-theme-primary focus:border-transparent focus:ring-2 focus:ring-emerald-400/60"
        />
        <p className="mt-1 text-[11px] text-theme-muted">Steht so für jeden sichtbar über dem Depot. Leer heißt die Seite „Geteiltes Depot“.</p>
      </div>
      <label className="flex cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          checked={showPerformance}
          onChange={e => setShowPerformance(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-theme bg-theme-input text-emerald-500 focus:ring-emerald-400/60"
        />
        <span className="text-[13px] text-theme-primary">
          Rendite in Prozent zeigen
          <span className="block text-[11px] text-theme-muted">Gesamtrendite des Depots und Kursgewinn je Position, nie in Euro.</span>
        </span>
      </label>
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="share-heading" className="max-h-full w-full max-w-md overflow-y-auto rounded-xl border border-theme bg-theme-card p-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="share-heading" className="text-sm font-medium text-theme-primary">Depot teilen</h2>
            {!pick && <p className="mt-0.5 truncate text-xs text-theme-muted">{depot.name}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Schließen" className="rounded-lg p-1 text-theme-muted transition-colors hover:bg-theme-hover hover:text-theme-primary">
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Aus "Alle Depots" geöffnet: Ein Link zeigt immer genau ein Depot, also erst wählen */}
        {pick && (
          <div className="mb-4">
            <label htmlFor="share-depot" className="mb-1.5 block text-xs text-theme-secondary">
              Welches Depot?
            </label>
            <select
              id="share-depot"
              value={depot.id}
              onChange={e => onChoose?.(e.target.value)}
              disabled={busy}
              className="w-full rounded-lg border border-theme bg-theme-input px-3 py-2 text-[13px] text-theme-primary focus:border-transparent focus:ring-2 focus:ring-emerald-400/60 disabled:opacity-50"
            >
              {pick.map(choice => (
                <option key={choice.id} value={choice.id}>
                  {choice.name}
                  {choice.shared ? ' (öffentlich)' : ''}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-theme-muted">Ein Link zeigt immer genau ein Depot.</p>
          </div>
        )}

        {share ? (
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs text-emerald-500">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Öffentlich: Jeder mit dem Link kann die Seite sehen
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={url}
                  onFocus={e => e.target.select()}
                  aria-label="Öffentlicher Link"
                  className="min-w-0 flex-1 rounded-lg border border-theme bg-theme-input px-3 py-2 text-[12px] text-theme-primary"
                />
                <button
                  type="button"
                  onClick={copy}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-[13px] font-medium text-white transition-colors hover:bg-emerald-400"
                >
                  {copied ? <CheckIcon className="h-4 w-4" /> : <ClipboardDocumentIcon className="h-4 w-4" />}
                  {copied ? 'Kopiert' : 'Kopieren'}
                </button>
              </div>
              <a
                href={url}
                target="_blank"
                rel="noopener"
                className="mt-2 inline-flex items-center gap-1 text-xs text-theme-secondary underline-offset-4 hover:text-theme-primary hover:underline"
              >
                Seite ansehen
                <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="border-t border-theme pt-4">{settings}</div>

            {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-theme pt-4">
              <button type="button" onClick={disable} disabled={busy} className="text-[13px] text-red-400 transition-colors hover:text-red-300 disabled:opacity-50">
                Link abschalten
              </button>
              <button
                type="button"
                onClick={() => run({ enabled: true, title: title.trim(), showPerformance })}
                disabled={busy || !changed}
                className="rounded-lg border border-theme px-3 py-1.5 text-[13px] font-medium text-theme-primary transition-colors hover:bg-theme-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy ? 'Speichern…' : 'Änderungen speichern'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-[13px] leading-relaxed text-theme-secondary">
              Mit einem öffentlichen Link zeigst du dein Depot als Stadt: jede Position ein Turm, dazu die Liste mit allen Gewichten. Wer den Link hat, kann
              die Seite sehen. Du kannst ihn jederzeit abschalten.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1 text-[11px] font-medium text-theme-primary">Sichtbar</p>
                <ul className="space-y-0.5 text-xs text-theme-secondary">
                  {VISIBLE.map(item => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="mb-1 text-[11px] font-medium text-theme-primary">Nie sichtbar</p>
                <ul className="space-y-0.5 text-xs text-theme-secondary">
                  {HIDDEN.map(item => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="border-t border-theme pt-4">{settings}</div>

            {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</p>}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => run({ enabled: true, title: title.trim(), showPerformance })}
                disabled={busy}
                className="flex-1 rounded-lg bg-emerald-500 py-2 text-[13px] font-medium text-white transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? 'Link wird erstellt…' : 'Öffentlichen Link erstellen'}
              </button>
              <button type="button" onClick={onClose} className="rounded-lg border border-theme px-4 py-2 text-[13px] text-theme-primary transition-colors hover:bg-theme-hover">
                Abbrechen
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
