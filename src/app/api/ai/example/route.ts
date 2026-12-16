// src/app/api/ai/example/route.ts
// Vorbereitete Antwort zu einem Superinvestor für Besucher ohne Konto. Öffentlich,
// löst nie das Modell aus; erzeugt wird sie mit scripts/ai-investor-examples.ts.

import { NextResponse } from 'next/server'
import { investorNames } from '@/data/investorNames'
import { isAiOpen } from '@/lib/ai/config'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get('investor') ?? ''
  if (!isAiOpen() || !Object.hasOwn(investorNames, slug)) return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  const { data, error } = await supabaseAdmin.from('ai_investor_examples').select('question, content, payload').eq('slug', slug).maybeSingle()
  if (error || !data) return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  return NextResponse.json(
    { frage: data.question, text: data.content, payload: data.payload },
    { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } },
  )
}
