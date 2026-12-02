import { useEffect, useState } from 'react';
import { fetchJson } from './net';

const BASE_URL = 'https://finclue.de';

export interface InvestorInfo {
  slug: string;
  name: string;
  subtitle: string;
  type?: string;
  totalValue: number;
  positionsCount: number;
  lastUpdate: string;
}

// Eine Abfrage für die ganze App: Namen und Eckdaten aller Investoren kommen
// vom Server, damit sie zur Website passen (früher standen sie an mehreren
// Stellen fest im Code und waren teils veraltet).
let pending: Promise<InvestorInfo[]> | null = null;
let loaded: InvestorInfo[] | null = null;

export function loadInvestors(force = false): Promise<InvestorInfo[]> {
  if (force) { pending = null; }
  if (!pending) {
    pending = fetchJson<{ investors: InvestorInfo[] }>(`${BASE_URL}/api/investors`)
      .then(d => { loaded = d.investors || []; return loaded; })
      .catch(e => { pending = null; throw e; });
  }
  return pending;
}

export type InvestorDirectory = Record<string, InvestorInfo>;

/** Verzeichnis Slug → Investor. Leer, bis die Liste geladen ist. */
export function useInvestorDirectory(): InvestorDirectory {
  const [dir, setDir] = useState<InvestorDirectory>(() => toDir(loaded));
  useEffect(() => {
    let alive = true;
    loadInvestors().then(list => { if (alive) setDir(toDir(list)); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return dir;
}

function toDir(list: InvestorInfo[] | null): InvestorDirectory {
  const out: InvestorDirectory = {};
  for (const inv of list || []) out[inv.slug] = inv;
  return out;
}

/** Anzeigename: aus dem Verzeichnis, sonst der mitgelieferte Name */
export function investorDisplayName(dir: InvestorDirectory, slug: string, fallback?: string | null): string {
  const fromDir = dir[slug]?.name;
  if (fromDir) return fromDir;
  const fb = (fallback || '').trim();
  // Manche Routen liefern als Namen nur den Slug in Kleinbuchstaben
  if (fb && fb !== slug) return fb;
  return slug ? slug.charAt(0).toUpperCase() + slug.slice(1) : '';
}
