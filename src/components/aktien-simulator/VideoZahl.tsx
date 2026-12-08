// Bereich A des Aktien-Simulators: Zuschauer geben ihre Zahl aus dem Video
// ein und sehen, was aus 1 € geworden ist. Die Daten stammen 1:1 aus der
// Video-Simulation (public/data/skew/zahlen_ergebnis.json) und werden erst im
// Browser geladen, damit sie nicht im JS-Paket landen.
// Aussehen wie /depot: heller Abschnitt, Eingabe und Verlauf als helle Karten,
// das Ergebnis und das Raster der 1.000 Zahlen als dunkle Karten.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { track } from '@vercel/analytics'
import AbschnittKopf from '@/components/landing/AbschnittKopf'
import QuarterMark from '@/components/landing/QuarterMark'
import { VerlaufChart } from './charts'
import {
  KATEGORIEN,
  KATEGORIE_FARBE,
  KATEGORIE_FARBE_DUNKEL,
  KATEGORIE_FARBE_HELL,
  formatAnteil,
  formatEuro,
  formatGanzzahl,
  formatRendite,
  leseUrl,
  satzAnfang,
  setzeUrl,
  type Kategorie,
} from './shared'

const DATEN_URL = '/data/skew/zahlen_ergebnis.json'
const SPALTEN = 40
const ZEILEN = 25

const ZAHL = 'font-[family-name:var(--font-mono)] tabular-nums'
const TITEL = 'font-[family-name:var(--font-display)]'
const KARTE_HELL = 'rounded-2xl border border-[#D9DBD2] bg-[#F6F7F2] p-5 sm:p-8'
const KARTE_DUNKEL = 'rounded-2xl bg-[#161814] p-5 text-[#ECEDE8] shadow-[0_24px_48px_-24px_rgba(17,18,16,0.45)] sm:p-8'

interface VideoAktie {
  zahl: number
  endwert_eur: number
  rang: number
  kategorie: Kategorie
  verlauf: number[]
}

interface VideoDaten {
  parameter: { aktien: number; jahre: number; mu: number; sigma: number; zins: number; seed: number }
  kategorien: Record<Kategorie, string>
  /** Index = Zahl − 1 */
  aktien: VideoAktie[]
}

function pruefeDaten(roh: unknown): VideoDaten {
  const daten = roh as VideoDaten
  if (!daten?.parameter || !daten.kategorien || !Array.isArray(daten.aktien)) throw new Error('Unerwartetes Format')
  const aktien = [...daten.aktien].sort((a, b) => a.zahl - b.zahl)
  if (aktien.length !== daten.parameter.aktien || aktien.some((a, i) => a.zahl !== i + 1 || !KATEGORIEN.includes(a.kategorie))) {
    throw new Error('Unvollständige Daten')
  }
  return { ...daten, aktien }
}

function leseZahl(text: string, max: number): number | null {
  if (!/^\s*\d{1,4}\s*$/.test(text)) return null
  const zahl = Number(text)
  return zahl >= 1 && zahl <= max ? zahl : null
}

