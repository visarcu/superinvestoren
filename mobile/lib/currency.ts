// Währung einer Notierung am Kürzel erkennen, wie src/lib/fmp.ts.
// Umgerechnet wird nur mit echten Wechselkursen vom Server (/api/exchange-rate,
// /api/portfolio/summary), nie mit festen Schätzwerten.

export type TickerCurrency = 'EUR' | 'USD' | 'GBP' | 'CAD' | 'JPY' | 'CHF' | 'AUD';

/** Detect the currency a stock is quoted in based on its ticker suffix. */
export function detectTickerCurrency(ticker: string): TickerCurrency {
  if (!ticker) return 'USD';
  if (/\.(DE|PA|AS|MI|MC|BR|LI|VI|AT|CP|HE|PR|ZU)$/i.test(ticker)) return 'EUR';
  if (ticker.endsWith('.L')) return 'GBP'; // LSE prices in pence (GBX)
  if (ticker.endsWith('.TO') || ticker.endsWith('.V')) return 'CAD';
  if (ticker.endsWith('.T')) return 'JPY';
  if (ticker.endsWith('.SW') || ticker.endsWith('.S')) return 'CHF';
  if (ticker.endsWith('.AX')) return 'AUD';
  return 'USD';
}
