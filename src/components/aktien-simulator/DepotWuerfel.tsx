// Bereich B des Aktien-Simulators: 1.000 neue Aktien im Browser simulieren,
// ein gleichgewichtetes Depot würfeln und gegen alle 1.000 Aktien stellen.
// Einstellungen, Seed und Würfe stehen in der URL, damit Ergebnisse teilbar sind.
// Aussehen wie /depot: Regler als helle Karte, das Ergebnis als dunkle Karte
// daneben, die Verteilung aus 1.000 Würfen als helle Karte darunter.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { track } from '@vercel/analytics'
import {
  SIM_GRENZEN,
  SIM_RENDITE,
  SIM_SERIE,
  SIM_STANDARD,
  SIM_ZINS,
  anteilSchlechterAlsMarkt,
  kanalSerie,
  leseEinstellungen,
  marktKennzahlen,
  mulberry32,
  neuerSeed,
  renditePa,
  simuliereEndwerte,
  teilSeed,
  wuerfleDepot,
  wuerfleSerie,
  type SimEinstellungen,
} from '@/lib/aktienSimulator'
import AbschnittKopf from '@/components/landing/AbschnittKopf'
import QuarterMark from '@/components/landing/QuarterMark'
import { RenditeHistogramm } from './charts'
import { GRUEN, ROT, formatAnteil, formatEuro, formatGanzzahl, formatRendite, leseUrl, setzeUrl } from './shared'

const STARTKAPITAL = 10_000
const ZAHL = 'font-[family-name:var(--font-mono)] tabular-nums'
const TITEL = 'font-[family-name:var(--font-display)]'
const KARTE_HELL = 'rounded-2xl border border-[#D9DBD2] bg-[#F6F7F2] p-5 sm:p-8'
const KARTE_DUNKEL = 'rounded-2xl bg-[#161814] p-5 text-[#ECEDE8] shadow-[0_24px_48px_-24px_rgba(17,18,16,0.45)] sm:p-8'
const ROT_HELL = '#c62a2f'