export default function VideoZahl() {
  const [daten, setDaten] = useState<VideoDaten | null>(null)
  const [fehler, setFehler] = useState(false)
  const [eingabe, setEingabe] = useState('')
  const [hervorheben, setHervorheben] = useState<Kategorie | null>(null)
  const [rasterHover, setRasterHover] = useState<number | null>(null)
  const eingabeFeld = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let aktiv = true
    fetch(DATEN_URL)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then(roh => aktiv && setDaten(pruefeDaten(roh)))
      .catch(err => {
        if (process.env.NODE_ENV === 'development') console.error('Aktien-Simulator: Video-Daten', err)
        if (aktiv) setFehler(true)
      })
    const ausUrl = leseUrl().get('zahl')
    if (ausUrl && /^\d{1,4}$/.test(ausUrl)) setEingabe(ausUrl)
    return () => {
      aktiv = false
    }
  }, [])

  const anzahl = daten?.aktien.length ?? 1000
  const zahl = leseZahl(eingabe, anzahl)
  const aktie = daten && zahl ? daten.aktien[zahl - 1] : null

  // Zahl in die Adresse schreiben (teilbar) und gezählt, sobald sie kurz stehen bleibt
  useEffect(() => {
    if (!daten) return
    const timer = setTimeout(() => {
      setzeUrl({ zahl: zahl ?? null })
      if (zahl) track('Zahl geprüft', { zahl })
    }, 900)
    return () => clearTimeout(timer)
  }, [zahl, daten])

  const kennzahlen = useMemo(() => {
    if (!daten) return null
    const zaehler = { rot: 0, grau: 0, gruen: 0, gold: 0 } as Record<Kategorie, number>
    for (const a of daten.aktien) zaehler[a.kategorie]++
    return { zaehler, anteilMinus: zaehler.rot / daten.aktien.length }
  }, [daten])

  // Jede zehnte Zahl als blasser Fächer im Hintergrund
  const faecher = useMemo(
    () => (daten ? daten.aktien.filter(a => a.zahl % 10 === 0 && a.zahl !== zahl).map(a => a.verlauf) : []),
    [daten, zahl],
  )

  const jahre = daten?.parameter.jahre ?? 30

  function waehle(neu: number) {
    setEingabe(String(neu))
  }

  function rasterZahl(event: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>): number | null {
    const wert = (event.target as Element).getAttribute?.('data-zahl')
    return wert ? Number(wert) : null
  }

  const hoverAktie = daten && rasterHover ? daten.aktien[rasterHover - 1] : null

  return (
    <section id="zahl" className="scroll-mt-16 border-t border-[#D9DBD2] bg-[#EDEEE8] text-[#111210]" aria-labelledby="video-zahl">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-24 lg:px-8">
        <AbschnittKopf
          marke={2}
          etikett="Aus dem Video"
          titel="Was wurde aus deinem Euro?"
          titelId="video-zahl"
          text={`Im Video haben 1.000 Aktien je 1 € bekommen und ${jahre} Jahre gearbeitet. Gib deine Zahl ein und sieh, was daraus geworden ist.`}
          hell
        />

        <div className="mt-10 grid gap-5 lg:grid-cols-12">
          {/* Eingabe und Ergebnis. min-w-0: sonst dehnt das Diagramm daneben die Spalten */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-5">
            <div className={KARTE_HELL}>
              <label htmlFor="video-zahl-eingabe" className={`text-xl font-semibold text-[#111210] ${TITEL}`}>
                Deine Zahl
              </label>
              <p className="mt-1 text-sm text-[#4B4D46]">Von 1 bis {formatGanzzahl(anzahl)}, so wie im Video.</p>
              <input
                ref={eingabeFeld}
                id="video-zahl-eingabe"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                placeholder="z. B. 777"
                value={eingabe}
                onChange={e => setEingabe(e.target.value.replace(/[^\d]/g, ''))}
                className={`mt-4 w-full scroll-mt-24 rounded-xl border border-[#BFC1B7] bg-white px-4 py-3 text-3xl text-[#111210] outline-none placeholder:text-[#A9ABA2] focus:border-[#111210] ${ZAHL}`}
              />
              {eingabe !== '' && !zahl && <p className="mt-2 text-sm text-[#c62a2f]">Bitte eine Zahl von 1 bis {formatGanzzahl(anzahl)}.</p>}
            </div>

            <div className={`flex min-h-[15rem] flex-col ${KARTE_DUNKEL}`} aria-live="polite">
              <h3 className="flex items-center gap-2.5 text-[15px] text-[#9A9C94]">
                <QuarterMark filled={4} />
                {aktie ? `Aktie Nr. ${aktie.zahl}` : 'Dein Ergebnis'}
              </h3>
              {fehler ? (
                <p className="mt-5 text-[15px] leading-relaxed text-[#B4B6AE]">Die Daten aus dem Video konnten gerade nicht geladen werden. Lade die Seite bitte neu.</p>
              ) : !daten ? (
                <p className="mt-5 text-[15px] leading-relaxed text-[#B4B6AE]">Lade die 1.000 Aktien aus dem Video …</p>
              ) : aktie ? (
                <>
                  <p className="mt-5 text-sm text-[#9A9C94]">Aus 1&nbsp;€ wurden nach {jahre} Jahren</p>
                  <p
                    className={`mt-2 text-[2.75rem] font-medium leading-none tracking-[-0.03em] sm:text-6xl ${ZAHL}`}
                    style={{ color: KATEGORIE_FARBE_DUNKEL[aktie.kategorie] }}
                  >
                    {formatEuro(aktie.endwert_eur)}
                  </p>
                  <p className={`mt-3 text-[15px] text-[#C9CBC3] ${ZAHL}`}>{formatRendite(Math.pow(aktie.verlauf[jahre], 1 / jahre) - 1)} pro Jahr</p>
                  <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[#262923] pt-4 text-sm">
                    <span className="text-[#B4B6AE]">
                      Rang <span className={`font-semibold text-[#ECEDE8] ${ZAHL}`}>{formatGanzzahl(aktie.rang)}</span> von {formatGanzzahl(anzahl)}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3A3D36] px-2.5 py-1 text-xs font-medium text-[#ECEDE8]">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: KATEGORIE_FARBE[aktie.kategorie] }} />
                      {satzAnfang(daten.kategorien[aktie.kategorie])}
                    </span>
                  </div>
                </>
              ) : (
                <p className={`mt-5 text-2xl font-semibold leading-snug tracking-[-0.01em] text-[#ECEDE8] ${TITEL}`}>
                  Gib oben deine Zahl ein
                  <span className="block text-[#7C7F76]">oder tippe unten auf ein Feld.</span>
                </p>
              )}
            </div>
          </div>

          {/* Verlauf */}
          <div className={`min-w-0 lg:col-span-7 ${KARTE_HELL}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h3 className={`text-xl font-semibold text-[#111210] ${TITEL}`}>{aktie ? `Der Weg von Nr. ${aktie.zahl}` : 'Verläufe aus dem Video'}</h3>
              <span className="text-xs text-[#5A5C55]">Logarithmische Skala, gestrichelt: 1&nbsp;€ Einsatz</span>
            </div>
            <div className="mt-5">
              {daten ? (
                <VerlaufChart
                  faecher={faecher}
                  auswahl={
                    aktie
                      ? { verlauf: aktie.verlauf, farbe: KATEGORIE_FARBE_HELL[aktie.kategorie], farbeDunkel: KATEGORIE_FARBE[aktie.kategorie], titel: `Nr. ${aktie.zahl}` }
                      : null
                  }
                />
              ) : (
                <div className="h-[230px] rounded-xl bg-[#E4E5DE] sm:h-[270px]" />
              )}
            </div>
            <p className="mt-3 text-[13px] text-[#5A5C55]">Blass im Hintergrund: 100 weitere Aktien aus dem Video (jede zehnte Zahl).</p>
          </div>
        </div>

        {/* Raster 40 × 25 auf dunkler Karte: Die Farben der Kategorien leuchten dort am besten */}
        <div className={`mt-5 ${KARTE_DUNKEL}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h3 className={`text-xl font-semibold text-[#ECEDE8] ${TITEL}`}>Alle 1.000 Zahlen</h3>
            <span className={`min-h-[1rem] text-xs text-[#9A9C94] ${ZAHL}`}>
              {hoverAktie && daten
                ? `Nr. ${hoverAktie.zahl}: ${formatEuro(hoverAktie.endwert_eur)}, ${satzAnfang(daten.kategorien[hoverAktie.kategorie])}`
                : 'Tippe auf ein Feld'}
            </span>
          </div>

          {daten && kennzahlen ? (
            <>
              <svg
                viewBox={`0 0 ${SPALTEN * 10} ${ZEILEN * 10}`}
                className="mt-5 block h-auto w-full cursor-pointer"
                role="group"
                aria-label="Raster aller 1.000 Zahlen in den Farben ihrer Kategorie"
                onClick={e => {
                  const z = rasterZahl(e)
                  if (z) {
                    waehle(z)
                    eingabeFeld.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                  }
                }}
                onPointerMove={e => setRasterHover(rasterZahl(e))}
                onPointerLeave={() => setRasterHover(null)}
              >
                {daten.aktien.map((a, i) => {
                  const spalte = i % SPALTEN
                  const zeile = Math.floor(i / SPALTEN)
                  const gedimmt = hervorheben !== null && a.kategorie !== hervorheben
                  const gewaehlt = a.zahl === zahl
                  return (
                    <rect
                      key={a.zahl}
                      data-zahl={a.zahl}
                      x={spalte * 10 + 0.8}
                      y={zeile * 10 + 0.8}
                      width={8.4}
                      height={8.4}
                      rx={1.6}
                      fill={KATEGORIE_FARBE[a.kategorie]}
                      opacity={gedimmt ? 0.12 : a.zahl === rasterHover ? 1 : 0.88}
                      stroke={gewaehlt ? '#ffffff' : 'none'}
                      strokeWidth={gewaehlt ? 1.6 : 0}
                    >
                      <title>{`Nr. ${a.zahl}: ${formatEuro(a.endwert_eur)}`}</title>
                    </rect>
                  )
                })}
              </svg>

              <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Kategorie hervorheben">
                {KATEGORIEN.map(k => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={hervorheben === k}
                    onClick={() => setHervorheben(hervorheben === k ? null : k)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[13px] transition-colors ${
                      hervorheben === k ? 'border-[#ECEDE8] bg-[#262923] text-[#ECEDE8]' : 'border-[#3A3D36] text-[#C9CBC3] hover:border-[#5A5C55] hover:text-[#ECEDE8]'
                    }`}
                  >
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: KATEGORIE_FARBE[k] }} />
                    {satzAnfang(daten.kategorien[k])}
                    <span className={`text-[#9A9C94] ${ZAHL}`}>{formatGanzzahl(kennzahlen.zaehler[k])}</span>
                  </button>
                ))}
              </div>

              <p className="mt-6 max-w-3xl text-[15px] leading-relaxed text-[#B4B6AE]">
                Mit rund <span className={`font-semibold text-[#ECEDE8] ${ZAHL}`}>{formatAnteil(kennzahlen.anteilMinus)}</span> Wahrscheinlichkeit landet eine zufällige
                Zahl im Minus. Nur <span className={`font-semibold text-[#ECEDE8] ${ZAHL}`}>{formatGanzzahl(kennzahlen.zaehler.gold)}</span> von{' '}
                {formatGanzzahl(anzahl)} Aktien bringen zusammen den ganzen Ertrag über dem Zins.
              </p>
            </>
          ) : (
            <div className="mt-5 aspect-[40/25] w-full rounded-xl bg-[#1F211D]" />
          )}
        </div>
      </div>
    </section>
  )
}
