// src/lib/ai/quota.ts
// Fragenlimit: Premium je Kalendermonat, kostenlos insgesamt. Gebucht wird vor
// der Antwort (ai_reserve_question), danach mit Kosten abgeschlossen oder
// zurückgegeben.

import { supabaseAdmin } from '@/lib/supabaseAdmin'
import type { AiUser } from './auth'
import { FREE_DAILY_BUDGET_USD, FREE_QUESTIONS_TOTAL, MAX_ABORT_REFUNDS_PER_DAY, PREMIUM_QUESTIONS_PER_MONTH } from './config'
import type { AgentUsage } from './agent'
import type { AiQuota } from './types'

/** Mitternacht in Deutschland als UTC-Zeitpunkt: heute oder am Monatsersten */
function berlinStart(now: Date, of: 'tag' | 'monat'): string {
  const [year, month, day] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(now).split('-').map(Number)
  const guess = new Date(Date.UTC(year, month - 1, of === 'monat' ? 1 : day))
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }).format(guess))
  return new Date(guess.getTime() - hour * 3_600_000).toISOString()
}

function rule(user: AiUser, now: Date): { limit: number; since: string | null; period: AiQuota['period'] } {
  return user.isPremium
    ? { limit: PREMIUM_QUESTIONS_PER_MONTH, since: berlinStart(now, 'monat'), period: 'monat' }
    : { limit: FREE_QUESTIONS_TOTAL, since: null, period: 'gesamt' }
}

export async function getQuota(user: AiUser, now = new Date()): Promise<AiQuota> {
  const { limit, since, period } = rule(user, now)
  let query = supabaseAdmin.from('ai_usage').select('charged, status, created_at').eq('user_id', user.id).gt('charged', 0).limit(1000)
  if (since) query = query.gte('created_at', since)
  const { data, error } = await query
  if (error) throw new Error('Fragenlimit nicht lesbar')
  const staleBefore = now.getTime() - 10 * 60_000
  const used = (data ?? [])
    .filter(r => !(r.status === 'reserved' && Date.parse(r.created_at) < staleBefore))
    .reduce((s, r) => s + Number(r.charged), 0)
  return { used, limit, period }
}

/** Buchungs-ID oder null, wenn das Limit erreicht ist */
export async function reserveQuestion(user: AiUser, charge: number, now = new Date()): Promise<string | null> {
  const { limit, since } = rule(user, now)
  const { data, error } = await supabaseAdmin.rpc('ai_reserve_question', { p_user: user.id, p_charge: charge, p_limit: limit, p_since: since })
  if (error) throw new Error('Frage konnte nicht gebucht werden')
  const id = (data as string | null) ?? null
  if (id && !user.isPremium) await supabaseAdmin.from('ai_usage').update({ free: true }).eq('id', id)
  return id
}

/**
 * Ist für kostenlose Fragen heute noch Geld da? Begrenzt den Schaden, falls
 * jemand viele Konten anlegt. Laufende Fragen zählen mit einem Schätzwert.
 */
export async function freeBudgetLeft(now = new Date()): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('ai_usage').select('cost_usd, status, created_at').eq('free', true).gte('created_at', berlinStart(now, 'tag')).limit(5000)
  if (error) throw new Error('Tagesbudget nicht lesbar')
  const recent = now.getTime() - 10 * 60_000
  const spent = (data ?? []).reduce((s, r) => s + (r.cost_usd != null ? Number(r.cost_usd) : r.status === 'done' || Date.parse(r.created_at) > recent ? 0.03 : 0.01), 0)
  return spent < FREE_DAILY_BUDGET_USD
}

/** Frühe Abbrüche kosten nur begrenzt oft nichts, sonst ließe sich das Modell beliebig oft gratis anstoßen */
export async function abortRefundsLeft(userId: string, now = new Date()): Promise<boolean> {
  const { count, error } = await supabaseAdmin.from('ai_usage').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('status', 'failed').eq('charged', 0).gte('created_at', berlinStart(now, 'tag'))
  return !error && (count ?? 0) < MAX_ABORT_REFUNDS_PER_DAY
}

export async function finishQuestion(id: string, usage: AgentUsage, durationMs: number): Promise<void> {
  await supabaseAdmin.from('ai_usage').update({
    status: 'done', model: usage.model, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens,
    cache_read_tokens: usage.cacheReadTokens, cache_write_tokens: usage.cacheWriteTokens, web_searches: usage.webSearches,
    cost_usd: usage.costUsd.toFixed(6), duration_ms: durationMs,
  }).eq('id', id)
}

/** Fehlgeschlagen: Frage zurückgeben (außer keepCharge) */
export async function releaseQuestion(id: string, keepCharge = false): Promise<void> {
  await supabaseAdmin.from('ai_usage').update(keepCharge ? { status: 'failed' } : { status: 'failed', charged: 0 }).eq('id', id)
}

export async function recordCachedAnswer(userId: string, model: string): Promise<void> {
  await supabaseAdmin.from('ai_usage').insert({ user_id: userId, charged: 0, status: 'cached', model, cost_usd: 0 })
}
