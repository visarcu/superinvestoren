'use client'

// Skyline im Hero der Startseite: das Depot eines Superinvestors als Stadt.
// Jede Position ist ein Turm, ein Stockwerk steht für ein Prozent des Depots.
// Daten: src/data/skylineData.json (aus den 13F-Dateien, scripts/buildSkylineData.ts).
//
// Die Komponente liefert Legende, Investorenwahl, Zeitleiste und Maus-Hinweise;
// gezeichnet wird in ./engine. Sie wird erst im Browser nachgeladen
// (HeroSkylineLazy) und füllt auf großen Bildschirmen den ganzen Hero hinter dem Text.

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import rawData from '@/data/skylineData.json'
import { MONO } from '@/components/landing/landingFonts'
import { Skyline, type SkylineHit, type SkylineLabel, type SkylinePointer } from './engine'
import { MIN_WEIGHT, cityFor, layoutFor, type SkylineData, type SkylineInvestor } from './plan'

const DATA = rawData as unknown as SkylineData
const LAYOUTS = DATA.investors.map(layoutFor)

/** Ohne Eingabe wechselt die Stadt nach dieser Zeit zum nächsten Investor */
const IDLE_MS = 14_000
const CYCLE_MS = 10_000
/** Zeitraffer: ein Quartal je Schritt */
const LAPSE_MS = 430

const de = (v: number, digits = 1) => v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const symbol = (inv: SkylineInvestor, s: number) => inv.syms[s][0] ?? inv.syms[s][1]
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

interface Tip {
  title: string
  tag?: string | null
  lines: { text: string; mono?: string; tone?: 'up' | 'down' | 'muted' }[]
}

type ShowOptions = { instant?: boolean; fast?: boolean; wave?: boolean; pulse?: boolean }

// Schild an einem Turm: Kürzel und Gewicht, mit einer Linie zum Dach
function createLabel(): SkylineLabel {
  const root = document.createElement('div')
  root.className =
    'absolute left-0 top-0 whitespace-nowrap rounded-md border border-[#3A3D36] bg-[#0D0E0C]/[0.93] px-[7px] py-1 text-[11px] font-semibold leading-none text-[#ECEDE8] transition-opacity duration-300 will-change-transform'
  root.style.fontFamily = 'var(--font-mono)'
  const name = document.createElement('span')
  const value = document.createElement('span')
  value.className = 'ml-1.5 font-normal text-[#9A9C94]'
  const lead = document.createElement('span')
  lead.className = 'absolute left-1/2 top-full w-px bg-[#3A3D36]'
  root.append(name, value, lead)
  return { root, name, value, lead }
}

