'use client'

// Schluss des Scroll-Entwurfs: Das Logo setzt sich aus seinen vier Feldern zusammen. Drei
// sind belegt, das vierte bleibt frei, wie in der Skyline: der Platz für das eigene Depot.
//
// Der Abschnitt haftet am unteren Bildrand und liegt unter dem Abschnitt davor. Scrollt
// der nach oben weg, gibt er diesen hier frei (wie ein Blatt Papier, das angehoben wird).
// Der Abschnitt davor braucht dafür `relative z-10` und einen deckenden Hintergrund.
//
// Mit `media` liegt hinter dem Text ein Bild der Papierstadt (drei bebaute Felder, eines frei)
// und, wenn vorhanden, ein kurzer Film, der einmal abläuft, sobald der Abschnitt frei liegt.
// Bild und Film sind erzeugt (Higgsfield) und reine Illustration, keine Daten.

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { ArrowRightIcon } from '@heroicons/react/24/outline'
import { DISPLAY, MONO } from '@/components/landing/landingFonts'
import QuarterMark from '@/components/landing/QuarterMark'
import { clamp01, ease, span } from './useScrollProgress'

/** Woher jedes Feld kommt (in Feldbreiten) und in welchem Teil des Wegs es einfährt */
const FIELDS = [
  { from: [-1.5, -0.5], turn: -10, at: [0.12, 0.62] },
  { from: [0.7, -1.6], turn: 8, at: [0.22, 0.72] },
  { from: [-0.9, 1.5], turn: 6, at: [0.32, 0.82] },
] as const

export interface FourthFieldMedia {
  /** Standbild, zugleich Vorschau des Films */
  poster: string
  /** Stummer Film, beginnt auf dem Standbild */
  video?: string
}

