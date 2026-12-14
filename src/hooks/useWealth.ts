// src/hooks/useWealth.ts
//
// Daten und Aktionen für Vermögen, Konten und Cashflow. Lesen und Schreiben geht
// direkt an Supabase (Zeilenrechte je Nutzer), den Kontostand rechnet die
// Datenbank selbst nach (supabase/migrations/20261211_wealth.sql).
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { todayIso } from '@/lib/localDate'
import { categorize, merchantKey } from '@/lib/wealth/categories'
import { daysBetween } from '@/lib/wealth/dates'
import { findTransferPairs } from '@/lib/wealth/cashflow'
import type { BankRow } from '@/lib/wealth/bankCsv'
import {
  isAccount,
  toAssetCategory,
  type AssetCategory,
  type Booking,
  type CategoryRule,
  type RecurringInterval,
  type RecurringRule,
  type Valuation,
  type WealthAsset,
} from '@/lib/wealth/types'

const PAGE = 1000
/** So viele IDs passen sicher in eine Adresse (.in-Filter) */
const ID_CHUNK = 100
const INSERT_CHUNK = 500

interface WealthState {
  assets: WealthAsset[]
  valuations: Valuation[]
  bookings: Booking[]
  recurring: RecurringRule[]
  rules: CategoryRule[]
}

const EMPTY: WealthState = { assets: [], valuations: [], bookings: [], recurring: [], rules: [] }

/** Angaben aus dem Formular eines Vermögenswerts */
export interface AssetInput {
  name: string
  category: AssetCategory
  value: number
  institution: string | null
  interest_rate: number | null
  monthly_payment: number | null
  maturity_date: string | null
  purchase_price: number | null
  purchase_date: string | null
}

export interface BookingInput {
  asset_id: string
  amount: number
  date: string
  description: string | null
  category: string | null
}

export interface RecurringInput {
  asset_id: string
  amount: number
  description: string
  category: string | null
  interval_months: RecurringInterval
  first_date: string
  end_date: string | null
}

export interface ImportPlan {
  /** Neu anzulegen */
  fresh: BankRow[]
  /** Schon aus einem früheren Import bekannt */
  known: number
  /** Von Hand oder als Dauerauftrag erfasst: wird ergänzt statt doppelt gebucht */
  matched: { row: BankRow; booking: Booking }[]
}

export interface ImportResult {
  added: number
  matched: number
  known: number
  transfers: number
}

type DbRow = Record<string, unknown>

const numberOrNull = (value: unknown) => (value === null || value === undefined ? null : Number(value))

const toAsset = (row: DbRow): WealthAsset => ({
  id: row.id as string,
  name: row.name as string,
  category: toAssetCategory(row.category as string),
  value: Number(row.value),
  institution: (row.institution as string) ?? null,
  interest_rate: numberOrNull(row.interest_rate),
  monthly_payment: numberOrNull(row.monthly_payment),
  maturity_date: (row.maturity_date as string) ?? null,
  purchase_price: numberOrNull(row.purchase_price),
  purchase_date: (row.purchase_date as string) ?? null,
  closed_on: (row.closed_on as string) ?? null,
  created_at: row.created_at as string,
})

type PageResult = PromiseLike<{ data: unknown[] | null; error: { message: string } | null; count?: number | null }>

/** Alle Zeilen holen: PostgREST liefert höchstens 1000 je Anfrage */
async function loadAll(query: (from: number, to: number, count: boolean) => PageResult): Promise<DbRow[]> {
  const first = await query(0, PAGE - 1, true)
  if (first.error) throw new Error(first.error.message)
  const rows = (first.data ?? []) as DbRow[]
  const total = first.count ?? rows.length
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, Math.ceil(total / PAGE) - 1) }, (_, i) => query((i + 1) * PAGE, (i + 2) * PAGE - 1, false)),
  )
  for (const page of rest) {
    if (page.error) throw new Error(page.error.message)
    rows.push(...((page.data ?? []) as DbRow[]))
  }
  return rows
}

const ASSET_COLUMNS =
  'id, name, category, value, institution, interest_rate, monthly_payment, maturity_date, purchase_price, purchase_date, closed_on, created_at'
const BOOKING_COLUMNS =
  'id, asset_id, amount, description, counterparty, category, kind, date, created_at, external_id, transfer_id, recurring_id'

