const BASE_URL = 'https://finclue.de';

export async function apiFetch(path: string, options?: RequestInit) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export interface SearchHit {
  symbol: string;
  name: string;
  exchangeShortName?: string;
  /** 'stock' oder 'etf', wenn die Quelle es nennt */
  type?: string;
  isin?: string;
}

/** Wie gut passt ein Treffer zum Suchtext? Kleiner ist besser. */
function matchRank(hit: SearchHit, q: string): number {
  const symbol = hit.symbol.toLowerCase();
  const name = hit.name.toLowerCase();
  if (symbol === q) return 0;
  // Gleiches Kürzel an einer anderen Börse: deutsche Notierungen zuerst
  if (symbol.split('.')[0] === q) return /\.(de|f)$/.test(symbol) ? 0.2 : 0.6;
  if (hit.isin && hit.isin.toLowerCase() === q) return 0;
  // Bei gleichem Namen die deutsche Notierung vor ADR und Auslandsbörse
  const home = /\.(de|f)$/.test(symbol) ? -0.1 : 0;
  if (name === q || name.startsWith(`${q} `) || name.startsWith(`${q},`)) return 1 + home;
  if (name.startsWith(q)) return 2 + home;
  if (name.includes(q)) return 3 + home;
  return 4;
}

/**
 * Suche nach Aktien und ETFs (öffentlich). Zwei Quellen zusammen: /api/search
 * kennt die US-Börsen und sortiert bekannte Namen gut, /api/v1/search-instruments
 * (die Suche des Web-Depots) kennt Xetra, ETFs und ISINs. Vorher fand die App
 * deutsche Aktien und ETFs nur über das exakte Kürzel.
 */
export async function searchStocks(query: string): Promise<SearchHit[]> {
  const text = query.trim();
  if (text.length < 2) return [];
  const q = encodeURIComponent(text);
  const [us, wide] = await Promise.allSettled([
    apiFetch(`/api/search?query=${q}`),
    apiFetch(`/api/v1/search-instruments?q=${q}&limit=10`),
  ]);
  if (us.status === 'rejected' && wide.status === 'rejected') throw us.reason;

  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  const add = (hit: SearchHit) => {
    if (!hit.symbol || !hit.name || seen.has(hit.symbol)) return;
    seen.add(hit.symbol);
    hits.push(hit);
  };

  if (us.status === 'fulfilled') {
    const rows: any[] = Array.isArray(us.value) ? us.value : (us.value?.results ?? []);
    rows.forEach(r => add({ symbol: r.symbol, name: r.name, exchangeShortName: r.exchangeShortName }));
  }
  if (wide.status === 'fulfilled') {
    const rows: any[] = Array.isArray(wide.value?.data) ? wide.value.data : [];
    rows.forEach(r => add({ symbol: r.ticker, name: r.name, exchangeShortName: r.exchange || undefined, type: r.type, isin: r.isin || undefined }));
  }

  const needle = text.toLowerCase();
  return hits
    .map((hit, i) => ({ hit, i, rank: matchRank(hit, needle) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(x => x.hit);
}
