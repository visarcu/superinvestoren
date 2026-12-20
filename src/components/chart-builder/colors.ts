// src/components/chart-builder/colors.ts
// Acht Farben in fester Reihenfolge, je eine pro Aktie. Die Werte stehen als
// Variablen --cmp-1 bis --cmp-8 in compare.css, hell und dunkel getrennt
// gewählt und auf Farbfehlsichtigkeit geprüft (benachbarte Paare). Mehr als acht
// Aktien gibt es deshalb nicht.

export const COLOR_SLOTS = 8

export const slotColor = (slot: number): string => `var(--cmp-${(slot % COLOR_SLOTS) + 1})`

/** Mehrere Kennzahlen derselben Aktie in einem Feld: Helligkeit bei Balken, Strichart bei Linien */
export const BAR_OPACITY = [1, 0.62, 0.38, 0.2]
export const LINE_DASH = ['', '6 4', '1.5 3.5', '10 3 2 3']
