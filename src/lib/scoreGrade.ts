// src/lib/scoreGrade.ts
// Eine Notenskala für den Finclue Score. Kopf der Aktienseite (ScoreBadge) und
// Tab Rating (RatingsClient) lesen beide hier, damit sie dieselbe Note zeigen.

export type ScoreTone = 'top' | 'good' | 'medium' | 'weak' | 'poor'

export interface ScoreGrade {
  grade: string
  label: string
  tone: ScoreTone
}

export function scoreGrade(score: number): ScoreGrade {
  if (score >= 90) return { grade: 'A+', label: 'Exzellent', tone: 'top' }
  if (score >= 80) return { grade: 'A', label: 'Sehr gut', tone: 'top' }
  if (score >= 70) return { grade: 'B+', label: 'Gut', tone: 'good' }
  if (score >= 60) return { grade: 'B', label: 'Befriedigend', tone: 'good' }
  if (score >= 50) return { grade: 'C', label: 'Durchschnitt', tone: 'medium' }
  if (score >= 40) return { grade: 'D', label: 'Unterdurchschnittlich', tone: 'weak' }
  return { grade: 'F', label: 'Schwach', tone: 'poor' }
}
