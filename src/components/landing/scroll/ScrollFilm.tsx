'use client'

// Der Film im Scroll-Hero (Entwurf): die Skyline der Startseite, aber der Scroll führt Regie.
// Ablauf über den Scroll-Weg (siehe ./phases):
//   1. Die Stadt steht wie auf der Startseite (letzte 13F-Meldung, Abend).
//   2. Sie läuft zurück bis zur ersten Meldung im Datensatz.
//   3. Quartal für Quartal wächst sie wieder bis heute, die Kamera fährt einmal um sie herum.
//      An den Meilensteinen (aus den Daten berechnet) geht es langsamer voran.
//   4. Der Abend wird zum Tag: Papiermodell auf hellem Grund, Übergang in den nächsten Abschnitt.
//
// Daten: src/data/skylineData.json (aus den 13F-Dateien, scripts/buildSkylineData.ts).
// Gezeichnet wird in ../skyline/engine, gesteuert über deren `view`.

import { useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react'
import Link from 'next/link'
import { ArrowDownIcon, ArrowRightIcon } from '@heroicons/react/24/outline'
import rawData from '@/data/skylineData.json'
import { DISPLAY, MONO } from '@/components/landing/landingFonts'
import { Skyline, type SkylineLabel, type SkylineView } from '@/components/landing/skyline/engine'
import { MIN_WEIGHT, cityFor, layoutFor, type SkylineData, type SkylineInvestor } from '@/components/landing/skyline/plan'
import { clip, de } from '@/components/landing/skyline/shared'
import { PHASE, stageVars } from './phases'
import { ease, lerp, span } from './useScrollProgress'

const DATA = rawData as unknown as SkylineData
/** Der Investor mit der längsten Historie im Datensatz trägt die Zeitreise */
const INVESTOR = DATA.investors.reduce((a, b) => (b.q.length > a.q.length ? b : a))

const symbol = (inv: SkylineInvestor, s: number) => inv.syms[s][0] ?? inv.syms[s][1]
/** Betrag in Mrd. USD lesbar: ab einer Milliarde in Mrd., darunter in Mio. */
const money = (mrd: number) => (mrd >= 1 ? `${de(mrd, mrd < 10 ? 2 : 1)} Mrd. $` : `${de(mrd * 1000, 0)} Mio. $`)
const list = (names: string[], max = 3) =>
  names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} und ${names.length - max} weitere`

// — Meilensteine: alles aus den Meldungen berechnet, nichts von Hand gesetzt —

interface Milestone {
  qi: number
  title: string
  text: string
}

function milestones(inv: SkylineInvestor): Milestone[] {
  // In der Reihenfolge ihrer Bedeutung für die Geschichte; bei wenig Platz fallen die hinteren weg
  const found: Milestone[] = []
  const lastQi = inv.q.length - 1
  const name = (s: number) => inv.syms[s][1].replace(/\s+(Incorporated|Inc\.?|Corporation|Corp\.?|&)$/i, '')

  // Einzug der heute größten Position
  const top = inv.q[lastQi].p.reduce<[number, number] | null>((m, p) => (!m || p[1] > m[1] ? [p[0], p[1]] : m), null)
  if (top) {
    const first = inv.q.findIndex(q => q.p.some(p => p[0] === top[0] && p[1] >= MIN_WEIGHT))
    const then = first > 0 ? inv.q[first].p.find(p => p[0] === top[0]) : undefined
    if (then) {
      found.push({
        qi: first,
        title: `${name(top[0])} zieht ein`,
        text: `Mit ${de(then[1], 2)} % des Depots. Heute ist es die größte Position: ${de(top[1])} %.`,
      })
    }
  }

  // Höchster Anteil einer einzelnen Aktie
  let heavy = { qi: -1, s: -1, w: 0 }
  inv.q.forEach((q, qi) => q.p.forEach(p => p[1] > heavy.w && (heavy = { qi, s: p[0], w: p[1] })))
  if (heavy.qi > 0 && heavy.w >= 25) {
    found.push({
      qi: heavy.qi,
      title: `${de(heavy.w, 0)} % in einer Aktie`,
      text: `${name(heavy.s)} trägt mehr als ${heavy.w >= 50 ? 'die Hälfte' : heavy.w >= 33.4 ? 'ein Drittel' : 'ein Viertel'} des Depots. Höher stand kein Turm.`,
    })
  }

  // Das Quartal mit den meisten Komplettverkäufen
  const exits = inv.q.reduce((m, q, qi) => (q.sold.length > inv.q[m].sold.length ? qi : m), 0)
  if (inv.q[exits].sold.length >= 3) {
    const sold = inv.q[exits].sold
    found.push({ qi: exits, title: `${sold.length} Positionen komplett verkauft`, text: `${list(sold.map(name))}.` })
  }

  // Höchster Depotwert
  const peak = inv.q.reduce((m, q, qi) => (q.tv > inv.q[m].tv ? qi : m), 0)
  if (peak > 0 && peak < lastQi) {
    found.push({ qi: peak, title: `Höchststand: ${money(inv.q[peak].tv)}`, text: 'So viel war das gemeldete Depot in keinem anderen Quartal wert.' })
  }

  // Das Quartal mit den meisten neuen Positionen
  let most = { qi: -1, items: [] as number[] }
  inv.q.forEach((q, qi) => {
    const items = qi > 0 ? q.p.filter(p => p[2] === 1 && p[1] >= MIN_WEIGHT).map(p => p[0]) : []
    if (items.length > most.items.length) most = { qi, items }
  })
  if (most.items.length >= 3) {
    found.push({ qi: most.qi, title: `${most.items.length} neue Positionen in einem Quartal`, text: `${list(most.items.map(name))}.` })
  }

  // Höchstens MAX_MARKS, mindestens drei Quartale auseinander, dann zeitlich geordnet
  const picked: Milestone[] = []
  for (const m of found) {
    if (picked.length >= MAX_MARKS) break
    if (picked.every(x => Math.abs(x.qi - m.qi) >= 3)) picked.push(m)
  }
  return picked.sort((a, b) => a.qi - b.qi)
}

/** Mehr Halte verträgt der kurze Scroll-Weg nicht */
const MAX_MARKS = 3
/** Wie lange ein Meilenstein nach seinem Quartal stehen bleibt (in Quartalen) */
const HOLD = 2
/** An einem Meilenstein bekommt das Quartal so viel Scroll-Weg wie sonst mehrere */
const DWELL = 14

/** Summierte Anteile am Scroll-Weg je Quartal */
function dwellTable(n: number, marks: Milestone[]): number[] {
  const at = new Set(marks.map(m => m.qi))
  const out: number[] = []
  let sum = 0
  for (let i = 0; i < n; i++) out.push((sum += at.has(i) ? DWELL : 1))
  return out
}

// — Regie: Kamera je Scroll-Fortschritt —

function viewAt(p: number, wide: boolean): SkylineView {
  const rw = ease(span(PHASE.rewind[0], PHASE.rewind[1], p))
  const tr = span(PHASE.travel[0], PHASE.travel[1], p)
  const dy = ease(span(PHASE.day[0], PHASE.day[1], p))
  // Beim Zurückspulen dreht die Kamera nach links und hebt sich, während der Reise fährt sie
  // einmal um die Stadt, am Ende steht sie wie über dem Papiermodell der Depot-Seite
  const yaw = lerp(0.66 - 0.5 * rw + 0.86 * ease(tr), 0.785, dy)
  const pitch = lerp(0.21 + 0.12 * rw - 0.1 * tr, 0.4, dy)
  const dist = lerp(1 + 0.1 * rw - 0.14 * tr, 1.08, dy)
  const night = 1 - dy
  if (wide) return { yaw, pitch, dist, night, shiftX: lerp(0.42, 0.34, dy), shiftY: lerp(-0.2, -0.12, dy) }
  // Schmal: Am Anfang steht die Stadt klein unter dem Text, danach rückt sie in die Bildmitte
  // Während der Reise bleibt oben Platz für Quartal und Meilenstein, am Schluss für den Text
  const open = ease(span(0.01, PHASE.rewind[0], p))
  return {
    yaw,
    pitch,
    dist: dist * lerp(1.5, 1.14, open),
    night,
    shiftY: lerp(lerp(-0.52, -0.22, open), -0.36, dy),
    labels: open > 0.7 ? 1 : 0,
  }
}

/** Schild an einem Turm; die Farben kommen aus den Variablen der Bühne und kippen mit dem Tag */
const createLabel = (): SkylineLabel => {
  const root = document.createElement('div')
  root.className =
    'absolute left-0 top-0 whitespace-nowrap rounded-md border border-[color:var(--sf-line)] bg-[color:var(--sf-chip)] px-[7px] py-1 text-[11px] font-semibold leading-none text-[color:var(--sf-ink)] transition-[opacity,color,background-color,border-color] duration-300 will-change-transform'
  root.style.fontFamily = 'var(--font-mono)'
  const name = document.createElement('span')
  const value = document.createElement('span')
  value.className = 'ml-1.5 font-normal text-[color:var(--sf-muted)]'
  const lead = document.createElement('span')
  lead.className = 'absolute left-1/2 top-full w-px bg-[color:var(--sf-line)] transition-colors duration-300'
  root.append(name, value, lead)
  return { root, name, value, lead }
}

const fade = (c: string, wide: boolean) => {
  const a = (alpha: number) => `rgba(${c},${alpha})`
  return wide
    ? `linear-gradient(90deg, ${a(1)} 0%, ${a(0.86)} 26%, ${a(0)} 52%), linear-gradient(0deg, ${a(1)} 0%, ${a(0)} 24%), linear-gradient(180deg, ${a(1)} 0%, ${a(0)} 10%)`
    : `linear-gradient(180deg, ${a(1)} 0%, ${a(0.82)} 20%, ${a(0)} 40%, ${a(0)} 70%, ${a(0.9)} 84%, ${a(1)} 100%)`
}
const NIGHT_RGB = '13,14,12'
const DAY_RGB = '237,238,232'

type Scene = 'intro' | 'rewind' | 'travel' | 'out'

export default function ScrollFilm({
  progress,
  stage,
  reduced,
  skipHref,
}: {
  /** Scroll-Fortschritt des Hero (0 bis 1), von der Hülle gepflegt */
  progress: MutableRefObject<number>
  stage: RefObject<HTMLDivElement>
  reduced: boolean
  /** Anker des nächsten Abschnitts, für "Überspringen" */
  skipHref?: string
}) {
  const inv = INVESTOR
  const lastQi = inv.q.length - 1
  const layout = useMemo(() => layoutFor(inv), [inv])
  const marks = useMemo(() => milestones(inv), [inv])
  const dwell = useMemo(() => dwellTable(inv.q.length, marks), [inv, marks])

  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const outRef = useRef<HTMLDivElement>(null)
  const skipRef = useRef<HTMLAnchorElement>(null)
  const [qi, setQi] = useState(lastQi)
  const [scene, setScene] = useState<Scene>('intro')
  const [unsupported, setUnsupported] = useState(false)

  useEffect(() => {
    const box = boxRef.current
    const canvas = canvasRef.current
    const labels = labelsRef.current
    const stageEl = stage.current
    if (!box || !canvas || !labels || !stageEl) return

    const wideQuery = matchMedia('(min-width: 1024px)')
    const engine = new Skyline(box, canvas, labels, {
      createLabel,
      labelText: (city, plot) => [clip(symbol(inv, city.symAt[plot]), 14), `${de(city.weight[plot])} %`],
    })
    if (!engine.ok) {
      setUnsupported(true)
      return
    }
    engine.setCity(cityFor(inv, layout, lastQi), { instant: true })
    // Breit beginnt es wie auf der Startseite mit dem Blick von oben auf das Logo. Schmal steht
    // die Stadt von Anfang an unter dem Text, dort wächst sie nur aus dem Boden.
    if (wideQuery.matches) engine.playIntro()
    else engine.grow()
    engine.start()
    if (reduced) return () => engine.destroy()

    const quarterAt = (p: number): number => {
      if (p <= PHASE.rewind[0]) return lastQi
      if (p < PHASE.rewind[1]) return Math.round(lerp(lastQi, 0, ease(span(PHASE.rewind[0], PHASE.rewind[1], p))))
      if (p <= PHASE.travel[0]) return 0
      if (p >= PHASE.travel[1]) return lastQi
      const want = span(PHASE.travel[0], PHASE.travel[1], p) * dwell[lastQi]
      const i = dwell.findIndex(sum => sum > want)
      return i < 0 ? lastQi : i
    }
    const sceneAt = (p: number): Scene =>
      p < PHASE.introOut ? 'intro' : p < PHASE.travel[0] ? 'rewind' : p < PHASE.travel[1] + 0.02 ? 'travel' : 'out'

    let shown = lastQi
    let shownScene: Scene = 'intro'
    let day = false
    let ps = progress.current
    let prev = performance.now()
    let raf = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - prev) / 1000)
      prev = now
      const target = progress.current
      // Außerhalb des Bilds ruht die Szene; beim Wiedereintritt geht es ohne Nachlauf weiter
      if (!engine.inView) {
        ps = target
        return
      }
      ps += (target - ps) * (1 - Math.exp(-dt * 9))
      if (Math.abs(target - ps) < 0.0003) ps = target

      const view = viewAt(ps, wideQuery.matches)
      engine.view = view

      const q = quarterAt(ps)
      if (q !== shown) {
        // Käufe leuchten grün, Verkäufe rot: nur auf dem Weg nach vorn, nicht beim Zurückspulen
        engine.setCity(cityFor(inv, layout, q), { fast: true, wave: false, pulse: q > shown && ps > PHASE.travel[0] })
        shown = q
        setQi(q)
      }
      const s = sceneAt(ps)
      if (s !== shownScene) {
        shownScene = s
        setScene(s)
      }

      const night = view.night ?? 1
      if (night < 0.5 !== day) {
        day = night < 0.5
        for (const [k, v] of Object.entries(stageVars(day ? 'day' : 'night'))) stageEl.style.setProperty(k, v)
      }
      const hud = span(PHASE.introOut - 0.01, PHASE.rewind[0] + 0.02, ps) * (1 - span(PHASE.travel[1] + 0.01, PHASE.day[0], ps))
      const out = span(PHASE.day[0] + 0.04, PHASE.day[1], ps)
      stageEl.style.setProperty('--sf-night', night.toFixed(3))
      stageEl.style.setProperty('--sf-hud', hud.toFixed(3))
      stageEl.style.setProperty('--sf-out', out.toFixed(3))
      stageEl.style.setProperty('--sf-hint', (1 - span(0.004, 0.03, ps)).toFixed(3))
      // Die große Quartalszahl wandert etwas langsamer als der Rest: eigene Ebene
      stageEl.style.setProperty('--sf-drift', `${((0.5 - span(PHASE.rewind[0], PHASE.travel[1], ps)) * 30).toFixed(1)}px`)
      if (outRef.current) outRef.current.style.visibility = out > 0.02 ? 'visible' : 'hidden'
      if (skipRef.current) skipRef.current.style.visibility = hud > 0.02 ? 'visible' : 'hidden'
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      engine.destroy()
    }
  }, [inv, layout, dwell, lastQi, progress, stage, reduced])

  if (unsupported) return null

  const q = inv.q[qi]
  const moves = [
    { tone: 'up', word: 'neu', items: q.p.filter(p => p[2] === 1 && p[1] >= MIN_WEIGHT).map(p => p[0]) },
    { tone: 'up', word: 'aufgestockt', items: q.p.filter(p => p[2] === 2 && p[1] >= MIN_WEIGHT).map(p => p[0]) },
    { tone: 'down', word: 'reduziert', items: q.p.filter(p => p[2] === 3).map(p => p[0]) },
    { tone: 'down', word: 'verkauft', items: q.sold },
  ].filter(m => m.items.length > 0)
  const mark = scene === 'travel' ? [...marks].reverse().find(m => qi >= m.qi && qi <= m.qi + HOLD) : undefined
  const years = Number(inv.q[lastQi].l.slice(3)) - Number(inv.q[0].l.slice(3))
  const who = inv.firm ?? inv.name
  const eyebrow = 'text-[11px] uppercase leading-[1.4] tracking-[0.08em] text-[color:var(--sf-muted)]'

  return (
    <>
      <style>{'@keyframes sf-in{from{opacity:0;transform:translate3d(-14px,0,0)}to{opacity:1;transform:none}}'}</style>

      {/* Ebene 0: die Stadt */}
      <div ref={boxRef} className="absolute inset-0">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Das Depot von ${inv.name} als Stadt: jede Position ist ein Turm, ein Stockwerk steht für ein Prozent des Depots.`}
          className="absolute inset-0 block h-full w-full touch-pan-y"
        />
        <div ref={labelsRef} className="pointer-events-none absolute inset-0 overflow-hidden" />
      </div>

      {/* Ebene 1: Verläufe zum Text und zu den Rändern, je einmal für Abend und Tag */}
      {[
        { rgb: NIGHT_RGB, opacity: 'var(--sf-night)' },
        { rgb: DAY_RGB, opacity: 'calc(1 - var(--sf-night))' },
      ].map(f => (
        <div key={f.rgb} aria-hidden className="pointer-events-none absolute inset-0 z-[1]" style={{ opacity: f.opacity }}>
          <div className="absolute inset-0 lg:hidden" style={{ background: fade(f.rgb, false) }} />
          <div className="absolute inset-0 hidden lg:block" style={{ background: fade(f.rgb, true) }} />
        </div>
      ))}

      {/* Ebene 2: Zeitreise, Schluss und Zeitleiste */}
      <div className="pointer-events-none absolute inset-0 z-[4] text-[color:var(--sf-ink)] transition-colors duration-300">
        <div className="mx-auto flex h-full max-w-6xl flex-col px-4 sm:px-6 lg:px-8">
          <div className="relative min-h-0 flex-1">
            {/* Quartal, Kennzahlen, Meilenstein */}
            <div className="absolute inset-x-0 top-5 lg:top-1/2 lg:max-w-[440px] lg:-translate-y-1/2" style={{ opacity: 'var(--sf-hud)' }}>
              <div className={eyebrow} style={MONO}>
                {scene === 'rewind' ? 'Zurück zur ersten Meldung' : `${inv.name}${inv.firm ? ` · ${inv.firm}` : ''}`}
              </div>
              <div
                className="mt-2 whitespace-nowrap text-[3.4rem] leading-none tracking-[-0.04em] tabular-nums sm:text-[4.5rem] lg:text-[length:clamp(4.5rem,8.4vw,7.25rem)] lg:[transform:translate3d(0,var(--sf-drift),0)]"
                style={MONO}
              >
                {q.l}
              </div>
              <div className="mt-3 text-[15px] text-[color:var(--sf-soft)] lg:mt-5 lg:text-lg">
                <span className="tabular-nums text-[color:var(--sf-ink)]" style={MONO}>
                  {money(q.tv)}
                </span>{' '}
                in {q.n} Positionen
              </div>
              <ul className="mt-2 hidden h-[44px] flex-wrap content-start gap-x-[18px] gap-y-0.5 overflow-hidden text-[13px] leading-[22px] text-[color:var(--sf-soft)] lg:flex">
                {moves.length === 0 && <li>{qi === 0 ? 'Erste Meldung in diesem Datensatz' : 'Keine Käufe oder Verkäufe gemeldet'}</li>}
                {moves.map(m => (
                  <li key={m.word} className="flex items-baseline gap-2">
                    <span className={`h-2 w-2 shrink-0 rounded-sm ${m.tone === 'up' ? 'bg-emerald-400' : 'bg-red-400'}`} />
                    <span>
                      {m.word}{' '}
                      {m.items.slice(0, 2).map((s, k) => (
                        <span key={s}>
                          {k > 0 && ', '}
                          <span className="text-xs font-medium text-[color:var(--sf-ink)]" style={MONO}>
                            {clip(symbol(inv, s), 15)}
                          </span>
                        </span>
                      ))}
                      {m.items.length > 2 && ` und ${m.items.length - 2} weitere`}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 min-h-[104px] lg:mt-7 lg:min-h-[118px]">
                {mark && (
                  <div key={mark.qi} className="border-l-2 border-[color:var(--sf-ink)] pl-4" style={{ animation: 'sf-in 420ms cubic-bezier(0.2,0.7,0.2,1) both' }}>
                    <div className="text-lg font-semibold leading-snug tracking-[-0.01em] lg:text-[22px]" style={DISPLAY}>
                      {mark.title}
                    </div>
                    <p className="mt-1 max-w-[380px] text-sm leading-relaxed text-[color:var(--sf-soft)] lg:text-[15px]">{mark.text}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Schluss bei Tag: Brücke zum nächsten Abschnitt */}
            <div
              ref={outRef}
              className="absolute inset-x-0 top-5 lg:top-1/2 lg:max-w-[470px] lg:-translate-y-1/2"
              style={{ opacity: 'var(--sf-out)', visibility: 'hidden' }}
            >
              <div className={eyebrow} style={MONO}>
                {inv.q[0].l} bis {inv.q[lastQi].l}
              </div>
              <h2
                className="mt-3 text-[2.1rem] font-semibold leading-[1.04] tracking-[-0.03em] text-[color:var(--sf-ink)] transition-colors duration-300 sm:text-5xl lg:text-[3.4rem]"
                style={DISPLAY}
              >
                {inv.q.length} Meldungen. <span className="block text-[color:var(--sf-muted)]">Eine Stadt.</span>
              </h2>
              <p className="mt-4 max-w-[420px] text-[15px] leading-relaxed text-[color:var(--sf-soft)] lg:mt-5 lg:text-[17px]">
                So zeigt dir Finclue, was ein Profi wirklich macht. Quartal für Quartal, aus den offiziellen SEC-Meldungen.
              </p>
              <Link
                href={`/superinvestor/${inv.slug}`}
                className="pointer-events-auto mt-5 inline-flex items-center gap-1.5 font-medium text-[color:var(--sf-ink)] underline-offset-4 hover:underline"
              >
                Zum Depot von {inv.name}
                <ArrowRightIcon className="h-4 w-4" />
              </Link>
            </div>
          </div>

          {/* Zeitleiste: jede Meldung ein Strich, Meilensteine mit Punkt */}
          <div className="pb-5 pt-3">
            <div className="relative mb-3">
              {skipHref && (
                <a
                  ref={skipRef}
                  href={skipHref}
                  className="pointer-events-auto absolute bottom-0 right-0 inline-flex items-center gap-1.5 text-[13px] text-[color:var(--sf-soft)] underline-offset-4 transition-colors hover:text-[color:var(--sf-ink)] hover:underline"
                  style={{ opacity: 'var(--sf-hud)', visibility: 'hidden' }}
                >
                  Überspringen
                  <ArrowDownIcon className="h-3.5 w-3.5" />
                </a>
              )}
              <div className="flex items-end justify-between gap-4" style={{ opacity: 'var(--sf-hint)' }}>
                <div className="flex items-center gap-2.5 text-[13px] text-[color:var(--sf-soft)]">
                  <span aria-hidden className="relative block h-7 w-px overflow-hidden bg-[color:var(--sf-line)]">
                    <span className="absolute inset-x-0 top-0 h-3 animate-bounce bg-[color:var(--sf-ink)]" />
                  </span>
                  Scroll: {years} Jahre {who} im Zeitraffer
                </div>
                <div className="hidden items-center gap-2 whitespace-nowrap text-xs text-[color:var(--sf-muted)] sm:flex" style={MONO}>
                  <span className="h-[5px] w-3.5 rounded-[1px] bg-[color:var(--sf-ink)]" />1 Stockwerk = 1 % des Depots
                </div>
              </div>
            </div>
            <div className="flex h-[22px] items-end border-t border-[color:var(--sf-faint)] pt-0 transition-colors duration-300">
              {inv.q.map((quarter, i) => (
                <span key={quarter.l} className="relative h-full flex-1">
                  {marks.some(m => m.qi === i) && (
                    <span className={`absolute left-1/2 top-[3px] -ml-[2px] h-1 w-1 rounded-full ${i <= qi ? 'bg-[color:var(--sf-ink)]' : 'bg-[color:var(--sf-line)]'}`} />
                  )}
                  <span
                    className={`absolute bottom-0 left-1/2 -ml-px w-0.5 rounded-[1px] transition-[height,background-color] duration-150 ${
                      i === qi ? 'h-[14px] bg-[color:var(--sf-ink)]' : i < qi ? 'h-[7px] bg-[color:var(--sf-muted)]' : 'h-[7px] bg-[color:var(--sf-line)]'
                    }`}
                  />
                </span>
              ))}
            </div>
            <div className="relative mt-1 h-4 text-[10px] leading-4 text-[color:var(--sf-muted)]" style={MONO} aria-hidden>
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
    </>
  )
}
