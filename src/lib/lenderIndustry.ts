// src/lib/lenderIndustry.ts
// Branchen, in denen Schulden und Einlagen zum Geschäft gehören: Banken,
// Versicherer, Kreditgeber. Dort sagen Free Cashflow, Bruttomarge und
// EV-Kennzahlen nichts, es zählen Buchwert und Eigenkapitalrendite.
// Eine Regel für die Bewertungsrechnung (lib/ai/data/valuation) und die
// Übersicht der Aktienseite.
export const LENDER_INDUSTRY = /\bbanks?\b|insurance|capital markets|mortgage/i

export function isLenderIndustry(industry: string | null | undefined): boolean {
  return LENDER_INDUSTRY.test(industry ?? '')
}
