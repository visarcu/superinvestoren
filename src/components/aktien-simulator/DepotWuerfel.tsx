// Bereich B des Aktien-Simulators: 1.000 neue Aktien im Browser simulieren,
// ein gleichgewichtetes Depot würfeln und gegen alle 1.000 Aktien stellen.
// Einstellungen, Seed und Würfe stehen in der URL, damit Ergebnisse teilbar sind.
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
import { RenditeHistogramm } from './charts'
import { GRUEN, ROT, formatAnteil, formatEuro, formatGanzzahl, formatRendite, leseUrl, setzeUrl } from './shared'

const STARTKAPITAL = 10_000
const ZAHL = 'font-[family-name:var(--font-mono)] tabular-nums'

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
        <label htmlFor={id} className="text-sm text-theme-secondary">
          {label}
        </label>
        <span className={`text-sm font-semibold text-theme-primary ${ZAHL}`}>
          {wert} {einheit}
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
        className="mt-2 h-6 w-full cursor-pointer accent-emerald-500"
      />
      <div className={`flex justify-between text-[11px] text-theme-muted ${ZAHL}`}>
        <span>{min}</span>
        <span>{max}</span>
      </div>
    </div>
  )
}

function Ergebnis({ label, rendite, endwert, betont }: { label: string; rendite: number; endwert: number; betont?: boolean }) {
  return (
    <div className={`rounded-lg border p-4 ${betont ? 'border-neutral-600 bg-white/[0.03]' : 'border-theme'}`}>
      <div className="text-sm text-theme-muted">{label}</div>
      <div className={`mt-1 text-2xl font-semibold text-theme-primary ${ZAHL}`}>{formatRendite(rendite)} pro Jahr</div>
      <div className="mt-1 text-sm text-theme-secondary">
        Aus {formatEuro(STARTKAPITAL)} wurden <span className={ZAHL}>{formatEuro(endwert * STARTKAPITAL)}</span>
      </div>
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
  }

  function serieWuerfeln() {
    geaendert.current = true
    setSerie(s => s + 1)
    track('Gewürfelt', { modus: '1000', n, vol, jahre })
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

  return (
    <section className="rounded-xl border border-theme bg-theme-card p-4 sm:p-6" aria-labelledby="depot-wuerfel">
      <h2 id="depot-wuerfel" className="text-lg font-semibold text-theme-primary">
        Würfel dein eigenes Depot
      </h2>
      <p className="mt-1 text-sm text-theme-muted">
        Eine neue Simulation in deinem Browser: 1.000 Aktien, alle mit {formatAnteil(SIM_RENDITE)} erwarteter Rendite pro Jahr. Der Zins liegt bei{' '}
        {formatAnteil(SIM_ZINS)}. Jede Aktie in deinem Depot bekommt am Anfang denselben Betrag.
      </p>

      <div className="mt-6 grid gap-6 md:grid-cols-3">
        <Regler id="sim-n" label="Aktien im Depot" wert={n} min={SIM_GRENZEN.n.min} max={SIM_GRENZEN.n.max} einheit="" onChange={v => aendere({ n: v })} />
        <Regler id="sim-vol" label="Schwankung pro Jahr" wert={vol} min={SIM_GRENZEN.vol.min} max={SIM_GRENZEN.vol.max} einheit="%" onChange={v => aendere({ vol: v })} />
        <Regler id="sim-jahre" label="Anlagedauer" wert={jahre} min={SIM_GRENZEN.jahre.min} max={SIM_GRENZEN.jahre.max} einheit="Jahre" onChange={v => aendere({ jahre: v })} />
      </div>

      <p className="mt-5 rounded-lg bg-theme-secondary/40 px-4 py-3 text-sm text-theme-secondary">
        In dieser Simulation liegen <span className={`font-semibold text-theme-primary ${ZAHL}`}>{formatAnteil(markt.anteilMinus)}</span> der Aktien nach {jahre}{' '}
        Jahren im Minus, und <span className={`font-semibold text-theme-primary ${ZAHL}`}>{formatGanzzahl(markt.gewinner)}</span> Aktien machen den gesamten Gewinn.
        Alle 1.000 zusammen bringen <span className={`font-semibold text-theme-primary ${ZAHL}`}>{formatRendite(markt.marktPa)}</span> pro Jahr.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={wuerfeln}
          className="rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-black transition-colors hover:bg-neutral-200"
        >
          Würfeln
        </button>
        <button
          type="button"
          onClick={serieWuerfeln}
          className="rounded-lg border border-neutral-600 px-5 py-2.5 text-sm font-semibold text-theme-primary transition-colors hover:border-neutral-400 hover:bg-white/[0.04]"
        >
          1.000-mal würfeln
        </button>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:ml-auto">
          <button
            type="button"
            onClick={() => aendere({ seed: neuerSeed() })}
            className="py-2 text-sm text-theme-secondary underline-offset-4 hover:text-theme-primary hover:underline"
          >
            Neue 1.000 Aktien
          </button>
          <button
            type="button"
            onClick={linkKopieren}
            className="py-2 text-sm text-theme-secondary underline-offset-4 hover:text-theme-primary hover:underline"
          >
            {kopiert ? 'Link kopiert' : 'Link zum Ergebnis kopieren'}
          </button>
        </div>
      </div>

      {depot && (
        <div className="mt-6" aria-live="polite">
          <div className="grid gap-3 sm:grid-cols-2">
            <Ergebnis label={`Dein Depot mit ${formatGanzzahl(n)} ${n === 1 ? 'Aktie' : 'Aktien'} (Wurf ${wurf})`} rendite={depot.rendite} endwert={depot.endwert} betont />
            <Ergebnis label="Alle 1.000 Aktien (gleichgewichtet)" rendite={markt.marktPa} endwert={markt.markt} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-theme-secondary">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-white"
              style={{ backgroundColor: `${geschlagen ? GRUEN : ROT}33`, boxShadow: `inset 0 0 0 1px ${geschlagen ? GRUEN : ROT}88` }}
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: geschlagen ? GRUEN : ROT }} />
              {geschlagen ? 'Markt geschlagen' : 'Markt nicht geschlagen'}
            </span>
            <span>
              {n === 1
                ? depot.imMinus
                  ? 'Deine Aktie liegt im Minus.'
                  : 'Deine Aktie liegt im Plus.'
                : `${formatGanzzahl(depot.imMinus)} von ${formatGanzzahl(n)} Aktien liegen im Minus. Beste: Nr. ${depot.beste + 1}, aus 1 € wurden ${formatEuro(endwerte[depot.beste])}.`}
            </span>
          </div>
        </div>
      )}

      {serienErgebnis && (
        <div className="mt-8" aria-live="polite">
          <h3 className="text-sm font-medium text-theme-primary">1.000 zufällige Depots mit je {formatGanzzahl(n)} {n === 1 ? 'Aktie' : 'Aktien'}</h3>
          <p className="mt-1 text-sm text-theme-secondary">
            <span className={`text-2xl font-semibold text-theme-primary ${ZAHL}`}>{formatAnteil(serienErgebnis.schlechter)}</span> der Depots waren schlechter als der
            Markt. Das mittlere Depot brachte <span className={ZAHL}>{formatRendite(serienErgebnis.median)}</span> pro Jahr, der Markt{' '}
            <span className={ZAHL}>{formatRendite(markt.marktPa)}</span>.
          </p>
          <div className="mt-4">
            <RenditeHistogramm renditen={serienErgebnis.renditen} markt={markt.marktPa} wurf={depot ? depot.rendite : null} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-theme-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: ROT }} /> schlechter als der Markt
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: GRUEN }} /> besser als der Markt
            </span>
            {depot && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-white" /> dein letzter Wurf
              </span>
            )}
          </div>
        </div>
      )}

      {!depot && !serienErgebnis && (
        <p className="mt-6 text-sm text-theme-muted">Würfel ein Depot oder gleich 1.000 auf einmal. Mit dem Regler oben stellst du ein, wie viele Aktien drin sind.</p>
      )}
    </section>
  )
}
