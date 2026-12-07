// src/hooks/useDepotShares.ts
// Öffentliche Links der eigenen Depots (siehe lib/depotShare): einmal laden,
// einschalten, ändern, ausschalten. Für den Workspace und "Depots verwalten".
'use client'

import { useCallback, useEffect, useState } from 'react'
import { authHeaders } from '@/lib/clientAuth'
import type { DepotShare } from '@/lib/depotShare'

export interface ShareChange {
  portfolioId: string
  enabled: boolean
  title?: string
  showPerformance?: boolean
}

export interface DepotShares {
  /** Depot-ID → Freigabe; Depots ohne Link fehlen */
  shares: Map<string, DepotShare>
  /** false, bis die Freigaben einmal geladen sind (oder das Laden scheiterte) */
  ready: boolean
  /** Wirft mit einer Meldung für den Nutzer, wenn das Speichern scheitert */
  save: (change: ShareChange) => Promise<DepotShare | null>
}

export function useDepotShares(enabled = true): DepotShares {
  const [shares, setShares] = useState<Map<string, DepotShare>>(new Map())
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    ;(async () => {
      try {
        const response = await fetch('/api/portfolio/share', { headers: await authHeaders(), cache: 'no-store' })
        const json = await response.json().catch(() => null)
        if (cancelled || !response.ok || !Array.isArray(json?.shares)) return
        setShares(new Map((json.shares as DepotShare[]).map(share => [share.portfolioId, share])))
      } catch {
        // Ohne Freigaben fehlt nur das Schild "Öffentlich"; der Dialog lädt beim Speichern neu
      } finally {
        if (!cancelled) setReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [enabled])

  const save = useCallback(async (change: ShareChange) => {
    const response = await fetch('/api/portfolio/share', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify(change),
    })
    const json = await response.json().catch(() => null)
    if (!response.ok || !json) throw new Error(json?.error || 'Das hat nicht geklappt. Bitte versuche es noch einmal.')
    const share = (json.share ?? null) as DepotShare | null
    setShares(previous => {
      const next = new Map(previous)
      if (share) next.set(change.portfolioId, share)
      else next.delete(change.portfolioId)
      return next
    })
    return share
  }, [])

  return { shares, ready, save }
}
