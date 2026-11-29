// src/lib/aktienSimulator.ts
//
// Rechenkern des Aktien-Simulators (/tools/aktien-simulator): 1.000 Aktien
// mit gleicher erwarteter Rendite und gleichem Risiko, monatliche
// Log-Renditen ~ N((μ − σ²/2)·dt, σ·√dt) mit dt = 1/12, Endwert = exp(Summe).
// Läuft komplett im Browser, Zufall über einen geseedeten PRNG (mulberry32 +
// Box-Muller), damit ein Link mit ?seed=… dieselben Aktien zeigt.
//
// Depots sind gleichgewichtet gekauft und danach gehalten: Jede Aktie bekommt
// am Anfang denselben Betrag, der Depot-Endwert ist der Durchschnitt der
// Endwerte. "Der Markt" sind alle 1.000 Aktien auf dieselbe Weise.

export const SIM_AKTIEN = 1000
export const SIM_RENDITE = 0.08
export const SIM_ZINS = 0.03
export const SIM_SERIE = 1000

export interface SimEinstellungen {
  /** Aktien im Depot */
  n: number
  /** Schwankung pro Jahr in Prozent */
  vol: number
  jahre: number
  seed: number
}

// Standard-Seed 827: Der Marktdurchschnitt (11,24 € aus 1 €) liegt fast genau
// beim Erwartungswert exp(0,08 · 30) = 11,02 €, und die Kennzahlen ähneln dem
// Video-Lauf (61 % im Minus, 42 Gewinner, mit 10 Aktien 86 % schlechter als
// der Markt). Andere Seeds schwanken stark, je nachdem wie hoch die wenigen
// Top-Aktien fliegen (Durchschnitt etwa 7 bis 28 €).
export const SIM_STANDARD: SimEinstellungen = { n: 10, vol: 45, jahre: 30, seed: 827 }

export const SIM_GRENZEN = {
  n: { min: 1, max: 250 },
  vol: { min: 20, max: 60 },
  jahre: { min: 10, max: 40 },
} as const

// — Zufall —

/** Gleichverteilter Zufall in [0, 1) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Standardnormalverteilter Zufall per Box-Muller, beide Werte eines Paares werden genutzt */
export function normalverteilt(zufall: () => number): () => number {
  let reserve: number | null = null
  return () => {
    if (reserve !== null) {
      const z = reserve
      reserve = null
      return z
    }
    const u1 = 1 - zufall() // (0, 1], damit log nie 0 sieht
    const u2 = zufall()
    const r = Math.sqrt(-2 * Math.log(u1))
    reserve = r * Math.sin(2 * Math.PI * u2)
    return r * Math.cos(2 * Math.PI * u2)
  }
}

