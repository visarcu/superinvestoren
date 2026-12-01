// src/components/ScoreBadge.tsx
'use client'

import React, { useState } from 'react'
import { ShieldCheckIcon } from '@heroicons/react/24/outline'
import { scoreGrade, type ScoreTone } from '@/lib/scoreGrade'
import { formatDecimal } from '@/lib/displayFormat'
import { useFinclueScore } from '@/components/stock/useFinclueScore'
import { FourMark } from '@/components/stock/Marks'

const TONE_CLASSES: Record<ScoreTone, string> = {
  top: 'bg-brand/20 text-brand-light border-green-500/30',
  good: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  medium: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  weak: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
  poor: 'bg-red-500/20 text-red-400 border-red-500/30',
}

/**
 * `chip`: schlanke Fassung für den Kopf der Aktienseite. Das Vierfeld-Zeichen
 * zeigt den Score in Vierteln, daneben Note und Zahl.
 */
export default function ScoreBadge({ ticker, variant = 'default' }: { ticker: string; variant?: 'default' | 'chip' }) {
  const { scores, loading } = useFinclueScore(ticker)
  const [showTooltip, setShowTooltip] = useState(false)

  if (loading) {
    return variant === 'chip'
      ? <div className="h-8 w-[92px] animate-pulse rounded-lg bg-theme-tertiary/30"></div>
      : <div className="animate-pulse bg-theme-tertiary/30 rounded-lg h-12 w-24"></div>
  }

  if (!scores) return null

  // Note und Einordnung aus derselben Skala wie im Tab Rating
  const { grade, label, tone } = scoreGrade(scores.finclueScore)

  return (
    <div className="relative">
      {variant === 'chip' ? (
        <button
          onMouseEnter={() => setShowTooltip(true)}
          onMouseLeave={() => setShowTooltip(false)}
          onFocus={() => setShowTooltip(true)}
          onBlur={() => setShowTooltip(false)}
          aria-label={`Finclue Score ${scores.finclueScore} von 100, Note ${grade}`}
          className="inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-lg border border-theme px-2.5 text-xs text-theme-muted transition-colors hover:text-theme-secondary"
        >
          <FourMark filled={Math.max(1, Math.ceil(scores.finclueScore / 25))} size={12} on="var(--color-text-primary)" />
          <span>Score</span>
          <b className="st-num text-[13px] font-semibold text-theme-primary">{grade}</b>
          <span className="st-num text-theme-secondary">{scores.finclueScore}</span>
        </button>
      ) : (
        <button
          onMouseEnter={() => setShowTooltip(true)}
          onMouseLeave={() => setShowTooltip(false)}
          className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-all duration-200 hover:scale-105 ${TONE_CLASSES[tone]}`}
        >
          <ShieldCheckIcon className="w-4 h-4" />
          <div className="flex flex-col items-start">
            <span className="text-xs opacity-75">Score</span>
            <span className="text-lg font-bold">{grade}</span>
          </div>
        </button>
      )}

      {showTooltip && (
        <div className="absolute top-full mt-2 right-0 z-50 w-64 p-4 bg-theme-card border border-theme rounded-lg shadow-xl">
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-theme-muted">Finclue Score</span>
                <span className="text-sm font-bold text-theme-primary">{scores.finclueScore}/100</span>
              </div>
              <div className="w-full bg-theme-tertiary rounded-full h-1.5">
                <div 
                  className="bg-gradient-to-r from-green-500 to-emerald-500 h-1.5 rounded-full transition-all duration-300"
                  style={{ width: `${scores.finclueScore}%` }}
                />
              </div>
              <p className="text-xs text-theme-muted mt-1 italic">
                {grade} · {label}
              </p>
            </div>
            
            <div className="border-t border-theme pt-2 space-y-1">
              {scores.altmanZScore !== null && (
                <div className="flex justify-between text-xs">
                  <span className="text-theme-muted">Altman Z-Score</span>
                  <span className={`font-medium ${
                    scores.altmanZScore > 3 ? 'text-brand-light' : 
                    scores.altmanZScore > 1.8 ? 'text-yellow-400' : 'text-red-400'
                  }`}>
                    {formatDecimal(scores.altmanZScore, 2)}
                  </span>
                </div>
              )}
              
              {scores.piotroskiScore !== null && (
                <div className="flex justify-between text-xs">
                  <span className="text-theme-muted">Piotroski F-Score</span>
                  <span className={`font-medium ${
                    scores.piotroskiScore >= 8 ? 'text-brand-light' : 
                    scores.piotroskiScore >= 6 ? 'text-emerald-400' : 
                    scores.piotroskiScore >= 4 ? 'text-yellow-400' : 'text-red-400'
                  }`}>
                    {scores.piotroskiScore}/9
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}