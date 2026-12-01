'use client'

// Gemeinsame Bausteine der Skyline-Bühnen (Startseite bei Abend, Depot-Seite bei Tag):
// Schilder an den Türmen, der Hinweis unter dem Zeiger und das verzögerte Laden.

import { forwardRef, useEffect, useState } from 'react'
import { MONO } from '@/components/landing/landingFonts'
import type { SkylineLabel, SkylinePointer } from './engine'

/** dark = Abendstimmung auf dunklem Grund, light = Papiermodell auf hellem Grund */
export type SkylineTheme = 'dark' | 'light'

export interface TipContent {
  title: string
  tag?: string | null
  lines: { text: string; mono?: string; tone?: 'up' | 'down' | 'muted' }[]
}

/** Höhe der Legende unter der Szene auf schmalen Bildschirmen: fest, damit beim Nachladen nichts springt.
 *  multi = mit Investorenwahl (Startseite), single = ein Investor (Investor-Seite). */
export const HUD_HEIGHT = { multi: 'h-[276px]', single: 'h-[226px]' }

export const de = (v: number, digits = 1) => v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

const LABEL = {
  dark: { root: 'border-[#3A3D36] bg-[#0D0E0C]/[0.93] text-[#ECEDE8]', value: 'text-[#9A9C94]', lead: 'bg-[#3A3D36]' },
  light: { root: 'border-[#BFC1B7] bg-[#EDEEE8]/[0.93] text-[#111210]', value: 'text-[#4B4D46]', lead: 'bg-[#BFC1B7]' },
}

/** Schild an einem Turm: Kürzel und Gewicht, mit einer Linie zum Dach */
export function labelFactory(theme: SkylineTheme): () => SkylineLabel {
  const c = LABEL[theme]
  return () => {
    const root = document.createElement('div')
    root.className = `absolute left-0 top-0 whitespace-nowrap rounded-md border px-[7px] py-1 text-[11px] font-semibold leading-none transition-opacity duration-300 will-change-transform ${c.root}`
    root.style.fontFamily = 'var(--font-mono)'
    const name = document.createElement('span')
    const value = document.createElement('span')
    value.className = `ml-1.5 font-normal ${c.value}`
    const lead = document.createElement('span')
    lead.className = `absolute left-1/2 top-full w-px ${c.lead}`
    root.append(name, value, lead)
    return { root, name, value, lead }
  }
}

/** Setzt den Hinweis neben den Zeiger, ohne dass er aus der Bühne ragt */
export function placeTip(el: HTMLElement | null, stage: HTMLElement | null, pointer: SkylinePointer | null) {
  if (!el || !stage || !pointer) return
  const r = stage.getBoundingClientRect()
  let x = pointer.clientX - r.left + 16
  let y = pointer.clientY - r.top + 16
  if (x + el.offsetWidth > r.width - 8) x = pointer.clientX - r.left - el.offsetWidth - 16
  if (y + el.offsetHeight > r.height - 8) y = pointer.clientY - r.top - el.offsetHeight - 16
  el.style.transform = `translate(${Math.max(8, x)}px,${Math.max(8, y)}px)`
}

const TIP = {
  dark: {
    box: 'border-[#3A3D36] bg-[#161814] text-[#ECEDE8] shadow-[0_20px_44px_-20px_rgba(0,0,0,0.55)]',
    tag: 'text-[#9A9C94]',
    line: 'text-[#B4B6AE]',
    mono: 'text-[#ECEDE8]',
    up: 'text-emerald-400',
    down: 'text-red-400',
    muted: 'text-xs text-[#7C7F76]',
  },
  light: {
    box: 'border-[#BFC1B7] bg-[#F6F7F2] text-[#111210] shadow-[0_20px_44px_-20px_rgba(17,18,16,0.35)]',
    tag: 'text-[#4B4D46]',
    line: 'text-[#3A3C36]',
    mono: 'text-[#111210]',
    up: 'text-emerald-700',
    down: 'text-red-700',
    muted: 'text-xs text-[#8A8C84]',
  },
}

/** Hinweis unter dem Zeiger. Die Position setzt die Bühne über placeTip(). */
export const SkylineTip = forwardRef<HTMLDivElement, { tip: TipContent | null; theme: SkylineTheme }>(function SkylineTip({ tip, theme }, ref) {
  const c = TIP[theme]
  return (
    <div
      ref={ref}
      hidden={!tip}
      className={`pointer-events-none absolute left-0 top-0 z-[6] min-w-[190px] max-w-[270px] rounded-xl border px-[13px] py-[11px] text-[13px] leading-[1.45] ${c.box}`}
    >
      {tip && (
        <>
          <div className="flex items-baseline justify-between gap-3.5 text-sm font-semibold">
            {tip.title}
            {tip.tag && (
              <span className={`text-[11px] font-medium ${c.tag}`} style={MONO}>
                {tip.tag}
              </span>
            )}
          </div>
          {tip.lines.map((line, i) => (
            <p key={i} className={`mt-1 ${line.tone ? c[line.tone] : c.line}`}>
              {line.mono && (
                <span className={`tabular-nums ${c.mono}`} style={MONO}>
                  {line.mono}
                </span>
              )}
              {line.text}
            </p>
          ))}
        </>
      )}
    </div>
  )
})

/**
 * Wird true, sobald der Browser Luft hat. Die Bühnen laden erst dann nach:
 * Text und Knöpfe des Hero stehen sofort im HTML, die Szene kommt danach.
 */
export function useIdleReady(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(() => setReady(true), { timeout: 1500 })
      return () => window.cancelIdleCallback(id)
    }
    // Safari kennt requestIdleCallback nicht
    const id = setTimeout(() => setReady(true), 250)
    return () => clearTimeout(id)
  }, [])
  return ready
}
