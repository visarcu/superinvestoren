// src/lib/depotTheme.ts
// Helles oder dunkles Design im Depot. Maßgeblich ist die Klasse an <html>
// ("dark" oder "light"): Das Skript im Root-Layout setzt sie vor dem ersten
// Bild aus dem localStorage, useTheme hält sie beim Seitenwechsel. Der Hook
// hier liest sie mit, egal wer sie ändert, und schreibt die Wahl unter
// demselben Schlüssel zurück. Dunkel ist der Standard.
'use client'

import { useCallback, useSyncExternalStore } from 'react'

export type DepotTheme = 'light' | 'dark'

/** Derselbe Schlüssel wie in lib/useTheme und im Root-Layout */
export const THEME_STORAGE_KEY = 'finclue-terminal-theme'

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => observer.disconnect()
}

const readTheme = (): DepotTheme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')
const serverTheme = (): DepotTheme => 'dark'

export function applyDepotTheme(theme: DepotTheme) {
  const root = document.documentElement
  // Farbwechsel kurz überblenden (siehe depot-theme.css), danach wieder ohne Übergang
  root.classList.add('depot-theme-switching')
  root.classList.toggle('dark', theme === 'dark')
  root.classList.toggle('light', theme === 'light')
  window.setTimeout(() => root.classList.remove('depot-theme-switching'), 260)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Privater Modus ohne Speicher: die Wahl gilt dann bis zum Neuladen
  }
}

export function useDepotTheme() {
  const theme = useSyncExternalStore(subscribe, readTheme, serverTheme)
  const toggleTheme = useCallback(() => applyDepotTheme(readTheme() === 'dark' ? 'light' : 'dark'), [])
  return { theme, isLight: theme === 'light', setTheme: applyDepotTheme, toggleTheme }
}
