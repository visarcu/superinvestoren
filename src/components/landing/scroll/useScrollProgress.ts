'use client'

// Fortschritt eines hohen Abschnitts, in dem eine Bühne haftet (position: sticky).
// 0 = die Oberkante des Abschnitts liegt unter der Navigation an, 1 = seine Unterkante
// hat den unteren Bildrand erreicht. Gemessen wird höchstens einmal je Bild.

import { useEffect, useRef, type RefObject } from 'react'

/** Höhe der festen Navigation der Website (h-16) */
export const NAV_HEIGHT = 64

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** 0 bis 1 zwischen a und b, davor 0, danach 1 */
export const span = (a: number, b: number, v: number) => clamp01((v - a) / (b - a))
export const ease = (t: number) => t * t * (3 - 2 * t)

export function useScrollProgress(ref: RefObject<HTMLElement>, onChange: (p: number) => void, offsetTop = NAV_HEIGHT) {
  const cb = useRef(onChange)
  cb.current = onChange
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let raf = 0
    const measure = () => {
      raf = 0
      const r = el.getBoundingClientRect()
      const distance = r.height - (window.innerHeight - offsetTop)
      cb.current(distance > 0 ? clamp01((offsetTop - r.top) / distance) : 0)
    }
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', queue, { passive: true })
    window.addEventListener('resize', queue)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', queue)
      window.removeEventListener('resize', queue)
    }
  }, [ref, offsetTop])
}
