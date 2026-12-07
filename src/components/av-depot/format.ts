// Gemeinsame Formatierung und Farben des Altersvorsorgedepot-Rechners.

// Farben wie auf /depot: helles Papier, darauf eine dunkle Karte. Grün nur klein, bei Zahlen und Linien.
export const AV_FARBE = '#30a46c'
export const ETF_FARBE = '#a3a3a3'
/** Dieselben zwei Reihen auf hellem Grund, dunkler für genug Kontrast */
export const AV_FARBE_HELL = '#18794e'
export const ETF_FARBE_HELL = '#7c7f76'

/** Zahlen in JetBrains Mono, Überschriften in Instrument Sans (Variablen aus landingFonts) */
export const ZAHL = 'font-[family-name:var(--font-mono)] tabular-nums'
export const TITEL = 'font-[family-name:var(--font-display)]'

const MINUS = '−'
// Geschütztes Leerzeichen: Zahl und Einheit dürfen am Zeilenende nicht getrennt werden.
const NB = '\u00a0'

/** Ganze Euro mit Tausenderpunkt: 32.412 € · −1.250 € */
export function euro(wert: number): string {
  const gerundet = Math.round(wert)
  const text = Math.abs(gerundet).toLocaleString('de-DE')
  return `${gerundet < 0 ? MINUS : ''}${text}${NB}€`
}

/** Prozentwert mit so vielen Nachkommastellen wie nötig: 0,2 % · 1 % · 0,15 % */
export function prozent(wert: number, stellen = 2): string {
  return `${wert.toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: stellen })}${NB}%`
}

/** Fließtext: Leerzeichen zwischen Zahl und € oder % schützen, damit die Einheit nicht allein umbricht. */
export function schuetze(text: string): string {
  return text.replace(/(\d) (€|%)/g, `$1${NB}$2`)
}

/** ISO-Datum als "7. Dezember 2026" */
export function datumLang(iso: string): string {
  const [jahr, monat, tag] = iso.split('-').map(Number)
  return new Date(Date.UTC(jahr, monat - 1, tag)).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** ISO-Datum als "07.12.2026" */
export function datumKurz(iso: string): string {
  const [jahr, monat, tag] = iso.split('-')
  return `${tag}.${monat}.${jahr}`
}
