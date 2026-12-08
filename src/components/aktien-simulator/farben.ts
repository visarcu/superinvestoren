// Kategorien und Farben des Aktien-Simulators. Eigene Datei ohne 'use client',
// damit auch das Vorschaubild (Edge) und die Server-Seite sie nutzen können.
// Die Client-Bausteine bekommen sie weiter über ./shared.

export type Kategorie = 'rot' | 'grau' | 'gruen' | 'gold'

export const KATEGORIEN: Kategorie[] = ['rot', 'grau', 'gruen', 'gold']

/** Farben im Raster und auf dunklem Grund */
export const KATEGORIE_FARBE: Record<Kategorie, string> = {
  rot: '#e5484d',
  grau: '#6b6b6b',
  gruen: '#30a46c',
  gold: '#f5b301',
}

export const ROT = KATEGORIE_FARBE.rot
export const GRUEN = KATEGORIE_FARBE.gruen

/**
 * Dieselben Kategorien für Linien und Text auf hellem Papier (wie /depot):
 * dunkler, damit sie sich vom Grund abheben. Gold und Grau wären sonst kaum zu sehen.
 */
export const KATEGORIE_FARBE_HELL: Record<Kategorie, string> = {
  rot: '#c62a2f',
  grau: '#5A5C55',
  gruen: '#18794e',
  gold: '#a87800',
}

/** Für Zahlen auf der dunklen Karte: Grau heller, sonst wie im Raster */
export const KATEGORIE_FARBE_DUNKEL: Record<Kategorie, string> = {
  ...KATEGORIE_FARBE,
  grau: '#B4B6AE',
}
