// src/lib/wealth/categories.ts
//
// Kategorien für Buchungen und ihre Zuordnung. Alles läuft im Browser nach festen
// Regeln: Es geht kein Kontoumsatz an eine KI oder einen anderen Dienst.

import type { Booking, CategoryRule } from './types'

/** 'neutral' bewegt Geld nur zwischen eigenen Töpfen und zählt weder als Einnahme noch als Ausgabe */
export type CategoryGroup = 'income' | 'expense' | 'neutral'

export interface CashflowCategory {
  key: string
  label: string
  group: CategoryGroup
}

export const CASHFLOW_CATEGORIES: CashflowCategory[] = [
  { key: 'gehalt', label: 'Gehalt', group: 'income' },
  { key: 'nebeneinkunft', label: 'Nebeneinkünfte', group: 'income' },
  { key: 'zuschuss', label: 'Kindergeld & Zuschüsse', group: 'income' },
  { key: 'kapital', label: 'Zinsen & Dividenden', group: 'income' },
  { key: 'erstattung', label: 'Erstattungen', group: 'income' },
  { key: 'einnahme', label: 'Sonstige Einnahmen', group: 'income' },
  { key: 'wohnen', label: 'Wohnen', group: 'expense' },
  { key: 'lebensmittel', label: 'Lebensmittel & Drogerie', group: 'expense' },
  { key: 'gastro', label: 'Restaurant & Lieferdienst', group: 'expense' },
  { key: 'mobilitaet', label: 'Auto & Verkehr', group: 'expense' },
  { key: 'shopping', label: 'Einkäufe', group: 'expense' },
  { key: 'abos', label: 'Abos, Internet & Handy', group: 'expense' },
  { key: 'versicherung', label: 'Versicherungen', group: 'expense' },
  { key: 'gesundheit', label: 'Gesundheit & Sport', group: 'expense' },
  { key: 'freizeit', label: 'Freizeit & Reisen', group: 'expense' },
  { key: 'familie', label: 'Familie & Kinder', group: 'expense' },
  { key: 'kreditrate', label: 'Kredite & Raten', group: 'expense' },
  { key: 'steuern', label: 'Steuern & Gebühren', group: 'expense' },
  { key: 'bargeld', label: 'Bargeld', group: 'expense' },
  { key: 'sonstiges', label: 'Sonstige Ausgaben', group: 'expense' },
  { key: 'sparen', label: 'Sparen & Investieren', group: 'neutral' },
  { key: 'umbuchung', label: 'Umbuchung', group: 'neutral' },
]

const BY_KEY = new Map(CASHFLOW_CATEGORIES.map(category => [category.key, category]))

/** Kategorie einer Buchung; ohne (bekannte) Zuordnung entscheidet das Vorzeichen */
export function categoryOf(booking: Pick<Booking, 'category' | 'amount' | 'kind'>): CashflowCategory {
  if (booking.kind === 'umbuchung') return BY_KEY.get('umbuchung')!
  const known = booking.category ? BY_KEY.get(booking.category) : undefined
  return known ?? BY_KEY.get(booking.amount > 0 ? 'einnahme' : 'sonstiges')!
}

export function categoryLabel(key: string): string {
  return BY_KEY.get(key)?.label ?? 'Sonstige Ausgaben'
}

// ---------------------------------------------------------------------------
// Händlername
// ---------------------------------------------------------------------------

const COMPANY_WORDS =
  /\b(gmbh|mbh|ag|kgaa|kg|ohg|ug|se|co|e\.?k|e\.?v|inc|ltd|llc|plc|bv|b\.v|ab|sa|s\.a|sarl|s\.a\.r\.l|s\.c\.a|cie|europe|deutschland|germany|international|filiale|sagt danke|vielen dank)\b\.?/g

