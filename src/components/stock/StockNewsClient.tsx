// src/components/stock/StockNewsClient.tsx
// Ansicht "Nachrichten" im Tab News: neueste Artikel zur Aktie, nach Tagen
// gruppiert. Am Kopf jedes Tages steht, wie sich der Schlusskurs gegen den
// Vortag verändert hat, damit Meldung und Kursbewegung nebeneinander stehen.
// Rechts (am Handy oben) lässt sich nach Quelle filtern; unten lädt ein Knopf
// ältere Meldungen dazu.
//
// Daten: /api/stock-news/[ticker] (FMP, für Notierungen außerhalb der USA
// ergänzt um die eigene Nachrichtensammlung), Kurse über /api/historical.
// Gruppiert wird nach dem Kalendertag am Ort des Lesers.
'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline'
import { Tri } from './Marks'
import { pct, WEEKDAYS_SHORT } from './format'
import { loadHistory, NoticeCard, RailHead, SectionHead, todayNumber } from './InvestorParts'
import type { PricePoint } from './StockTargetChart'
import './stock.css'

const PAGE_SIZE = 20
/** So viele Quellen stehen im Filter, die übrigen nur unter "Alle" */
const MAX_SOURCES = 10
/** Kurse für die Tagesveränderung, rund ein Jahr zurück */
const HISTORY_DAYS = 400

interface Article {
  title: string
  url: string
  publishedDate: string
  text: string
  image: string
  site: string
}

interface DayGroup {
  key: string
  label: string
  /** Veränderung des Schlusskurses gegen den Vortag in Prozent, null ohne Handel an dem Tag */
  change: number | null
  items: Article[]
}

const pad = (n: number) => String(n).padStart(2, '0')
/** Kalendertag am Ort des Lesers als JJJJ-MM-TT */
const localDayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

