// src/components/stock/StockEarningsCallsClient.tsx
// Tab Quartalszahlen: die Earnings Calls zu den Quartalszahlen mit Transkript und
// KI-Zusammenfassung. Wie die Teile stehen, regelt stock.css nach der Breite neben
// der Seitenleiste:
// - schmal (Handy): untereinander, die Calls als Leiste zum Wischen, darunter ein
//   Umschalter zwischen Zusammenfassung und Transkript (untereinander wäre die
//   Zusammenfassung allein mehrere Bildschirme lang), die Seite scrollt als Ganzes
// - mittel: Calls als Leiste oben, Transkript und Zusammenfassung nebeneinander,
//   jede Spalte scrollt für sich
// - breit: dazu die Calls als Liste links
// Ab mittlerer Breite lässt sich die Zusammenfassung am Griff zwischen den Spalten
// nach links breiter ziehen (Doppelklick: zurück auf Standard). Die Breite bleibt im
// Browser gespeichert, stock.css begrenzt sie, falls das Fenster später schmaler ist.
//
// Die Transkripte kommen aus /api/earnings-transcripts (404 heißt: keine vorhanden),
// die Zusammenfassung erzeugt EarningsSummary über /api/earnings-summary.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowDownTrayIcon, LockClosedIcon, SparklesIcon } from '@heroicons/react/24/outline'
import EarningsSummary from '@/components/EarningsSummary'
import { dateDE } from './format'
import { usePremium } from './usePremium'
import './stock.css'

interface Transcript {
  quarter: number
  year: number
  /** Beginnt mit dem Tag als YYYY-MM-DD, danach kann die Uhrzeit folgen */
  date: string
  content: string
}

type Line =
  | { kind: 'section'; text: string }
  | { kind: 'speaker'; speaker: string; text: string }
  | { kind: 'text'; text: string }

const SPEAKER = /^([A-Za-z\s]+(?:\s[A-Z]\.\s)?[A-Za-z]+):\s(.*)/
const SECTION = /^(Operator|Questions and Answers|Presentation|Conference Call Participants)/

function normalize(row: any): Transcript | null {
  const year = Number(row?.year)
  const quarter = Number(row?.quarter)
  const content = typeof row?.content === 'string' ? row.content : ''
  if (!Number.isFinite(year) || !Number.isFinite(quarter) || !content.trim()) return null
  return { year, quarter, date: typeof row?.date === 'string' ? row.date : '', content }
}

/** Zerlegt das Transkript in Abschnitte, Wortbeiträge mit Namen und Folgeabsätze */
function parseLines(content: string): Line[] {
  const lines: Line[] = []
  for (const raw of content.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const speaker = line.match(SPEAKER)
    if (speaker) lines.push({ kind: 'speaker', speaker: speaker[1].trim(), text: speaker[2] })
    else if (SECTION.test(line)) lines.push({ kind: 'section', text: line })
    else lines.push({ kind: 'text', text: line })
  }
  return lines
}

// Breite der Zusammenfassung, wenn sie am Griff verstellt wurde. Die Grenzen müssen zu
// stock.css passen (.st-eq-grip und die Spalten mit --eq-sum).
const SUMMARY_WIDTH_KEY = 'finclue:earnings-summary-width'
const SUMMARY_MIN = 300
const TRANSCRIPT_MIN = 320
const KEYBOARD_STEP = 40

const keyOf = (t: Transcript) => `${t.year}-Q${t.quarter}`
const labelOf = (t: Transcript) => `Q${t.quarter} ${t.year}`

function Notice({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <section role="status" className="st-card flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3.5 py-3">
      <div className="min-w-0">
        <div className="text-[13px] font-semibold text-theme-primary">{title}</div>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-theme-muted">{text}</p>
      </div>
      {onRetry && <button type="button" className="st-chip" onClick={onRetry}>Erneut versuchen</button>}
    </section>
  )
}