export default function FourthField({
  signupHref = '/auth/signup',
  depotHref = '/depot',
  media,
}: {
  signupHref?: string
  depotHref?: string
  media?: FourthFieldMedia
}) {
  const rootRef = useRef<HTMLElement>(null)
  const fields = useRef<(HTMLSpanElement | null)[]>([])
  const freeRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const root = rootRef.current
    const before = root?.previousElementSibling
    if (!root || !before) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    const measure = () => {
      raf = 0
      // Wie viel der Abschnitt davor schon freigegeben hat
      const p = reduced ? 1 : clamp01((window.innerHeight - before.getBoundingClientRect().bottom) / root.offsetHeight)
      FIELDS.forEach((f, i) => {
        const el = fields.current[i]
        if (!el) return
        const t = ease(span(f.at[0], f.at[1], p))
        el.style.opacity = t.toFixed(3)
        el.style.transform = `translate3d(${((1 - t) * f.from[0] * 100).toFixed(1)}%, ${((1 - t) * f.from[1] * 100).toFixed(1)}%, 0) rotate(${((1 - t) * f.turn).toFixed(2)}deg)`
      })
      const free = freeRef.current
      if (free) {
        const t = ease(span(0.62, 0.94, p))
        free.style.opacity = t.toFixed(3)
        free.style.transform = `scale(${(0.72 + 0.28 * t).toFixed(3)})`
      }
      // Das Bild liegt tiefer als das Blatt darüber: Es rückt langsamer nach und kommt zur Ruhe
      const backdrop = backdropRef.current
      if (backdrop) {
        const t = ease(p)
        backdrop.style.transform = `translate3d(0, ${((1 - t) * -7).toFixed(2)}%, 0) scale(${(1.14 - 0.14 * t).toFixed(4)})`
      }
      // Der Film läuft einmal, sobald der Abschnitt gut zur Hälfte frei liegt, und bleibt dann stehen
      const video = videoRef.current
      if (video && !reduced) {
        // Geladen wird erst, wenn der Abschnitt in Sicht kommt
        if (p > 0.04 && video.preload !== 'auto') video.preload = 'auto'
        if (p > 0.45 && video.paused && !video.ended) video.play().catch(() => {})
        else if (p < 0.03 && (video.ended || video.currentTime > 0)) {
          video.pause()
          video.currentTime = 0
        }
      }
      const text = textRef.current
      if (text) {
        const t = ease(span(0.3, 0.85, p))
        text.style.opacity = t.toFixed(3)
        text.style.transform = `translate3d(0, ${((1 - t) * 48).toFixed(1)}px, 0)`
      }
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
  }, [])

  const field = 'block aspect-square rounded-[14%] bg-[#ECEDE8] will-change-transform'

  const copy = (
    <>
      <h2 className="text-4xl font-semibold leading-[1.03] tracking-[-0.03em] text-[#ECEDE8] sm:text-5xl lg:text-6xl" style={DISPLAY}>
        Der vierte Platz <span className="block text-[#8E9188]">ist frei.</span>
      </h2>
      <p className="mt-5 max-w-xl text-lg leading-relaxed text-[#B4B6AE]">
        Drei Felder stehen für die größten Türme der Profis. Das vierte gehört dir: Raum für deine eigene Entscheidung. Und für dein Depot.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
        <Link href={signupHref} className="rounded-xl bg-[#ECEDE8] px-6 py-3 font-medium text-[#0D0E0C] transition-colors hover:bg-white">
          Kostenlos registrieren
        </Link>
        <Link href={depotHref} className="inline-flex items-center gap-1.5 text-[15px] text-[#C9CBC3] transition-colors hover:text-white">
          Mehr zum Depot-Tracker <ArrowRightIcon className="h-4 w-4" />
        </Link>
      </div>
    </>
  )

  if (media) {
    return (
      <section ref={rootRef} className="sticky bottom-0 z-0 h-[100svh] overflow-hidden bg-[#0D0E0C] text-[#ECEDE8]">
        {/* Ebene 0: Bild und Film */}
        <div ref={backdropRef} aria-hidden className="absolute inset-0 origin-[68%_72%] will-change-transform">
          {media.video ? (
            <video
              ref={videoRef}
              muted
              playsInline
              preload="metadata"
              poster={media.poster}
              className="h-full w-full object-cover object-[68%_50%] lg:object-[0%_50%]"
            >
              <source src={media.video} type="video/mp4" />
            </video>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={media.poster} alt="" className="h-full w-full object-cover object-[68%_50%] lg:object-[0%_50%]" />
          )}
        </div>
        {/* Ebene 1: Verläufe, damit der Text ruhig steht und die Ränder ins Schwarz laufen */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 hidden lg:block"
          style={{
            background:
              'linear-gradient(90deg, rgba(13,14,12,0.97) 0%, rgba(13,14,12,0.9) 32%, rgba(13,14,12,0.55) 48%, rgba(13,14,12,0) 66%), linear-gradient(0deg, rgba(13,14,12,0.9) 0%, rgba(13,14,12,0) 16%), linear-gradient(180deg, rgba(13,14,12,0.85) 0%, rgba(13,14,12,0) 18%)',
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 lg:hidden"
          style={{
            background:
              'linear-gradient(180deg, rgba(13,14,12,0.97) 0%, rgba(13,14,12,0.92) 42%, rgba(13,14,12,0) 66%), linear-gradient(0deg, rgba(13,14,12,0.9) 0%, rgba(13,14,12,0) 14%)',
          }}
        />
        {/* Ebene 2: Text */}
        <div className="relative mx-auto flex h-full w-full max-w-6xl items-start px-4 pt-24 sm:px-6 lg:items-center lg:px-8 lg:pt-16">
          <div ref={textRef} className="max-w-[460px]">
            <div className="mb-5 flex items-center gap-3 text-[15px] text-[#B4B6AE]">
              <QuarterMark filled={3} size={22} />
              Drei Felder belegt, eines frei
            </div>
            {copy}
          </div>
        </div>
      </section>
    )
  }

  return (
    <section ref={rootRef} className="sticky bottom-0 z-0 flex h-[100svh] items-center overflow-hidden bg-[#0D0E0C] pt-16 text-[#ECEDE8]">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-5 lg:gap-14 lg:px-8">
        <div className="lg:col-span-2">
          <div aria-hidden className="grid w-[min(52vw,300px)] grid-cols-2 gap-[9%] lg:w-[min(26vw,340px)]">
            {FIELDS.map((_, i) => (
              <span
                key={i}
                ref={el => {
                  fields.current[i] = el
                }}
                className={field}
              />
            ))}
            <span
              ref={freeRef}
              className="flex aspect-square flex-col items-center justify-center gap-1 rounded-[14%] border-2 border-dashed border-[#5A5D55] text-[#9A9C94]"
            >
              <span className="text-3xl font-light leading-none lg:text-4xl">+</span>
              <span className="text-[10px] uppercase tracking-[0.08em] lg:text-[11px]" style={MONO}>
                Dein Depot
              </span>
            </span>
          </div>
        </div>
        <div ref={textRef} className="lg:col-span-3">
          {copy}
        </div>
      </div>
    </section>
  )
}
