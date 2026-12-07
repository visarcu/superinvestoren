// src/lib/emailVerification.ts
//
// Finclues eigene Bestätigung der E-Mail-Adresse (profiles.email_verified).
//
// Supabase bestätigt Konten bei der Registrierung selbst ("Confirm email" ist
// aus, Login sofort möglich) und verschickt dabei keine Mail. Der Trigger
// handle_email_confirmation_change setzt email_verified deshalb nie. Diese
// Datei schickt die Bestätigungsmail selbst (Resend, team@finclue.de) und
// prüft den Link darin.
//
// Der Link trägt ein signiertes Token (Nutzer-ID, Adresse, Ablauf), keine
// Tabelle nötig. Ändert sich die Adresse, passt das Token nicht mehr.

import { createHmac, timingSafeEqual } from 'crypto'
import { Resend } from 'resend'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60 // 7 Tage
const KEY_CONTEXT = 'finclue-email-verification-v1'

interface TokenPayload {
  u: string // Nutzer-ID (auth.users.id)
  e: string // Adresse in Kleinschreibung
  x: number // Ablauf, Unix-Sekunden
}

/**
 * Signaturschlüssel: eigener Wert, falls gesetzt, sonst aus dem
 * Service-Role-Schlüssel abgeleitet (eigener Zweck, der Schlüssel selbst
 * verlässt den Server nie).
 */
function signingKey(): Buffer {
  const own = process.env.EMAIL_VERIFICATION_SECRET
  if (own) return Buffer.from(own, 'utf8')
  const base = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!base) throw new Error('Kein Schlüssel für Bestätigungslinks gesetzt')
  return createHmac('sha256', base).update(KEY_CONTEXT).digest()
}

function sign(data: string): string {
  return createHmac('sha256', signingKey()).update(data).digest('base64url')
}

export function createVerificationToken(userId: string, email: string): string {
  const payload: TokenPayload = {
    u: userId,
    e: email.trim().toLowerCase(),
    x: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  }
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  return `${data}.${sign(data)}`
}

export type TokenCheck =
  | { ok: true; userId: string; email: string }
  | { ok: false; reason: 'invalid' | 'expired' }

export function readVerificationToken(token: string | null | undefined): TokenCheck {
  if (!token || token.length > 2000) return { ok: false, reason: 'invalid' }
  const parts = token.split('.')
  if (parts.length !== 2) return { ok: false, reason: 'invalid' }
  const [data, signature] = parts

  const expected = Buffer.from(sign(data), 'utf8')
  const given = Buffer.from(signature, 'utf8')
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: 'invalid' }
  }

  let payload: TokenPayload
  try {
    payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'))
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  if (typeof payload?.u !== 'string' || typeof payload?.e !== 'string' || typeof payload?.x !== 'number') {
    return { ok: false, reason: 'invalid' }
  }
  if (payload.x < Math.floor(Date.now() / 1000)) return { ok: false, reason: 'expired' }
  return { ok: true, userId: payload.u, email: payload.e }
}

export type ConfirmResult = 'verified' | 'expired' | 'invalid' | 'email_changed' | 'error'

/**
 * Prüft das Token aus dem Link und setzt profiles.email_verified. Nur der
 * Service-Client darf profiles ändern; angemeldete Nutzer haben kein UPDATE.
 */