/**
 * Vergleichsform eines Empfängers: "REWE Markt GmbH Fil. 4711//KOELN/DE" → "rewe markt".
 * Zahlungsdienste nennen den Händler erst im Verwendungszweck ("Ihr Einkauf bei Spotify AB").
 */
export function merchantKey(counterparty: string | null | undefined, description?: string | null): string {
  let name = (counterparty ?? '').trim()
  if (!name || /paypal|klarna|adyen|stripe|sumup|visa|mastercard|kartenzahlung|^(lastschrift|überweisung|gutschrift)$/i.test(name)) {
    const viaService =
      description?.match(/(?:ihr einkauf bei|einkauf bei|zahlung an|purchase at)\s+([^,;/\n]{2,50})/i)?.[1] ??
      name.match(/paypal\s*\*\s*([^,;/]{2,40})/i)?.[1]
    if (viaService) name = viaService
    else if (!name) name = description ?? ''
  }
  const key = name
    .toLowerCase()
    .replace(/\/\/.*$/, '')
    .replace(/\b(visa|mastercard|debitkarte|kartenzahlung|girocard|ec)\b/g, ' ')
    .replace(COMPANY_WORDS, ' ')
    .replace(/[^a-zäöüß&+ ]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length > 1)
    .slice(0, 3)
    .join(' ')
  return key.slice(0, 80)
}

