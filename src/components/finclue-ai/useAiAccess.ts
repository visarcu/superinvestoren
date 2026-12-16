'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { aiFetch } from './useFinclueAi'

// Mehrere Stellen derselben Seite teilen sich eine Abfrage
let pending: { at: number; user: string; value: Promise<boolean> } | null = null

async function check(): Promise<boolean> {
  const { data } = await supabase.auth.getSession()
  const user = data.session?.user.id
  // Ohne Anmeldung gibt es keinen Zugang, dafür braucht es keine Anfrage
  if (!user) return false
  if (pending && pending.user === user && Date.now() - pending.at < 60_000) return pending.value
  const value = aiFetch('/api/ai/threads').then(async res => (res.ok ? !!(await res.json()).zugang : false)).catch(() => false)
  pending = { at: Date.now(), user, value }
  return value
}

/** Darf der Nutzer Finclue AI schon nutzen (Beta)? null = noch nicht bekannt */
export function useAiAccess(): boolean | null {
  const [access, setAccess] = useState<boolean | null>(null)
  useEffect(() => {
    let active = true
    check().then(ok => active && setAccess(ok)).catch(() => active && setAccess(false))
    return () => {
      active = false
    }
  }, [])
  return access
}
