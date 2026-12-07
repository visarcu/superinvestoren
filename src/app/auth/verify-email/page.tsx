// src/app/auth/verify-email/page.tsx
//
// Ziel des Links aus der Bestätigungsmail (lib/emailVerification). Prüft das
// signierte Token auf dem Server und setzt profiles.email_verified.

import Link from 'next/link'
import { confirmEmailVerification, type ConfirmResult } from '@/lib/emailVerification'

export const dynamic = 'force-dynamic'

const MESSAGES: Record<ConfirmResult, { title: string; text: string }> = {
  verified: {
    title: 'E-Mail-Adresse bestätigt',
    text: 'Danke! Deine Adresse ist jetzt bestätigt.',
  },
  expired: {
    title: 'Link abgelaufen',
    text: 'Der Link gilt 7 Tage. Im Profil kannst du dir eine neue Bestätigungsmail schicken.',
  },
  email_changed: {
    title: 'Link passt nicht mehr',
    text: 'Die Adresse deines Kontos hat sich seit dieser Mail geändert. Im Profil kannst du dir eine neue Bestätigungsmail schicken.',
  },
  invalid: {
    title: 'Link ungültig',
    text: 'Dieser Link ist unvollständig oder ungültig. Im Profil kannst du dir eine neue Bestätigungsmail schicken.',
  },
  error: {
    title: 'Das hat nicht geklappt',
    text: 'Deine Adresse konnte gerade nicht bestätigt werden. Bitte öffne den Link später noch einmal.',
  },
}

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: { token?: string | string[] }
}) {
  const token = Array.isArray(searchParams.token) ? searchParams.token[0] : searchParams.token
  let result: ConfirmResult
  try {
    result = await confirmEmailVerification(token)
  } catch (error) {
    console.error('[E-Mail-Bestätigung] Fehler:', error instanceof Error ? error.message : error)
    result = 'error'
  }
  const { title, text } = MESSAGES[result]
  const ok = result === 'verified'

  return (
    <div className="text-center">
      <div
        className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-5 ${
          ok ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
        }`}
      >
        {ok ? (
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        ) : (
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v4m0 4h.01" />
          </svg>
        )}
      </div>
      <h1 className="text-2xl font-semibold text-white mb-2">{title}</h1>
      <p className="text-neutral-400 text-sm mb-8">{text}</p>
      <Link
        href="/profile"
        className="inline-flex w-full items-center justify-center py-3 rounded-xl font-medium bg-white hover:bg-neutral-100 text-neutral-900 text-sm transition-all"
      >
        Zum Profil
      </Link>
    </div>
  )
}