async function loadWealth(): Promise<WealthState> {
  const [assets, valuations, bookings, recurring, rules] = await Promise.all([
    loadAll((from, to, count) =>
      supabase.from('manual_assets').select(ASSET_COLUMNS, count ? { count: 'exact' } : undefined).order('created_at').order('id').range(from, to),
    ),
    loadAll((from, to, count) =>
      supabase
        .from('manual_asset_valuations')
        .select('id, asset_id, date, value, recorded_at', count ? { count: 'exact' } : undefined)
        .order('date')
        .order('id')
        .range(from, to),
    ),
    loadAll((from, to, count) =>
      supabase
        .from('manual_asset_transactions')
        .select(BOOKING_COLUMNS, count ? { count: 'exact' } : undefined)
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    ),
    loadAll((from, to, count) =>
      supabase
        .from('manual_recurring')
        .select('id, asset_id, amount, description, category, interval_months, anchor_day, next_date, end_date', count ? { count: 'exact' } : undefined)
        .order('next_date')
        .order('id')
        .range(from, to),
    ),
    loadAll((from, to, count) =>
      supabase.from('manual_category_rules').select('id, match, category', count ? { count: 'exact' } : undefined).order('match').order('id').range(from, to),
    ),
  ])
  return {
    assets: assets.map(toAsset),
    valuations: valuations.map(row => ({ ...(row as unknown as Valuation), value: Number(row.value) })),
    bookings: bookings.map(row => ({ ...(row as unknown as Booking), amount: Number(row.amount) })),
    recurring: recurring.map(row => ({ ...(row as unknown as RecurringRule), amount: Number(row.amount) })),
    rules: rules as unknown as CategoryRule[],
  }
}

async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  const id = data.session?.user.id
  if (!id) throw new Error('Du bist nicht mehr angemeldet. Lade die Seite neu und melde dich an.')
  return id
}

/** Fehler der Datenbank in einen Satz, mit dem der Nutzer etwas anfangen kann */
function check(result: { error: { message: string; code?: string } | null }): void {
  if (!result.error) return
  console.error('[Vermögen]', result.error.code, result.error.message)
  // Eigene Meldungen der Datenbankfunktionen (raise exception) sind schon deutsch
  if (result.error.code === 'P0001') throw new Error(result.error.message)
  if (result.error.code === '23514') throw new Error('Ein Wert liegt außerhalb des erlaubten Bereichs.')
  throw new Error('Das hat nicht geklappt. Prüf deine Verbindung und versuch es noch einmal.')
}

const chunks = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

/** Höchstens `limit` Anfragen gleichzeitig */
async function inParallel<T>(list: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  for (const group of chunks(list, limit)) await Promise.all(group.map(work))
}

/** Buchungen der Datei mit dem Bestand des Kontos abgleichen */
export function planImport(rows: BankRow[], existing: Booking[]): ImportPlan {
  const knownIds = new Set(existing.map(booking => booking.external_id).filter(Boolean))
  const open = existing.filter(booking => !booking.external_id)
  const used = new Set<string>()
  const plan: ImportPlan = { fresh: [], known: 0, matched: [] }
  for (const row of rows) {
    if (knownIds.has(row.externalId)) {
      plan.known++
      continue
    }
    const booking = open
      .filter(entry => !used.has(entry.id) && Math.abs(entry.amount - row.amount) < 0.005 && Math.abs(daysBetween(entry.date, row.date)) <= 4)
      .sort((a, b) => Math.abs(daysBetween(a.date, row.date)) - Math.abs(daysBetween(b.date, row.date)))[0]
    if (booking) {
      used.add(booking.id)
      plan.matched.push({ row, booking })
    } else plan.fresh.push(row)
  }
  return plan
}

