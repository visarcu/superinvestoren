// src/app/(terminal)/inbox/page.tsx
// Inbox im Terminal-Look (Vorlage Watchlist und Depot): flache Karten je Tag, kompakte Zeilen.
// Text und Zahlen kommen aus lib/notificationDisplay, nicht aus den gespeicherten Titeln.
// Watchlist-Meldungen eines Tages stehen gebündelt in einer Zeile: Einzelne Nutzer haben
// davon tausende, sie verdrängten sonst jede andere Meldung.
'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabaseClient'
import {
  ArrowTrendingDownIcon,
  BellIcon,
  CalendarDaysIcon,
  ChartBarIcon,
  CheckIcon,
  Cog6ToothIcon,
  InboxIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline'
import Logo from '@/components/Logo'
import InvestorAvatar from '@/components/InvestorAvatar'
import { investors } from '@/data/investors'
import {
  CATEGORY_LABEL,
  categoryOf,
  describeNotification,
  dipChip,
  type NotificationCategory,
  type NotificationView,
  type StoredNotification,
} from '@/lib/notificationDisplay'

type Filter = 'all' | 'unread' | NotificationCategory

const CATEGORY_ORDER: NotificationCategory[] = ['si', 'kurse', 'termine', 'analysten', 'system']
const CATEGORY_ICON: Record<NotificationCategory, typeof BellIcon> = {
  si: UserGroupIcon,
  kurse: ChartBarIcon,
  termine: CalendarDaysIcon,
  analysten: ChartBarIcon,
  system: BellIcon,
}
const MAX_CHIPS = 8

const investorImage = new Map(investors.map(i => [i.slug, i.imageUrl as string | undefined]))

type Row =
  | { kind: 'single'; n: StoredNotification; view: NotificationView }
  | { kind: 'dips'; items: StoredNotification[] }

const dayKey = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function dayLabel(key: string): string {
  const now = new Date()
  const today = dayKey(now.toISOString())
  const yesterday = dayKey(new Date(now.getTime() - 864e5).toISOString())
  if (key === today) return 'Heute'
  if (key === yesterday) return 'Gestern'
  const d = new Date(`${key}T12:00:00`)
  return d.toLocaleDateString('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  })
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })

// ── Bausteine ────────────────────────────────────────────────────────────

function Visual({ view }: { view: NotificationView }) {
  if (view.ticker) return <Logo ticker={view.ticker} alt="" className="h-8 w-8 shrink-0 rounded-lg" />
  if (view.investorSlug) {
    const image = investorImage.get(view.investorSlug)
    if (image && !/neuer-investor/.test(image)) {
      return <InvestorAvatar name={view.headline} imageUrl={image} size="sm" className="shrink-0" />
    }
  }
  const Icon = CATEGORY_ICON[view.category]
  return (
    <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-theme-secondary text-theme-muted">
      <Icon className="h-4 w-4" />
    </span>
  )
}

function Meta({ iso, unread }: { iso: string; unread: boolean }) {
  return (
    <span className="flex shrink-0 items-center gap-2 pt-0.5">
      <span className="text-[12px] tabular-nums text-theme-muted">{clock(iso)}</span>
      <span className={`h-1.5 w-1.5 rounded-full ${unread ? 'bg-brand' : 'bg-transparent'}`} />
      {unread && <span className="sr-only">ungelesen</span>}
    </span>
  )
}

const toneClass = (tone: 'up' | 'down') => (tone === 'up' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')

function SingleRow({ n, view, onRead }: { n: StoredNotification; view: NotificationView; onRead: (ids: string[]) => void }) {
  const unread = !n.read
  const chips = view.chips.slice(0, MAX_CHIPS)
  const body = (
    <>
      <Visual view={view} />
      <span className="min-w-0 flex-1">
        <span className={`block text-[14px] leading-snug ${unread ? 'font-semibold text-theme-primary' : 'font-medium text-theme-secondary'}`}>
          {view.headline}
        </span>
        {view.context && <span className="mt-0.5 block text-[12px] text-theme-muted">{view.context}</span>}
        {view.detail && <span className="mt-1 block text-[13px] leading-relaxed text-theme-muted line-clamp-2">{view.detail}</span>}
        {chips.length > 0 && (
          <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
            {chips.map((c, i) => (
              <span key={i} className="whitespace-nowrap">
                <span className="text-theme-secondary">{c.label}</span> <span className={`tabular-nums ${toneClass(c.tone)}`}>{c.value}</span>
              </span>
            ))}
            {view.chips.length > MAX_CHIPS && <span className="text-theme-muted">+{view.chips.length - MAX_CHIPS} weitere</span>}
          </span>
        )}
      </span>
      <Meta iso={n.created_at} unread={unread} />
    </>
  )
  const cls = '-mx-2 flex items-start gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-theme-hover'
  return view.href ? (
    <Link href={view.href} className={cls} onClick={() => unread && onRead([n.id])}>
      {body}
    </Link>
  ) : (
    <div className={`${cls} ${unread ? 'cursor-pointer' : ''}`} onClick={() => unread && onRead([n.id])}>
      {body}
    </div>
  )
}

function DipsRow({ items, onRead }: { items: StoredNotification[]; onRead: (ids: string[]) => void }) {
  const unreadIds = items.filter(n => !n.read).map(n => n.id)
  const seen = new Set<string>()
  const chips = items
    .map(dipChip)
    .filter((c): c is NonNullable<typeof c> => !!c && !seen.has(c.ticker) && !!seen.add(c.ticker))
  const markRead = () => unreadIds.length > 0 && onRead(unreadIds)
  return (
    <div className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-3">
      <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-theme-secondary text-theme-muted">
        <ArrowTrendingDownIcon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[14px] leading-snug ${unreadIds.length > 0 ? 'font-semibold text-theme-primary' : 'font-medium text-theme-secondary'}`}>
          {chips.length} Aktien deiner Watchlist unter dem 52-Wochen-Hoch
        </span>
        <span className="mt-0.5 block text-[12px] text-theme-muted">Watchlist</span>
        <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
          {chips.slice(0, MAX_CHIPS).map(c => (
            <Link key={c.ticker} href={c.href} onClick={markRead} className="whitespace-nowrap underline-offset-4 hover:underline">
              <span className="font-medium text-theme-secondary">{c.ticker}</span> <span className={`tabular-nums ${toneClass('down')}`}>{c.value}</span>
            </Link>
          ))}
          {chips.length > MAX_CHIPS && (
            <Link href="/analyse/watchlist" onClick={markRead} className="whitespace-nowrap text-theme-muted underline-offset-4 hover:underline">
              +{chips.length - MAX_CHIPS} weitere
            </Link>
          )}
        </span>
      </span>
      <Meta iso={items[0].created_at} unread={unreadIds.length > 0} />
    </div>
  )
}

// ── Seite ────────────────────────────────────────────────────────────────

export default function InboxPage() {
  const [items, setItems] = useState<StoredNotification[]>([])
  const [unreadTotal, setUnreadTotal] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')

  useEffect(() => {
    let alive = true
    ;(async () => {
      const [main, dips, unread] = await Promise.all([
        supabase.from('notifications').select('*').neq('type', 'watchlist_dip').order('created_at', { ascending: false }).limit(150),
        supabase.from('notifications').select('*').eq('type', 'watchlist_dip').order('created_at', { ascending: false }).limit(80),
        supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('read', false),
      ])
      if (!alive) return
      if (main.error || dips.error) {
        console.error('Inbox: Meldungen nicht geladen', main.error ?? dips.error)
        setFailed(true)
      }
      const merged = [...(main.data ?? []), ...(dips.data ?? [])] as StoredNotification[]
      merged.sort((a, b) => b.created_at.localeCompare(a.created_at))
      setItems(merged)
      setUnreadTotal(unread.error ? null : unread.count ?? null)
      setLoading(false)
    })()
    return () => {
      alive = false
    }
  }, [])

  async function markRead(ids: string[]) {
    if (ids.length === 0) return
    const { error } = await supabase.from('notifications').update({ read: true }).in('id', ids)
    if (error) {
      console.error('Inbox: als gelesen markieren fehlgeschlagen', error)
      return
    }
    const set = new Set(ids)
    setItems(prev => prev.map(n => (set.has(n.id) ? { ...n, read: true } : n)))
    setUnreadTotal(prev => (prev === null ? prev : Math.max(0, prev - ids.length)))
    window.dispatchEvent(new Event('notifications:updated'))
  }

  async function markAllRead() {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return
    // Alle ungelesenen des Nutzers, nicht nur die geladenen
    const { error } = await supabase.from('notifications').update({ read: true }).eq('user_id', user.id).eq('read', false)
    if (error) {
      console.error('Inbox: alle als gelesen fehlgeschlagen', error)
      return
    }
    setItems(prev => prev.map(n => ({ ...n, read: true })))
    setUnreadTotal(0)
    window.dispatchEvent(new Event('notifications:updated'))
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length, unread: items.filter(n => !n.read).length }
    for (const n of items) c[categoryOf(n.type)] = (c[categoryOf(n.type)] ?? 0) + 1
    return c
  }, [items])

  const days = useMemo(() => {
    const shown = items.filter(n => (filter === 'all' ? true : filter === 'unread' ? !n.read : categoryOf(n.type) === filter))
    const byDay = new Map<string, Row[]>()
    for (const n of shown) {
      const key = dayKey(n.created_at)
      const rows = byDay.get(key) ?? []
      if (n.type === 'watchlist_dip') {
        const group = rows.find((r): r is Extract<Row, { kind: 'dips' }> => r.kind === 'dips')
        if (group) group.items.push(n)
        else rows.push({ kind: 'dips', items: [n] })
      } else {
        rows.push({ kind: 'single', n, view: describeNotification(n) })
      }
      byDay.set(key, rows)
    }
    // Ein einzelner Watchlist-Treffer braucht keine Sammelzeile
    for (const rows of byDay.values()) {
      const i = rows.findIndex(r => r.kind === 'dips' && r.items.length === 1)
      if (i >= 0) {
        const n = (rows[i] as Extract<Row, { kind: 'dips' }>).items[0]
        rows[i] = { kind: 'single', n, view: describeNotification(n) }
      }
    }
    return [...byDay.entries()]
  }, [items, filter])

  const unreadShown = unreadTotal ?? counts.unread
  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'Alle' },
    { key: 'unread', label: 'Ungelesen' },
    ...CATEGORY_ORDER.filter(c => (counts[c] ?? 0) > 0).map(c => ({ key: c as Filter, label: CATEGORY_LABEL[c] })),
  ]

  return (
    <div className="min-h-screen bg-theme-primary">
      <div className="mx-auto max-w-4xl px-4 pb-12 pt-6 sm:px-6 lg:px-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-theme-primary">Inbox</h1>
            <p className="text-sm text-theme-muted">
              {loading ? 'Lädt' : unreadShown > 0 ? `${new Intl.NumberFormat('de-DE').format(unreadShown)} ungelesen` : 'Alles gelesen'}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={markAllRead}
              disabled={loading || unreadShown === 0}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] text-theme-muted transition-colors hover:bg-theme-hover hover:text-theme-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <CheckIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Alle als gelesen</span>
              <span className="sm:hidden">Gelesen</span>
            </button>
            <Link
              href="/notifications/settings"
              aria-label="Einstellungen der Benachrichtigungen"
              className="grid h-8 w-8 place-items-center rounded-lg text-theme-muted transition-colors hover:bg-theme-hover hover:text-theme-primary"
            >
              <Cog6ToothIcon className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {!loading && items.length > 0 && (
          <div role="group" aria-label="Filter" className="-mx-1 mt-5 flex gap-2 overflow-x-auto px-1 pb-1">
            {filters.map(f => {
              const active = filter === f.key
              const n = counts[f.key] ?? 0
              return (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(f.key)}
                  className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[12.5px] font-medium transition-colors ${
                    active ? 'bg-theme-secondary text-theme-primary' : 'text-theme-muted hover:bg-theme-hover hover:text-theme-primary'
                  }`}
                >
                  {f.label}
                  {n > 0 && <span className="text-[11px] tabular-nums opacity-60">{n}</span>}
                </button>
              )
            })}
          </div>
        )}

        <div className="mt-5 space-y-4">
          {loading ? (
            <div className="flex justify-center py-20">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-brand border-t-transparent" />
            </div>
          ) : days.length === 0 ? (
            <div className="rounded-xl border border-theme bg-theme-card px-5 py-14 text-center">
              <InboxIcon className="mx-auto h-6 w-6 text-theme-muted" />
              <h2 className="mt-3 text-sm font-medium text-theme-primary">
                {failed ? 'Meldungen gerade nicht abrufbar' : filter === 'unread' ? 'Nichts Ungelesenes' : 'Noch keine Meldungen'}
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-[13px] text-theme-muted">
                {failed
                  ? 'Bitte lade die Seite gleich noch einmal.'
                  : filter === 'unread'
                    ? 'Du hast alles gelesen.'
                    : 'Hier landen neue 13F-Meldungen, Käufe und Verkäufe der Superinvestoren in deinen Aktien, Kursrutsche deiner Watchlist und anstehende Quartalszahlen.'}
              </p>
              {!failed && filter !== 'unread' && (
                <Link href="/notifications/settings" className="mt-4 inline-block text-[13px] font-medium text-theme-primary underline-offset-4 hover:underline">
                  Benachrichtigungen einstellen
                </Link>
              )}
            </div>
          ) : (
            days.map(([key, rows]) => (
              <section key={key} className="rounded-xl border border-theme bg-theme-card px-4 pb-1 pt-4 sm:px-5">
                <h2 className="text-sm font-medium text-theme-primary">
                  {dayLabel(key)} <span className="ml-1 text-[12px] font-normal tabular-nums text-theme-muted">{rows.length}</span>
                </h2>
                <ul className="mt-1 divide-y divide-[color:var(--color-border)]">
                  {rows.map(r =>
                    r.kind === 'single' ? (
                      <li key={r.n.id}>
                        <SingleRow n={r.n} view={r.view} onRead={markRead} />
                      </li>
                    ) : (
                      <li key={`dips-${r.items[0].id}`}>
                        <DipsRow items={r.items} onRead={markRead} />
                      </li>
                    ),
                  )}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
