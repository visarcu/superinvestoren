// Gemeinsame Zahlen- und Währungsformate der App (deutsche Schreibweise).

const SYMBOLS: Record<string, string> = {
  USD: '$', EUR: '€', GBP: '£', GBX: 'p', GBp: 'p', CHF: 'CHF', JPY: '¥',
  CAD: 'CA$', AUD: 'A$', HKD: 'HK$', SEK: 'kr', NOK: 'kr', DKK: 'kr', PLN: 'zł',
};

/** Zeichen für einen Währungscode. Unbekannte Codes bleiben als Code stehen. */
export function currencySymbol(code?: string | null): string {
  if (!code) return '$';
  return SYMBOLS[code] ?? code;
}

export function fmtNumber(value: number, digits = 2): string {
  return value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/**
 * Kurs mit dem Zeichen seiner Währung, z. B. "188,84 €" für SAP.DE.
 * Die Kurs-Schnittstelle liefert die Währung je Notierung mit (USD, EUR, GBX …);
 * früher stand hinter jedem Kurs fest ein Dollarzeichen.
 */
export function fmtPrice(value: number | null | undefined, currency?: string | null, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return '–';
  return `${fmtNumber(value, digits)} ${currencySymbol(currency)}`;
}

/** Vorzeichen mit echtem Minuszeichen */
export function signOf(value: number): string {
  return value >= 0 ? '+' : '−';
}

export function fmtSignedPercent(value: number, digits = 2): string {
  return `${signOf(value)}${fmtNumber(Math.abs(value), digits)} %`;
}

/**
 * Text ohne Emoji. Der Server stellt Benachrichtigungen Symbole voran, die in
 * den Schriften der App als leere Kästchen erscheinen.
 */
export function plainText(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
