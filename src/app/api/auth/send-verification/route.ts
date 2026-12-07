// src/app/api/auth/send-verification/route.ts
//
// Schickt dem angemeldeten Nutzer die Bestätigungsmail für seine eigene
// Adresse (nach der Registrierung und über "Bestätigungsmail senden" im Profil).
// Empfänger ist immer die Adresse des Kontos, nie eine aus der Anfrage.

import { NextResponse } from 'next/server'
import { getRequestUser, unauthorizedResponse } from '@/lib/apiAuth'
import { sendVerificationEmail } from '@/lib/emailVerification'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const user = await getRequestUser(request)
  if (!user) return unauthorizedResponse()

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://finclue.de'
  try {
    const result = await sendVerificationEmail(user.id, baseUrl)
    if (result === 'error') {
      return NextResponse.json({ error: 'Bestätigungsmail konnte nicht gesendet werden' }, { status: 502 })
    }
    return NextResponse.json({ status: result })
  } catch (error) {
    console.error('[E-Mail-Bestätigung] Fehler:', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Bestätigungsmail konnte nicht gesendet werden' }, { status: 500 })
  }
}
