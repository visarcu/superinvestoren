// src/components/stock/usePremium.ts
// Ob der angemeldete Nutzer Premium hat. Gleiche Regel wie im Überblick:
// Sitzung aus Supabase, Profil lesen, hasPremiumAccess entscheidet.
'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { hasPremiumAccess } from '@/lib/premiumAccess'

export function usePremium(): { isPremium: boolean; loading: boolean } {
  const [state, setState] = useState({ isPremium: false, loading: true })
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const { data: { session } } = await supabase.auth.getSession()
        if (!session?.user) { if (!cancelled) setState({ isPremium: false, loading: false }); return }
        const { data: profile } = await supabase
          .from('profiles')
          .select('is_premium, subscription_status, subscription_end_date')
          .eq('user_id', session.user.id)
          .maybeSingle()
        if (!cancelled) setState({ isPremium: hasPremiumAccess(profile), loading: false })
      } catch {
        if (!cancelled) setState({ isPremium: false, loading: false })
      }
    }
    load()
    return () => { cancelled = true }
  }, [])
  return state
}
