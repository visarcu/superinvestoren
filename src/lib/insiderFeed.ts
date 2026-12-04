// src/lib/insiderFeed.ts
// Server-only: Insider-Käufe und -Verkäufe an der Börse (Form 4) für /superinvestor/insider.
//
// Quelle: FMP stable insider-trading/search, getrennt nach P-Purchase und S-Sale, neueste
// Einreichungen zuerst. Rückgaben, Zuteilungen, Optionen und Schenkungen bleiben draußen.
//
// Die Meldungen enthalten Tippfehler der Melder selbst (Gesamtwert als Kurs, Jahr 2006
// statt 2026). Ohne Bereinigung stand im Dezember 2026 ein CFO-Kauf über 103,9 Mrd. $
// ganz oben. Bereinigt wird, bevor gezählt wird:
//   1. Geschäft mehr als 60 Tage vor der Einreichung oder danach: raus (Datumsfehler, Nachmeldungen)
//   2. Berichtigung (Form 4/A) ersetzt die ursprüngliche Meldung zum selben Geschäft
//   3. nur Stammaktien, keine Vorzugsaktien, Anleihen, Optionen oder Bezugsrechte
//   4. Kurs mehr als das 50-Fache vom üblichen Kurs der Aktie entfernt: raus. Die Grenze ist
//      so weit, weil Zusammenlegungen von Aktien den Kurs sprunghaft ändern.
//   5. für angezeigte Aktien zusätzlich gegen den aktuellen Kurs und den Börsenwert geprüft:
//      Kurs mehr als 50-fach daneben oder Wert über 25 % des Börsenwerts: raus

import { isOutage } from '@/lib/marketData/fmpRequest'
import { fetchFmpQuotes } from '@/lib/marketData/providers/fmpQuotes'
import { stocks } from '@/data/stocks'
import { cleanCompanyName } from '@/lib/displayFormat'

/** Käufe: drei Wochen, damit Häufungen mehrerer Insider sichtbar werden */
const BUY_DAYS = 21
/** Verkäufe sind etwa dreimal so häufig, Vergleich daher über eine Woche */
const COMPARE_DAYS = 7
const MAX_PAGES = 22
const PARALLEL = 6

export interface InsiderTx {
  symbol: string
  company: string
  who: string
  role: string
  /** reiner Finanzinvestor mit über 10 % ohne Amt in der Firma */
  ownerOnly: boolean
  cik: string
  date: string
  filed: string
  shares: number
  price: number
  value: number
}

export interface InsiderCluster {
  symbol: string
  company: string
  people: number
  value: number
  roles: string
  from: string
  to: string
}

export interface InsiderData {
  ok: boolean
  asOf: string
  buySince: string
  compareSince: string
  buys: number
  sells: number
  buysValue: number
  sellsValue: number
  clusters: InsiderCluster[]
  clusterCount: number
  biggest: InsiderTx[]
  latestBuys: InsiderTx[]
  latestSells: InsiderTx[]
  perDay: { day: string; buys: number; sells: number }[]
  /** aussortierte fehlerhafte Meldungen */
  dropped: number
}

type Raw = Record<string, any>

const isoDaysAgo = (days: number) => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5
const NOT_COMMON = /preferred|\bpref\b|\bnotes?\b|warrant|option|debenture|\bright|depositary/i

const stockNames = new Map<string, string>()
for (const s of stocks) if (!stockNames.has(s.ticker)) stockNames.set(s.ticker, s.name)

/**
 * Eine Seite der Meldungen. Bewusst ohne den zweiten Versuch am Zwischenspeicher vorbei
 * (fetchFmpJson): Die Seite wird statisch erzeugt, ein Abruf mit no-store machte sie dort
 * zur Laufzeit dynamisch und die Neuerzeugung schlüge fehl.
 */
