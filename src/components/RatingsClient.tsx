// src/components/RatingsClient.tsx - INSIGHTS/FEY STYLE v3.0
'use client'

import React, { useState, useEffect } from 'react'
import { scoreGrade } from '@/lib/scoreGrade'
import { formatDecimal } from '@/lib/displayFormat'

interface ScoreData {
  altmanZScore: number | null
  piotroskiScore: number | null
  /** null, wenn kein Faktor Daten hat */
  finclueScore: number | null
  breakdown: {
    [key: string]: {
      /** null: Für diesen Faktor liegen keine Daten vor, er zählt nicht mit */
      score: number | null
      weight: number
      metrics: any
    }
  }
}

export default function RatingsClient({ ticker }: { ticker: string }) {
  const [scores, setScores] = useState<ScoreData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function fetchScores() {
      try {
        const response = await fetch(`/api/scores/${ticker}`)
        if (!response.ok) throw new Error('Failed to fetch scores')
        const data = await response.json()
        setScores(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error')
      } finally {
        setLoading(false)
      }
    }
    fetchScores()
  }, [ticker])

  // Notenskala: lib/scoreGrade, dieselbe wie im Kopf der Aktienseite
  const getGrade = scoreGrade

  // Die Faktoren und ihre Gewichte kommen aus /api/scores; hier steht nur,
  // wie sie heißen und woraus sie gerechnet werden.
  const factorLabels: Record<string, { name: string; description: string; missing: string }> = {
    profitability: { name: 'Profitabilität', description: 'Eigenkapitalrendite, Nettomarge', missing: 'keine Daten' },
    growth: { name: 'Wachstum', description: 'Umsatz gegen das Vorjahr', missing: 'keine Daten' },
    valuation: { name: 'Bewertung', description: 'Kurs-Gewinn-Verhältnis', missing: 'kein KGV bei Verlust' },
    stability: { name: 'Stabilität', description: 'Altman Z-Score', missing: 'keine Daten' },
    quality: { name: 'Qualität', description: 'Piotroski F-Score', missing: 'keine Daten' },
  }

  // Loading State - Minimalistisch
  if (loading) {
    return (
      <div className="w-full px-6 lg:px-8 py-8">
        <div className="animate-pulse space-y-6">
          <div className="h-5 bg-neutral-800 rounded w-48"></div>
          <div className="flex gap-8">
            <div className="w-20 h-20 bg-neutral-800 rounded-full"></div>
            <div className="flex-1 space-y-2">
              <div className="h-6 bg-neutral-800 rounded w-24"></div>
              <div className="h-4 bg-neutral-800 rounded w-32"></div>
            </div>
          </div>
          <div className="space-y-3">
            {[1,2,3,4,5,6].map(i => (
              <div key={i} className="h-12 bg-neutral-800 rounded"></div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  // Error State - Clean
  if (error || !scores || scores.finclueScore == null) {
    return (
      <div className="w-full px-6 lg:px-8 py-8 text-center">
        <p className="text-neutral-500">
          {error || !scores ? 'Keine Daten verfügbar' : 'Für diese Aktie liegen nicht genug Kennzahlen für einen Score vor.'}
        </p>
      </div>
    )
  }

  const finclueScore = scores.finclueScore
  const { grade, label } = getGrade(finclueScore)
  const factorEntries = Object.entries(scores.breakdown ?? {})
  const missingFactors = factorEntries.filter(([, factor]) => factor.score == null)

  return (
    <div className="w-full px-6 lg:px-8 py-8">

      {/* ===== HEADER ===== */}
      <div className="mb-8 pb-6 border-b border-neutral-800">
        <h1 className="text-xl font-medium text-white mb-1">Rating & Bewertung</h1>
        <p className="text-sm text-neutral-500">Quantitative Analyse basierend auf Fundamentaldaten</p>
      </div>

      {/* ===== MAIN SCORE - INLINE (keine Card!) ===== */}
      <div className="flex items-center gap-8 mb-8 pb-8 border-b border-neutral-800">

        {/* Kleinerer Score Circle */}
        <div className="relative w-20 h-20 flex-shrink-0">
          <svg className="w-full h-full transform -rotate-90">
            <circle
              cx="40"
              cy="40"
              r="36"
              stroke="#262626"
              strokeWidth="4"
              fill="none"
            />
            <circle
              cx="40"
              cy="40"
              r="36"
              stroke="#10b981"
              strokeWidth="4"
              fill="none"
              strokeLinecap="round"
              strokeDasharray={`${(finclueScore / 100) * 226} 226`}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-xl font-bold text-white">{finclueScore}</span>
          </div>
        </div>

        {/* Grade Info */}
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-1">
            <span className="text-2xl font-semibold text-white">{grade}</span>
            <span className="text-neutral-500">• {label}</span>
          </div>
          <p className="text-sm text-neutral-500">Finclue Score, 0 bis 100</p>
        </div>
      </div>

      {/* ===== FAKTOR-ANALYSE ALS LISTE ===== */}
      {factorEntries.length > 0 && (
        <div className="mb-8">
          <h3 className="text-sm font-medium text-neutral-400 uppercase tracking-wider mb-4">
            Faktor-Analyse
          </h3>

          <div className="space-y-0">
            {factorEntries.map(([key, factor]) => {
              const factorInfo = { ...(factorLabels[key] || { name: key, description: '', missing: 'keine Daten' }) }
              // Bewertung rechnet mit dem bereinigten KGV, sonst wirkte die Aktie zu günstig
              if (key === 'valuation' && factor.metrics?.peAdjusted && factor.metrics?.pe != null) {
                factorInfo.description = `KGV ohne Sondererträge: rund ${Math.round(factor.metrics.pe).toLocaleString('de-DE')}`
              }

              // Ohne Daten zählt der Faktor nicht mit, sein Gewicht verteilt sich auf die übrigen
              if (factor.score == null) {
                return (
                  <div key={key} className="flex items-center py-4 border-b border-neutral-800/50 last:border-b-0 -mx-2 px-2">
                    <div className="w-40">
                      <p className="text-sm font-medium text-neutral-500">{factorInfo.name}</p>
                      <p className="text-xs text-neutral-600">{factorInfo.description}</p>
                    </div>
                    <div className="flex-1 mx-6">
                      <div className="h-1 bg-neutral-800 rounded-full" />
                    </div>
                    <div className="flex items-center gap-4 w-32 justify-end">
                      <span className="text-xs text-neutral-500 whitespace-nowrap">{factorInfo.missing}</span>
                    </div>
                  </div>
                )
              }
              const factorGrade = getGrade(factor.score)

              return (
                <div
                  key={key}
                  className="flex items-center py-4 border-b border-neutral-800/50 last:border-b-0 group hover:bg-neutral-800/20 -mx-2 px-2 rounded transition-colors"
                >
                  {/* Links: Name + Beschreibung */}
                  <div className="w-40">
                    <p className="text-sm font-medium text-white">{factorInfo.name}</p>
                    <p className="text-xs text-neutral-500">{factorInfo.description}</p>
                  </div>

                  {/* Mitte: Progress Bar */}
                  <div className="flex-1 mx-6">
                    <div className="h-1 bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          factor.score >= 70 ? 'bg-emerald-500' :
                          factor.score >= 40 ? 'bg-amber-500' : 'bg-red-500'
                        }`}
                        style={{ width: `${factor.score}%` }}
                      />
                    </div>
                  </div>

                  {/* Rechts: Score + Grade + Weight */}
                  <div className="flex items-center gap-4 w-32 justify-end">
                    <span className="text-lg font-semibold text-white">{factor.score}</span>
                    <span className="text-sm text-neutral-500">{factorGrade.grade}</span>
                    <span className="text-xs text-neutral-600">{factor.weight} %</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ===== ALTMAN & PIOTROSKI - SIDE BY SIDE OHNE CARDS ===== */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-12 mb-8 pb-8 border-b border-neutral-800">

        {/* Altman Z-Score */}
        <div>
          <div className="flex items-center gap-3 mb-2">
            <h3 className="text-sm font-medium text-white">Altman Z-Score</h3>
            {scores.altmanZScore !== null && (
              <span className={`text-xs px-2 py-0.5 rounded ${
                scores.altmanZScore > 2.99
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : scores.altmanZScore > 1.81
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-red-500/20 text-red-400'
              }`}>
                {scores.altmanZScore > 2.99 ? 'Sicher' : scores.altmanZScore > 1.81 ? 'Grauzone' : 'Risiko'}
              </span>
            )}
          </div>

          {scores.altmanZScore !== null ? (
            <>
              <p className="text-3xl font-bold text-white mb-1">
                {formatDecimal(scores.altmanZScore, 2)}
              </p>
              <p className="text-xs text-neutral-500 mb-3">Insolvenzrisiko-Indikator</p>

              {/* Minimale Scale */}
              <div className="flex gap-1 h-1">
                <div className="flex-1 bg-red-500/30 rounded-l"></div>
                <div className="flex-1 bg-amber-500/30"></div>
                <div className="flex-1 bg-emerald-500/30 rounded-r"></div>
              </div>
              <div className="flex justify-between text-[10px] text-neutral-600 mt-1">
                <span>Risiko</span>
                <span>Grauzone</span>
                <span>Sicher</span>
              </div>
            </>
          ) : (
            <p className="text-neutral-500 text-sm">Keine Daten</p>
          )}
        </div>

        {/* Piotroski F-Score */}
        <div>
          <div className="flex items-center gap-3 mb-2">
            <h3 className="text-sm font-medium text-white">Piotroski F-Score</h3>
            {scores.piotroskiScore !== null && (
              <span className={`text-xs px-2 py-0.5 rounded ${
                scores.piotroskiScore >= 7
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : scores.piotroskiScore >= 4
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-red-500/20 text-red-400'
              }`}>
                {scores.piotroskiScore >= 7 ? 'Stark' : scores.piotroskiScore >= 4 ? 'Neutral' : 'Schwach'}
              </span>
            )}
          </div>

          {scores.piotroskiScore !== null ? (
            <>
              <p className="text-3xl font-bold text-white mb-1">
                {scores.piotroskiScore}
                <span className="text-lg text-neutral-500 ml-1">/9</span>
              </p>
              <p className="text-xs text-neutral-500 mb-3">Fundamentale Stärke</p>

              {/* Minimale Dots */}
              <div className="flex gap-0.5">
                {[...Array(9)].map((_, i) => (
                  <div
                    key={i}
                    className={`flex-1 h-1 rounded-full ${
                      i < scores.piotroskiScore! ? 'bg-emerald-500' : 'bg-neutral-800'
                    }`}
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="text-neutral-500 text-sm">Keine Daten</p>
          )}
        </div>
      </div>

      {/* ===== FUSSZEILE: Gewichte aus derselben Quelle wie die Zeilen ===== */}
      <p className="text-xs text-neutral-600">
        Der Score ist das gewichtete Mittel der Faktoren: {factorEntries.map(([key, factor]) => `${factorLabels[key]?.name ?? key} ${factor.weight} %`).join(' · ')}.
        {missingFactors.length > 0 && ` Ohne Daten: ${missingFactors.map(([key]) => factorLabels[key]?.name ?? key).join(', ')}. Das Gewicht verteilt sich auf die übrigen Faktoren.`}
      </p>
    </div>
  )
}
