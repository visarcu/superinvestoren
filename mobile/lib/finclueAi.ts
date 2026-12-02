// Finclue AI in der App: dieselbe Route wie im Web (/api/ai/chat), Antwort als
// Server-Sent Events. Die Typen folgen src/lib/ai/types.ts.
import { useEffect, useState } from 'react';
import { fetch as streamFetch } from 'expo/fetch';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './auth';

const BASE_URL = 'https://finclue.de';

/** Grafik, die ein Werkzeug liefert. Die KI setzt nur die ID in den Text ([[g1]]). */
export type AiBlock =
  | {
      id: string;
      type: 'linie';
      titel: string;
      einheit: string;
      serien: Array<{ name: string; punkte: Array<[string, number]> }>;
      referenz?: { label: string; wert: number };
      nachkommastellen?: number;
      uhrzeit?: boolean;
      ohneNull?: boolean;
    }
  | {
      id: string;
      type: 'balken';
      titel: string;
      einheit: string;
      werte: Array<{ name: string; wert: number; hervor?: boolean }>;
      nachkommastellen?: number;
    }
  | {
      id: string;
      type: 'saeulen';
      titel: string;
      einheit: string;
      kategorien: string[];
      serien: Array<{ name: string; werte: Array<number | null> }>;
      nachkommastellen?: number;
    }
  | {
      id: string;
      type: 'zeitleiste';
      titel: string;
      eintraege: Array<{ zeit: string; text: string; quelle: string; url?: string | null }>;
    }
  | {
      id: string;
      type: 'tabelle';
      titel: string;
      spalten: string[];
      zeilen: string[][];
    };

export interface AiSource { label: string; url?: string | null; stand?: string | null }
export interface AiStep { id: string; label: string; status: 'laeuft' | 'fertig' | 'fehler' }
export interface AiCheck { gesamt: number; belegt: number; offen: string[] }
export interface AiQuota { used: number; limit: number; period: 'monat' | 'gesamt' }

export interface AiContext {
  symbol?: string | null;
  investor?: string | null;
  /** Depotzugriff eingeschaltet */
  depot?: boolean;
  depotId?: string | null;
}

export interface AiMessagePayload {
  blocks: AiBlock[];
  quellen: AiSource[];
  pruefung: AiCheck | null;
  schritte: string[];
  fragen: string[];
  depotNoetig?: boolean;
  mitDepot?: boolean;
}

export type AiEvent =
  | { type: 'start'; quota: AiQuota }
  | { type: 'schritt'; schritt: AiStep }
  | { type: 'block'; block: AiBlock }
  | { type: 'text'; delta: string }
  | { type: 'ersetzen'; text: string }
  | { type: 'fertig'; threadId: string; payload: AiMessagePayload; text: string; quota: AiQuota | null }
  | { type: 'fehler'; code: string; message: string; quota: AiQuota | null };

/** Eine Frage samt Antwort, so wie die Oberfläche sie zeigt */
export interface Exchange {
  id: string;
  frage: string;
  text: string;
  blocks: AiBlock[];
  schritte: AiStep[];
  payload: AiMessagePayload | null;
  status: 'laeuft' | 'fertig' | 'fehler';
  fehler?: { code: string; message: string };
}

export interface AskResult {
  /** HTTP-Fehler vor dem Stream (Anmeldung, Beta, Limit) */
  rejected?: { status: number; code: string; message: string; quota?: AiQuota | null; premium?: boolean };
  /** Der Stream endete ohne Abschluss */
  incomplete?: boolean;
}

/**
 * Stellt eine Frage und meldet jedes Ereignis des Streams. Wirft nur bei
 * Netzfehlern; alles andere steht im Ergebnis.
 */
