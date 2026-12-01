'use client'

// Bühne der Skyline: das Depot eines Superinvestors als Stadt. Jede Position ist ein
// Turm, ein Stockwerk steht für ein Prozent des Depots. Die Bühne liefert Legende,
// Zeitleiste, Zeitraffer und die Hinweise unter dem Zeiger; gezeichnet wird in ./engine.
//
// Zwei Einsätze:
// - Startseite (HeroSkyline): mehrere Investoren mit Auswahl, Wechsel ohne Eingabe
// - Investor-Seite (InvestorSkyline): genau ein Investor, seine ganze 13F-Historie
//
// Die Bühne gehört in einen Hero mit `relative overflow-hidden`: ab der Breite `wide`
// liegt die Szene hinter dem Text des Hero, darunter als Block unter dem Text.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { MONO } from '@/components/landing/landingFonts'
import { Skyline, type SkylineHit } from './engine'
import { MIN_WEIGHT, cityFor, layoutFor, type SkylineInvestor } from './plan'
import { HUD_HEIGHT, SkylineTip, clip, de, labelFactory, placeTip, type TipContent } from './shared'

export interface SkylineStageProps {
  /** Ein Investor (Investor-Seite) oder mehrere mit Auswahl (Startseite) */
  investors: SkylineInvestor[]
  /** Einstieg: Blick von oben auf das Logo, dann kippt die Kamera (Startseite), oder die Stadt wächst einfach */
  intro?: 'logo' | 'grow'
  /** Ab dieser Breite liegt die Szene hinter dem Text des Hero statt darunter */
  wide?: 'lg' | 'xl'
  /** Breite und Ränder der Legende, passend zum Textblock der Seite */
  container?: string
}

/** Ohne Eingabe wechselt die Stadt nach dieser Zeit zum nächsten Investor */
const IDLE_MS = 14_000
const CYCLE_MS = 10_000
/** Zeitraffer: ein Quartal je Schritt */
const LAPSE_MS = 430

// Klassen je Umbruchpunkt ausgeschrieben, damit Tailwind sie findet
const LAYOUT = {
  lg: {
    query: '(min-width: 1024px)',
    box: 'relative h-[min(104vw,540px)] lg:absolute lg:inset-0 lg:h-auto',
    fadeNarrow: 'pointer-events-none absolute inset-0 lg:hidden',
    fadeWide: 'pointer-events-none absolute inset-0 z-[1] hidden lg:block',
    hud: 'relative z-[4] lg:pointer-events-none lg:absolute lg:inset-x-0 lg:bottom-0 lg:h-auto',
    head: 'grid grid-cols-[auto_minmax(0,1fr)] items-end gap-x-5 gap-y-2 lg:grid-cols-[auto_minmax(0,1fr)_auto]',
    legend: 'col-span-full flex items-center gap-2 whitespace-nowrap text-xs text-[#9A9C94] lg:col-span-1 lg:col-start-3 lg:row-start-1',
    moves: 'col-span-full flex h-[42px] flex-wrap content-start gap-x-[18px] gap-y-0.5 overflow-hidden text-[13px] leading-5 text-[#B4B6AE] lg:h-5 lg:flex-nowrap lg:whitespace-nowrap',
    auto: 'lg:pointer-events-auto',
  },
  xl: {
    query: '(min-width: 1280px)',
    box: 'relative h-[min(104vw,540px)] xl:absolute xl:inset-0 xl:h-auto',
    fadeNarrow: 'pointer-events-none absolute inset-0 xl:hidden',
    fadeWide: 'pointer-events-none absolute inset-0 z-[1] hidden xl:block',
    hud: 'relative z-[4] xl:pointer-events-none xl:absolute xl:inset-x-0 xl:bottom-0 xl:h-auto',
    head: 'grid grid-cols-[auto_minmax(0,1fr)] items-end gap-x-5 gap-y-2 xl:grid-cols-[auto_minmax(0,1fr)_auto]',
    legend: 'col-span-full flex items-center gap-2 whitespace-nowrap text-xs text-[#9A9C94] xl:col-span-1 xl:col-start-3 xl:row-start-1',
    moves: 'col-span-full flex h-[42px] flex-wrap content-start gap-x-[18px] gap-y-0.5 overflow-hidden text-[13px] leading-5 text-[#B4B6AE] xl:h-5 xl:flex-nowrap xl:whitespace-nowrap',
    auto: 'xl:pointer-events-auto',
  },
}

