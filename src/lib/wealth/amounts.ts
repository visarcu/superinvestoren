// src/lib/wealth/amounts.ts
// Beträge aus Formularen, Freitext und Bank-Exporten lesen.

/**
 * "1.234,56" → 1234.56, "1234.56" → 1234.56, "3.500" → 3500, "45.90" → 45.9,
 * "-12,00 €" → -12, "12,00-" → -12. null, wenn keine Zahl drinsteht.
 *
 * Ein einzelner Punkt mit genau drei Ziffern dahinter ist der deutsche
 * Tausenderpunkt ("3.500"), sonst das Dezimalzeichen.
 */
export function parseAmount(input: string): number | null {
  let text = input.replace(/[\s  ']/g, '').replace(/(eur|euro|€)/gi, '').replace(/[−–]/g, '-')
  if (!text) return null
  let negative = false
  if (/^\(.*\)$/.test(text)) {
    negative = true
    text = text.slice(1, -1)
  }
  if (text.endsWith('-')) {
    negative = true
    text = text.slice(0, -1)
  }
  if (text.startsWith('-')) {
    negative = true
    text = text.slice(1)
  } else if (text.startsWith('+')) {
    text = text.slice(1)
  }
  if (!/^\d[\d.,]*$|^[.,]\d+$/.test(text)) return null

  const lastComma = text.lastIndexOf(',')
  const lastDot = text.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    // Das hintere Zeichen trennt die Nachkommastellen
    text = lastComma > lastDot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '')
  } else if (lastComma >= 0) {
    text = /^\d{1,3}(,\d{3}){2,}$/.test(text) ? text.replace(/,/g, '') : text.replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.replace(/\./g, '')
  }
  // Was jetzt noch zwei Trennzeichen hat ("10.12.2026"), ist kein Betrag
  const value = Number(text)
  if (!Number.isFinite(value)) return null
  return negative ? -value : value
}

export function roundCents(value: number): number {
  return Math.round(value * 100) / 100
}

/** 1234.5 → "1234,50" zum Vorbelegen eines Eingabefelds */
export function toInput(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return ''
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace('.', ',')
}

/** Betrag ohne Währung als Beispiel im Eingabefeld: 1.234,50 */
export function formatPlain(value: number): string {
  // + 0 macht aus −0 eine 0
  return (Math.round(value * 100) / 100 + 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Runde Achsenwerte (1, 2, 2,5 oder 5 mal Zehnerpotenz), die `min` bis `max` einschließen */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) max = min + 1
  const raw = (max - min) / count
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].find(factor => factor * power >= raw)! * power
  const first = Math.floor(min / step)
  const last = Math.ceil(max / step)
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)))
}