export default function HeroSkyline() {
  const router = useRouter()
  const routerRef = useRef(router)
  routerRef.current = router
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<Skyline | null>(null)

  const [sel, setSel] = useState({ inv: 0, qi: DATA.investors[0].q.length - 1 })
  const selRef = useRef(sel)
  const [playing, setPlaying] = useState(false)
  const playingRef = useRef(false)
  const [tip, setTip] = useState<Tip | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const lastTouch = useRef(-Infinity)
  const lastSwitch = useRef(0)
  /** Nach einer eigenen Wahl (Investor, Zeitleiste, Zeitraffer) wechselt die Stadt nicht mehr von selbst */
  const userChose = useRef(false)

  const inv = DATA.investors[sel.inv]
  const q = inv.q[sel.qi]

  const show = useCallback((invIdx: number, qi: number, opts?: ShowOptions) => {
    selRef.current = { inv: invIdx, qi }
    lastSwitch.current = performance.now()
    engineRef.current?.setCity(cityFor(DATA.investors[invIdx], LAYOUTS[invIdx], qi), opts)
    setSel({ inv: invIdx, qi })
  }, [])

  const stopLapse = useCallback(() => {
    playingRef.current = false
    setPlaying(false)
  }, [])

  // — Hinweis unter dem Zeiger —

  const describe = useCallback((hit: SkylineHit, mouse: boolean): Tip | null => {
    if (hit.yours) {
      return { title: 'Der vierte Platz ist frei', lines: [{ text: 'Hier ist Raum für deine eigene Entscheidung. Und für dein Depot.' }] }
    }
    const engine = engineRef.current
    if (!engine) return null
    const { inv: invIdx, qi } = selRef.current
    const investor = DATA.investors[invIdx]
    const quarter = investor.q[qi]
    const s = engine.city.symAt[hit.plot]
    if (s < 0) return null
    const [ticker, name] = investor.syms[s]
    const held = (k: number) => investor.q[k].p.some(p => p[0] === s && p[1] >= MIN_WEIGHT)
    const weight = engine.city.weight[hit.plot]

    // Leerer Bauplatz: was stand hier, oder was kommt noch?
    if (hit.ground) {
      let line: string | null = null
      if (weight > 0) line = `Aktuell nur ${de(weight, 2)} % des Depots.`
      else {
        let before = qi - 1
        while (before >= 0 && !held(before)) before--
        let after = qi + 1
        while (after < investor.q.length && !held(after)) after++
        if (before >= 0) line = `Stand hier bis ${investor.q[before].l}.`
        else if (after < investor.q.length) line = `Wird ${investor.q[after].l} gebaut.`
      }
      return line ? { title: name, tag: ticker, lines: [{ text: line }] } : null
    }

    const status = engine.city.status[hit.plot]
    const change = engine.city.change[hit.plot]
    const lines: Tip['lines'] = [{ mono: `${de(weight, 2)} %`, text: ` des Depots, rund ${de((weight / 100) * quarter.tv)} Mrd. $` }]
    if (qi === 0) lines.push({ text: 'Erste Meldung in diesem Datensatz.' })
    else if (status === 1) lines.push({ text: `Neu im Depot seit ${quarter.l}`, tone: 'up' })
    else if (status === 2 && change !== null) lines.push({ text: `Aufgestockt: +${de(change)} % Anteile`, tone: 'up' })
    else if (status === 3 && change !== null) lines.push({ text: `Reduziert: −${de(Math.abs(change))} % Anteile`, tone: 'down' })
    else lines.push({ text: 'Stückzahl unverändert zum Vorquartal' })
    let since = qi
    while (since > 0 && held(since - 1)) since--
    lines.push({ text: since === 0 ? `Im Depot seit mindestens ${investor.q[0].l}` : `Im Depot seit ${investor.q[since].l}` })
    if (mouse && ticker) lines.push({ text: 'Klick öffnet die Aktienseite', tone: 'muted' })
    return { title: name, tag: ticker, lines }
  }, [])

  // — Szene aufbauen (einmal) —

  useEffect(() => {
    const box = boxRef.current
    const canvas = canvasRef.current
    const labels = labelsRef.current
    if (!box || !canvas || !labels) return

    const placeTip = (pointer: SkylinePointer | null) => {
      const el = tipRef.current
      const stage = box.parentElement
      if (!el || !stage || !pointer) return
      const r = stage.getBoundingClientRect()
      let x = pointer.clientX - r.left + 16
      let y = pointer.clientY - r.top + 16
      if (x + el.offsetWidth > r.width - 8) x = pointer.clientX - r.left - el.offsetWidth - 16
      if (y + el.offsetHeight > r.height - 8) y = pointer.clientY - r.top - el.offsetHeight - 16
      el.style.transform = `translate(${Math.max(8, x)}px,${Math.max(8, y)}px)`
    }
    const tickerAt = (hit: SkylineHit) => {
      const s = hit.yours || hit.ground ? -1 : (engineRef.current?.city.symAt[hit.plot] ?? -1)
      return s >= 0 ? DATA.investors[selRef.current.inv].syms[s][0] : null
    }

    const engine = new Skyline(box, canvas, labels, {
      createLabel,
      labelText: (city, plot) => [clip(symbol(DATA.investors[selRef.current.inv], city.symAt[plot]), 14), `${de(city.weight[plot])} %`],
      onInteract: () => {
        lastTouch.current = performance.now()
      },
      onHover: (hit, pointer, changed) => {
        if (changed) {
          setTip(hit ? describe(hit, !!pointer?.mouse) : null)
          canvas.style.cursor = hit && (hit.yours || tickerAt(hit)) ? 'pointer' : ''
        }
        placeTip(pointer)
      },
      // Mit der Maus führt ein Turm zur Aktienseite; ein Fingertipp zeigt nur den Hinweis
      onClick: (hit, pointer) => {
        if (!pointer.mouse) return
        if (hit.yours) return routerRef.current.push('/depot')
        const ticker = tickerAt(hit)
        if (ticker) routerRef.current.push(`/aktie/${ticker.toLowerCase()}`)
      },
    })
    if (!engine.ok) {
      setUnsupported(true)
      return
    }
    engineRef.current = engine
    const { inv: invIdx, qi } = selRef.current
    engine.setCity(cityFor(DATA.investors[invIdx], LAYOUTS[invIdx], qi), { instant: true })
    engine.playIntro()
    engine.start()
    lastSwitch.current = performance.now()
    return () => {
      engine.destroy()
      engineRef.current = null
    }
  }, [describe])

  // — Zeitraffer und Wechsel ohne Eingabe —

  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => {
      const { inv: invIdx, qi } = selRef.current
      if (qi >= DATA.investors[invIdx].q.length - 1) stopLapse()
      else show(invIdx, qi + 1, { fast: true, wave: false })
    }, LAPSE_MS)
    return () => window.clearInterval(id)
  }, [playing, show, stopLapse])

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => {
      const engine = engineRef.current
      const now = performance.now()
      if (!engine || userChose.current || playingRef.current || engine.introRunning || !engine.inView || document.hidden) return
      if (now - lastTouch.current < IDLE_MS || now - lastSwitch.current < CYCLE_MS) return
      const next = (selRef.current.inv + 1) % DATA.investors.length
      show(next, DATA.investors[next].q.length - 1)
    }, 1000)
    return () => window.clearInterval(id)
  }, [show])

  // — Bedienung —

  const touch = () => {
    lastTouch.current = performance.now()
    userChose.current = true
  }
  const pickInvestor = (i: number) => {
    touch()
    stopLapse()
    show(i, DATA.investors[i].q.length - 1)
  }
  const toggleLapse = () => {
    touch()
    if (playing) return stopLapse()
    playingRef.current = true
    setPlaying(true)
    show(sel.inv, 0, { pulse: false })
  }
  const scrub = (clientX: number) => {
    const track = trackRef.current
    if (!track) return
    const r = track.getBoundingClientRect()
    const i = Math.min(inv.q.length - 1, Math.max(0, Math.floor(((clientX - r.left) / r.width) * inv.q.length)))
    if (i !== selRef.current.qi) show(sel.inv, i, { fast: true, wave: false })
  }
  const onTimelineKey = (e: React.KeyboardEvent) => {
    let i = sel.qi
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') i--
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') i++
    else if (e.key === 'Home') i = 0
    else if (e.key === 'End') i = inv.q.length - 1
    else return
    e.preventDefault()
    touch()
    stopLapse()
    i = Math.min(inv.q.length - 1, Math.max(0, i))
    if (i !== sel.qi) show(sel.inv, i, { fast: true, wave: false })
  }

  if (unsupported) return null

  // Käufe und Verkäufe des Quartals für die Legende
  const moves = [
    { tone: 'up', word: 'neu', items: q.p.filter(p => p[2] === 1 && p[1] >= MIN_WEIGHT).map(p => p[0]) },
    { tone: 'up', word: 'aufgestockt', items: q.p.filter(p => p[2] === 2 && p[1] >= MIN_WEIGHT).map(p => p[0]) },
    { tone: 'down', word: 'reduziert', items: q.p.filter(p => p[2] === 3).map(p => p[0]) },
    { tone: 'down', word: 'verkauft', items: q.sold },
  ].filter(m => m.items.length > 0)
  const firstYear = inv.q[0].l.slice(3)

  return (
    <>
      {/* Szene: auf dem Handy ein Block unter dem Text, ab lg hinter dem ganzen Hero */}
      <div ref={boxRef} className="relative h-[min(104vw,540px)] lg:absolute lg:inset-0 lg:h-auto">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Das Depot von ${inv.name} als Stadt: jede Position ist ein Turm, ein Stockwerk steht für ein Prozent des Depots.`}
          className="absolute inset-0 block h-full w-full touch-pan-y"
        />
        <div ref={labelsRef} className="pointer-events-none absolute inset-0 overflow-hidden" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 lg:hidden"
          style={{ background: 'linear-gradient(180deg, #0D0E0C 0%, rgba(13,14,12,0) 14%, rgba(13,14,12,0) 86%, #0D0E0C 100%)' }}
        />
      </div>
      {/* Verlauf zum Text hin und zu den Rändern des Hero */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[1] hidden lg:block"
        style={{
          background:
            'linear-gradient(90deg, #0D0E0C 0%, rgba(13,14,12,0.86) 26%, rgba(13,14,12,0) 52%), linear-gradient(0deg, #0D0E0C 0%, rgba(13,14,12,0) 22%), linear-gradient(180deg, #0D0E0C 0%, rgba(13,14,12,0) 10%)',
        }}
      />

      {/* Legende und Bedienung. Auf dem Handy mit fester Höhe (wie der Platzhalter in
          HeroSkylineLazy), damit weder beim Nachladen noch beim Wechsel des Investors etwas springt. */}
      <div className="relative z-[4] h-[276px] lg:pointer-events-none lg:absolute lg:inset-x-0 lg:bottom-0 lg:h-auto">
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-3.5 px-4 pb-6 pt-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-x-5 gap-y-2 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
            <div className="whitespace-nowrap text-[30px] leading-none tracking-[-0.02em] tabular-nums text-[#ECEDE8] sm:text-[34px]" style={MONO}>
              {q.l}
            </div>
            <div className="min-w-0">
              <Link
                href={`/superinvestor/${inv.slug}`}
                className="block truncate text-[11px] uppercase leading-[1.4] tracking-[0.08em] text-[#9A9C94] transition-colors hover:text-white lg:pointer-events-auto"
                style={MONO}
              >
                {inv.name}
                {inv.firm ? ` · ${inv.firm}` : ''}
              </Link>
              <div className="truncate text-sm text-[#B4B6AE]">
                {de(q.tv, q.tv < 10 ? 2 : 1)} Mrd. $ in {q.n} Positionen
              </div>
            </div>
            <div className="col-span-full flex items-center gap-2 whitespace-nowrap text-xs text-[#9A9C94] lg:col-span-1 lg:col-start-3 lg:row-start-1" style={MONO}>
              <span className="h-[5px] w-3.5 rounded-[1px] bg-[#ECEDE8]" />1 Stockwerk = 1 % des Depots
            </div>
            <ul className="col-span-full flex h-[42px] flex-wrap content-start gap-x-[18px] gap-y-0.5 overflow-hidden text-[13px] leading-5 text-[#B4B6AE] lg:h-5 lg:flex-nowrap lg:whitespace-nowrap">
              {moves.length === 0 && (
                <li className="flex items-baseline gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-sm bg-[#9A9C94]" />
                  {sel.qi === 0 ? 'Erste Meldung in diesem Datensatz' : 'Keine Käufe oder Verkäufe gemeldet'}
                </li>
              )}
              {moves.map(m => (
                <li key={m.word} className="flex items-baseline gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-sm ${m.tone === 'up' ? 'bg-emerald-400' : 'bg-red-400'}`} />
                  <span>
                    {m.word}{' '}
                    {m.items.slice(0, 2).map((s, k) => (
                      <span key={s}>
                        {k > 0 && ', '}
                        <span className="text-xs font-medium text-[#ECEDE8]" style={MONO}>
                          {clip(symbol(inv, s), 15)}
                        </span>
                      </span>
                    ))}
                    {m.items.length > 2 && ` und ${m.items.length - 2} weitere`}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-[#262923] pt-3.5 lg:pointer-events-auto">
            <div
              role="group"
              aria-label="Investor"
              className="-mx-4 flex w-[calc(100%+2rem)] gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden"
            >
              {DATA.investors.map((investor, i) => (
                <button
                  key={investor.slug}
                  type="button"
                  aria-pressed={i === sel.inv}
                  onClick={() => pickInvestor(i)}
                  className={`shrink-0 rounded-[9px] border px-[11px] py-1.5 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ECEDE8] ${
                    i === sel.inv
                      ? 'border-[#ECEDE8] bg-[#ECEDE8] text-[#0D0E0C]'
                      : 'border-[#3A3D36] text-[#B4B6AE] hover:border-[#9A9C94] hover:text-white'
                  }`}
                >
                  {investor.short}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={toggleLapse}
              className="inline-flex h-[34px] items-center gap-[7px] whitespace-nowrap rounded-[9px] border border-[#3A3D36] px-3 text-[13px] font-medium text-[#ECEDE8] transition-colors hover:border-[#9A9C94] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ECEDE8]"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden>
                {playing ? <rect x="1" y="1" width="10" height="10" rx="1.5" /> : <path d="M2 1.2v9.6a.6.6 0 0 0 .9.5l8-4.8a.6.6 0 0 0 0-1L2.9.7a.6.6 0 0 0-.9.5z" />}
              </svg>
              <span>
                {playing ? 'Stopp' : 'Zeitraffer'}
                {!playing && <span className="hidden sm:inline"> ab {firstYear}</span>}
              </span>
            </button>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Quartal"
              aria-valuemin={0}
              aria-valuemax={inv.q.length - 1}
              aria-valuenow={sel.qi}
              aria-valuetext={q.l}
              onKeyDown={onTimelineKey}
              onPointerDown={e => {
                touch()
                stopLapse()
                e.currentTarget.setPointerCapture(e.pointerId)
                scrub(e.clientX)
              }}
              onPointerMove={e => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                touch()
                scrub(e.clientX)
              }}
              className="min-w-0 flex-1 basis-[160px] cursor-ew-resize touch-none rounded-lg pt-1 sm:basis-[220px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ECEDE8]"
            >
              <div ref={trackRef} className="flex h-[22px] items-end">
                {inv.q.map((quarter, i) => (
                  <span key={quarter.l} className="relative h-full flex-1">
                    <span
                      className={`absolute bottom-0 left-1/2 -ml-px w-0.5 rounded-[1px] transition-[height] duration-150 ${
                        i === sel.qi ? 'h-5 bg-[#ECEDE8]' : i < sel.qi ? 'h-[7px] bg-[#9A9C94]' : 'h-[7px] bg-[#3A3D36]'
                      }`}
                    />
                  </span>
                ))}
              </div>
              <div className="relative mt-1 h-4 text-[10px] leading-4 text-[#9A9C94]" style={MONO} aria-hidden>
                {inv.q.map((quarter, i) =>
                  quarter.l.startsWith('Q1') ? (
                    <span key={quarter.l} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${((i + 0.5) / inv.q.length) * 100}%` }}>
                      {inv.q.length > 24 ? `'${quarter.l.slice(5)}` : quarter.l.slice(3)}
                    </span>
                  ) : null,
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Hinweis unter dem Zeiger */}
      <div
        ref={tipRef}
        hidden={!tip}
        className="pointer-events-none absolute left-0 top-0 z-[6] min-w-[190px] max-w-[270px] rounded-xl border border-[#3A3D36] bg-[#161814] px-[13px] py-[11px] text-[13px] leading-[1.45] text-[#ECEDE8] shadow-[0_20px_44px_-20px_rgba(0,0,0,0.55)]"
      >
        {tip && (
          <>
            <div className="flex items-baseline justify-between gap-3.5 text-sm font-semibold">
              {tip.title}
              {tip.tag && (
                <span className="text-[11px] font-medium text-[#9A9C94]" style={MONO}>
                  {tip.tag}
                </span>
              )}
            </div>
            {tip.lines.map((line, i) => (
              <p
                key={i}
                className={`mt-1 ${
                  line.tone === 'up' ? 'text-emerald-400' : line.tone === 'down' ? 'text-red-400' : line.tone === 'muted' ? 'text-xs text-[#7C7F76]' : 'text-[#B4B6AE]'
                }`}
              >
                {line.mono && (
                  <span className="tabular-nums text-[#ECEDE8]" style={MONO}>
                    {line.mono}
                  </span>
                )}
                {line.text}
              </p>
            ))}
          </>
        )}
      </div>
    </>
  )
}
