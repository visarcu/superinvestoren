'use client'

// src/components/tour/ProductTour.tsx
// Interaktive Onboarding-Tour durch die wichtigsten Funktionen des Terminals.
// Status wird in Supabase (profiles.tour_completed) gespeichert.
// localStorage dient als schneller Cache um Supabase-Calls bei jedem Laden zu vermeiden.
//
// Die Tour wechselt die Seite nur nach einem Klick in der Tour-Karte (Weiter,
// Zurück, Punkt) und einmal beim allerersten Start von der Terminal-Startseite
// aus. Beim Laden einer Seite navigiert sie nie. Früher sprang sie dabei jedes
// Mal zum gespeicherten Schritt: Am Schritt "Portfolio" führte das nach
// depot.finclue.de, wo es keine Tour gibt, und von da an landete jede
// Terminal-Seite (auch /profile direkt nach der Zahlung) wieder im Depot.

import { useEffect, useState, useCallback, useRef } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { XMarkIcon } from '@heroicons/react/24/outline'
import { supabase } from '@/lib/supabaseClient'
import {
  TOUR_STEPS, TOUR_LS_COMPLETED, TOUR_LS_STEP, TOUR_LS_ACTIVE, TOUR_START_PATH,
  savedTourStep, tourStepTarget,
} from '@/lib/tourConfig'

const TOOLTIP_W = 320
const TOOLTIP_H = 200
const GAP = 14
// Wie lange nach dem Ziel-Element gesucht wird (30 × 300 ms), z. B. während
// die Aktienseite noch lädt. Danach ruht die Tour bis zum nächsten Seitenwechsel.
const MAX_FIND_TRIES = 30

interface SpotlightRect { top: number; left: number; width: number; height: number }
interface TooltipPos    { top: number; left: number }