/** Scrollt nur, wenn das Element unten aus dem Bild ragt (am Handy liegt das Ergebnis unter den Reglern) */
function insBild(element: HTMLElement | null) {
  requestAnimationFrame(() => {
    if (!element) return
    const { top } = element.getBoundingClientRect()
    if (top > window.innerHeight - 160) element.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function Regler({
  id,
  label,
  wert,
  min,
  max,
  einheit,
  onChange,
}: {
  id: string
  label: string
  wert: number
  min: number
  max: number
  einheit: string
  onChange: (wert: number) => void
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[15px] text-[#3A3C36]">
          {label}
        </label>
        <span className={`shrink-0 whitespace-nowrap text-[15px] font-semibold text-[#111210] ${ZAHL}`}>
          {wert}
          {einheit && `\u00a0${einheit}`}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={1}
        value={wert}
        onChange={e => onChange(Number(e.target.value))}
        className="mt-2 h-6 w-full cursor-pointer accent-[#111210]"
      />
      <div className={`flex justify-between text-[11px] text-[#8A8C84] ${ZAHL}`}>
        <span>{min}</span>
        <span>{max}</span>
      </div>
    </div>
  )
}

/** Kennzahl in der dunklen Ergebniskarte */
function Kennzahl({ titel, wert, children }: { titel: string; wert: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[#9A9C94]">{titel}</dt>
      <dd className={`mt-1 text-2xl text-[#ECEDE8] ${ZAHL}`}>{wert}</dd>
      <dd className="mt-1.5 text-[13px] leading-relaxed text-[#9A9C94]">{children}</dd>
    </div>
  )
}

export default function DepotWuerfel() {
  const [einstellungen, setEinstellungen] = useState<SimEinstellungen>(SIM_STANDARD)
  /** 0 = noch nicht gewürfelt */
  const [wurf, setWurf] = useState(0)
  const [serie, setSerie] = useState(0)
  const [kopiert, setKopiert] = useState(false)
  const geaendert = useRef(false)
  const ergebnisRef = useRef<HTMLElement>(null)
  const serieRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const params = leseUrl()
    setEinstellungen(leseEinstellungen(params))
    const w = Number(params.get('wurf'))
    const s = Number(params.get('serie'))
    if (Number.isInteger(w) && w > 0) setWurf(w)
    if (Number.isInteger(s) && s > 0) setSerie(s)
  }, [])

  // In die Adresse schreiben, aber erst nach einer Änderung und gebündelt
  // (Safari begrenzt replaceState, ein Regler feuert bei jedem Schritt)
  useEffect(() => {
    if (!geaendert.current) return
    const timer = setTimeout(() => {
      const { n, vol, jahre, seed } = einstellungen
      setzeUrl({ n, vol, jahre, seed, wurf: wurf || null, serie: serie || null })
    }, 300)
    return () => clearTimeout(timer)
  }, [einstellungen, wurf, serie])

  function aendere(patch: Partial<SimEinstellungen>) {
    geaendert.current = true
    setEinstellungen(alt => ({ ...alt, ...patch }))
  }

  const { n, vol, jahre, seed } = einstellungen
  const endwerte = useMemo(() => simuliereEndwerte({ jahre, sigma: vol / 100, seed }), [jahre, vol, seed])
  const markt = useMemo(() => marktKennzahlen(endwerte, jahre), [endwerte, jahre])

  const depot = useMemo(() => {
    if (!wurf) return null
    const d = wuerfleDepot(endwerte, n, mulberry32(teilSeed(seed, wurf)))
    let beste = d.aktien[0]
    let imMinus = 0
    for (const i of d.aktien) {
      if (endwerte[i] > endwerte[beste]) beste = i
      if (endwerte[i] < 1) imMinus++
    }
    return { ...d, rendite: renditePa(d.endwert, jahre), beste, imMinus }
  }, [endwerte, n, seed, wurf, jahre])

  const serienErgebnis = useMemo(() => {
    if (!serie) return null
    const depots = wuerfleSerie(endwerte, n, SIM_SERIE, mulberry32(teilSeed(seed, kanalSerie(serie))))
    const renditen = depots.map(e => renditePa(e, jahre))
    const sortiert = Float64Array.from(renditen).sort()
    return {
      renditen,
      schlechter: anteilSchlechterAlsMarkt(depots, markt.markt),
      median: sortiert[Math.floor(sortiert.length / 2)],
    }
  }, [endwerte, n, seed, serie, jahre, markt.markt])

  function wuerfeln() {
    geaendert.current = true
    setWurf(w => w + 1)
    track('Gewürfelt', { modus: 'einzeln', n, vol, jahre })
    insBild(ergebnisRef.current)
  }

  function serieWuerfeln() {
    geaendert.current = true
    setSerie(s => s + 1)
    track('Gewürfelt', { modus: '1000', n, vol, jahre })
    insBild(serieRef.current)
  }

  async function linkKopieren() {
    const { n: nn, vol: vv, jahre: jj, seed: ss } = einstellungen
    setzeUrl({ n: nn, vol: vv, jahre: jj, seed: ss, wurf: wurf || null, serie: serie || null })
    try {
      await navigator.clipboard.writeText(window.location.href)
      setKopiert(true)
      setTimeout(() => setKopiert(false), 2000)
    } catch {
      // Ohne Zugriff auf die Zwischenablage steht der Link trotzdem in der Adresszeile
    }
  }

  const geschlagen = depot ? depot.endwert > markt.markt : false

  const aktienText = `${formatGanzzahl(n)} ${n === 1 ? 'Aktie' : 'Aktien'}`

  return (
    <section id="wuerfeln" className="scroll-mt-16 border-t border-[#D9DBD2] bg-[#EDEEE8] text-[#111210]" aria-labelledby="depot-wuerfel">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-24 lg:px-8">
        <AbschnittKopf
          marke={3}
          etikett="Selbst ausprobieren"
          titel="Würfel dein eigenes Depot."
          titelId="depot-wuerfel"
          text={`Eine neue Simulation in deinem Browser: 1.000 Aktien, alle mit ${formatAnteil(SIM_RENDITE)} erwarteter Rendite im Jahr. Du ziehst zufällig ein paar davon, jede bekommt am Anfang denselben Betrag.`}
          hell
        />

        <div className="mt-10 grid gap-5 lg:grid-cols-12">
          {/* Einstellungen */}
          <div className={`min-w-0 lg:col-span-5 ${KARTE_HELL}`} role="group" aria-labelledby="sim-einstellungen">
            <h3 id="sim-einstellungen" className={`text-xl font-semibold text-[#111210] ${TITEL}`}>
              Dein Depot
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-[#4B4D46]">Stell ein, wie viele Aktien drin sind, und würfel los.</p>

            <div className="mt-6 grid gap-x-8 gap-y-6 md:grid-cols-3 lg:grid-cols-1">
              <Regler id="sim-n" label="Aktien im Depot" wert={n} min={SIM_GRENZEN.n.min} max={SIM_GRENZEN.n.max} einheit="" onChange={v => aendere({ n: v })} />
              <Regler id="sim-vol" label="Schwankung pro Jahr" wert={vol} min={SIM_GRENZEN.vol.min} max={SIM_GRENZEN.vol.max} einheit="%" onChange={v => aendere({ vol: v })} />
              <Regler id="sim-jahre" label="Anlagedauer" wert={jahre} min={SIM_GRENZEN.jahre.min} max={SIM_GRENZEN.jahre.max} einheit="Jahre" onChange={v => aendere({ jahre: v })} />
            </div>

            <div className="mt-7 flex flex-wrap gap-3 border-t border-[#D9DBD2] pt-6">
              <button
                type="button"
                onClick={wuerfeln}
                className="inline-flex items-center rounded-xl bg-[#111210] px-6 py-3 font-medium text-[#EDEEE8] transition-colors hover:bg-black"
              >
                Würfeln
              </button>
              <button
                type="button"
                onClick={serieWuerfeln}
                className="rounded-xl border border-[#BFC1B7] px-6 py-3 font-medium text-[#111210] transition-colors hover:bg-[#E4E5DE]"
              >
                1.000-mal würfeln
              </button>
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-[#5A5C55]">
              „1.000-mal würfeln“ zieht tausend Depots dieser Größe und zeigt, wie oft sie hinter dem Markt bleiben.
            </p>
            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <button
                type="button"
                onClick={() => aendere({ seed: neuerSeed() })}
                className="py-1 text-[#3A3C36] underline decoration-[#BFC1B7] underline-offset-4 hover:text-[#111210] hover:decoration-[#111210]"
              >
                Neue 1.000 Aktien
              </button>
              <button
                type="button"
                onClick={linkKopieren}
                className="py-1 text-[#3A3C36] underline decoration-[#BFC1B7] underline-offset-4 hover:text-[#111210] hover:decoration-[#111210]"
              >
                {kopiert ? 'Link kopiert' : 'Link zum Ergebnis kopieren'}
              </button>
            </div>
          </div>

          {/* Ergebnis */}
          <section ref={ergebnisRef} className={`flex min-w-0 scroll-mt-24 flex-col lg:col-span-7 ${KARTE_DUNKEL}`} aria-labelledby="sim-ergebnis" aria-live="polite">
            <h3 id="sim-ergebnis" className="flex items-center gap-2.5 text-[15px] text-[#9A9C94]">
              <QuarterMark filled={4} />
              {depot ? `Wurf ${formatGanzzahl(wurf)}: dein Depot mit ${aktienText}` : 'Dein Ergebnis'}
            </h3>

            {depot ? (
              <>
                <p className={`mt-5 text-[2.75rem] font-medium leading-none tracking-[-0.03em] sm:text-6xl ${ZAHL}`} style={{ color: geschlagen ? GRUEN : ROT }}>
                  {formatRendite(depot.rendite)}
                  <span className="ml-3 text-lg tracking-normal text-[#9A9C94] sm:text-xl">pro Jahr</span>
                </p>
                <p className={`mt-4 max-w-xl text-xl font-semibold leading-snug tracking-[-0.01em] text-[#ECEDE8] ${TITEL}`}>
                  {geschlagen ? 'Besser als der Markt mit allen 1.000 Aktien.' : 'Schlechter als der Markt mit allen 1.000 Aktien.'}
                </p>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#9A9C94]">
                  {n === 1
                    ? depot.imMinus
                      ? 'Deine Aktie liegt im Minus.'
                      : 'Deine Aktie liegt im Plus.'
                    : `${formatGanzzahl(depot.imMinus)} von ${formatGanzzahl(n)} Aktien liegen im Minus. Die beste, Nr. ${depot.beste + 1}, machte aus 1 € ${formatEuro(endwerte[depot.beste])}.`}
                </p>

                <table className="mt-7 w-full text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className="pb-2 pr-2 text-left align-bottom font-normal text-[#9A9C94]">
                        Nach {jahre} Jahren
                      </th>
                      <th scope="col" className="whitespace-nowrap pb-2 pl-2 text-right align-bottom font-medium text-[#ECEDE8]">
                        Dein Depot
                      </th>
                      <th scope="col" className="whitespace-nowrap pb-2 pl-2 text-right align-bottom font-medium text-[#ECEDE8]">
                        <span className="sm:hidden">Markt</span>
                        <span className="hidden sm:inline">Alle 1.000 Aktien</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-[#262923]">
                      <th scope="row" className="py-2.5 pr-2 text-left font-normal text-[#C9CBC3]">
                        Rendite pro Jahr
                      </th>
                      <td className={`whitespace-nowrap py-2.5 pl-2 text-right text-[#ECEDE8] ${ZAHL}`}>{formatRendite(depot.rendite)}</td>
                      <td className={`whitespace-nowrap py-2.5 pl-2 text-right text-[#9A9C94] ${ZAHL}`}>{formatRendite(markt.marktPa)}</td>
                    </tr>
                    <tr className="border-t border-[#4B4D46]">
                      <th scope="row" className="py-2.5 pr-2 text-left font-semibold text-[#ECEDE8]">
                        Aus {formatEuro(STARTKAPITAL)} wurden
                      </th>
                      <td className={`whitespace-nowrap py-2.5 pl-2 text-right font-semibold text-[#ECEDE8] ${ZAHL}`}>{formatEuro(depot.endwert * STARTKAPITAL)}</td>
                      <td className={`whitespace-nowrap py-2.5 pl-2 text-right font-semibold text-[#ECEDE8] ${ZAHL}`}>{formatEuro(markt.markt * STARTKAPITAL)}</td>
                    </tr>
                  </tbody>
                </table>
              </>
            ) : (
              <p className={`mt-5 text-3xl font-semibold leading-tight tracking-[-0.02em] text-[#ECEDE8] sm:text-4xl ${TITEL}`}>
                Noch nicht gewürfelt.
                <span className="block text-[#7C7F76]">Schlägt dein Depot den Markt?</span>
              </p>
            )}

            {/* Was in dieser Simulation für alle Aktien gilt */}
            <div className="mt-auto pt-8">
              <h4 className="border-t border-[#262923] pt-6 text-[13px] text-[#9A9C94]">In dieser Simulation mit {jahre} Jahren</h4>
              <dl className="mt-4 grid gap-x-6 gap-y-6 sm:grid-cols-3">
                <Kennzahl titel="Im Minus" wert={formatAnteil(markt.anteilMinus)}>
                  der 1.000 Aktien, obwohl alle gleich gut sind.
                </Kennzahl>
                <Kennzahl titel="Gewinner" wert={formatGanzzahl(markt.gewinner)}>
                  Aktien bringen zusammen den ganzen Ertrag über dem Zins von {formatAnteil(SIM_ZINS)}.
                </Kennzahl>
                <Kennzahl titel="Der Markt" wert={formatRendite(markt.marktPa)}>
                  pro Jahr mit allen 1.000 Aktien, gleichgewichtet.
                </Kennzahl>
              </dl>
            </div>
          </section>
        </div>

        {/* 1.000 Depots */}
        {serienErgebnis && (
          <div ref={serieRef} className={`mt-5 min-w-0 scroll-mt-24 ${KARTE_HELL}`} aria-live="polite">
            <div className="grid gap-x-10 gap-y-6 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <h3 className={`text-xl font-semibold text-[#111210] ${TITEL}`}>1.000 zufällige Depots mit je {aktienText}</h3>
                <p className={`mt-5 text-5xl font-medium leading-none tracking-[-0.03em] ${ZAHL}`} style={{ color: serienErgebnis.schlechter > 0.5 ? ROT_HELL : '#111210' }}>
                  {formatAnteil(serienErgebnis.schlechter)}
                </p>
                <p className="mt-3 text-[15px] leading-relaxed text-[#3A3C36]">
                  der Depots waren schlechter als der Markt. Das mittlere Depot brachte <span className={`font-semibold text-[#111210] ${ZAHL}`}>{formatRendite(serienErgebnis.median)}</span> pro
                  Jahr, der Markt <span className={`font-semibold text-[#111210] ${ZAHL}`}>{formatRendite(markt.marktPa)}</span>.
                </p>
                <p className="mt-3 text-[13px] leading-relaxed text-[#5A5C55]">Schieb den Regler „Aktien im Depot“ hoch und würfel noch einmal: Der Anteil sinkt.</p>
              </div>
              <div className="min-w-0 lg:col-span-8">
                <RenditeHistogramm renditen={serienErgebnis.renditen} markt={markt.marktPa} wurf={depot ? depot.rendite : null} />
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#4B4D46]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: ROT }} /> schlechter als der Markt
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: GRUEN }} /> besser als der Markt
                  </span>
                  {depot && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#111210]" /> dein letzter Wurf
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