export function useWealth() {
  const [state, setState] = useState<WealthState>(EMPTY)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [today, setToday] = useState(todayIso)
  const stateRef = useRef(state)
  stateRef.current = state
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    const next = await loadWealth()
    if (!mounted.current) return
    setToday(todayIso())
    setState(next)
  }, [])

  const load = useCallback(async () => {
    setStatus('loading')
    try {
      // Fällige Daueraufträge zuerst eintragen. Scheitert das, bleibt die Seite trotzdem nutzbar.
      const posted = await supabase.rpc('post_due_manual_recurring')
      if (posted.error) console.error('[Vermögen] Daueraufträge', posted.error.message)
      await refresh()
      if (mounted.current) setStatus('ready')
    } catch (error) {
      console.error('[Vermögen] Laden', error instanceof Error ? error.message : error)
      if (mounted.current) setStatus('error')
    }
  }, [refresh])

  useEffect(() => {
    mounted.current = true
    load()
    return () => {
      mounted.current = false
    }
  }, [load])

  // Ein anderes Gerät oder Fenster kann gebucht haben: beim Zurückkommen neu laden
  useEffect(() => {
    let last = Date.now()
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return
      last = Date.now()
      refresh().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  const actions = useMemo(() => {
    const setValue = async (assetId: string, value: number, date: string) => {
      check(await supabase.rpc('set_manual_asset_value', { p_asset_id: assetId, p_value: value, p_date: date }))
    }

    return {
      async createAsset(input: AssetInput): Promise<string> {
        const user_id = await currentUserId()
        const result = await supabase.from('manual_assets').insert({ ...input, user_id }).select('id').single()
        check(result)
        const id = (result.data as { id: string }).id
        // Kaufpreis und Kaufdatum ergeben den Anfang des Verlaufs
        if (input.purchase_price && input.purchase_date && input.purchase_date < todayIso() && input.category !== 'kredit') {
          await setValue(id, input.purchase_price, input.purchase_date)
        }
        await refresh()
        return id
      },

      /** `valueChanged`: nur dann gibt es einen neuen Stand von heute */
      async updateAsset(id: string, input: AssetInput, valueChanged: boolean) {
        const { value, ...fields } = input
        check(await supabase.from('manual_assets').update(fields).eq('id', id))
        if (valueChanged) await setValue(id, value, todayIso())
        await refresh()
      },

      /** Mehrere Stände an einem Tag eintragen */
      async setAssetValues(list: { id: string; value: number }[], date: string) {
        try {
          await inParallel(list, 6, entry => setValue(entry.id, entry.value, date))
        } finally {
          // Auch wenn einer scheitert, zeigt die Seite, was gespeichert ist
          await refresh()
        }
      },

      async deleteValuation(id: string) {
        check(await supabase.from('manual_asset_valuations').delete().eq('id', id))
        await refresh()
      },

      /** Verkauft, aufgelöst, abbezahlt: zählt ab diesem Tag nicht mehr. null öffnet wieder. */
      async closeAsset(id: string, date: string | null) {
        check(await supabase.from('manual_assets').update({ closed_on: date }).eq('id', id))
        await refresh()
      },

      async deleteAsset(id: string) {
        check(await supabase.from('manual_assets').delete().eq('id', id))
        await refresh()
      },

      async addBooking(input: BookingInput) {
        const user_id = await currentUserId()
        check(await supabase.from('manual_asset_transactions').insert({ ...input, user_id }))
        await refresh()
      },

      async updateBooking(id: string, input: BookingInput) {
        check(await supabase.from('manual_asset_transactions').update(input).eq('id', id))
        await refresh()
      },

      /** Beide Seiten in einer Anweisung: Eine halbe Umbuchung kann nicht entstehen */
      async addTransfer(fromId: string, toId: string, amount: number, date: string, description: string | null) {
        const user_id = await currentUserId()
        const transfer_id = crypto.randomUUID()
        const shared = { user_id, transfer_id, date, description, kind: 'umbuchung' }
        check(
          await supabase.from('manual_asset_transactions').insert([
            { ...shared, asset_id: fromId, amount: -Math.abs(amount) },
            { ...shared, asset_id: toId, amount: Math.abs(amount) },
          ]),
        )
        await refresh()
      },

      /** Löscht bei einer Umbuchung beide Seiten */
      async deleteBooking(booking: Booking) {
        const query = supabase.from('manual_asset_transactions').delete()
        check(await (booking.transfer_id ? query.eq('transfer_id', booking.transfer_id) : query.eq('id', booking.id)))
        await refresh()
      },

      /**
       * Kategorie setzen. Mit `all` gilt sie für alle Buchungen dieses Empfängers
       * und als Regel für künftige Importe. Gibt die Zahl der geänderten Buchungen zurück.
       */
      async setCategory(booking: Booking, category: string, all: boolean): Promise<number> {
        const user_id = await currentUserId()
        const match = merchantKey(booking.counterparty, booking.description)
        const targets =
          all && match
            ? stateRef.current.bookings.filter(
                entry => entry.id === booking.id || (entry.kind !== 'umbuchung' && merchantKey(entry.counterparty, entry.description) === match),
              )
            : [booking]
        const previous = stateRef.current
        const ids = new Set(targets.map(entry => entry.id))
        setState(current => ({
          ...current,
          bookings: current.bookings.map(entry => (ids.has(entry.id) ? { ...entry, category, kind: 'buchung', transfer_id: null } : entry)),
        }))
        try {
          // War die Buchung eine erkannte Umbuchung, verliert auch die Gegenseite die Verknüpfung
          if (booking.transfer_id) {
            check(await supabase.from('manual_asset_transactions').update({ kind: 'buchung', transfer_id: null }).eq('transfer_id', booking.transfer_id))
          }
          for (const part of chunks([...ids], ID_CHUNK)) {
            check(await supabase.from('manual_asset_transactions').update({ category, kind: 'buchung' }).in('id', part))
          }
          if (all && match.length >= 2) {
            check(await supabase.from('manual_category_rules').upsert({ user_id, match, category }, { onConflict: 'user_id,match' }))
          }
          if (booking.transfer_id || all) await refresh()
        } catch (error) {
          setState(previous)
          throw error
        }
        return targets.length
      },

      async deleteRule(id: string) {
        check(await supabase.from('manual_category_rules').delete().eq('id', id))
        await refresh()
      },

      async addRecurring(input: RecurringInput) {
        const user_id = await currentUserId()
        const { first_date, ...fields } = input
        check(
          await supabase.from('manual_recurring').insert({ ...fields, user_id, next_date: first_date, anchor_day: Number(first_date.slice(8, 10)) }),
        )
        check(await supabase.rpc('post_due_manual_recurring'))
        await refresh()
      },

      /** Gebuchte Zahlungen bleiben, es kommen nur keine neuen dazu */
      async deleteRecurring(id: string) {
        check(await supabase.from('manual_recurring').delete().eq('id', id))
        await refresh()
      },

      /**
       * Umsätze übernehmen. `balance` ist der Kontostand an einem Tag; spätere, von
       * Hand eingetragene Stände ersetzt er, wenn die Datei aktuell ist (siehe ImportDialog).
       */
      async importBookings(
        accountId: string,
        plan: ImportPlan,
        balance: { value: number; date: string; replaceLater: boolean } | null,
        onProgress: (share: number) => void,
      ): Promise<ImportResult> {
        const user_id = await currentUserId()
        const { rules } = stateRef.current
        const parts = chunks(plan.fresh, INSERT_CHUNK)
        for (const [index, part] of parts.entries()) {
          check(
            await supabase.from('manual_asset_transactions').upsert(
              part.map(row => ({
                user_id,
                asset_id: accountId,
                amount: row.amount,
                date: row.date,
                counterparty: row.counterparty,
                description: row.description,
                external_id: row.externalId,
                category: categorize(row, rules),
              })),
              { onConflict: 'asset_id,external_id', ignoreDuplicates: true },
            ),
          )
          onProgress(((index + 1) / parts.length) * 0.8)
        }
        await inParallel(plan.matched, 8, async ({ row, booking }) => {
          check(
            await supabase
              .from('manual_asset_transactions')
              .update({
                external_id: row.externalId,
                date: row.date,
                counterparty: row.counterparty,
                // Die eigene Beschreibung bleibt, sonst kommt der Verwendungszweck
                description: booking.description || row.description,
                category: booking.category ?? (booking.kind === 'umbuchung' ? null : categorize(row, rules)),
              })
              .eq('id', booking.id),
          )
        })
        onProgress(0.9)
        if (balance) {
          await setValue(accountId, balance.value, balance.date)
          if (balance.replaceLater) {
            check(await supabase.from('manual_asset_valuations').delete().eq('asset_id', accountId).gt('date', balance.date))
          }
        }
        const fresh = await loadWealth()
        // −500 hier und +500 dort: kein Einkommen und keine Ausgabe
        const accounts = new Set(fresh.assets.filter(asset => isAccount(asset.category)).map(asset => asset.id))
        const pairs = findTransferPairs(fresh.bookings.filter(entry => accounts.has(entry.asset_id))).filter(pair =>
          pair.some(entry => entry.asset_id === accountId),
        )
        await inParallel(pairs, 8, async pair => {
          check(
            await supabase
              .from('manual_asset_transactions')
              .update({ kind: 'umbuchung', transfer_id: crypto.randomUUID(), category: null })
              .in('id', pair.map(entry => entry.id)),
          )
        })
        await refresh()
        onProgress(1)
        return { added: plan.fresh.length, matched: plan.matched.length, known: plan.known, transfers: pairs.length }
      },
    }
  }, [refresh])

  return { ...state, status, today, reload: load, ...actions }
}

export type Wealth = ReturnType<typeof useWealth>