export async function confirmEmailVerification(token: string | null | undefined): Promise<ConfirmResult> {
  const check = readVerificationToken(token)
  if (!check.ok) return check.reason

  const { data, error } = await supabaseAdmin.auth.admin.getUserById(check.userId)
  if (error || !data.user) return 'invalid'
  if ((data.user.email ?? '').trim().toLowerCase() !== check.email) return 'email_changed'

  const { error: updateError } = await supabaseAdmin
    .from('profiles')
    .update({ email_verified: true })
    .eq('user_id', check.userId)
  if (updateError) {
    console.error('[E-Mail-Bestätigung] profiles nicht aktualisiert:', updateError.message)
    return 'error'
  }
  return 'verified'
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function verificationEmail(link: string, name: string | null): { subject: string; html: string; text: string } {
  const subject = 'Bitte bestätige deine E-Mail-Adresse'
  const greeting = name ? `Hallo ${escapeHtml(name)},` : 'Hallo,'
  const safeLink = escapeHtml(link)

  const html = `<!DOCTYPE html>
<html lang="de">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${subject} | Finclue</title></head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">

  <div style="max-width:600px;margin:0 auto;padding:32px 20px 16px;">
    <div style="text-align:center;margin-bottom:24px;">
      <h1 style="color:#374151;margin:0;font-size:24px;font-weight:700;">Finclue</h1>
    </div>
  </div>

  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px;box-shadow:0 1px 3px rgba(0,0,0,0.1);overflow:hidden;">
    <div style="padding:32px;">
      <h2 style="color:#111827;font-size:22px;font-weight:700;margin:0 0 16px;">E-Mail-Adresse bestätigen</h2>
      <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 12px;">${greeting}</p>
      <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px;">
        danke für deine Registrierung bei Finclue. Bitte bestätige kurz, dass diese Adresse dir gehört. So erreichen dich Passwort-Links und Hinweise zu deinem Konto sicher.
      </p>
      <div style="text-align:center;margin:0 0 24px;">
        <a href="${safeLink}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 24px;border-radius:8px;">E-Mail-Adresse bestätigen</a>
      </div>
      <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0 0 8px;">Falls der Knopf nicht funktioniert, öffne diesen Link:</p>
      <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0;word-break:break-all;"><a href="${safeLink}" style="color:#374151;">${safeLink}</a></p>
    </div>
  </div>

  <div style="max-width:600px;margin:16px auto;text-align:center;">
    <p style="color:#9ca3af;font-size:12px;margin:0;">Der Link gilt 7 Tage. Du hast dich nicht bei Finclue registriert? Dann kannst du diese Mail ignorieren.</p>
  </div>

</body></html>`

  const text = `${name ? `Hallo ${name},` : 'Hallo,'}

danke für deine Registrierung bei Finclue. Bitte bestätige deine E-Mail-Adresse über diesen Link:

${link}

Der Link gilt 7 Tage. Du hast dich nicht bei Finclue registriert? Dann kannst du diese Mail ignorieren.

Finclue`

  return { subject, html, text }
}

export type SendResult = 'sent' | 'already_verified' | 'error'

/**
 * Schickt die Bestätigungsmail an die aktuelle Adresse des Kontos. Bereits
 * bestätigte Konten bekommen keine Mail.
 */
export async function sendVerificationEmail(userId: string, baseUrl: string): Promise<SendResult> {
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId)
  if (error || !data.user?.email) return 'error'
  const user = data.user
  const email = user.email as string

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('email_verified, first_name')
    .eq('user_id', userId)
    .maybeSingle()
  if (profile?.email_verified) return 'already_verified'

  const metaName = typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim() : ''
  const name = (profile?.first_name || metaName.split(/\s+/)[0] || '').slice(0, 60) || null

  const link = `${baseUrl.replace(/\/$/, '')}/auth/verify-email?token=${encodeURIComponent(createVerificationToken(userId, email))}`
  const { subject, html, text } = verificationEmail(link, name)

  if (!process.env.RESEND_API_KEY) {
    console.error('[E-Mail-Bestätigung] RESEND_API_KEY fehlt')
    return 'error'
  }
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error: sendError } = await resend.emails.send({
    from: 'Finclue <team@finclue.de>',
    to: [email],
    subject,
    html,
    text,
  })
  if (sendError) {
    console.error('[E-Mail-Bestätigung] Versand fehlgeschlagen:', sendError.message)
    return 'error'
  }
  return 'sent'
}