const symbol = (inv: SkylineInvestor, s: number) => inv.syms[s][0] ?? inv.syms[s][1]
const filingDate = (iso: string) => iso.split('-').reverse().join('.')
/** Betrag in Mrd. USD lesbar: ab einer Milliarde in Mrd., darunter in Mio. */
const money = (mrd: number) => (mrd >= 1 ? `${de(mrd, mrd < 10 ? 2 : 1)} Mrd. $` : `${de(mrd * 1000, mrd < 0.01 ? 1 : 0)} Mio. $`)
const createLabel = labelFactory('dark')

type ShowOptions = { instant?: boolean; fast?: boolean; wave?: boolean; pulse?: boolean }

export default function SkylineStage({ investors, intro = 'grow', wide = 'lg', container = 'mx-auto max-w-6xl px-4 sm:px-6 lg:px-8' }: SkylineStageProps) {
  const multi = investors.length > 1
  const L = LAYOUT[wide]
  const router = useRouter()
  const routerRef = useRef(router)
  routerRef.current = router
  const layouts = useMemo(() => investors.map(layoutFor), [investors])
  // Aktuelle Daten für die Rückrufe der Szene, ohne sie neu aufzubauen
  const data = useRef({ investors, layouts })
  data.current = { investors, layouts }
  const setup = useRef({ intro, query: L.query })

  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<Skyline | null>(null)

  const [sel, setSel] = useState({ inv: 0, qi: investors[0].q.length - 1 })
  const selRef = useRef(sel)
  const [playing, setPlaying] = useState(false)
  const playingRef = useRef(false)
  const [tip, setTip] = useState<TipContent | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const lastTouch = useRef(-Infinity)
  const lastSwitch = useRef(0)
  /** Nach einer eigenen Wahl (Investor, Zeitleiste, Zeitraffer) wechselt die Stadt nicht mehr von selbst */
  const userChose = useRef(false)

  const inv = investors[sel.inv]
  const q = inv.q[sel.qi]

  const show = useCallback((invIdx: number, qi: number, opts?: ShowOptions) => {
    selRef.current = { inv: invIdx, qi }
    lastSwitch.current = performance.now()
    engineRef.current?.setCity(cityFor(data.current.investors[invIdx], data.current.layouts[invIdx], qi), opts)
    setSel({ inv: invIdx, qi })
  }, [])

  const stopLapse = useCallback(() => {
    playingRef.current = false
    setPlaying(false)
  }, [])

  // — Hinweis unter dem Zeiger —

  const describe = useCallback((hit: SkylineHit, mouse: boolean): TipContent | null => {
    if (hit.yours) {
      return { title: 'Der vierte Platz ist frei', lines: [{ text: 'Hier ist Raum für deine eigene Entscheidung. Und für dein Depot.' }] }
    }
    const engine = engineRef.current
    if (!engine) return null
    const { inv: invIdx, qi } = selRef.current
    const investor = data.current.investors[invIdx]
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
    const lines: TipContent['lines'] = [{ mono: `${de(weight, 2)} %`, text: ` des Depots, rund ${money((weight / 100) * quarter.tv)}` }]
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

    const tickerAt = (hit: SkylineHit) => {
      const s = hit.yours || hit.ground ? -1 : (engineRef.current?.city.symAt[hit.plot] ?? -1)
      return s >= 0 ? data.current.investors[selRef.current.inv].syms[s][0] : null
    }

    const engine = new Skyline(box, canvas, labels, {
      wideQuery: setup.current.query,
      createLabel,
      labelText: (city, plot) => [clip(symbol(data.current.investors[selRef.current.inv], city.symAt[plot]), 14), `${de(city.weight[plot])} %`],
      onInteract: () => {
        lastTouch.current = performance.now()
      },
      onHover: (hit, pointer, changed) => {
        if (changed) {
          setTip(hit ? describe(hit, !!pointer?.mouse) : null)
          canvas.style.cursor = hit && (hit.yours || tickerAt(hit)) ? 'pointer' : ''
        }
        placeTip(tipRef.current, box.parentElement, pointer)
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
    engine.setCity(cityFor(data.current.investors[invIdx], data.current.layouts[invIdx], qi), { instant: true })
    if (setup.current.intro === 'logo') engine.playIntro()
    else engine.grow()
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
      if (qi >= data.current.investors[invIdx].q.length - 1) stopLapse()
      else show(invIdx, qi + 1, { fast: true, wave: false })
    }, LAPSE_MS)
    return () => window.clearInterval(id)
  }, [playing, show, stopLapse])

  useEffect(() => {
    if (!multi || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => {
      const engine = engineRef.current
      const now = performance.now()
      if (!engine || userChose.current || playingRef.current || engine.introRunning || !engine.inView || document.hidden) return
      if (now - lastTouch.current < IDLE_MS || now - lastSwitch.current < CYCLE_MS) return
      const next = (selRef.current.inv + 1) % data.current.investors.length
      show(next, data.current.investors[next].q.length - 1)
    }, 1000)
    return () => window.clearInterval(id)
  }, [multi, show])

  // — Bedienung —

  const touch = () => {
    lastTouch.current = performance.now()
    userChose.current = true
  }
  const pickInvestor = (i: number) => {
    touch()
    stopLapse()
    show(i, investors[i].q.length - 1)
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
  const hasHistory = inv.q.length > 1
  const metaLine = 'block truncate text-[11px] uppercase leading-[1.4] tracking-[0.08em] text-[#9A9C94]'

  return (
    <>
      {/* Szene: schmal ein Block unter dem Text, breit hinter dem ganzen Hero */}
      <div ref={boxRef} className={L.box}>
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Das Depot von ${inv.name} als Stadt: jede Position ist ein Turm, ein Stockwerk steht für ein Prozent des Depots.`}
          className="absolute inset-0 block h-full w-full touch-pan-y"
        />
        <div ref={labelsRef} className="pointer-events-none absolute inset-0 overflow-hidden" />
        <div
          aria-hidden
          className={L.fadeNarrow}
          style={{ background: 'linear-gradient(180deg, #0D0E0C 0%, rgba(13,14,12,0) 14%, rgba(13,14,12,0) 86%, #0D0E0C 100%)' }}
        />
      </div>
      {/* Verlauf zum Text hin und zu den Rändern des Hero */}
      <div
        aria-hidden
        className={L.fadeWide}
        style={{
          background:
            'linear-gradient(90deg, #0D0E0C 0%, rgba(13,14,12,0.86) 26%, rgba(13,14,12,0) 52%), linear-gradient(0deg, #0D0E0C 0%, rgba(13,14,12,0) 22%), linear-gradient(180deg, #0D0E0C 0%, rgba(13,14,12,0) 10%)',
        }}
      />

      {/* Legende und Bedienung. Schmal mit fester Höhe (wie die Platzhalter der Lazy-Hüllen),
          damit weder beim Nachladen noch beim Wechsel des Quartals etwas springt. */}
      <div className={`${L.hud} ${multi ? HUD_HEIGHT.multi : HUD_HEIGHT.single}`}>
        <div className={`${container} grid grid-cols-[minmax(0,1fr)] gap-3.5 pb-6 pt-4`}>
          <div className={L.head}>
            <div className="whitespace-nowrap text-[30px] leading-none tracking-[-0.02em] tabular-nums text-[#ECEDE8] sm:text-[34px]" style={MONO}>
              {q.l}
            </div>
            <div className="min-w-0">
              {multi ? (
                <Link href={`/superinvestor/${inv.slug}`} className={`${metaLine} transition-colors hover:text-white ${L.auto}`} style={MONO}>
                  {inv.name}
                  {inv.firm ? ` · ${inv.firm}` : ''}
                </Link>
              ) : (
                <div className={metaLine} style={MONO}>
                  13F-Meldung vom {filingDate(q.d)}
                </div>
              )}
              <div className="truncate text-sm text-[#B4B6AE]">
                {money(q.tv)} in {q.n} {q.n === 1 ? 'Position' : 'Positionen'}
              </div>
            </div>
            <div className={L.legend} style={MONO}>
              <span className="h-[5px] w-3.5 rounded-[1px] bg-[#ECEDE8]" />1 Stockwerk = 1 % des Depots
            </div>
            <ul className={L.moves}>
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

          {(multi || hasHistory) && (
            <div className={`flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-[#262923] pt-3.5 ${L.auto}`}>
              {multi && (
                <div
                  role="group"
                  aria-label="Investor"
                  className="-mx-4 flex w-[calc(100%+2rem)] gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden"
                >
                  {investors.map((investor, i) => (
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
              )}
              {hasHistory && (
                <>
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
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <SkylineTip ref={tipRef} tip={tip} theme="dark" />
    </>
  )
}
