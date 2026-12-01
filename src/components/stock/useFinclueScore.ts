// src/components/stock/useFinclueScore.ts
// Finclue Score einer Aktie. Kopf (ScoreBadge) und Kennzahlen-Leiste fragen
// denselben Wert ab; der Abruf läuft je Ticker nur einmal.
'use client'

import { useEffect, useState } from 'react'

export interface FinclueScores {
  altmanZScore: number | null
  piotroskiScore: number | null
  finclueScore: number
}

const cache = new Map<string, Promise<FinclueScores | null>>()

function load(ticker: string): Promise<FinclueScores | null> {
  const key = ticker.toUpperCase()
  let request = cache.get(key)
  if (!request) {
    request = fetch(`/api/scores/${key}`)
      .then(res => (res.ok ? res.json() : null))
      .then(json => (json && typeof json.finclueScore === 'number' ? (json as FinclueScores) : null))
      .catch(() => null)
    cache.set(key, request)
    // Fehlschläge nicht festhalten, damit ein späterer Aufruf es neu versucht
    request.then(result => { if (!result) cache.delete(key) })
  }
  return request
}

export function useFinclueScore(ticker: string | null): { scores: FinclueScores | null; loading: boolean } {
  const [state, setState] = useState<{ scores: FinclueScores | null; loading: boolean }>({ scores: null, loading: !!ticker })
  useEffect(() => {
    if (!ticker) { setState({ scores: null, loading: false }); return }
    let cancelled = false
    setState({ scores: null, loading: true })
    load(ticker).then(scores => { if (!cancelled) setState({ scores, loading: false }) })
    return () => { cancelled = true }
  }, [ticker])
  return state
}
