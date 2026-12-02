import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

// Secure Storage für Supabase Auth Tokens
const ExpoSecureStoreAdapter = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  await supabase.auth.signOut();
}

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export async function getUser() {
  const { data } = await supabase.auth.getUser();
  return data.user;
}

// Kulanz nach dem Enddatum, wie auf dem Server (src/lib/premiumAccess.ts):
// Verlängerungen kommen per Webhook und dürfen ein zahlendes Konto nicht
// sofort sperren, wenn der einmal verspätet ist.
const PREMIUM_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Die Regel des Servers (src/lib/premiumAccess.ts) als reine Funktion, damit
 * Profil und Sperren dieselbe Antwort geben.
 */
export function hasPremiumAccess(profile: { is_premium?: boolean | null; subscription_end_date?: string | null } | null | undefined): boolean {
  if (!profile?.is_premium) return false;
  if (!profile.subscription_end_date) return true;
  const end = new Date(profile.subscription_end_date).getTime();
  if (Number.isNaN(end)) return true;
  return end + PREMIUM_GRACE_MS > Date.now();
}

/**
 * Premium-Status für die Anzeige in der App. Gleiche Regel wie der Server:
 * is_premium und, falls gesetzt, ein Enddatum, das noch nicht (samt Kulanz)
 * abgelaufen ist. Maßgeblich bleibt der Server, der jede Premium-Route selbst
 * prüft. Die frühere Rückfalllösung auf die Tabelle "User" ist entfernt: deren
 * Spalte isPremium steht bei jedem Konto auf true und wird nicht gepflegt.
 */
export async function checkIsPremium(): Promise<boolean> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;

    const { data: profile, error } = await supabase
      .from('profiles')
      .select('is_premium, subscription_end_date')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) return false;
    return hasPremiumAccess(profile);
  } catch {
    return false;
  }
}
