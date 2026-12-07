// src/lib/depotShare.ts
//
// Geteilte Depots: Typen und Adressen für Server und Browser. Ein Depot bekommt
// auf Wunsch seines Inhabers einen öffentlichen Link finclue.de/depot/<token>.
// Dort stehen nur Prozentwerte (Gewichte, Rendite), nie Eurobeträge,
// Stückzahlen oder Buchungen. Laden und Speichern: lib/depotShareServer.
//
// Ohne Abhängigkeiten, damit Browser, Server und Edge-Routen es nutzen können.

export const SHARE_TOKEN_PATTERN = /^[a-z0-9]{10,32}$/
export const SHARE_TITLE_MAX = 60
/** Überschrift der öffentlichen Seite, wenn der Inhaber keine eigene gesetzt hat */
export const SHARE_DEFAULT_TITLE = 'Geteiltes Depot'

/** Freigabe eines Depots, so wie der Inhaber sie in der Oberfläche sieht */
export interface DepotShare {
  portfolioId: string
  token: string
  title: string | null
  showPerformance: boolean
  createdAt: string
}

/** Pfad der öffentlichen Seite (auf der Hauptseite, nicht auf depot.finclue.de) */
export function sharedDepotPath(token: string): string {
  return `/depot/${token}`
}

/** Titel säubern: keine Steuerzeichen, keine Links, höchstens SHARE_TITLE_MAX Zeichen. Leer = null. */
export function cleanShareTitle(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const title = input
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/(?:https?:\/\/|www\.)\S*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SHARE_TITLE_MAX)
    .trim()
  return title || null
}

// — Vorschaubild (/api/og/depot) —
// Die Seite gibt dem Bild die größten Positionen in der Adresse mit. Die Bild-Route
// braucht so keine Datenbank, und es steht nichts im Bild, was nicht auch auf der Seite steht.

export const OG_MAX_TOWERS = 12
const OG_SYMBOL = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/

export interface OgTower {
  symbol: string
  percent: number
}

/** "NVDA:23.4,MSFT:12.1" */
export function encodeOgTowers(towers: OgTower[]): string {
  return towers
    .filter(t => OG_SYMBOL.test(t.symbol.toUpperCase()) && t.percent > 0)
    .slice(0, OG_MAX_TOWERS)
    .map(t => `${t.symbol.toUpperCase()}:${Math.round(t.percent * 10) / 10}`)
    .join(',')
}

export function decodeOgTowers(value: string | null): OgTower[] {
  if (!value) return []
  const towers: OgTower[] = []
  for (const part of value.split(',').slice(0, OG_MAX_TOWERS)) {
    const [symbol, raw] = part.split(':')
    const percent = Number(raw)
    if (!symbol || !OG_SYMBOL.test(symbol) || !Number.isFinite(percent) || percent <= 0 || percent > 100) continue
    towers.push({ symbol, percent })
  }
  return towers.sort((a, b) => b.percent - a.percent)
}