export default function StockEarningsCallsClient({ ticker, name }: { ticker: string; name?: string }) {
  const [transcripts, setTranscripts] = useState<Transcript[]>([])
  const [phase, setPhase] = useState<'loading' | 'ready' | 'empty' | 'failed'>('loading')
  const [reloadKey, setReloadKey] = useState(0)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [showSummary, setShowSummary] = useState(true)
  // Ansicht am Handy; ohne eigene Wahl mit Premium die Zusammenfassung, sonst das Transkript
  const [view, setView] = useState<'summary' | 'transcript' | null>(null)
  const { isPremium, loading: premiumLoading } = usePremium()
  const rootRef = useRef<HTMLDivElement>(null)
  const switchRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const summaryCardRef = useRef<HTMLElement>(null)
  const textCardRef = useRef<HTMLElement>(null)
  // null: Standardbreite aus stock.css
  const [summaryWidth, setSummaryWidth] = useState<number | null>(null)

  useEffect(() => {
    const stored = Number(window.localStorage.getItem(SUMMARY_WIDTH_KEY))
    if (Number.isFinite(stored) && stored >= SUMMARY_MIN) setSummaryWidth(stored)
  }, [])

  // Die Breite geht als CSS-Variable an das Raster. Beim Ziehen direkt, ohne die
  // ganze Seite samt Transkript bei jeder Mausbewegung neu zu rendern.
  const applySummaryWidth = (width: number | null) => {
    const grid = gridRef.current
    if (!grid) return
    if (width == null) grid.style.removeProperty('--eq-sum')
    else grid.style.setProperty('--eq-sum', `${Math.round(width)}px`)
  }

  useEffect(() => { applySummaryWidth(summaryWidth) }, [summaryWidth, phase])

  const saveSummaryWidth = (width: number | null) => {
    const rounded = width == null ? null : Math.round(width)
    setSummaryWidth(rounded)
    applySummaryWidth(rounded)
    try {
      if (rounded == null) window.localStorage.removeItem(SUMMARY_WIDTH_KEY)
      else window.localStorage.setItem(SUMMARY_WIDTH_KEY, String(rounded))
    } catch {
      // Privater Modus ohne Speicher: gilt dann nur bis zum Neuladen
    }
  }

  /** Aktuelle Breite und was zwischen Mindestbreite und Platz fürs Transkript möglich ist */
  const summaryLimits = () => {
    const summary = summaryCardRef.current?.getBoundingClientRect().width ?? 0
    const text = textCardRef.current?.getBoundingClientRect().width ?? 0
    return { current: summary, min: SUMMARY_MIN, max: Math.max(SUMMARY_MIN, summary + text - TRANSCRIPT_MIN) }
  }

  const onGripPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const { current, min, max } = summaryLimits()
    if (!current) return
    event.preventDefault()
    const grip = event.currentTarget
    const startX = event.clientX
    let width = current
    grip.setPointerCapture(event.pointerId)
    gridRef.current?.setAttribute('data-resizing', '')

    // Griff sitzt links an der Zusammenfassung: nach links ziehen macht sie breiter
    const move = (e: PointerEvent) => {
      width = Math.min(max, Math.max(min, current + startX - e.clientX))
      applySummaryWidth(width)
    }
    const end = () => {
      grip.removeEventListener('pointermove', move)
      grip.removeEventListener('pointerup', end)
      grip.removeEventListener('pointercancel', end)
      gridRef.current?.removeAttribute('data-resizing')
      if (Math.abs(width - current) >= 1) saveSummaryWidth(width)
    }
    grip.addEventListener('pointermove', move)
    grip.addEventListener('pointerup', end)
    grip.addEventListener('pointercancel', end)
  }

  const onGripKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const { current, min, max } = summaryLimits()
    if (!current) return
    const step = event.key === 'ArrowLeft' ? KEYBOARD_STEP : -KEYBOARD_STEP
    saveSummaryWidth(Math.min(max, Math.max(min, current + step)))
  }

  useEffect(() => {
    let cancelled = false
    setPhase('loading')
    fetch(`/api/earnings-transcripts?ticker=${encodeURIComponent(ticker)}&limit=20`)
      .then(res => {
        if (res.status === 404) return []
        return res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))
      })
      .then((json: unknown) => {
        if (cancelled) return
        const rows = (Array.isArray(json) ? json : []).map(normalize).filter((t): t is Transcript => t != null)
        setTranscripts(rows)
        setSelectedKey(rows.length > 0 ? keyOf(rows[0]) : null)
        setPhase(rows.length > 0 ? 'ready' : 'empty')
      })
      .catch(() => {
        if (!cancelled) { setTranscripts([]); setPhase('failed') }
      })
    return () => { cancelled = true }
  }, [ticker, reloadKey])

  const selected = transcripts.find(t => keyOf(t) === selectedKey) ?? transcripts[0] ?? null
  const lines = useMemo(() => (selected ? parseLines(selected.content) : []), [selected])

  // Ein anderer Call beginnt oben, nicht an der Stelle, bis zu der man den vorigen gelesen hat
  useEffect(() => {
    textRef.current?.scrollTo({ top: 0 })
    summaryRef.current?.scrollTo({ top: 0 })
  }, [selectedKey])

  const company = name || ticker

  if (phase !== 'ready' || !selected) {
    return (
      <div className="stock-ui st-cq h-full overflow-y-auto">
        <div className="px-4 py-4 sm:px-6">
          {phase === 'failed' ? (
            <Notice
              title="Earnings Calls gerade nicht abrufbar"
              text={`Die Transkripte zu ${company} konnten nicht geladen werden.`}
              onRetry={() => setReloadKey(key => key + 1)}
            />
          ) : phase === 'empty' ? (
            <Notice
              title="Keine Earnings Calls"
              text={`Zu ${company} liegen noch keine Transkripte von Earnings Calls vor.`}
            />
          ) : (
            <section className="st-card flex h-64 items-center justify-center px-4 text-center text-[13px] text-theme-muted">
              Earnings Calls laden
            </section>
          )}
        </div>
      </div>
    )
  }

  const key = keyOf(selected)
  const words = selected.content.split(/\s+/).filter(Boolean).length
  const minutes = Math.max(1, Math.round(words / 150))
  const activeView = view ?? (isPremium ? 'summary' : 'transcript')

  const showView = (next: 'summary' | 'transcript') => {
    // Wer weiter unten umschaltet, beginnt die andere Ansicht an ihrem Anfang
    const root = rootRef.current
    const bar = switchRef.current
    if (root && bar) {
      const offset = bar.getBoundingClientRect().top - root.getBoundingClientRect().top
      if (offset < 0) root.scrollTop += offset - 8
    }
    setView(next)
  }

  const download = () => {
    const blob = new Blob([selected.content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${ticker}_Q${selected.quarter}_${selected.year}_Transkript.txt`
    document.body.appendChild(link)
    link.click()
    link.remove()
    // Safari braucht die Adresse noch, bis der Download begonnen hat
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
  }

  return (
    <div ref={rootRef} className="stock-ui st-cq h-full overflow-y-auto">
      <div ref={gridRef} className="st-eq" data-summary={showSummary ? 'on' : 'off'} data-view={activeView}>
        {/* Calls als Leiste: am Handy und in mittlerer Breite */}
        <div className="st-eq-chips" role="group" aria-label="Earnings Call wählen">
          {transcripts.map(t => (
            <button key={keyOf(t)} type="button" aria-pressed={keyOf(t) === key} onClick={() => setSelectedKey(keyOf(t))}>
              {labelOf(t)}
            </button>
          ))}
        </div>

        {/* Calls als Liste: breit */}
        <nav className="st-card st-eq-card st-eq-list" aria-label="Earnings Calls">
          <div className="st-eq-cardhead flex items-baseline justify-between gap-3">
            <span className="text-[13px] font-semibold text-theme-primary">Earnings Calls</span>
            <span className="st-num text-[11.5px] text-theme-muted">{transcripts.length}</span>
          </div>
          <div className="st-eq-scroll py-1">
            {transcripts.map((t, index) => (
              <button
                key={keyOf(t)}
                type="button"
                className="st-eq-item"
                aria-current={keyOf(t) === key ? 'true' : undefined}
                onClick={() => setSelectedKey(keyOf(t))}
              >
                <span className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold">{labelOf(t)}</span>
                  {index === 0 && (
                    <span className="rounded bg-[var(--color-bg-tertiary)] px-1.5 py-px text-[10.5px] font-medium text-theme-secondary">
                      Aktuell
                    </span>
                  )}
                </span>
                <span className="st-num mt-0.5 block text-[11.5px] text-theme-muted">{dateDE(t.date)}</span>
              </button>
            ))}
          </div>
        </nav>

        {/* Kopf des gewählten Calls */}
        <header className="st-card st-eq-head">
          <div className="min-w-0 flex-[1_1_200px]">
            <h2 className="text-[15px] font-semibold tracking-tight text-theme-primary">{labelOf(selected)} Earnings Call</h2>
            <p className="mt-0.5 text-[12px] text-theme-muted">
              <span className="st-num">{dateDE(selected.date)}</span>
              {' · '}
              <span className="st-num">{words.toLocaleString('de-DE')}</span> Wörter
              {' · '}
              etwa <span className="st-num">{minutes}</span> Min. Lesezeit
            </p>
          </div>
          <div className="flex flex-none items-center gap-2">
            <button
              type="button"
              className="st-chip st-eq-toggle"
              aria-pressed={showSummary}
              onClick={() => setShowSummary(value => !value)}
            >
              <SparklesIcon className="h-3.5 w-3.5" />
              KI-Zusammenfassung
            </button>
            <button type="button" className="st-chip" onClick={download} title="Transkript als Textdatei speichern">
              <ArrowDownTrayIcon className="h-3.5 w-3.5" />
              Download
            </button>
          </div>
        </header>

        {/* Umschalter, nur schmal */}
        <div ref={switchRef} className="st-eq-switch" role="group" aria-label="Ansicht wählen">
          <button type="button" aria-pressed={activeView === 'summary'} onClick={() => showView('summary')}>
            KI-Zusammenfassung
          </button>
          <button type="button" aria-pressed={activeView === 'transcript'} onClick={() => showView('transcript')}>
            Transkript
          </button>
        </div>

        {/* KI-Zusammenfassung: am Handy im Wechsel mit dem Transkript, sonst rechts daneben */}
        {/* Griff zum Verbreitern der Zusammenfassung, sitzt im Spalt links davon (ab mittlerer Breite) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Breite der KI-Zusammenfassung ändern"
          aria-valuemin={SUMMARY_MIN}
          aria-valuenow={summaryWidth ?? undefined}
          tabIndex={0}
          title="Ziehen, um die Zusammenfassung breiter oder schmaler zu machen. Doppelklick: Standardbreite"
          className="st-eq-grip"
          onPointerDown={onGripPointerDown}
          onKeyDown={onGripKeyDown}
          onDoubleClick={() => saveSummaryWidth(null)}
        />

        <aside ref={summaryCardRef} className="st-card st-eq-card st-eq-sum" aria-label="KI-Zusammenfassung">
          <div className="st-eq-cardhead">
            <div className="text-[13px] font-semibold text-theme-primary">KI-Zusammenfassung</div>
            <div className="mt-0.5 text-[11.5px] text-theme-muted">Finclue AI · {labelOf(selected)}</div>
          </div>
          <div ref={summaryRef} className="st-eq-scroll st-eq-body">
            {premiumLoading ? null : isPremium ? (
              // Eigener Schlüssel je Call: Ohne ihn behielte die Komponente die Zusammenfassung
              // des vorigen Calls, wenn für den neuen noch keine im Speicher liegt.
              <EarningsSummary
                key={`${ticker}-${key}`}
                ticker={ticker}
                year={selected.year}
                quarter={selected.quarter}
                content={selected.content}
                minimal
              />
            ) : (
              <div className="flex flex-col items-start gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-theme">
                  <LockClosedIcon className="h-4 w-4 text-theme-muted" />
                </span>
                <p className="text-[13px] font-semibold text-theme-primary">Premium-Funktion</p>
                <p className="text-[12.5px] leading-relaxed text-theme-muted">
                  KI-Zusammenfassungen von Earnings Calls sind nur für Premium-Mitglieder verfügbar: Kennzahlen,
                  Highlights, Herausforderungen und Ausblick auf einen Blick.
                </p>
                <Link href="/pricing" className="st-chip mt-1">
                  <SparklesIcon className="h-3.5 w-3.5" />
                  Premium werden
                </Link>
              </div>
            )}
          </div>
        </aside>

        {/* Transkript */}
        <section ref={textCardRef} className="st-card st-eq-card st-eq-text" aria-label="Transkript">
          <div className="st-eq-cardhead flex flex-wrap items-baseline gap-x-2">
            <span className="text-[13px] font-semibold text-theme-primary">Transkript</span>
            <span className="text-[11.5px] text-theme-muted">im Original, Englisch</span>
          </div>
          <div ref={textRef} className="st-eq-scroll st-eq-body">
            <div className="st-eq-lines">
              {lines.map((line, index) => {
                if (line.kind === 'section') return <h3 key={index} className="st-eq-sec">{line.text}</h3>
                if (line.kind === 'speaker') {
                  return (
                    <div key={index} className="st-eq-say">
                      <b>{line.speaker}</b>
                      <p>{line.text}</p>
                    </div>
                  )
                }
                return <p key={index} className="st-eq-cont">{line.text}</p>
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
