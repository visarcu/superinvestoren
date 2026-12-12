'use client'

import React, { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import {
  ArrowTrendingUpIcon,
  ArrowTrendingDownIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
} from '@heroicons/react/24/outline'
import LoadingSpinner from '@/components/LoadingSpinner'

// Die Route liefert die Aktion schon vereinheitlicht (upgrade, downgrade,
// initiated, maintained) und das Datum als Tag ohne Uhrzeit.
interface Grading {
  symbol: string
  /** Tag der Bewertung, YYYY-MM-DD */
  publishedDate: string
  newGrade: string
  previousGrade: string
  gradingCompany: string
  action: string
}

type ActionKind = 'upgrade' | 'downgrade' | 'initiated' | 'maintained' | 'other'
type FilterAction = 'all' | ActionKind

const ACTION_CONFIG: Record<ActionKind, { label: string; color: string; bgColor: string }> = {
  upgrade:    { label: 'Hochgestuft',   color: 'text-emerald-400', bgColor: 'bg-emerald-500/15' },
  downgrade:  { label: 'Herabgestuft',  color: 'text-red-400',     bgColor: 'bg-red-500/15' },
  initiated:  { label: 'Erstbewertung', color: 'text-blue-400',    bgColor: 'bg-blue-500/15' },
  maintained: { label: 'Bestätigt',     color: 'text-slate-400',   bgColor: 'bg-slate-500/15' },
  other:      { label: 'Sonstige',      color: 'text-slate-400',   bgColor: 'bg-slate-500/15' },
}

function actionKind(action: string): ActionKind {
  const key = action?.toLowerCase() || ''
  return key === 'upgrade' || key === 'downgrade' || key === 'initiated' || key === 'maintained' ? key : 'other'
}

function formatDate(day: string) {
  return new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

// Die Quelle nennt nur den Tag, eine Angabe in Stunden wäre erfunden
function daysAgo(day: string) {
  const now = new Date()
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((today - Date.parse(`${day.slice(0, 10)}T00:00:00Z`)) / 86_400_000)
  if (days <= 0) return 'Heute'
  if (days === 1) return 'Gestern'
  return `vor ${days} Tagen`
}

export default function AnalystRatingsPage() {
  const [gradings, setGradings] = useState<Grading[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [filterAction, setFilterAction] = useState<FilterAction>('all')
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 50

  useEffect(() => {
    async function load() {
      try {
        setLoading(true)
        setError(null)
        // Alle Bewertungen der letzten 30 Tage, damit die Zähler für den ganzen Zeitraum gelten
        const res = await fetch('/api/analyst-gradings/recent?limit=1000')
        const data = await res.json().catch(() => null)
        if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Fehler beim Laden')
        setGradings(Array.isArray(data) ? data : [])
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Fehler beim Laden der Daten')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  const stats = useMemo(() => {
    const counts: Record<ActionKind, number> = { upgrade: 0, downgrade: 0, initiated: 0, maintained: 0, other: 0 }
    const companies = new Set<string>()
    const symbols = new Set<string>()
    let oldest: string | null = null

    gradings.forEach(g => {
      counts[actionKind(g.action)]++
      companies.add(g.gradingCompany)
      symbols.add(g.symbol)
      if (g.publishedDate && (oldest === null || g.publishedDate < oldest)) oldest = g.publishedDate
    })

    return { counts, uniqueCompanies: companies.size, uniqueSymbols: symbols.size, total: gradings.length, oldest: oldest as string | null }
  }, [gradings])

  const filtered = useMemo(() => {
    return gradings.filter(g => {
      const term = searchTerm.trim().toLowerCase()
      const matchesSearch =
        g.symbol.toLowerCase().includes(term) ||
        g.gradingCompany.toLowerCase().includes(term) ||
        (g.newGrade || '').toLowerCase().includes(term)

      return matchesSearch && (filterAction === 'all' || actionKind(g.action) === filterAction)
    })
  }, [gradings, searchTerm, filterAction])

  // Spalten nach Zahl der Karten, damit drei Karten die Zeile füllen
  const cardCount = 3 + (stats.counts.initiated > 0 ? 1 : 0) + (stats.counts.other > 0 ? 1 : 0)
  const cardColumns = cardCount === 5 ? 'md:grid-cols-5' : cardCount === 4 ? 'md:grid-cols-4' : 'md:grid-cols-3'

  const totalPages = Math.ceil(filtered.length / itemsPerPage)
  const startIdx = (currentPage - 1) * itemsPerPage
  const currentItems = filtered.slice(startIdx, startIdx + itemsPerPage)

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <LoadingSpinner />
          <p className="text-theme-secondary mt-3">Lade Analysten-Bewertungen...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <ExclamationTriangleIcon className="w-12 h-12 text-red-400 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-theme-primary mb-2">Fehler beim Laden</h2>
          <p className="text-red-400 mb-4">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-6 py-2 bg-brand text-white rounded-lg hover:bg-brand transition-colors"
          >
            Erneut versuchen
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-theme-primary flex items-center gap-3">
            <ArrowTrendingUpIcon className="w-8 h-8 text-brand" />
            Analyst Ratings
          </h1>
          <p className="text-theme-muted mt-2">
            Hochstufungen, Herabstufungen und bestätigte Einstufungen der letzten 30 Tage
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-theme-muted">{stats.total} Bewertungen</span>
          <span className="text-theme-muted">|</span>
          <span className="text-theme-muted">{stats.uniqueSymbols} Aktien</span>
          <span className="text-theme-muted">|</span>
          <span className="text-theme-muted">{stats.uniqueCompanies} Analystenhäuser</span>
        </div>
      </div>

      {/* Info Banner */}
      <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-4">
        <div className="flex items-start gap-3">
          <InformationCircleIcon className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5" />
          <div>
            <h3 className="text-blue-400 font-medium text-sm">So liest du die Liste</h3>
            <p className="text-blue-300 text-sm mt-1">
              Banken und Research-Häuser stufen Aktien regelmäßig ein. Eine <strong>Hochstufung</strong> zeigt
              wachsende Zuversicht, eine <strong>Herabstufung</strong> mehr Vorsicht, bei <strong>Bestätigt</strong> bleibt
              das Haus bei seiner Note. Erfasst sind 80 viel beachtete US-Aktien
              {stats.oldest ? `, die Liste reicht bis zum ${formatDate(stats.oldest)} zurück` : ''}.
              Ein Klick auf das Kürzel öffnet die Prognosen der Aktie.
            </p>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      {/* Erstbewertungen und Sonstige nur, wenn es im Zeitraum welche gibt */}
      <div className={`grid grid-cols-2 gap-4 ${cardColumns}`}>
        <div className="bg-theme-card border border-theme rounded-lg p-4">
          <p className="text-theme-muted text-sm">Hochstufungen</p>
          <p className="text-xl font-bold text-emerald-400">{stats.counts.upgrade}</p>
        </div>
        <div className="bg-theme-card border border-theme rounded-lg p-4">
          <p className="text-theme-muted text-sm">Herabstufungen</p>
          <p className="text-xl font-bold text-red-400">{stats.counts.downgrade}</p>
        </div>
        <div className="bg-theme-card border border-theme rounded-lg p-4">
          <p className="text-theme-muted text-sm">Bestätigt</p>
          <p className="text-xl font-bold text-theme-primary">{stats.counts.maintained}</p>
        </div>
        {stats.counts.initiated > 0 && (
          <div className="bg-theme-card border border-theme rounded-lg p-4">
            <p className="text-theme-muted text-sm">Erstbewertungen</p>
            <p className="text-xl font-bold text-blue-400">{stats.counts.initiated}</p>
          </div>
        )}
        {stats.counts.other > 0 && (
          <div className="bg-theme-card border border-theme rounded-lg p-4">
            <p className="text-theme-muted text-sm">Sonstige</p>
            <p className="text-xl font-bold text-slate-400">{stats.counts.other}</p>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-theme-card border border-theme rounded-lg p-4">
        <div className="flex flex-col md:flex-row gap-4">
          <div className="flex-1">
            <div className="relative">
              <MagnifyingGlassIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-theme-muted" />
              <input
                type="text"
                placeholder="Suche nach Kürzel, Analystenhaus oder Note..."
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1) }}
                className="w-full pl-10 pr-4 py-2 bg-theme-secondary border border-theme rounded-md text-theme-primary placeholder-theme-muted focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-brand/20"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <FunnelIcon className="w-4 h-4 text-theme-muted" />
            <select
              value={filterAction}
              onChange={(e) => { setFilterAction(e.target.value as FilterAction); setCurrentPage(1) }}
              className="bg-theme-secondary border border-theme rounded-md px-3 py-2 text-theme-primary focus:outline-none focus:border-green-500"
            >
              <option value="all">Alle Bewertungen</option>
              <option value="upgrade">Hochstufungen</option>
              <option value="downgrade">Herabstufungen</option>
              <option value="maintained">Bestätigt</option>
              {stats.counts.initiated > 0 && <option value="initiated">Erstbewertungen</option>}
              {stats.counts.other > 0 && <option value="other">Sonstige</option>}
            </select>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-theme-card border border-theme rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-theme-secondary border-b border-theme">
              <tr>
                <th className="text-left py-3 px-4 text-xs font-medium text-theme-muted uppercase tracking-wider">Datum</th>
                <th className="text-left py-3 px-4 text-xs font-medium text-theme-muted uppercase tracking-wider">Symbol</th>
                <th className="text-left py-3 px-4 text-xs font-medium text-theme-muted uppercase tracking-wider">Aktion</th>
                <th className="text-left py-3 px-4 text-xs font-medium text-theme-muted uppercase tracking-wider">Analystenhaus</th>
                <th className="text-left py-3 px-4 text-xs font-medium text-theme-muted uppercase tracking-wider">Einstufung</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-theme">
              {currentItems.map((g, i) => {
                const kind = actionKind(g.action)
                const cfg = ACTION_CONFIG[kind]
                const changed = !!g.previousGrade && !!g.newGrade && g.previousGrade !== g.newGrade

                return (
                  <tr key={`${g.symbol}-${g.gradingCompany}-${g.publishedDate}-${i}`} className="hover:bg-theme-secondary/50 transition-colors">
                    <td className="py-3 px-4">
                      <div className="text-sm text-theme-primary">{formatDate(g.publishedDate)}</div>
                      <div className="text-xs text-theme-muted">{daysAgo(g.publishedDate)}</div>
                    </td>
                    <td className="py-3 px-4">
                      <Link
                        href={`/analyse/stocks/${g.symbol.toLowerCase()}/estimates`}
                        className="flex items-center gap-2 group"
                      >
                        <div className="w-8 h-8 bg-theme-tertiary rounded-md flex items-center justify-center group-hover:bg-brand/20 transition-colors">
                          <span className="text-xs font-bold text-theme-primary group-hover:text-brand-light transition-colors">
                            {g.symbol.slice(0, 4)}
                          </span>
                        </div>
                        <span className="text-sm font-medium text-theme-primary group-hover:text-brand-light transition-colors">
                          {g.symbol}
                        </span>
                      </Link>
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${cfg.bgColor} ${cfg.color}`}>
                        {kind === 'upgrade' && <ArrowTrendingUpIcon className="w-3 h-3" />}
                        {kind === 'downgrade' && <ArrowTrendingDownIcon className="w-3 h-3" />}
                        {kind === 'other' && g.action ? g.action : cfg.label}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-sm text-theme-primary font-medium">{g.gradingCompany}</span>
                    </td>
                    <td className="py-3 px-4">
                      {g.newGrade ? (
                        <div className="text-sm">
                          {changed && (
                            <>
                              <span className="text-theme-muted line-through">{g.previousGrade}</span>
                              <span className="text-theme-muted mx-1">&rarr;</span>
                            </>
                          )}
                          <span className="text-theme-primary font-medium">{g.newGrade}</span>
                        </div>
                      ) : (
                        <span className="text-theme-muted text-sm">-</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {filtered.length === 0 && !loading && (
          <div className="p-8 text-center">
            <ExclamationTriangleIcon className="w-12 h-12 text-theme-muted mx-auto mb-3" />
            <p className="text-theme-muted">Keine Bewertungen gefunden</p>
            <p className="text-sm text-theme-muted mt-1">Versuche andere Filterkriterien</p>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <div className="text-sm text-theme-muted">
            Zeige {startIdx + 1}-{Math.min(startIdx + itemsPerPage, filtered.length)} von {filtered.length} Bewertungen
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
              className="px-3 py-1 text-sm bg-theme-secondary border border-theme rounded-md text-theme-primary hover:bg-theme-tertiary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Zurück
            </button>
            <span className="text-sm text-theme-muted">Seite {currentPage} von {totalPages}</span>
            <button
              onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
              className="px-3 py-1 text-sm bg-theme-secondary border border-theme rounded-md text-theme-primary hover:bg-theme-tertiary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Weiter
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