/** Eigener Zufallsstrom je Zweck (z. B. Wurf Nr. 3), abgeleitet aus dem Seed */
export function teilSeed(seed: number, kanal: number): number {
  let h = (seed ^ Math.imul(kanal + 1, 0x9e3779b9)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** Kanal für die Serie aus 1.000 Würfen (einzelne Würfe nutzen 1, 2, 3 …) */
export const KANAL_SERIE = 0x5e41e

/** Jeder Klick auf "1.000-mal würfeln" zieht eine neue Serie (Nr. 1, 2, 3 …) */
export function kanalSerie(nummer: number): number {
  return KANAL_SERIE + nummer - 1
}

// — Simulation —

/** Endwerte von 1 € je Aktie nach `jahre` Jahren */
export function simuliereEndwerte({
  aktien = SIM_AKTIEN,
  jahre,
  sigma,
  mu = SIM_RENDITE,
  seed,
}: {
  aktien?: number
  jahre: number
  sigma: number
  mu?: number
  seed: number
}): Float64Array {
  const dt = 1 / 12
  const drift = (mu - (sigma * sigma) / 2) * dt
  const streuung = sigma * Math.sqrt(dt)
  const monate = Math.round(jahre * 12)
  const z = normalverteilt(mulberry32(seed))
  const endwerte = new Float64Array(aktien)
  for (let i = 0; i < aktien; i++) {
    let summe = 0
    for (let m = 0; m < monate; m++) summe += drift + streuung * z()
    endwerte[i] = Math.exp(summe)
  }
  return endwerte
}

export function renditePa(endwert: number, jahre: number): number {
  return Math.pow(endwert, 1 / jahre) - 1
}

/** Wert von 1 € zum Zins. Stetig verzinst wie in der Video-Simulation. */
export function zinsfaktor(jahre: number): number {
  return Math.exp(SIM_ZINS * jahre)
}

function durchschnitt(werte: ArrayLike<number>): number {
  let summe = 0
  for (let i = 0; i < werte.length; i++) summe += werte[i]
  return summe / werte.length
}

/**
 * Wie viele der besten Aktien zusammen den gesamten Gewinn über dem Zins
 * machen: Ihr Mehrertrag gegenüber dem Zins ist mindestens so groß wie der
 * aller Aktien zusammen, der Rest gleicht sich aus oder liegt darunter.
 */
export function gewinnerAnzahl(endwerte: ArrayLike<number>, jahre: number): number {
  const schwelle = zinsfaktor(jahre)
  const sortiert = Array.from(endwerte).sort((a, b) => b - a)
  const gesamt = sortiert.reduce((s, w) => s + (w - schwelle), 0)
  if (gesamt <= 0) return 0
  let kumuliert = 0
  for (let i = 0; i < sortiert.length; i++) {
    kumuliert += sortiert[i] - schwelle
    if (kumuliert >= gesamt) return i + 1
  }
  return sortiert.length
}

export interface MarktKennzahlen {
  anteilMinus: number
  median: number
  /** Endwert von 1 €, gleichgewichtet über alle Aktien = "der Markt" */
  markt: number
  marktPa: number
  gewinner: number
}

export function marktKennzahlen(endwerte: Float64Array, jahre: number): MarktKennzahlen {
  const sortiert = Float64Array.from(endwerte).sort()
  const mitte = sortiert.length / 2
  const median = sortiert.length % 2 ? sortiert[Math.floor(mitte)] : (sortiert[mitte - 1] + sortiert[mitte]) / 2
  let minus = 0
  for (let i = 0; i < endwerte.length; i++) if (endwerte[i] < 1) minus++
  const markt = durchschnitt(endwerte)
  return {
    anteilMinus: minus / endwerte.length,
    median,
    markt,
    marktPa: renditePa(markt, jahre),
    gewinner: gewinnerAnzahl(endwerte, jahre),
  }
}

// — Depots würfeln —

/**
 * Zieht n verschiedene Aktien (partielles Fisher-Yates). Bei gleichem Zufall
 * enthält ein größeres Depot die Aktien des kleineren.
 */
function ziehe(anzahl: number, n: number, zufall: () => number, indizes: Int32Array): void {
  for (let i = 0; i < anzahl; i++) indizes[i] = i
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(zufall() * (anzahl - i))
    const tmp = indizes[i]
    indizes[i] = indizes[j]
    indizes[j] = tmp
  }
}

export interface Depot {
  /** Positionen in `endwerte` (Aktie Nr. = Position + 1) */
  aktien: number[]
  endwert: number
}

export function wuerfleDepot(endwerte: Float64Array, n: number, zufall: () => number): Depot {
  const indizes = new Int32Array(endwerte.length)
  ziehe(endwerte.length, n, zufall, indizes)
  const aktien = Array.from(indizes.subarray(0, n))
  return { aktien, endwert: aktien.reduce((s, i) => s + endwerte[i], 0) / n }
}

/** Endwerte von `anzahl` zufälligen Depots mit je n Aktien */
export function wuerfleSerie(endwerte: Float64Array, n: number, anzahl: number, zufall: () => number): Float64Array {
  const indizes = new Int32Array(endwerte.length)
  const ergebnis = new Float64Array(anzahl)
  for (let d = 0; d < anzahl; d++) {
    ziehe(endwerte.length, n, zufall, indizes)
    let summe = 0
    for (let i = 0; i < n; i++) summe += endwerte[indizes[i]]
    ergebnis[d] = summe / n
  }
  return ergebnis
}

/** Anteil der Depots, die am Ende weniger wert sind als der Markt */
export function anteilSchlechterAlsMarkt(depotEndwerte: Float64Array, markt: number): number {
  let schlechter = 0
  for (let i = 0; i < depotEndwerte.length; i++) if (depotEndwerte[i] < markt) schlechter++
  return schlechter / depotEndwerte.length
}

// — Einstellungen in der URL (?n=10&vol=45&jahre=30&seed=…) —

function ganzzahl(wert: string | null, min: number, max: number, standard: number): number {
  if (wert === null || wert.trim() === '') return standard
  const zahl = Number(wert)
  if (!Number.isFinite(zahl)) return standard
  return Math.min(max, Math.max(min, Math.round(zahl)))
}

export function leseEinstellungen(params: URLSearchParams): SimEinstellungen {
  const seed = Number(params.get('seed'))
  return {
    n: ganzzahl(params.get('n'), SIM_GRENZEN.n.min, SIM_GRENZEN.n.max, SIM_STANDARD.n),
    vol: ganzzahl(params.get('vol'), SIM_GRENZEN.vol.min, SIM_GRENZEN.vol.max, SIM_STANDARD.vol),
    jahre: ganzzahl(params.get('jahre'), SIM_GRENZEN.jahre.min, SIM_GRENZEN.jahre.max, SIM_STANDARD.jahre),
    seed: params.has('seed') && Number.isInteger(seed) && seed >= 0 ? seed >>> 0 : SIM_STANDARD.seed,
  }
}

export function neuerSeed(): number {
  return Math.floor(Math.random() * 2 ** 31)
}