async function fetchPage(url: string): Promise<{ data: Raw[] | null; outage: boolean }> {
  try {
    const res = await fetch(url, { next: { revalidate: 1800 }, signal: AbortSignal.timeout(15_000) })
    const body = await res.json().catch(() => null)
    if (isOutage(res.status) || !Array.isArray(body)) return { data: null, outage: true }
    return { data: body, outage: false }
  } catch {
    return { data: null, outage: true }
  }
}

async function fetchType(type: 'P-Purchase' | 'S-Sale', since: string): Promise<{ rows: Raw[]; ok: boolean }> {
  const rows: Raw[] = []
  let ok = true
  for (let start = 0; start < MAX_PAGES; start += PARALLEL) {
    const pages = Array.from({ length: Math.min(PARALLEL, MAX_PAGES - start) }, (_, i) => start + i)
    const results = await Promise.all(
      pages.map(page =>
        fetchPage(
          `https://financialmodelingprep.com/stable/insider-trading/search?transactionType=${type}&page=${page}&limit=100&apikey=${process.env.FMP_API_KEY}`,
        ),
      ),
    )
    let reachedEnd = false
    for (const r of results) {
      if (r.outage) ok = false
      if (!Array.isArray(r.data) || r.data.length === 0) {
        reachedEnd = true
        continue
      }
      rows.push(...r.data)
      if (r.data.some((x: Raw) => String(x.filingDate ?? '') < since)) reachedEnd = true
    }
    if (reachedEnd) break
  }
  return { rows: rows.filter(r => String(r.filingDate ?? '') >= since), ok }
}

// ── Namen und Rollen ──────────────────────────────────────────────────────

const ROLE_ORDER = ['CEO', 'CFO', 'COO', 'Chairman', 'President', 'CTO', 'Chefjurist', 'Vice President', 'Manager', 'Board', 'Großaktionär', 'Insider']

function role(typeOfOwner: string): { label: string; ownerOnly: boolean } {
  const s = (typeOfOwner || '').toLowerCase()
  const parts: string[] = []
  const officer = s.match(/officer:\s*([^,]+)/)
  if (officer) {
    const o = officer[1].trim()
    const map: [RegExp, string][] = [
      [/chief executive|\bceo\b/, 'CEO'],
      [/chief financial|\bcfo\b/, 'CFO'],
      [/chief operating|\bcoo\b/, 'COO'],
      [/chief technology|\bcto\b/, 'CTO'],
      [/general counsel|chief legal|\bclo\b/, 'Chefjurist'],
      [/chairman|chair\b/, 'Chairman'],
      [/president/, 'President'],
      [/vice president|\bevp\b|\bsvp\b|\bvp\b/, 'Vice President'],
    ]
    parts.push(map.find(([r]) => r.test(o))?.[1] ?? 'Manager')
  }
  if (s.includes('director')) parts.push('Board')
  const owner = s.includes('10 percent')
  if (owner) parts.push('Großaktionär')
  return { label: [...new Set(parts)].join(', ') || 'Insider', ownerOnly: owner && !officer && !s.includes('director') }
}

