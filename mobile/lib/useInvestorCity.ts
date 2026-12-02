import { useEffect, useState } from 'react';
import { tickerFromCusip } from './cusipMap';
import { fetchJson } from './net';
import type { SkylineTower } from '../components/ui/Skyline';

const BASE_URL = 'https://finclue.de';

export interface InvestorCity {
  towers: SkylineTower[];
  /** Berichtsquartal der Meldung, z. B. "Q3 2026" */
  quarterLabel: string | null;
}

/** "2026-Q4" (Quartal der Meldung) → Berichtsquartal davor als "Q3 2026" */
export function reportQuarterLabel(filingQuarter: string): string | null {
  const m = filingQuarter.match(/^(\d{4})-Q([1-4])$/);
  if (!m) return null;
  let year = Number(m[1]);
  let q = Number(m[2]) - 1;
  if (q === 0) { q = 4; year -= 1; }
  return `Q${q} ${year}`;
}

/** Kurzform eines 13F-Namens, falls es kein Kürzel gibt: das erste Wort, höchstens neun Zeichen */
function shortName(name: string): string {
  const first = name
    .replace(/\b(INC|CORP|CORPORATION|CO|COMPANY|LTD|PLC|HOLDINGS?|GROUP|NEW|CL [A-Z]|COM)\b\.?/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')[0] || name;
  return first.toUpperCase().slice(0, 9);
}

/** 13F-Positionen (bereits nach CUSIP zusammengeführt oder roh) zu Türmen */
export function towersFromPositions(
  positions: { name: string; cusip?: string; ticker?: string | null; value: number }[],
  /** Bezugsgröße der Anteile; ohne Angabe die Summe der übergebenen Positionen */
  totalValue?: number,
): SkylineTower[] {
  const merged = new Map<string, { label: string; value: number }>();
  for (const p of positions) {
    if (!p.value || p.value <= 0) continue;
    const ticker = p.ticker || (p.cusip ? tickerFromCusip(p.cusip) : undefined);
    const key = ticker || p.cusip || p.name;
    const ex = merged.get(key);
    if (ex) ex.value += p.value;
    else merged.set(key, { label: ticker || shortName(p.name), value: p.value });
  }
  const total = totalValue && totalValue > 0 ? totalValue : [...merged.values()].reduce((s, p) => s + p.value, 0);
  if (total <= 0) return [];
  return [...merged.values()]
    .map(p => ({ label: p.label, weight: (p.value / total) * 100 }))
    .sort((a, b) => b.weight - a.weight);
}

/**
 * Aktuelles Depot eines Superinvestors als Stadt. Lädt die letzte 13F-Meldung
 * und gibt bei einem Fehler eine leere Stadt zurück (die Bühne bleibt dann leer).
 */
export function useInvestorCity(slug: string): InvestorCity {
  const [city, setCity] = useState<InvestorCity>({ towers: [], quarterLabel: null });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const q = await fetchJson<{ quarters: string[] }>(`${BASE_URL}/api/investor/${slug}/quarters`);
        const latest = q.quarters?.[q.quarters.length - 1];
        if (!latest) return;
        const data = await fetchJson<{ positions: any[] }>(`${BASE_URL}/api/investor/${slug}/holdings?quarter=${latest}`);
        // Nur Aktienpositionen: Optionen sind kein Bestand
        const stocks = (data.positions || []).filter(p => !p.putCall);
        const towers = towersFromPositions(stocks);
        if (alive) setCity({ towers, quarterLabel: reportQuarterLabel(latest) });
      } catch {
        /* ohne Netz bleibt die Bühne leer */
      }
    })();
    return () => { alive = false; };
  }, [slug]);

  return city;
}
