// Eingaben der Buchungsformulare (Kauf und Verkauf): Zahlen, Datum, Kurs in Euro
import { detectTickerCurrency } from './currency';

const BASE_URL = 'https://finclue.de';

/** Zahl aus einer Eingabe: "1.234,56", "1234,56" und "1234.56" bedeuten dasselbe */
export function parseAmount(input: string): number {
  const t = input.trim().replace(/\s/g, '');
  if (!t) return NaN;
  const comma = t.lastIndexOf(',');
  const dot = t.lastIndexOf('.');
  let normalized = t;
  if (comma >= 0 && dot >= 0) {
    // Beide Zeichen: das letzte ist das Dezimalzeichen
    normalized = comma > dot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (comma >= 0) {
    normalized = t.replace(',', '.');
  } else if (t.split('.').length > 2) {
    // Mehrere Punkte können nur Tausenderpunkte sein
    normalized = t.replace(/\./g, '');
  }
  return /^(\d+\.?\d*|\.\d+)$/.test(normalized) ? parseFloat(normalized) : NaN;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function todayDE(): string {
  const n = new Date();
  return `${pad(n.getDate())}.${pad(n.getMonth() + 1)}.${n.getFullYear()}`;
}

export function todayISO(): string {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}

/** "24.11.2026" → "2026-11-24", bei ungültigem Datum null */
export function parseDateDE(input: string): string | null {
  const m = input.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** Betrag fürs Eingabefeld: 123.456 → "123,46" */
export function amountInput(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

/** Stückzahl fürs Eingabefeld, ohne unnötige Nachkommastellen: 12.5 → "12,5" */
export function quantityInput(value: number): string {
  return String(Math.round(value * 1e6) / 1e6).replace('.', ',');
}

/** Währung, in der /api/quotes den Kurs liefert ('.L' kommt in Pence) */
export function quoteCurrency(quote: any): string {
  if (typeof quote?.currency === 'string' && quote.currency) return quote.currency;
  const detected = detectTickerCurrency(quote?.symbol || '');
  return detected === 'GBP' ? 'GBX' : detected;
}

/** Kurs in Euro. Ohne Wechselkurs null, statt mit einem geschätzten Kurs zu rechnen. */
export async function quoteInEur(price: number, currency: string): Promise<number | null> {
  if (currency === 'EUR') return price;
  const from = currency === 'GBX' ? 'GBP' : currency;
  const base = currency === 'GBX' ? price / 100 : price;
  try {
    const res = await fetch(`${BASE_URL}/api/exchange-rate?from=${encodeURIComponent(from)}&to=EUR`);
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.rate === 'number' && data.rate > 0 ? base * data.rate : null;
  } catch {
    return null;
  }
}

export interface LoadedQuote {
  /** Zeile aus /api/quotes */
  quote: any;
  currency: string;
  /** Aktueller Kurs in Euro, null ohne Kurs oder Wechselkurs */
  priceEur: number | null;
}

/** Aktuellen Kurs laden und in Euro umrechnen. null, wenn es zum Kürzel keinen Kurs gibt. */
export async function loadQuoteEur(symbol: string): Promise<LoadedQuote | null> {
  const res = await fetch(`${BASE_URL}/api/quotes?symbols=${encodeURIComponent(symbol)}`);
  if (!res.ok) throw new Error('Netzwerkfehler');
  const data = await res.json();
  const quote = Array.isArray(data) ? data[0] : null;
  if (!quote?.symbol) return null;
  const currency = quoteCurrency(quote);
  const priceEur = typeof quote.price === 'number' && quote.price > 0
    ? await quoteInEur(quote.price, currency)
    : null;
  return { quote, currency, priceEur };
}