function dayLabel(key: string, now: Date): string {
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diff = Math.round((today.getTime() - date.getTime()) / 86_400_000)
  const short = `${WEEKDAYS_SHORT[date.getDay()]}, ${pad(d)}.${pad(m)}.${y === now.getFullYear() ? '' : y}`
  if (diff === 0) return `Heute · ${short}`
  if (diff === 1) return `Gestern · ${short}`
  return short
}

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', '#39': "'", '#039': "'" }
/** Manche Quellen liefern HTML-Reste im Vorspann */
function cleanText(text: string): string {
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|quot|apos|lt|gt|nbsp|#39|#039);/g, (_, name: string) => ENTITIES[name] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function toArticle(raw: any): Article | null {
  const url = typeof raw?.url === 'string' ? raw.url : ''
  const title = typeof raw?.title === 'string' ? cleanText(raw.title) : ''
  const time = Date.parse(raw?.publishedDate)
  if (!/^https?:\/\//.test(url) || !title || !Number.isFinite(time)) return null
  return {
    title,
    url,
    publishedDate: raw.publishedDate,
    text: typeof raw?.text === 'string' ? cleanText(raw.text) : '',
    image: typeof raw?.image === 'string' && /^https?:\/\//.test(raw.image) ? raw.image : '',
    site: typeof raw?.site === 'string' && raw.site.trim() ? raw.site.trim() : 'Unbekannte Quelle',
  }
}

interface Page { articles: Article[]; hasMore: boolean; source: 'fmp' | 'finclue' }

async function loadPage(ticker: string, page: number): Promise<Page | null> {
  try {
    const res = await fetch(`/api/stock-news/${encodeURIComponent(ticker)}?page=${page}&limit=${PAGE_SIZE}`)
    if (!res.ok) return null
    const json = await res.json()
    const articles = (Array.isArray(json?.articles) ? json.articles : []).map(toArticle).filter((a: Article | null): a is Article => !!a)
    return { articles, hasMore: Boolean(json?.hasMore), source: json?.source === 'finclue' ? 'finclue' : 'fmp' }
  } catch {
    return null
  }
}

/** Veränderung des Schlusskurses an einem Handelstag gegen den Handelstag davor */
function dayChange(history: PricePoint[], index: Map<string, number>, key: string): number | null {
  const i = index.get(key)
  if (i == null || i === 0) return null
  const prev = history[i - 1].close
  return prev > 0 ? (history[i].close / prev - 1) * 100 : null
}

function Thumb({ src }: { src: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" decoding="async" className="st-news-img" onError={() => setFailed(true)} />
  )
}

export default function StockNewsClient({ ticker }: { ticker: string }) {
  const [articles, setArticles] = useState<Article[]>([])
  const [history, setHistory] = useState<PricePoint[]>([])
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [source, setSource] = useState<'fmp' | 'finclue'>('fmp')
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const [site, setSite] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setArticles([])
    setPage(0)
    setSite(null)
    setMoreFailed(false)
    loadPage(ticker, 0).then(result => {
      if (cancelled) return
      if (!result) { setStatus('error'); return }
      setArticles(result.articles)
      setHasMore(result.hasMore)
      setSource(result.source)
      setStatus('ready')
    })
    return () => { cancelled = true }
  }, [ticker, attempt])

  // Kurse laufen nebenher: Fehlen sie, steht die Liste ohne Tagesveränderung
  useEffect(() => {
    let cancelled = false
    setHistory([])
    loadHistory(ticker, todayNumber() - HISTORY_DAYS).then(rows => { if (!cancelled) setHistory(rows) })
    return () => { cancelled = true }
  }, [ticker])

  const loadMore = useCallback(async () => {
    setLoadingMore(true)
    setMoreFailed(false)
    const next = page + 1
    const result = await loadPage(ticker, next)
    if (result) {
      setArticles(current => {
        const known = new Set(current.map(a => a.url))
        return current.concat(result.articles.filter(a => !known.has(a.url)))
      })
      setHasMore(result.hasMore && result.articles.length > 0)
      setPage(next)
    } else {
      setMoreFailed(true)
    }
    setLoadingMore(false)
  }, [page, ticker])

  const sources = useMemo(() => {
    const counts = new Map<string, number>()
    for (const a of articles) counts.set(a.site, (counts.get(a.site) ?? 0) + 1)
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_SOURCES)
  }, [articles])

  const groups = useMemo<DayGroup[]>(() => {
    const now = new Date()
    const priceIndex = new Map(history.map((p, i) => [p.date, i]))
    const shown = site ? articles.filter(a => a.site === site) : articles
    const sorted = [...shown].sort((a, b) => Date.parse(b.publishedDate) - Date.parse(a.publishedDate))
    const result: DayGroup[] = []
    for (const article of sorted) {
      const key = localDayKey(new Date(article.publishedDate))
      let group = result[result.length - 1]
      if (!group || group.key !== key) {
        group = { key, label: dayLabel(key, now), change: dayChange(history, priceIndex, key), items: [] }
        result.push(group)
      }
      group.items.push(article)
    }
    return result
  }, [articles, history, site])

  const head = <SectionHead title="Nachrichten" caption="Neueste Artikel aus Finanzmedien, nach Tagen in deiner Ortszeit" />

  if (status === 'loading') {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>Nachrichten laden</NoticeCard>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>
          <span>
            Die Nachrichten konnten gerade nicht geladen werden.{' '}
            <button type="button" onClick={() => setAttempt(n => n + 1)} className="font-medium text-theme-secondary underline decoration-[var(--color-border)] underline-offset-[3px] transition-colors hover:text-theme-primary">
              Erneut versuchen
            </button>
          </span>
        </NoticeCard>
      </div>
    )
  }

  if (articles.length === 0) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>Zu {ticker} liegen gerade keine Meldungen vor.</NoticeCard>
      </div>
    )
  }

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}

      <section className="st-card st-news">
        <aside className="st-news-side" aria-label="Nach Quelle filtern">
          <div className="st-news-side-in">
            <RailHead title="Quellen" />
            <div className="st-news-src">
              <button type="button" aria-pressed={site === null} onClick={() => setSite(null)}>
                <span>Alle Quellen</span>
                <span className="st-num">{articles.length}</span>
              </button>
              {sources.map(([name, count]) => (
                <button key={name} type="button" aria-pressed={site === name} onClick={() => setSite(site === name ? null : name)}>
                  <span>{name}</span>
                  <span className="st-num">{count}</span>
                </button>
              ))}
            </div>
            <p className="st-news-note">Gezählt in den geladenen Meldungen.</p>
          </div>
        </aside>

        <div className="st-news-main">
          {groups.map(group => (
            <section key={group.key} className="st-news-group" aria-label={group.label}>
              <h3 className="st-news-day">
                <span>{group.label}</span>
                {group.change != null && (
                  <span className="st-news-chg" title="Schlusskurs gegenüber dem Handelstag davor">
                    <span className="text-theme-muted">Kurs</span>
                    <span className={`st-num inline-flex items-center gap-1 ${group.change > 0 ? 'st-up' : group.change < 0 ? 'st-down' : 'text-theme-secondary'}`}>
                      {group.change !== 0 && <Tri dir={group.change > 0 ? 'up' : 'down'} size={7} />}
                      {pct(group.change, 2, true)}
                    </span>
                  </span>
                )}
              </h3>
              <ul>
                {group.items.map(article => {
                  const time = new Date(article.publishedDate).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
                  return (
                    <li key={article.url} className="st-news-row">
                      <time className="st-num st-news-time" dateTime={article.publishedDate}>{time}</time>
                      <div className="min-w-0">
                        <a href={article.url} target="_blank" rel="noopener noreferrer" className="st-news-title">{article.title}</a>
                        {article.text && <p className="st-news-text">{article.text}</p>}
                        <div className="st-news-meta">
                          <span className="st-num st-news-mtime">{time}</span>
                          <span className="truncate">{article.site}</span>
                          <ArrowTopRightOnSquareIcon className="h-3 w-3 flex-none" aria-hidden="true" />
                        </div>
                      </div>
                      <Thumb src={article.image} />
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}

          {groups.length === 0 && (
            <p className="px-4 py-10 text-center text-[13px] text-theme-muted">Von dieser Quelle sind keine Meldungen geladen.</p>
          )}

          {(hasMore || moreFailed) && (
            <div className="st-news-foot">
              <button type="button" onClick={loadMore} disabled={loadingMore} className="st-news-more">
                {loadingMore ? 'Lädt' : moreFailed ? 'Nicht geladen, erneut versuchen' : 'Ältere Meldungen laden'}
              </button>
            </div>
          )}
        </div>
      </section>

      <p className="text-[11.5px] text-theme-muted">
        {source === 'finclue'
          ? 'Meldungen der letzten 30 Tage aus der Nachrichtensammlung von Finclue (deutsche und internationale Finanzmedien). Ein Klick öffnet den Artikel beim Verlag.'
          : 'Quelle der Meldungen: Financial Modeling Prep. Ein Klick öffnet den Artikel beim Verlag.'}
      </p>
    </div>
  )
}