export function ProductTour() {
  const router   = useRouter()
  const pathname = usePathname()

  // open: Tour laut Supabase noch nicht abgeschlossen
  const [open, setOpen]           = useState(false)
  const [active, setActive]       = useState(false)
  const [stepIdx, setStepIdx]     = useState(0)
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null)
  const [tooltip, setTooltip]     = useState<TooltipPos | null>(null)
  const [visible, setVisible]     = useState(false)
  const rafRef   = useRef<number | null>(null)
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pathnameRef  = useRef(pathname)
  // Seite, auf die die Tour gerade selbst wechselt (nach einem Klick)
  const pendingRoute = useRef<string | null>(null)

  const step = TOUR_STEPS[stepIdx]

  // Muss vor dem Positionieren laufen: Ein abgeschlossener Seitenwechsel
  // beendet das Warten auf die eigene Navigation, egal wo er gelandet ist.
  useEffect(() => {
    pathnameRef.current = pathname
    pendingRoute.current = null
  }, [pathname])

  // ── Init: Supabase prüfen ob Tour bereits abgeschlossen ────────────────────
  useEffect(() => {
    // Schneller Cache-Check — kein Supabase-Call nötig
    if (localStorage.getItem(TOUR_LS_COMPLETED)) return

    let cancelled = false

    const init = async () => {
      // Eingeloggten User laden
      const { data: { user } } = await supabase.auth.getUser()
      if (!user || cancelled) return

      // Supabase-Status prüfen. Ohne Antwort lieber keine Tour als eine,
      // die sich nicht abschließen lässt.
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('tour_completed')
        .eq('user_id', user.id)
        .single()
      if (cancelled || error || !profile) return

      if (profile.tour_completed) {
        // Tour schon abgeschlossen → localStorage cachen, nie wieder zeigen
        localStorage.setItem(TOUR_LS_COMPLETED, '1')
        return
      }

      // Begonnene Tour am gespeicherten Schritt weiterzeigen, ohne die Seite
      // zu wechseln. Die Karte erscheint, sobald ihr Ziel auf der Seite ist.
      if (localStorage.getItem(TOUR_LS_ACTIVE)) {
        setStepIdx(savedTourStep(localStorage.getItem(TOUR_LS_STEP)))
        setActive(true)
      }
      setOpen(true)
    }

    init()
    return () => { cancelled = true }
  }, [])

  // ── Schritt zeigen; die Seite wechselt nur hier ────────────────────────────
  const showStep = useCallback((next: number) => {
    if (!TOUR_STEPS[next]) return
    setVisible(false)
    setSpotlight(null)
    setTooltip(null)
    localStorage.setItem(TOUR_LS_STEP, String(next))
    setStepIdx(next)

    const target = tourStepTarget(next, pathnameRef.current)
    if (target) {
      pendingRoute.current = target
      router.push(target)
    }
  }, [router])

  // ── Erster Start: nur auf der Startseite des Terminals ─────────────────────
  // Wer woanders ankommt (Profil nach der Zahlung, eine Aktie, Einstellungen),
  // bleibt dort.
  useEffect(() => {
    if (!open || active || pathname !== TOUR_START_PATH) return
    if (localStorage.getItem(TOUR_LS_ACTIVE) || localStorage.getItem(TOUR_LS_COMPLETED)) return

    const timer = setTimeout(() => {
      localStorage.setItem(TOUR_LS_ACTIVE, '1')
      setActive(true)
      showStep(0)
    }, 1200)
    return () => clearTimeout(timer)
  }, [open, active, pathname, showStep])

  // ── Element messen und Spotlight/Tooltip positionieren ────────────────────
  const measureAndPosition = useCallback(() => {
    if (!step || !active) return
    const el = document.querySelector<HTMLElement>(step.selector)
    if (!el) return

    const rect    = el.getBoundingClientRect()
    const PADDING = 6

    // Ziel ist ausgeblendet (Seitenleiste am Handy): Karte mittig, ohne Spotlight
    if (rect.width === 0 && rect.height === 0) {
      setSpotlight(null)
      setTooltip({
        top:  Math.max(16, (window.innerHeight - TOOLTIP_H) / 2),
        left: Math.max(16, (window.innerWidth  - TOOLTIP_W) / 2),
      })
      setVisible(true)
      return
    }

    const spot: SpotlightRect = {
      top:    rect.top    - PADDING,
      left:   rect.left   - PADDING,
      width:  rect.width  + PADDING * 2,
      height: rect.height + PADDING * 2,
    }
    setSpotlight(spot)

    let top = 0, left = 0
    if (step.position === 'bottom') {
      top  = rect.bottom + GAP
      left = rect.left + rect.width / 2 - TOOLTIP_W / 2
    } else if (step.position === 'top') {
      top  = rect.top - TOOLTIP_H - GAP
      left = rect.left + rect.width / 2 - TOOLTIP_W / 2
    } else if (step.position === 'right') {
      top  = rect.top + rect.height / 2 - TOOLTIP_H / 2
      left = rect.right + GAP
    } else {
      top  = rect.top + rect.height / 2 - TOOLTIP_H / 2
      left = rect.left - TOOLTIP_W - GAP
    }

    left = Math.max(16, Math.min(left, window.innerWidth  - TOOLTIP_W - 16))
    top  = Math.max(16, Math.min(top,  window.innerHeight - TOOLTIP_H - 16))

    setTooltip({ top, left })
    setVisible(true)
  }, [step, active])

  // ── Element suchen mit Retry falls Seite noch lädt ────────────────────────
  // Die Karte hängt am Ziel-Element, nicht an einer bestimmten Adresse: Ist es
  // auf der aktuellen Seite nicht vorhanden, bleibt die Tour unsichtbar und
  // wechselt die Seite nicht.
  useEffect(() => {
    if (!active || !step) return

    setVisible(false)
    setSpotlight(null)

    // Eigener Seitenwechsel läuft noch: erst auf der neuen Seite zeigen
    if (pendingRoute.current) return

    let tries = 0
    const tryFind = () => {
      if (document.querySelector(step.selector)) {
        measureAndPosition()
      } else if (++tries < MAX_FIND_TRIES) {
        retryRef.current = setTimeout(tryFind, 300)
      }
    }
    retryRef.current = setTimeout(tryFind, 400)

    return () => { if (retryRef.current) clearTimeout(retryRef.current) }
  }, [active, stepIdx, pathname, measureAndPosition, step])

  // ── Spotlight per RAF nachführen (Scroll/Resize) ───────────────────────────
  useEffect(() => {
    if (!active || !visible) return
    const track = () => {
      measureAndPosition()
      rafRef.current = requestAnimationFrame(track)
    }
    rafRef.current = requestAnimationFrame(track)
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current) }
  }, [active, visible, measureAndPosition])

  // ── Tour abschließen — in Supabase + localStorage speichern ───────────────
  const completeTour = useCallback(async () => {
    // localStorage-Cache setzen
    localStorage.setItem(TOUR_LS_COMPLETED, '1')
    localStorage.removeItem(TOUR_LS_ACTIVE)
    localStorage.removeItem(TOUR_LS_STEP)

    // Sofort UI schließen
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    pendingRoute.current = null
    setOpen(false)
    setActive(false)
    setSpotlight(null)
    setTooltip(null)

    // In Supabase persistieren
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      await supabase
        .from('profiles')
        .update({ tour_completed: true })
        .eq('user_id', user.id)
    }
  }, [])

  const handleNext = useCallback(() => {
    if (stepIdx >= TOUR_STEPS.length - 1) completeTour()
    else showStep(stepIdx + 1)
  }, [stepIdx, completeTour, showStep])

  const handlePrev = useCallback(() => {
    if (stepIdx > 0) showStep(stepIdx - 1)
  }, [stepIdx, showStep])

  if (!active || !step) return null

  return (
    <>
      {/* Overlay mit Spotlight-Ausschnitt */}
      <div className="fixed inset-0 z-[9998] pointer-events-none">
        {spotlight && visible && (
          <svg className="absolute inset-0 w-full h-full" style={{ display: 'block' }}>
            <defs>
              <mask id="tour-spotlight-mask">
                <rect width="100%" height="100%" fill="white" />
                <rect
                  x={spotlight.left} y={spotlight.top}
                  width={spotlight.width} height={spotlight.height}
                  rx="8" fill="black"
                />
              </mask>
            </defs>
            <rect width="100%" height="100%" fill="rgba(0,0,0,0.55)" mask="url(#tour-spotlight-mask)" />
          </svg>
        )}
      </div>

      {/* Highlight-Ring */}
      {spotlight && visible && (
        <div
          className="fixed z-[9999] pointer-events-none rounded-lg"
          style={{
            top: spotlight.top, left: spotlight.left,
            width: spotlight.width, height: spotlight.height,
            boxShadow: '0 0 0 2px #4ade80, 0 0 0 4px rgba(74,222,128,0.2)',
            transition: 'top 0.15s, left 0.15s, width 0.15s, height 0.15s',
          }}
        />
      )}

      {/* Tooltip-Karte */}
      {tooltip && visible && (
        <div
          className="fixed z-[10000] bg-white dark:bg-[#18181b] border border-gray-200 dark:border-white/[0.08] rounded-2xl shadow-2xl"
          style={{ top: tooltip.top, left: tooltip.left, width: TOOLTIP_W, opacity: visible ? 1 : 0, transition: 'opacity 0.2s ease' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 pt-4 pb-0">
            <div className="flex items-center gap-1.5">
              {TOUR_STEPS.map((_, i) => (
                <button
                  key={i}
                  onClick={() => showStep(i)}
                  className="rounded-full transition-all duration-200 focus:outline-none"
                  style={{
                    width:      i === stepIdx ? 16 : 6,
                    height:     6,
                    background: i === stepIdx ? '#4ade80' : i < stepIdx ? 'rgba(74,222,128,0.35)' : 'rgba(156,163,175,0.3)',
                  }}
                />
              ))}
            </div>
            <button
              onClick={completeTour}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors p-0.5 rounded-md hover:bg-gray-100 dark:hover:bg-white/5"
              title="Tour beenden"
            >
              <XMarkIcon className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div className="px-5 pt-3 pb-4">
            <p className="text-[11px] font-semibold text-brand-light uppercase tracking-widest mb-1">
              {stepIdx + 1} / {TOUR_STEPS.length}
            </p>
            <h3 className="text-[15px] font-bold text-gray-900 dark:text-white mb-1.5 leading-snug">
              {step.title}
            </h3>
            <p className="text-[13px] text-gray-500 dark:text-gray-400 leading-relaxed">
              {step.description}
            </p>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between px-5 pb-4">
            <button
              onClick={completeTour}
              className="text-[12px] text-gray-400 hover:text-gray-500 dark:hover:text-gray-300 transition-colors"
            >
              Überspringen
            </button>
            <div className="flex items-center gap-2">
              {stepIdx > 0 && (
                <button
                  onClick={handlePrev}
                  className="text-[13px] px-3 py-1.5 rounded-lg font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
                >
                  ← Zurück
                </button>
              )}
              <button
                onClick={handleNext}
                className="text-[13px] px-4 py-1.5 rounded-lg font-semibold bg-brand hover:bg-green-400 text-black transition-colors"
              >
                {stepIdx === TOUR_STEPS.length - 1 ? 'Fertig 🎉' : 'Weiter →'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
