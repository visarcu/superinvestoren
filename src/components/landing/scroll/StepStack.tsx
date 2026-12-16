'use client'

// Die drei Schritte der Startseite als Kartenstapel (Entwurf). Ab lg haftet die Bühne am
// Bildrand: Der Text links wechselt, rechts schiebt sich die nächste Karte von unten über
// die vorige, die dabei ein Stück nach hinten rückt. Darunter (und bei "weniger Bewegung")
// stehen die Schritte einfach untereinander, wie auf der Startseite.
//
// Die Karten selbst kommen fertig vom Server (echte Daten), hier wird nur bewegt.

import { useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRightIcon } from '@heroicons/react/24/outline'
import { DISPLAY, MONO } from '@/components/landing/landingFonts'
import QuarterMark from '@/components/landing/QuarterMark'
import { clamp01, ease, useScrollProgress } from './useScrollProgress'

export interface StepItem {
  n: number
  label: string
  title: string
  text: string
  href: string
  linkLabel: string
  visual: React.ReactNode
}

/** Jeder Schritt ruht eine Weile (HOLD), dann schiebt sich der nächste darüber (MOVE) */
const HOLD = 0.62
const MOVE = 0.38

/** Stelle im Stapel: 0 = erster Schritt liegt oben, 1,5 = der dritte ist halb darübergeschoben */
function stackAt(p: number, n: number): number {
  let x = p * (n * HOLD + (n - 1) * MOVE)
  for (let i = 0; i < n; i++) {
    if (x <= HOLD) return i
    x -= HOLD
    if (i < n - 1) {
      if (x < MOVE) return i + ease(x / MOVE)
      x -= MOVE
    }
  }
  return n - 1
}

export default function StepStack({ steps }: { steps: StepItem[] }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const texts = useRef<(HTMLDivElement | null)[]>([])
  const cards = useRef<(HTMLDivElement | null)[]>([])
  const veils = useRef<(HTMLDivElement | null)[]>([])
  const [active, setActive] = useState(0)

  useScrollProgress(wrapRef, p => {
    const pinned = matchMedia('(min-width: 1024px)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const f = pinned ? stackAt(p, steps.length) : 0
    // Höhe der Karte, die gerade oben liegt: Frühere Karten werden darauf gekürzt, damit unter
    // einer kürzeren Karte nichts hervorschaut
    const topIndex = Math.min(steps.length - 1, Math.floor(f + 0.35))
    const topHeight = cards.current[topIndex]?.offsetHeight ?? 0
    steps.forEach((_, i) => {
      const text = texts.current[i]
      const cardEl = cards.current[i]
      const veil = veils.current[i]
      if (!text || !cardEl || !veil) return
      if (!pinned) {
        // Nur die bewegten Eigenschaften zurücknehmen; die Reihenfolge (order) bleibt stehen
        for (const el of [text, cardEl, veil]) {
          for (const prop of ['opacity', 'transform', 'visibility', 'z-index', 'clip-path']) el.style.removeProperty(prop)
        }
        return
      }
      const d = f - i
      const near = 1 - Math.min(1, Math.abs(d) * 2.3)
      text.style.opacity = near.toFixed(3)
      text.style.transform = `translate3d(0, ${(-d * 46).toFixed(1)}px, 0)`
      text.style.visibility = near < 0.01 ? 'hidden' : 'visible'

      const waiting = clamp01(-d) // 1 = wartet unter dem Bildrand, 0 = liegt oben
      const behind = Math.min(2, Math.max(0, d)) // wie viele Karten schon darüber liegen
      cardEl.style.zIndex = String(10 + i)
      cardEl.style.visibility = waiting >= 1 ? 'hidden' : 'visible'
      cardEl.style.transform = `translate3d(0, calc(${(waiting * 104).toFixed(2)}vh - ${(behind * 20).toFixed(1)}px), 0) scale(${(1 - behind * 0.04).toFixed(4)})`
      const excess = behind > 0.55 ? Math.max(0, cardEl.offsetHeight - topHeight) : 0
      cardEl.style.clipPath = excess > 0 ? `inset(0 0 ${excess + 8}px 0 round 16px)` : ''
      // Was hinten liegt, verblasst zum Papier hin
      veil.style.opacity = (Math.min(1, behind) * 0.42 + Math.max(0, behind - 1) * 0.26).toFixed(3)
    })
    setActive(Math.round(f))
  })

  return (
    <div ref={wrapRef} className="lg:h-[250vh] motion-reduce:lg:h-auto">
      <div className="lg:sticky lg:top-16 lg:flex lg:h-[calc(100svh-4rem)] lg:items-center motion-reduce:lg:static motion-reduce:lg:h-auto">
        <div className="mx-auto w-full max-w-6xl px-4 pb-24 sm:px-6 lg:px-8 lg:pb-0">
          <div className="grid grid-cols-1 gap-y-10 lg:grid-cols-5 lg:items-center lg:gap-x-14 motion-reduce:lg:gap-y-24">
            {steps.map((s, i) => (
              <div
                key={`text-${s.n}`}
                ref={el => {
                  texts.current[i] = el
                }}
                style={{ order: i * 2 }}
                className={`lg:col-span-2 lg:col-start-1 lg:row-start-1 motion-reduce:lg:row-auto ${i > 0 ? 'mt-14 lg:mt-0' : ''}`}
              >
                <div className="flex items-center gap-3 text-[15px] text-[#4B4D46]">
                  <QuarterMark filled={s.n} size={22} light />
                  {s.label}
                </div>
                <h3 className="mt-4 text-3xl font-semibold leading-[1.08] tracking-[-0.02em] text-[#111210] md:text-4xl lg:text-[2.6rem]" style={DISPLAY}>
                  {s.title}
                </h3>
                <p className="mt-4 text-[17px] leading-relaxed text-[#3A3C36]">{s.text}</p>
                <Link href={s.href} className="mt-6 inline-flex items-center gap-1.5 font-medium text-[#111210] underline-offset-4 hover:underline">
                  {s.linkLabel}
                  <ArrowRightIcon className="h-4 w-4" />
                </Link>
              </div>
            ))}
            {steps.map((s, i) => (
              <div
                key={`card-${s.n}`}
                ref={el => {
                  cards.current[i] = el
                }}
                style={{ order: i * 2 + 1 }}
                className="relative min-w-0 origin-top will-change-transform lg:col-span-3 lg:col-start-3 lg:row-start-1 lg:self-start motion-reduce:lg:row-auto"
              >
                {s.visual}
                <div
                  ref={el => {
                    veils.current[i] = el
                  }}
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-2xl bg-[#EDEEE8] opacity-0"
                />
              </div>
            ))}
          </div>

          {/* Stand im Stapel: nur dort, wo die Bühne haftet */}
          <div aria-hidden className="mt-10 hidden items-center gap-3 text-xs text-[#4B4D46] lg:flex motion-reduce:lg:hidden" style={MONO}>
            <span className="tabular-nums">
              {active + 1} / {steps.length}
            </span>
            <span className="flex gap-1.5">
              {steps.map((s, i) => (
                <span key={s.n} className={`h-[3px] rounded-full transition-all duration-300 ${i === active ? 'w-9 bg-[#111210]' : 'w-4 bg-[#C6C8BE]'}`} />
              ))}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
