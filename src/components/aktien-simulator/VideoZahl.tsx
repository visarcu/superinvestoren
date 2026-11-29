// Bereich A des Aktien-Simulators: Zuschauer geben ihre Zahl aus dem Video
// ein und sehen, was aus 1 € geworden ist. Die Daten stammen 1:1 aus der
// Video-Simulation (public/data/skew/zahlen_ergebnis.json) und werden erst im
// Browser geladen, damit sie nicht im JS-Paket landen.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { track } from '@vercel/analytics'
import { VerlaufChart } from './charts'
import {
  KATEGORIEN,
  KATEGORIE_FARBE,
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
    <section className="rounded-xl border border-theme bg-theme-card p-4 sm:p-6" aria-labelledby="video-zahl">
      <h2 id="video-zahl" className="text-lg font-semibold text-theme-primary">
        Deine Zahl aus dem Video
      </h2>
      <p className="mt-1 text-sm text-theme-muted">
        Im Video haben 1.000 Aktien je 1 € bekommen und {jahre} Jahre gearbeitet. Gib deine Zahl ein und sieh, was daraus geworden ist.
      </p>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Eingabe und Ergebnis */}
        <div>
          <label htmlFor="video-zahl-eingabe" className="text-sm text-theme-secondary">
            Deine Zahl (1 bis {formatGanzzahl(anzahl)})
          </label>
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
            className="mt-2 w-full rounded-lg border border-theme bg-theme-input px-4 py-3 text-2xl font-[family-name:var(--font-mono)] tabular-nums text-theme-primary outline-none placeholder:text-neutral-600 focus:border-neutral-500"
          />
          {eingabe !== '' && !zahl && <p className="mt-2 text-sm text-amber-400">Bitte eine Zahl von 1 bis {formatGanzzahl(anzahl)}.</p>}

          <div className="mt-5 min-h-[168px] rounded-lg border border-theme bg-theme-secondary/40 p-4" aria-live="polite">
            {fehler ? (
              <p className="text-sm text-theme-muted">Die Daten aus dem Video konnten gerade nicht geladen werden. Lade die Seite bitte neu.</p>
            ) : !daten ? (
              <p className="text-sm text-theme-muted">Lade die 1.000 Aktien aus dem Video …</p>
            ) : aktie ? (
              <>
                <div className="text-sm text-theme-muted">Aus 1 € wurden nach {jahre} Jahren</div>
                <div className="mt-1 text-4xl font-semibold tracking-tight text-theme-primary font-[family-name:var(--font-mono)] tabular-nums">
                  {formatEuro(aktie.endwert_eur)}
                </div>
                <div className="mt-1 text-sm text-theme-secondary">
                  {formatRendite(Math.pow(aktie.verlauf[jahre], 1 / jahre) - 1)} pro Jahr
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-theme-secondary">
                    Rang <span className="font-semibold text-theme-primary">{formatGanzzahl(aktie.rang)}</span> von {formatGanzzahl(anzahl)}
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-white"
                    style={{ backgroundColor: `${KATEGORIE_FARBE[aktie.kategorie]}33`, boxShadow: `inset 0 0 0 1px ${KATEGORIE_FARBE[aktie.kategorie]}88` }}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: KATEGORIE_FARBE[aktie.kategorie] }} />
                    {satzAnfang(daten.kategorien[aktie.kategorie])}
                  </span>
                </div>
              </>
            ) : (
              <p className="text-sm text-theme-muted">Gib deine Zahl ein oder tippe unten auf ein Feld im Raster.</p>
            )}
          </div>
        </div>

        {/* Verlauf */}
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="text-sm font-medium text-theme-primary">{aktie ? `Aktie Nr. ${aktie.zahl}` : 'Verläufe aus dem Video'}</h3>
            <span className="text-xs text-theme-muted">Logarithmische Skala · gestrichelt: 1 € Einsatz</span>
          </div>
          {daten ? (
            <VerlaufChart
              faecher={faecher}
              auswahl={aktie ? { verlauf: aktie.verlauf, farbe: KATEGORIE_FARBE[aktie.kategorie], titel: `Nr. ${aktie.zahl}` } : null}
            />
          ) : (
            <div className="h-[230px] rounded-lg bg-theme-secondary/40 sm:h-[270px]" />
          )}
          <p className="mt-2 text-xs text-theme-muted">Blass im Hintergrund: 100 weitere Aktien aus dem Video (jede zehnte Zahl).</p>
        </div>
      </div>

      {/* Raster 40 × 25 */}
      <div className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-sm font-medium text-theme-primary">Alle 1.000 Zahlen</h3>
          <span className="min-h-[1rem] text-xs text-theme-muted font-[family-name:var(--font-mono)] tabular-nums">
            {hoverAktie && daten
              ? `Nr. ${hoverAktie.zahl}: ${formatEuro(hoverAktie.endwert_eur)} · ${satzAnfang(daten.kategorien[hoverAktie.kategorie])}`
              : 'Tippe auf ein Feld'}
          </span>
        </div>

        {daten && kennzahlen ? (
          <>
            <svg
              viewBox={`0 0 ${SPALTEN * 10} ${ZEILEN * 10}`}
              className="mt-3 block h-auto w-full cursor-pointer"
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

            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Kategorie hervorheben">
              {KATEGORIEN.map(k => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={hervorheben === k}
                  onClick={() => setHervorheben(hervorheben === k ? null : k)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                    hervorheben === k ? 'border-neutral-400 bg-white/[0.06] text-theme-primary' : 'border-theme text-theme-secondary hover:text-theme-primary'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: KATEGORIE_FARBE[k] }} />
                  {satzAnfang(daten.kategorien[k])}
                  <span className="text-theme-muted font-[family-name:var(--font-mono)] tabular-nums">{formatGanzzahl(kennzahlen.zaehler[k])}</span>
                </button>
              ))}
            </div>

            <p className="mt-5 text-sm text-theme-secondary">
              Mit rund {formatAnteil(kennzahlen.anteilMinus)} Wahrscheinlichkeit landet eine zufällige Zahl im Minus. Nur{' '}
              {formatGanzzahl(kennzahlen.zaehler.gold)} von {formatGanzzahl(anzahl)} Aktien machen den gesamten Gewinn.
            </p>
          </>
        ) : (
          <div className="mt-3 aspect-[40/25] w-full rounded-lg bg-theme-secondary/40" />
        )}
      </div>
    </section>
  )
}
