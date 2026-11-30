// src/hooks/useIsSignedIn.ts
// Ist der Besucher angemeldet? Für Stellen der öffentlichen Website, die nur
// einen Link davon abhängig machen (z. B. das Ziel der Suchvorschläge).
'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'

/** false beim Server-Rendering und bis Supabase die Sitzung gemeldet hat */
export function useIsSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false)

  useEffect(() => {
    // Meldet beim Abonnieren sofort die bestehende Sitzung (INITIAL_SESSION)
    // und danach jede An- oder Abmeldung.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(!!session)
    })
    return () => subscription.unsubscribe()
  }, [])

  return signedIn
}
