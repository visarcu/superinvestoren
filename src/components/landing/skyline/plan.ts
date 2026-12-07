// Stadtplan der Skyline und die Zuordnung der 13F-Daten zu Bauplätzen.
//
// Die Stadt besteht aus 5 × 5 Blöcken mit je vier quadratischen Bauplätzen:
// das Vierfeld-Motiv aus dem Finclue-Logo als Grundriss. Der mittlere Block
// trägt die drei größten Positionen (oben links, oben rechts, unten links),
// sein viertes Feld bleibt frei.

export const NB = 5
export const BLOCK = 3.7
export const OFF = 0.73
export const FOOT = 1.26
/** Höhe eines Stockwerks. Ein Stockwerk steht für ein Prozent des Depots. */
export const PITCH = 0.3
/** Ab diesem Gewicht (in Prozent) steht eine Position als Turm */
export const MIN_WEIGHT = 0.5

export interface Plot {
  x: number
  z: number
  /** Abstand zur Stadtmitte */
  r: number
}

export const PLAN: { plots: Plot[]; yours: Plot } = (() => {
  const all: (Plot & { mid: boolean; dx: number; dz: number })[] = []
  const c = (NB - 1) / 2
  for (let bz = 0; bz < NB; bz++) {
    for (let bx = 0; bx < NB; bx++) {
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const x = (bx - c) * BLOCK + dx * OFF
        const z = (bz - c) * BLOCK + dz * OFF
        all.push({ x, z, r: Math.hypot(x, z), mid: bx === c && bz === c, dx, dz })
      }
    }
  }
  const pick = (dx: number, dz: number) => all.find(p => p.mid && p.dx === dx && p.dz === dz)!
  // Die drei Felder des Logos zuerst. Unten rechts bleibt frei.
  const first = [pick(-1, -1), pick(1, -1), pick(-1, 1)]
  // Danach von innen nach außen; bei gleichem Abstand zuerst die Plätze hinten (weg von der Kamera)
  const rest = all.filter(p => !p.mid).sort((a, b) => Math.round(a.r * 50) - Math.round(b.r * 50) || a.x + a.z - (b.x + b.z))
  return { plots: [...first, ...rest], yours: pick(1, 1) }
})()

export const NP = PLAN.plots.length

// — Daten aus scripts/buildSkylineData.ts —

/** [Titelnummer, Gewicht in %, Status (0 unverändert, 1 neu, 2 aufgestockt, 3 reduziert), Stückzahl-Änderung in %] */
export type SkylinePosition = [number, number, number, number | null]

export interface SkylineQuarter {
  /** Berichtsquartal, z. B. "Q3 2026" */
  l: string
  /** Datum der Meldung */
  d: string
  /** Depotwert in Mrd. USD */
  tv: number
  /** Anzahl aller Positionen */
  n: number
  p: SkylinePosition[]
  /** Titelnummern, die seit dem Vorquartal ganz verkauft wurden */
  sold: number[]
}

export interface SkylineInvestor {
  slug: string
  /** Kurzname für die Auswahl */
  short: string
  name: string
  firm: string | null
  /** [Ticker oder null, Anzeigename] */
  syms: [string | null, string][]
  q: SkylineQuarter[]
}

export interface SkylineData {
  generatedAt: string
  investors: SkylineInvestor[]
}

/** Belegung der Bauplätze für ein Quartal */
export interface City {
  /** Titelnummer je Bauplatz, -1 = nie bebaut */
  symAt: Int16Array
  weight: Float32Array
  status: Uint8Array
  change: (number | null)[]
  /** Bauplätze, deren Position seit dem Vorquartal verkauft wurde */
  sold: number[]
}

export function emptyCity(): City {
  return {
    symAt: new Int16Array(NP).fill(-1),
    weight: new Float32Array(NP),
    status: new Uint8Array(NP),
    change: new Array<number | null>(NP).fill(null),
    sold: [],
  }
}

/**
 * Fester Bauplatz je Titel über alle Quartale. Heutige Positionen bekommen die
 * Plätze in der Mitte (nach Gewicht), frühere Positionen die Plätze außen herum.
 */
export function layoutFor(inv: SkylineInvestor): Map<number, number> {
  const last = inv.q[inv.q.length - 1]
  const cur = new Map(last.p.map(p => [p[0], p[1]]))
  const max = new Map<number, number>()
  for (const q of inv.q) {
    for (const p of q.p) {
      if (p[1] >= MIN_WEIGHT) max.set(p[0], Math.max(max.get(p[0]) ?? 0, p[1]))
    }
  }
  const held = (s: number) => (cur.get(s) ?? 0) >= MIN_WEIGHT
  const order = [...max.keys()].sort((a, b) => {
    if (held(a) !== held(b)) return held(a) ? -1 : 1
    return held(a) ? cur.get(b)! - cur.get(a)! : max.get(b)! - max.get(a)!
  })
  return new Map(order.slice(0, NP).map((s, i) => [s, i]))
}

export function cityFor(inv: SkylineInvestor, layout: Map<number, number>, qi: number): City {
  const c = emptyCity()
  const q = inv.q[qi]
  for (const [s, i] of layout) c.symAt[i] = s
  for (const p of q.p) {
    const i = layout.get(p[0])
    if (i === undefined) continue
    c.weight[i] = p[1]
    c.status[i] = p[2]
    c.change[i] = p[3]
  }
  c.sold = q.sold.flatMap(s => layout.get(s) ?? [])
  return c
}

/**
 * Stadt aus einer einfachen Gewichtsliste (Musterdepot der Depot-Seite), größte Position
 * zuerst. Die drei größten stehen auf den Feldern des Logos, die übrigen auf Plätzen
 * dahinter, sodass das freie vierte Feld vorn offen bleibt. symAt ist die Stelle in der Liste.
 */
export function cityFromWeights(weights: number[]): City {
  const c = emptyCity()
  const back = PLAN.plots.map((_, i) => i).filter(i => i < 3 || PLAN.plots[i].x + PLAN.plots[i].z < 0.5)
  weights.slice(0, back.length).forEach((weight, k) => {
    c.symAt[back[k]] = k
    c.weight[back[k]] = weight
  })
  return c
}

/**
 * Prozent je Stockwerk für ein Depot mit beliebigen Gewichten (eigenes Depot im Workspace,
 * geteiltes Depot). Üblich ist 1. Zwei Sonderfälle bekommen einen anderen Maßstab, damit die
 * Stadt ins Bild passt:
 * - wenige, sehr große Positionen: eine einzige Position wäre sonst eine Nadel aus 100 Stockwerken
 * - viele gleich kleine Positionen: sonst ein flaches Feld aus zwei, drei Stockwerken
 */
export function floorScale(percents: number[]): number {
  const max = percents[0] ?? 0
  if (max <= 0) return 1
  if (max < 4) return 0.25
  if (max < 8) return 0.5
  // Breite der Stadt: der äußerste bebaute Platz, so wie die Kamera in der Engine rechnet
  const city = cityFromWeights(percents)
  let radius = 2.2
  city.symAt.forEach((sym, plot) => {
    if (sym >= 0) radius = Math.max(radius, PLAN.plots[plot].r + FOOT * 0.75)
  })
  // Der höchste Turm soll höchstens etwas höher sein, als die Stadt breit ist
  return Math.max(1, Math.ceil(max / (11 * radius)))
}