export async function askFinclueAi(params: {
  frage: string;
  threadId: string | null;
  kontext: AiContext | null;
  signal: AbortSignal;
  onEvent: (event: AiEvent) => void;
}): Promise<AskResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { rejected: { status: 401, code: '401', message: 'Bitte melde dich an.' } };

  const res = await streamFetch(`${BASE_URL}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ frage: params.frage, threadId: params.threadId, kontext: params.kontext }),
    signal: params.signal,
  });

  if (!res.ok || !res.body) {
    const body: any = await res.json().catch(() => ({}));
    return {
      rejected: {
        status: res.status,
        code: typeof body.code === 'string' ? body.code : String(res.status),
        message: typeof body.error === 'string' ? body.error : 'Das hat nicht geklappt. Bitte versuche es noch einmal.',
        quota: body.quota ?? null,
        premium: typeof body.premium === 'boolean' ? body.premium : undefined,
      },
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut = buffer.indexOf('\n\n');
    while (cut >= 0) {
      const chunk = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      cut = buffer.indexOf('\n\n');
      // Zeilen mit ":" am Anfang halten nur die Verbindung offen
      if (!chunk.startsWith('data: ')) continue;
      let event: AiEvent;
      try {
        event = JSON.parse(chunk.slice(6)) as AiEvent;
      } catch {
        continue;
      }
      if (event.type === 'fertig' || event.type === 'fehler') finished = true;
      params.onEvent(event);
    }
  }
  return finished ? {} : { incomplete: true };
}

export type AnswerPart = { kind: 'text'; text: string } | { kind: 'block'; id: string };

/**
 * Kopfsatz, Absätze und Grafik-Marken aus dem Antworttext lösen, wie im Web
 * (AnswerSheet). Angefangene Marken bleiben beim Schreiben unsichtbar.
 */
export function parseAnswer(text: string): { head: string; parts: AnswerPart[] } {
  const visible = text
    .replace(/\[\[[^\]]*$/, '')
    .replace(/\[\[\s*(?:fragen:|depot-einschalten)[^\]]*\]\]/gi, '')
    .trimStart()
    .replace(/^((?:\[\[\s*g\d+\s*\]\]\s*)+)([^\n]+)(\n|$)/, '$2\n\n$1');
  const cut = visible.indexOf('\n');
  const head = (cut < 0 ? visible : visible.slice(0, cut))
    .replace(/^#+\s*/, '')
    .replace(/\*\*/g, '')
    .replace(/\[\[g\d+\]\]/g, '')
    .trim();
  const rest = cut < 0 ? '' : visible.slice(cut + 1);
  const parts: AnswerPart[] = [];
  for (const piece of rest.split(/(\[\[\s*g\d+\s*\]\])/)) {
    const id = piece.match(/^\[\[\s*(g\d+)\s*\]\]$/)?.[1];
    if (id) parts.push({ kind: 'block', id });
    else if (piece.trim()) parts.push({ kind: 'text', text: piece.trim() });
  }
  return { head, parts };
}

/** Geschütztes Leerzeichen zwischen Zahl und Einheit, damit "12 %" nicht umbricht */
export function nbsp(text: string): string {
  return text.replace(/(\d)[ ](%|€|\$|Mio\.|Mrd\.|Bio\.|Prozent)/g, '$1 $2');
}

// ── Zugang (Beta), Kontingent ───────────────────────────────────────────

export interface AiSetup {
  /** Finclue AI ist für dieses Konto freigeschaltet */
  zugang: boolean;
  premium: boolean;
  quota: AiQuota | null;
  hatDepot: boolean;
}

let setupCache: { at: number; user: string; value: Promise<AiSetup | null> } | null = null;

/** Zugang und verbleibende Fragen, eine Abfrage je Minute für die ganze App */
export async function loadAiSetup(force = false): Promise<AiSetup | null> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return null;
  const user = session.user.id;
  if (!force && setupCache && setupCache.user === user && Date.now() - setupCache.at < 60_000) return setupCache.value;
  const value = fetch(`${BASE_URL}/api/ai/threads`, { headers: { Authorization: `Bearer ${session.access_token}` } })
    .then(async res => {
      if (!res.ok) return null;
      const body: any = await res.json();
      return {
        zugang: !!body.zugang && body.eingerichtet !== false,
        premium: !!body.premium,
        quota: body.quota ?? null,
        hatDepot: !!body.hatDepot,
      } as AiSetup;
    })
    .catch(() => null);
  setupCache = { at: Date.now(), user, value };
  return value;
}

/**
 * Darf dieses Konto Finclue AI nutzen? null = noch nicht bekannt. Solange die
 * neue Finclue AI nicht für alle offen ist, zeigt die App sie nur Konten mit Zugang.
 */
export function useAiAccess(): boolean | null {
  const [access, setAccess] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    loadAiSetup().then(setup => { if (active) setAccess(!!setup?.zugang); }).catch(() => { if (active) setAccess(false); });
    return () => { active = false; };
  }, []);
  return access;
}

// ── Depotzugriff ────────────────────────────────────────────────────────
// Wie im Web: Finclue AI liest das Depot erst nach ausdrücklicher Zustimmung.
// Die Wahl gilt je Konto auf diesem Gerät ('1' an, '0' aus, nichts = nie gefragt).

async function depotKey(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  return id ? `fai_depot_${id.slice(0, 8)}` : null;
}

export async function storedDepotChoice(): Promise<'1' | '0' | null> {
  const key = await depotKey();
  if (!key) return null;
  const value = await AsyncStorage.getItem(key).catch(() => null);
  return value === '1' || value === '0' ? value : null;
}

export async function storeDepotChoice(on: boolean): Promise<void> {
  const key = await depotKey();
  if (key) await AsyncStorage.setItem(key, on ? '1' : '0').catch(() => {});
}

// Klingt eine Frage nach dem eigenen Depot? Dann fragt die Oberfläche vor dem
// Absenden, ob Finclue AI das Depot lesen darf (wie depotQuestion.ts im Web).
const THING = '(?:depots?|portfolios?|positionen|position|aktien|etfs?|exposure|anteil\\w*|\\w+anteil|dividenden?|rendite|gewinne?|verluste?|käufe|verkäufe|sparpl(?:an|äne)|gebühren|vermögen|bestand|wertpapiere?|klumpen\\w*)';
const DEPOT_PATTERNS = [
  new RegExp(`\\b(?:mein|meine|meinem|meinen|meiner|meines|eigene[mnrs]?)\\b[^.?!]{0,40}\\b${THING}\\b`, 'i'),
  /\b(?:hab|habe|halte|besitze|hatte|investiere|verdiene)\b[^.?!]{0,50}\bich\b/i,
  /\bich\b[^.?!]{0,70}\b(?:investiert|investiere|gekauft|verkauft|eingezahlt|verdient|halte|besitze|diversifiziert|gezahlt|bekommen|im depot)\b/i,
  /\bschlage ich\b|\bbin ich\b[^.?!]{0,50}\b(?:investiert|diversifiziert|im plus|im minus|aufgestellt)\b/i,
];

export function looksLikeDepotQuestion(text: string): boolean {
  return DEPOT_PATTERNS.some(p => p.test(text));
}
