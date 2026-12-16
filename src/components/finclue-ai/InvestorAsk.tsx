'use client'

// Finclue AI bei den Superinvestoren: Frageleiste auf der Seite (Antwort im
// seitlichen Blatt) und der Tab „Finclue AI“ mit dem ganzen Gespräch. Besucher
// ohne Konto sehen eine vorbereitete Antwort und lösen nie das Modell aus.

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { landingFontVars } from '@/components/landing/landingFonts'
import type { AiContext, AiMessagePayload } from '@/lib/ai/types'
import AnswerSheet from './AnswerSheet'
import AskLine from './AskLine'
import Conversation from './Conversation'
import FinclueAiPanel, { type PanelRequest } from './FinclueAiPanel'
import { useAiAccess } from './useAiAccess'
import { aiFetch, useFinclueAi, type Exchange } from './useFinclueAi'
import './finclue-ai.css'

interface Props {
  /** ohne Slug: alle Superinvestoren */
  slug?: string
  name: string
  suggestions: string[]
  /** Für alle geöffnet? Sonst bleibt die Seite für Nutzer ohne Zugang unverändert. */
  offen: boolean
}

const SIGNUP = '/auth/signup'

export default function InvestorAsk({ slug, name, suggestions, offen }: Props) {
  const access = useAiAccess()
  const [request, setRequest] = useState<PanelRequest | null>(null)
  const kontext = useMemo<AiContext>(() => ({ ...(slug ? { investor: slug } : {}), name }), [slug, name])

  if (!access && !offen) return null
  const ask = (frage: string) => {
    // Solange die Anmeldung noch geprüft wird, passiert nichts
    if (access === null) return
    if (access) setRequest(previous => ({ key: (previous?.key ?? 0) + 1, frage, kontext }))
    else window.location.href = SIGNUP
  }
  return (
    <>
      <div className={`fai ${landingFontVars}`}>
        <AskLine placeholder={slug ? `Frag zu ${name}` : 'Frag zu allen Superinvestoren'} label={`Frage zu ${name}`} suggestions={suggestions} onAsk={ask} />
        {access === false && offen && slug && <Example slug={slug} />}
      </div>
      {request && <FinclueAiPanel request={request} onClose={() => setRequest(null)} />}
    </>
  )
}

function Example({ slug }: { slug: string }) {
  const [exchange, setExchange] = useState<Exchange | null>(null)
  useEffect(() => {
    let active = true
    fetch(`/api/ai/example?investor=${encodeURIComponent(slug)}`)
      .then(res => (res.ok ? res.json() : null))
      .then((data: { frage: string; text: string; payload: AiMessagePayload } | null) => {
        if (active && data) setExchange({ id: 'beispiel', frage: data.frage, text: data.text, blocks: data.payload.blocks, schritte: [], payload: data.payload, status: 'fertig', gruendlich: false })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [slug])
  if (!exchange) return null
  return (
    <div style={{ marginTop: 16 }}>
      <AnswerSheet exchange={exchange} onAsk={() => { window.location.href = SIGNUP }} onDepot={() => { window.location.href = SIGNUP }} busy={false} last upgradeHref="/pricing" />
    </div>
  )
}

export function InvestorAiView({ slug, name, suggestions }: Omit<Props, 'offen'> & { slug: string }) {
  const state = useFinclueAi()
  const kontext = useMemo<AiContext>(() => ({ investor: slug, name }), [slug, name])
  const { setQuota } = state

  useEffect(() => {
    let active = true
    aiFetch('/api/ai/threads').then(async res => active && res.ok && setQuota((await res.json()).quota ?? null)).catch(() => {})
    return () => {
      active = false
    }
  }, [setQuota])

  return (
    <div className={`fai ${landingFontVars}`}>
      <div className="fai-depotview">
        <Conversation
          state={state} kontext={kontext} inputId="fai-frage-investor" placeholder={`Frag zu ${name}`}
          empty={
            <div className="fai-start">
              <h1>Frag zu {name}</h1>
              <p>Käufe, Verkäufe, Entwicklung über die Quartale und der Vergleich mit anderen Investoren oder deinem Depot. Grundlage sind die 13F-Meldungen.</p>
              <div className="fai-sugs">
                {suggestions.map(s => <button key={s} type="button" onClick={() => void state.ask(s, { kontext })}><span>{s}</span><span aria-hidden="true">→</span></button>)}
              </div>
            </div>
          }
        />
      </div>
    </div>
  )
}

/** Tab „Finclue AI“ für Besucher ohne Konto */
export function InvestorAiSignup({ name }: { name: string }) {
  return (
    <div className="bg-theme-card border border-theme-light rounded-xl p-6 lg:p-8 max-w-2xl">
      <h3 className="text-base font-semibold text-theme-primary">Frag selbst zu {name}</h3>
      <p className="mt-2 text-sm leading-relaxed text-theme-secondary">
        Wie sich eine Position über die Quartale verändert hat, wer dieselben Aktien kauft und welche davon in deinem Depot liegen. Mit einem kostenlosen Konto hast du fünf Fragen zum Testen.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link href={SIGNUP} className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg transition-colors hover:bg-neutral-100">Kostenlos anmelden</Link>
        <Link href="/auth/signin" className="px-4 py-2 text-sm text-theme-secondary hover:text-theme-primary transition-colors">Ich habe schon ein Konto</Link>
      </div>
    </div>
  )
}
