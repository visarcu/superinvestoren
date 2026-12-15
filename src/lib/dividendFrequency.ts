// src/lib/dividendFrequency.ts
//
// /api/dividends-calendar schätzt den Zahlungsrhythmus aus den Abständen der
// letzten Zahlungen und liefert ihn als englisches Kennwort. Hier steht die
// eine Übersetzung für alle Ansichten; "Unknown" und alles Unbekannte ergibt
// einen leeren Text, damit kein englisches Kennwort in der Oberfläche landet.

const LABELS: Record<string, string> = {
  Monthly: 'Monatlich',
  Quarterly: 'Vierteljährlich',
  'Semi-Annual': 'Halbjährlich',
  Annual: 'Jährlich',
}

export function dividendFrequencyLabel(frequency: string | null | undefined): string {
  return (frequency && LABELS[frequency]) || ''
}