/** Anzeigename: Gegenseite, sonst Beschreibung. Reine Großschreibung wird lesbar. */
export function bookingTitle(booking: Pick<Booking, 'counterparty' | 'description' | 'amount'>): string {
  let raw = (booking.counterparty || booking.description || (booking.amount > 0 ? 'Eingang' : 'Ausgang')).replace(/\s+/g, ' ').trim()
  const viaPaypal = /paypal/i.test(raw) ? booking.description?.match(/(?:ihr einkauf bei|einkauf bei)\s+([^,;/\n]{2,40})/i)?.[1] : undefined
  if (viaPaypal) raw = `${viaPaypal.trim()} (PayPal)`
  raw = raw.replace(/\/\/.*$/, '').trim() || raw
  if (raw.length > 4 && raw === raw.toUpperCase() && /[A-ZÄÖÜ]{3}/.test(raw)) {
    raw = raw.toLowerCase().replace(/(^|[\s\-/.&(])([a-zäöü])/g, (_, before, letter) => before + letter.toUpperCase())
  }
  return raw
}

// ---------------------------------------------------------------------------
// Automatische Zuordnung
// ---------------------------------------------------------------------------

const INCOME_PATTERNS: [string, RegExp][] = [
  ['gehalt', /\b(gehalt|lohn|lohn\/gehalt|bezüge|besoldung|verdienst|entgelt|salary|payroll|sold)\b|gehaltszahlung|lohnzahlung/],
  ['zuschuss', /kindergeld|familienkasse|elterngeld|bafög|bafoeg|wohngeld|bundesagentur|arbeitslosengeld|rentenversicherung|\brente\b|pension/],
  ['kapital', /\b(zinsen|zinsgutschrift|habenzins|dividende|ausschüttung|kuponzahlung)\b|abschluss.*zins/],
  ['erstattung', /erstattung|rückzahlung|rueckzahlung|rückerstattung|rueckerstattung|refund|gutschrift retoure|retoure|storno|finanzamt|steuererstattung/],
]

const EXPENSE_PATTERNS: [string, RegExp][] = [
  ['sparen', /trade republic|scalable|flatex|degiro|smartbroker|trading ?212|finanzen ?net zero|finanzen\.net zero|interactive brokers|justtrade|comdirect depot|bausparkasse|bausparen|schwäbisch hall|\blbs\b|sparplan|wertpapierkauf|bitpanda|coinbase|kraken|bitvavo|\bsparen\b|etf[- ]?sparplan/],
  ['bargeld', /bargeldauszahlung|geldautomat|\bga nr|bargeld|auszahlung ga|\batm\b|cash withdrawal|abhebung/],
  ['wohnen', /\bmiete\b|kaltmiete|warmmiete|hausverwaltung|wohnungsbau|wohnbau|immobilien|vonovia|deutsche wohnen|\bleg\b|nebenkosten|hausgeld|\bstrom\b|\bgas\b|stadtwerke|e\.on|\beon\b|vattenfall|enbw|eprimo|yello|lichtblick|octopus energy|tibber|entega|mainova|rheinenergie|fernwärme|wasserwerk|abfall|müllabfuhr|rundfunk|beitragsservice|ard zdf/],
  ['lebensmittel', /rewe|edeka|aldi|lidl|kaufland|netto|penny|\bnorma\b|tegut|globus|famila|\breal\b|marktkauf|hit markt|denns|alnatura|bio company|basic ag|nahkauf|\bcombi\b|\bdm\b|dm[- ]drogerie|rossmann|müller handels|budni|metzgerei|bäckerei|baeckerei|backwaren|flink|gorillas|getir|picnic|supermarkt|einkauf$/],
  ['gastro', /lieferando|wolt|uber ?eats|domino|mcdonald|burger king|\bkfc\b|subway|starbucks|vapiano|nordsee|restaurant|ristorante|pizzeria|trattoria|gasthaus|gasthof|\bcafé\b|\bcafe\b|kaffee|imbiss|döner|doener|sushi|bistro|\bbar\b|brauhaus|eisdiele|too good to go|mensa|kantine/],
  ['mobilitaet', /deutsche bahn|db vertrieb|bahncard|deutschlandticket|\bbvg\b|\bmvg\b|\bhvv\b|\bkvb\b|\bvbb\b|\brmv\b|\bvrr\b|\bsbb\b|flixbus|flixtrain|\buber\b|\bbolt\b|free ?now|\btier\b|\blime\b|\bvoi\b|miles mobility|share ?now|sixt|europcar|\baral\b|\bshell\b|\besso\b|\bjet\b|\btotal\b|totalenergies|\bomv\b|\bhem\b|\bavia\b|\bstar tank|tankstelle|raiffeisen tank|\btanken\b|ladestation|ionity|enbw mobility|parkhaus|parken|easypark|adac|\batu\b|autohaus|werkstatt|kfz[- ]?steuer|bundeskasse.*kraft|\btüv\b|dekra/],
  ['abos', /netflix|spotify|disney|amazon prime|prime video|apple\.com\/bill|apple services|itunes|google play|google one|youtube|dazn|\bsky\b|\bwow\b|paramount|audible|deezer|playstation|xbox|nintendo|steam|twitch|patreon|openai|chatgpt|anthropic|claude\.ai|adobe|microsoft|dropbox|icloud|finclue|zeitung|\bspiegel\b|\bfaz\b|handelsblatt|telekom|vodafone|\bo2\b|telefonica|telefónica|1&1|1und1|congstar|aldi talk|klarmobil|freenet|drillisch|winsim|sim\.de|fraenk|pyur|unitymedia|ewe tel|netcologne|\binternet\b|mobilfunk/],
  ['versicherung', /versicherung|allianz|\baxa\b|\bhuk\b|huk-coburg|\bergo\b|generali|cosmosdirekt|\bdevk\b|\blvm\b|\bvhv\b|gothaer|signal iduna|debeka|barmenia|hansemerkur|r\+v|wgv|getsafe|friday vers|provinzial|württembergische|haftpflicht/],
  ['gesundheit', /apotheke|shop apotheke|docmorris|arzt|praxis|klinik|krankenhaus|zahnarzt|physio|optiker|fielmann|apollo optik|krankenkasse|\btk\b(?! ?maxx)|\baok\b|barmer|fitness|mcfit|fitx|urban sports|\bgym\b|clever fit|john reed|wellhub|sportverein/],
  ['familie', /kita|kindergarten|schule|\bhort\b|tagesmutter|spielzeug|babymarkt|\bunterhalt\b|taschengeld/],
  ['freizeit', /booking\.com|airbnb|expedia|hotel|hostel|lufthansa|ryanair|easyjet|eurowings|condor|\btui\b|check24 reise|kino|cinemax|cinestar|\buci\b|theater|museum|eventim|ticketmaster|konzert|schwimmbad|\bzoo\b|thermen|getyourguide|campingplatz/],
  ['shopping', /amazon|amzn|ebay|zalando|otto (gmbh|payments|versand)|otto\.de|about you|h&m|\bzara\b|c&a|primark|ikea|mediamarkt|media markt|saturn|\bobi\b|bauhaus|hornbach|toom|hagebau|decathlon|thalia|hugendubel|tchibo|\baction\b|\btedi\b|woolworth|\bkik\b|deichmann|snipes|\bnike\b|adidas|temu|shein|aliexpress|etsy|vinted|kleinanzeigen|douglas|notebooksbilliger|alternate|apple store|galeria|tk maxx|butlers|westwing|höffner|xxxlutz|\bpoco\b|\broller\b/],
  ['kreditrate', /darlehen|kredit(?!karte)|tilgung|ratenzahlung|\brate\b|santander consumer|targobank|creditplus|easycredit|auxmoney|smava|bafög rückzahlung|leasing/],
  ['steuern', /finanzamt|steuer|bundeskasse|landeskasse|stadtkasse|gemeindekasse|bußgeld|bussgeld|kontoführung|kontofuehrung|entgeltabschluss|kontoentgelt|kartenentgelt|abrechnung.*entgelt|sollzins|überziehungszins|gebühr|grundsteuer/],
]

const TRANSFER_PATTERN = /umbuchung|übertrag auf|uebertrag auf|übertrag von|eigenübertrag|internal transfer|to pocket|an tagesgeld|auf tagesgeld|vom tagesgeld/

/** Eigene Regeln zuerst, dann die festen Muster. null = nicht erkannt. */
export function categorize(
  booking: { amount: number; counterparty?: string | null; description?: string | null },
  rules: Pick<CategoryRule, 'match' | 'category'>[] = [],
): string | null {
  const key = merchantKey(booking.counterparty, booking.description)
  if (key) {
    // Die längste passende Regel gewinnt ("amazon prime" vor "amazon")
    const rule = rules
      .filter(r => key === r.match || key.startsWith(`${r.match} `))
      .sort((a, b) => b.match.length - a.match.length)[0]
    if (rule && BY_KEY.has(rule.category)) return rule.category
  }
  // Erst der Empfänger, dann der ganze Text: Im Verwendungszweck steht oft Beiwerk
  const texts = [booking.counterparty ?? '', `${booking.counterparty ?? ''} ${booking.description ?? ''}`]
    .map(text => text.toLowerCase().replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const full = texts[texts.length - 1] ?? ''
  if (TRANSFER_PATTERN.test(full)) return 'umbuchung'
  if (booking.amount > 0) {
    for (const [category, pattern] of INCOME_PATTERNS) if (pattern.test(full)) return category
    // Geld vom Broker zurück ist keine Einnahme
    if (EXPENSE_PATTERNS[0][1].test(full)) return 'sparen'
    // Gutschrift eines Händlers (Amazon, Zalando) mindert die Ausgabe dort
    for (const text of texts) {
      const hit = EXPENSE_PATTERNS.find(([key2, pattern]) => ['shopping', 'lebensmittel', 'freizeit', 'mobilitaet', 'versicherung', 'abos'].includes(key2) && pattern.test(text))
      if (hit) return hit[0]
    }
    return null
  }
  for (const text of texts) {
    const hit = EXPENSE_PATTERNS.find(([, pattern]) => pattern.test(text))
    if (hit) return hit[0]
  }
  return null
}
