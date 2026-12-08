// Gemeinsame Helfer des Aktien-Simulators: Kategorie-Farben, Formatierung,
// Einstellungen in der URL und die Breite eines Containers für die Charts.
'use client'

import { useEffect, useState, type RefObject } from 'react'

export type Kategorie = 'rot' | 'grau' | 'gruen' | 'gold'

export const KATEGORIEN: Kategorie[] = ['rot', 'grau', 'gruen', 'gold']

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

const MINUS = '−'

function zahl(wert: number, stellen: number): string {
  return wert.toLocaleString('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen })
}

/** 0,34 € · 13,24 € · 2.191 € · unter 1 Cent */
export function formatEuro(wert: number): string {
  if (wert < 0.005) return 'unter 1 Cent'
  return `${zahl(wert, wert < 1000 ? 2 : 0)} €`
}

/** Achsenbeschriftung für Zehnerpotenzen: 0,01 € · 1 € · 1.000 € */
export function formatEuroAchse(wert: number): string {
  return `${wert.toLocaleString('de-DE', { maximumFractionDigits: 4 })} €`
}

/** 0,603 → "60 %" */
export function formatAnteil(anteil: number, stellen = 0): string {
  return `${zahl(anteil * 100, stellen)} %`
}

/** Rendite mit Vorzeichen: +8,4 % · −3,5 % */
export function formatRendite(rendite: number, stellen = 1): string {
  const text = zahl(Math.abs(rendite) * 100, stellen)
  const null_ = Number(text.replace(',', '.')) === 0
  return `${null_ ? '' : rendite < 0 ? MINUS : '+'}${text} %`
}

export function formatGanzzahl(wert: number): string {
  return wert.toLocaleString('de-DE')
}

/** Erster Buchstabe groß ("schlägt den Zins" → "Schlägt den Zins") */
export function satzAnfang(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// — URL —

export function leseUrl(): URLSearchParams {
  return new URLSearchParams(window.location.search)
}

/**
 * Ändert Parameter der aktuellen Adresse, ohne neu zu laden oder einen
 * Verlaufseintrag anzulegen. history.state bleibt erhalten, den braucht der
 * App Router für Zurück/Vor. null entfernt den Parameter.
 */
export function setzeUrl(werte: Record<string, string | number | null>): void {
  const url = new URL(window.location.href)
  for (const [schluessel, wert] of Object.entries(werte)) {
    if (wert === null) url.searchParams.delete(schluessel)
    else url.searchParams.set(schluessel, String(wert))
  }
  const ziel = `${url.pathname}${url.search}${url.hash}`
  if (ziel !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(window.history.state, '', ziel)
  }
}

// — Layout —

/** Breite eines Elements in Pixeln, damit Achsenschrift auf dem Handy nicht schrumpft */
export function useBreite(ref: RefObject<HTMLElement>, standard = 640): number {
  const [breite, setBreite] = useState(standard)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const messen = () => setBreite(Math.max(240, Math.round(element.getBoundingClientRect().width)))
    messen()
    const beobachter = new ResizeObserver(messen)
    beobachter.observe(element)
    return () => beobachter.disconnect()
  }, [ref])
  return breite
}