const titleCase = (n: string) => n.toLowerCase().replace(/(^|[\s\-'.])([a-zà-ÿ])/g, (_m, a, b) => a + b.toUpperCase())
const ENTITY = /\b(LP|L\.P\.|LLC|L\.L\.C\.|Inc|Corp|Ltd|Fund|Trust|Partners|Capital|Management|Advisors|Advisers|Holdings?|Group|Investments?|Associates|Foundation|Bros)\b/i

/** SEC-Namen stehen als "NACHNAME VORNAME MITTELNAME"; Firmen bleiben, wie sie sind */
function personName(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim()
  const tc = titleCase(clean)
  if (ENTITY.test(clean)) return tc.replace(/\b(Lp|Llc|L\.p\.|Ii|Iii|Iv)\b/g, w => w.toUpperCase())
  const parts = tc.split(' ')
  if (parts.length < 2) return tc
  const suffix = /^(Jr\.?|Sr\.?|Ii|Iii|Iv)$/i.test(parts[parts.length - 1]) ? parts.pop()!.replace(/^(Ii|Iii|Iv)$/i, w => w.toUpperCase()) : ''
  const [last, ...rest] = parts
  return [...rest.map(w => (/^[A-Z]$/.test(w) ? `${w}.` : w)), last, suffix].filter(Boolean).join(' ')
}

// ── Bereinigung ───────────────────────────────────────────────────────────

const amendment = (r: Raw) => /\/A$/.test(String(r.formType ?? ''))

function clean(rows: Raw[], medianPrice: Map<string, number>, dropped: { n: number }): Raw[] {
  const best = new Map<string, Raw>()
  for (const r of rows) {
    const shares = Number(r.securitiesTransacted) || 0
    const price = Number(r.price) || 0
    if (shares <= 0 || price <= 0 || !r.symbol || NOT_COMMON.test(String(r.securityName ?? ''))) continue
    const lag = daysBetween(String(r.transactionDate), String(r.filingDate))
    const med = medianPrice.get(r.symbol)
    if (!(lag >= 0 && lag <= 60) || (med && (price / med > 50 || price / med < 0.02))) {
      dropped.n++
      continue
    }
    const key = `${r.reportingCik}|${r.symbol}|${r.transactionDate}|${shares}|${r.securitiesOwned}|${r.directOrIndirect}`
    const seen = best.get(key)
    if (!seen || (amendment(r) && !amendment(seen)) || (amendment(r) === amendment(seen) && r.filingDate > seen.filingDate)) best.set(key, r)
  }
  return [...best.values()]
}

/** Teilkäufe derselben Person am selben Tag zusammenfassen */
function merge(rows: Raw[]): InsiderTx[] {
  const byKey = new Map<string, InsiderTx>()
  for (const r of rows) {
    const shares = Number(r.securitiesTransacted)
    const price = Number(r.price)
    const key = `${r.reportingCik}|${r.symbol}|${r.transactionDate}`
    const seen = byKey.get(key)
    if (seen) {
      seen.shares += shares
      seen.value += shares * price
      seen.price = seen.value / seen.shares
      if (r.filingDate > seen.filed) seen.filed = r.filingDate
      continue
    }
    const rl = role(r.typeOfOwner)
    byKey.set(key, {
      symbol: String(r.symbol).toUpperCase(),
      company: String(r.symbol).toUpperCase(),
      who: personName(String(r.reportingName ?? '')),
      role: rl.label,
      ownerOnly: rl.ownerOnly,
      cik: String(r.reportingCik),
      date: String(r.transactionDate),
      filed: String(r.filingDate),
      shares,
      price,
      value: shares * price,
    })
  }
  return [...byKey.values()]
}

function formatRoles(roles: string[]): string {
  const count = new Map<string, number>()
  roles.forEach(r => r.split(', ').forEach(x => count.set(x, (count.get(x) ?? 0) + 1)))
  return [...count.entries()]
    .sort((a, b) => ROLE_ORDER.indexOf(a[0]) - ROLE_ORDER.indexOf(b[0]))
    .map(([r, n]) => (n > 1 ? `${n} × ${r}` : r))
    .join(', ')
}

const sum = (l: InsiderTx[]) => l.reduce((a, t) => a + t.value, 0)

function views(buys: InsiderTx[], sells: InsiderTx[], compareSince: string) {
  const bySymbol = new Map<string, InsiderTx[]>()
  for (const t of buys) {
    if (t.ownerOnly) continue
    const l = bySymbol.get(t.symbol) ?? []
    l.push(t)
    bySymbol.set(t.symbol, l)
  }
  const clusters = [...bySymbol.entries()]
    .map(([symbol, l]) => ({ symbol, l, people: new Map(l.map(t => [t.cik, t])) }))
    .filter(c => c.people.size >= 3)
    .map(c => {
      const dates = c.l.map(t => t.date).sort()
      return {
        symbol: c.symbol,
        company: c.symbol,
        people: c.people.size,
        value: sum(c.l),
        roles: formatRoles([...c.people.values()].map(t => t.role)),
        from: dates[0],
        to: dates[dates.length - 1],
      }
    })
    .sort((a, b) => b.people - a.people || b.value - a.value)
  const biggest = buys.filter(t => !t.ownerOnly).sort((a, b) => b.value - a.value)
  const latest = (l: InsiderTx[]) => [...l].sort((a, b) => b.filed.localeCompare(a.filed) || b.value - a.value)
  return {
    clusters,
    biggest,
    latestBuys: latest(buys.filter(t => t.filed >= compareSince)),
    latestSells: latest(sells),
  }
}

export async function loadInsiderData(): Promise<InsiderData> {
  const buySince = isoDaysAgo(BUY_DAYS)
  const compareSince = isoDaysAgo(COMPARE_DAYS)
  const [p, s] = await Promise.all([fetchType('P-Purchase', buySince), fetchType('S-Sale', compareSince)])

  const medianPrice = new Map<string, number>()
  {
    const prices = new Map<string, number[]>()
    for (const r of [...p.rows, ...s.rows]) {
      if (!(Number(r.price) > 0) || NOT_COMMON.test(String(r.securityName ?? ''))) continue
      const l = prices.get(r.symbol) ?? []
      l.push(Number(r.price))
      prices.set(r.symbol, l)
    }
    for (const [k, l] of prices) if (l.length >= 3) medianPrice.set(k, l.sort((a, b) => a - b)[Math.floor(l.length / 2)])
  }
  const dropped = { n: 0 }
  let buys = merge(clean(p.rows, medianPrice, dropped))
  let sells = merge(clean(s.rows, medianPrice, dropped))

  // Angezeigte Aktien gegen Kurs und Börsenwert prüfen, Namen dazuholen
  let v = views(buys, sells, compareSince)
  const shown = new Set<string>([
    ...v.clusters.slice(0, 12).map(c => c.symbol),
    ...v.biggest.slice(0, 30).map(t => t.symbol),
    ...v.latestBuys.slice(0, 25).map(t => t.symbol),
    ...v.latestSells.slice(0, 25).map(t => t.symbol),
  ])
  const quotes = await fetchFmpQuotes([...shown])
  const implausible = (t: InsiderTx) => {
    const q = quotes[t.symbol]
    if (!q) return false
    const cap = Number(q.raw?.marketCap) || 0
    return t.price / q.price > 50 || t.price / q.price < 0.02 || (cap > 0 && t.value > 0.25 * cap)
  }
  const before = buys.length + sells.length
  buys = buys.filter(t => !implausible(t))
  sells = sells.filter(t => !implausible(t))
  dropped.n += before - buys.length - sells.length
  v = views(buys, sells, compareSince)

  const company = (symbol: string) => {
    const n = stockNames.get(symbol) ?? quotes[symbol]?.name
    return n ? cleanCompanyName(n) : symbol
  }
  const named = (t: InsiderTx): InsiderTx => ({ ...t, company: company(t.symbol) })
  const buysCompare = buys.filter(t => t.filed >= compareSince)
  const days = [...new Set([...buysCompare, ...sells].map(t => t.filed))].sort()

  return {
    ok: p.ok && s.ok && p.rows.length > 0,
    asOf: new Date().toISOString().slice(0, 10),
    buySince,
    compareSince,
    buys: buysCompare.length,
    sells: sells.length,
    buysValue: sum(buysCompare),
    sellsValue: sum(sells),
    clusters: v.clusters.slice(0, 8).map(c => ({ ...c, company: company(c.symbol) })),
    clusterCount: v.clusters.length,
    biggest: v.biggest.slice(0, 12).map(named),
    latestBuys: v.latestBuys.slice(0, 25).map(named),
    latestSells: v.latestSells.slice(0, 25).map(named),
    perDay: days.map(day => ({ day, buys: buysCompare.filter(t => t.filed === day).length, sells: sells.filter(t => t.filed === day).length })),
    dropped: dropped.n,
  }
}
