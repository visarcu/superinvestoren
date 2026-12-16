// Abschnitte der Fahrt im Scroll-Hero, als Anteil des Scroll-Wegs (0 bis 1).
// Eigene Datei ohne Abhängigkeiten, damit die Hülle sie kennt, ohne den Film zu laden.

export const PHASE = {
  /** Bis hier ist der Text der Startseite ausgeblendet */
  introOut: 0.07,
  /** Die Stadt läuft zurück bis zur ersten Meldung */
  rewind: [0.08, 0.17],
  /** Quartal für Quartal bis zur letzten Meldung */
  travel: [0.19, 0.74],
  /** Abend wird Tag */
  day: [0.77, 0.9],
} as const

/** Farben der Ebenen über der Szene, als CSS-Variablen an der Bühne (--sf-…) */
export const STAGE_THEME = {
  night: { ink: '#ECEDE8', soft: '#B4B6AE', muted: '#9A9C94', line: '#3A3D36', faint: '#262923', chip: 'rgba(13,14,12,0.93)' },
  day: { ink: '#111210', soft: '#3A3C36', muted: '#4B4D46', line: '#BFC1B7', faint: '#D9DBD2', chip: 'rgba(237,238,232,0.93)' },
} as const

export function stageVars(mode: keyof typeof STAGE_THEME): Record<string, string> {
  return Object.fromEntries(Object.entries(STAGE_THEME[mode]).map(([k, v]) => [`--sf-${k}`, v]))
}
