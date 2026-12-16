// src/lib/ai/disposableMail.ts
// Wegwerf-Adressen bekommen keine kostenlosen Testfragen. Die Liste deckt die
// großen Anbieter ab; den Rest begrenzt das Tagesbudget (FREE_DAILY_BUDGET_USD).

const DOMAINS = new Set([
  '10minutemail.com', '10minutemail.net', '20minutemail.com', '33mail.com', 'anonaddy.me', 'burnermail.io', 'byom.de', 'dispostable.com',
  'dropmail.me', 'emailfake.com', 'emailondeck.com', 'emailtemporal.org', 'fakeinbox.com', 'fakemail.net', 'fakemailgenerator.com', 'generator.email',
  'getairmail.com', 'getnada.com', 'grr.la', 'guerrillamail.biz', 'guerrillamail.com', 'guerrillamail.de', 'guerrillamail.info', 'guerrillamail.net',
  'guerrillamail.org', 'guerrillamailblock.com', 'harakirimail.com', 'inboxkitten.com', 'inboxbear.com', 'incognitomail.org', 'jetable.org', 'linshiyouxiang.net',
  'mail-temp.com', 'mail.tm', 'mail7.io', 'mailcatch.com', 'maildrop.cc', 'mailinator.com', 'mailinator.net', 'mailnesia.com', 'mailnull.com', 'mailpoof.com',
  'mailsac.com', 'mailtemp.net', 'minutemailbox.com', 'mintemail.com', 'moakt.com', 'mohmal.com', 'muellmail.com', 'mytemp.email', 'mytrashmail.com',
  'nada.email', 'one-time.email', 'sharklasers.com', 'spam4.me', 'spambog.com', 'spambog.de', 'spambox.us', 'spamgourmet.com', 'temp-mail.io', 'temp-mail.org',
  'temp-mail.ru', 'tempail.com', 'tempinbox.com', 'tempmail.com', 'tempmail.de', 'tempmail.dev', 'tempmail.net', 'tempmail.plus', 'tempmailo.com', 'tempmailaddress.com',
  'tempr.email', 'throwawaymail.com', 'tmail.ws', 'tmailor.com', 'tmpmail.net', 'tmpmail.org', 'trash-mail.com', 'trash-mail.de', 'trashmail.com', 'trashmail.de',
  'trashmail.me', 'trashmail.net', 'trbvm.com', 'wegwerfadresse.de', 'wegwerfemail.de', 'wegwerfmail.de', 'wegwerfmail.net', 'wegwerfmail.org', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
])

export function isDisposableMail(email: string | null): boolean {
  const domain = email?.split('@')[1]?.toLowerCase()
  if (!domain) return false
  // Unterdomains zählen mit (x.mailinator.com)
  return [...DOMAINS].some(d => domain === d || domain.endsWith(`.${d}`))
}
