// src/lib/ai/tools/investors.ts
// Superinvestoren (13F), Insider, Politiker.
//
// Die 13F-Historie ist rund 38 MB groß. Sie wird erst geladen, wenn die KI sie
// braucht, damit die übrigen Fragen schnell starten.

import { z } from 'zod'
import { investorNames } from '@/data/investorNames'
import type { AiBlock } from '../types'
import { isoDaysAgo, round } from '../data/fmp'
import { defineTool, germanDate, ToolError } from './base'
import { SYMBOL_PROP, symbolSchema } from './market'

const NOTE_13F = '13F-Meldungen zeigen nur US-gelistete Aktien zum Quartalsende, sie kommen bis zu 45 Tage später. Short-Positionen und Bargeld fehlen.'
const NOTE_REASON = 'Warum jemand gekauft oder verkauft hat, steht nicht in den Meldungen. Nenne kein Motiv.'

/** Rund 38 MB Meldungen, deshalb erst beim Aufruf laden */
const loadLib = () => import('@/lib/investorHistory')
type Lib = Awaited<ReturnType<typeof loadLib>>
type Quarter = NonNullable<ReturnType<Lib['getInvestorHistory']>>['quarters'][number]

const de = (v: number, digits = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
/** Fertig formatiert, damit die KI Millionen und Milliarden nicht verwechselt */
const money = (v: number) => (v >= 1e9 ? `${de(v / 1e9, 1)} Mrd. $` : v >= 1e7 ? `${de(v / 1e6)} Mio. $` : v >= 1e5 ? `${de(v / 1e6, 1)} Mio. $` : `${de(v / 1e3)} Tsd. $`)
/** Veränderungen unter einem Prozent sind meist Nebenkonten, keine Entscheidung */
const REAL_CHANGE = 1

const FOLD = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

function findInvestor(query: string, slugs: string[]): string | null {
  const q = FOLD(query)
  const raw = query.trim().toLowerCase()
  if (slugs.includes(raw)) return raw
  if (slugs.includes(q.replace(/ /g, ''))) return q.replace(/ /g, '')
  const tokens = q.split(' ').filter(t => t.length > 2)
  let best: { slug: string; score: number } | null = null
  for (const slug of slugs) {
    const name = FOLD(investorNames[slug] ?? slug)
    const hits = tokens.filter(t => name.includes(t) || slug.includes(t)).length
    const score = tokens.length ? hits / tokens.length : 0
    if (score > 0.5 && (!best || score > best.score)) best = { slug, score }
  }
  if (best) return best.slug
  // "Tom Russo" statt "Thomas Russo": Der Nachname genügt, wenn er eindeutig ist
  const surname = tokens[tokens.length - 1]
  const same = surname && tokens.length >= 2 ? slugs.filter(slug => FOLD(investorNames[slug] ?? slug).split(' ').includes(surname)) : []
  return same.length === 1 ? same[0] : null
}

function requireInvestor(lib: Lib, name: string) {
  const slug = findInvestor(name, lib.investorSlugs())
  const history = slug ? lib.getInvestorHistory(slug) : null
  if (!history) throw new ToolError(`Der Investor „${name}“ ist bei Finclue nicht erfasst.`)
  return history
}

const last = (quarters: Quarter[]) => quarters[quarters.length - 1]
const byValue = (q: Quarter) => [...q.holdings.values()].sort((a, b) => b.value - a.value)
const topShare = (q: Quarter, n: number) => (q.total > 0 ? byValue(q).slice(0, n).reduce((s, h) => s + h.value, 0) / q.total : 0)

function warnings(h: { suspicious: string[]; quarters: Quarter[] }, lib: Lib): Record<string, string> {
  const latest = last(h.quarters)
  return {
    ...(h.suspicious.includes(latest.label) ? { achtung: `Der gemeldete Depotwert fällt in ${latest.label} auf einen Bruchteil. Das kann eine Auflösung sein oder eine unvollständige Meldung. Ziehe keine Schlüsse daraus.` } : {}),
    ...(latest.index < lib.newestQuarter() ? { achtung_stand: `Die letzte Meldung ist von ${latest.label}, andere Investoren haben schon ${lib.quarterLabel(lib.newestQuarter())} gemeldet.` } : {}),
    ...(latest.options.length > 0 ? { optionen: `${latest.options.length} Optionspositionen (Puts und Calls) sind gemeldet und hier nicht mitgezählt.` } : {}),
  }
}

const NOTE_CLASSES = 'A- und C-Aktien von Alphabet (GOOGL und GOOG) sind zusammengezählt.'

/** Bestand über alle Gattungen der Aktie */
function position(q: Quarter, classes: string[]): { shares: number; value: number } {
  let shares = 0
  let value = 0
  for (const c of classes) {
    const h = q.holdings.get(c)
    shares += h?.shares ?? 0
    value += h?.value ?? 0
  }
  return { shares, value }
}

/** Depot je Firma statt je Gattung, für Vergleiche und Ranglisten */
function byCompany(q: Quarter, lib: Lib): Map<string, { name: string; ticker: string | null; shares: number; value: number }> {
  const map = new Map<string, { name: string; ticker: string | null; shares: number; value: number }>()
  for (const h of q.holdings.values()) {
    const key = h.ticker ? lib.canonicalTicker(h.ticker) : h.key
    const e = map.get(key)
    if (e) {
      e.shares += h.shares
      e.value += h.value
    } else map.set(key, { name: h.name.replace(/ \([A-Z.-]+\)$/, ''), ticker: h.ticker ? key : null, shares: h.shares, value: h.value })
  }
  return map
}

export const superinvestorenAktie = defineTool({
  name: 'superinvestoren_aktie',
  description: 'Welche der rund 100 Superinvestoren eine Aktie halten, wer zuletzt gekauft, aufgestockt, reduziert oder verkauft hat (13F-Meldungen).',
  schema: z.object({ symbol: symbolSchema }),
  inputSchema: { type: 'object', properties: { symbol: SYMBOL_PROP }, required: ['symbol'], additionalProperties: false },
  label: i => `Superinvestoren mit ${i.symbol} suchen`,
  async run({ symbol }, ctx) {
    const [lib, { US_LISTING_BY_LOCAL }] = await Promise.all([loadLib(), import('@/lib/superinvestorMatch')])
    const us = lib.canonicalTicker(US_LISTING_BY_LOCAL[symbol] ?? symbol)
    const classes = lib.shareClasses(us)
    const newest = lib.newestQuarter()
    const splits = await lib.loadSplits(us)
    let tracked = 0
    const holders: Array<{ name: string; firm: string | null; label: string; value: number; share: number; change: string; pct: number | null }> = []
    const sold: Array<{ name: string; value: number; label: string }> = []
    for (const slug of lib.investorSlugs()) {
      const h = lib.getInvestorHistory(slug)
      const now = h && last(h.quarters)
      // Meldungen, die mehr als ein Quartal zurückliegen, sind veraltet
      if (!h || !now || now.index < newest - 1 || h.suspicious.includes(now.label)) continue
      tracked++
      const before = h.quarters[h.quarters.length - 2] ?? null
      const cur = position(now, classes)
      const old = before ? position(before, classes) : null
      if (cur.shares > 0) {
        const factor = before && splits ? splits.filter(x => x.date > before.end && x.date <= now.end).reduce((f, x) => f * x.ratio, 1) : 1
        const pct = old && old.shares > 0 ? (cur.shares / (old.shares * factor) - 1) * 100 : null
        const change = !old ? 'ohne Vorquartal' : old.shares <= 0 ? 'neu gekauft' : Math.abs(pct!) < REAL_CHANGE ? 'unverändert' : pct! > 0 ? 'aufgestockt' : 'reduziert'
        holders.push({ name: h.name, firm: h.firm, label: now.label, value: cur.value, share: now.total > 0 ? cur.value / now.total : 0, change, pct: change === 'aufgestockt' || change === 'reduziert' ? pct : null })
      } else if (old && old.shares > 0) sold.push({ name: h.name, value: old.value, label: now.label })
    }
    holders.sort((a, b) => b.value - a.value)
    sold.sort((a, b) => b.value - a.value)
    const count = (c: string) => holders.filter(h => h.change === c).length
    const id = ctx.nextBlockId()
    const blocks: AiBlock[] = holders.length > 0 ? [{
      id, type: 'tabelle', titel: `Größte Halter von ${us} unter den Superinvestoren`, spalten: ['Investor', 'Wert', 'Anteil am Depot', 'Letztes Quartal'],
      zeilen: holders.slice(0, 8).map(h => [h.name, money(h.value), `${de(h.share * 100, 1)} %`, h.pct != null ? `${h.change} (${h.pct > 0 ? '+' : ''}${de(h.pct)} %)` : h.change]),
    }] : []
    return {
      data: {
        symbol: us, halter: holders.length, verfolgte_investoren: tracked, ...(us === 'GOOGL' ? { hinweis_gattungen: NOTE_CLASSES } : {}), gesamtwert: money(holders.reduce((s, h) => s + h.value, 0)),
        neu_gekauft: count('neu gekauft'), aufgestockt: count('aufgestockt'), reduziert: count('reduziert'), unveraendert: count('unverändert'), ganz_verkauft: sold.length,
        liste: holders.slice(0, 20).map(h => ({ name: h.name, firma: h.firm, quartal: h.label, wert: money(h.value), anteil_am_depot_prozent: round(h.share * 100, 2), veraenderung: h.change, veraenderung_stueck_prozent: round(h.pct, 1) })),
        ausgestiegen: sold.slice(0, 10).map(x => ({ name: x.name, vorher_wert: money(x.value), quartal: x.label })),
        hinweis: NOTE_13F, hinweis_gruende: NOTE_REASON, ...(blocks[0] ? { grafik: id } : {}),
      },
      blocks,
      sources: [{ label: `13F-Meldungen ${lib.quarterLabel(newest)}`, url: `https://finclue.de/aktie/${us.toLowerCase()}` }],
    }
  },
})

const NAME_PROP = { type: 'string', description: 'Name des Investors oder der Firma, z. B. Buffett, Ackman, Scion' }
const nameSchema = z.string().trim().min(2).max(60)

export const superinvestor = defineTool({
  name: 'superinvestor',
  description: 'Depot eines Superinvestors (z. B. Buffett, Burry, Ackman, Klarman) laut letzter 13F-Meldung oder in einem früheren Quartal: größte Positionen, Käufe und Verkäufe des Quartals, Depotwert. Für die Entwicklung über mehrere Quartale superinvestor_verlauf.',
  schema: z.object({ name: nameSchema, quartal: z.string().regex(/^Q[1-4] 20\d\d$/).optional() }),
  inputSchema: { type: 'object', properties: { name: NAME_PROP, quartal: { type: 'string', description: 'Berichtsquartal wie "Q2 2025", ohne Angabe das neueste' } }, required: ['name'], additionalProperties: false },
  label: i => `Depot von ${i.name} laden${i.quartal ? ` (${i.quartal})` : ''}`,
  async run({ name, quartal }, ctx) {
    const lib = await loadLib()
    const h = requireInvestor(lib, name)
    const index = quartal ? h.quarters.findIndex(q => q.label === quartal) : h.quarters.length - 1
    if (index < 0) throw new ToolError(`Für ${quartal} liegt keine Meldung von ${h.name} vor. Erfasst sind ${h.quarters[0].label} bis ${last(h.quarters).label}.`)
    const now = h.quarters[index]
    const before = h.quarters[index - 1] ?? null
    // Bei einer vermutlich unvollständigen Meldung wären die "Verkäufe" erfunden
    const doubtful = h.suspicious.includes(now.label) || (!!before && h.suspicious.includes(before.label))
    const changes = before && !doubtful ? await lib.changesBetween(before, now) : []
    const real = changes
    const pick = (kinds: string[]) => real.filter(c => kinds.includes(c.kind)).slice(0, 5).map(c => ({ name: c.name, symbol: c.ticker, art: c.kind, veraenderung_stueck_prozent: round(c.pct, 1), volumen: money(c.amount), anteil_am_depot_danach_prozent: round(c.share * 100, 1) }))
    const top = byValue(now).slice(0, 12)
    const count = (k: string) => real.filter(c => c.kind === k).length
    const names = (k: string) => real.filter(c => c.kind === k).slice(0, 25).map(c => c.name)
    const options = [...now.options].sort((a, b) => b.value - a.value)
    const id = ctx.nextBlockId()
    return {
      data: {
        investor: h.name, firma: h.firm, quartal: now.label, eingereicht: now.filingDate, depotwert: money(now.total),
        positionen: now.holdings.size, anteil_der_drei_groessten_prozent: round(topShare(now, 3) * 100, 1),
        groesste_positionen: top.map(p => ({ name: p.name, symbol: p.ticker, wert: money(p.value), anteil_prozent: round((p.value / now.total) * 100, 1) })),
        ...(doubtful
          ? { achtung: `Der gemeldete Depotwert springt zwischen ${before?.label ?? 'dem Vorquartal'} und ${now.label} auf einen Bruchteil oder zurück (${before ? `${money(before.total)} zu ` : ''}${money(now.total)}). Das kann eine Auflösung sein oder eine unvollständige Meldung. Sage im ersten Satz, dass Käufe und Verkäufe dieses Quartals deshalb nicht verlässlich sind, und nenne keine.` }
          : before
          ? {
              vergleich_mit: before.label, hinweis_betrag: 'Beträge von Käufen und Verkäufen sind geschätzt: Stückzahl mal Kurs am Quartalsende.',
              zahl_der_aenderungen: { neu: count('neu gekauft'), aufgestockt: count('aufgestockt'), reduziert: count('reduziert'), verkauft: count('ganz verkauft') },
              groesste_kaeufe: pick(['neu gekauft', 'aufgestockt']), groesste_verkaeufe: pick(['reduziert', 'ganz verkauft']),
              alle_neu_gekauft: names('neu gekauft'), alle_ganz_verkauft: names('ganz verkauft'),
            }
          : { hinweis_vergleich: 'Für das Vorquartal liegt keine Meldung vor.' }),
        ...(options.length > 0
          ? {
              optionen: options.slice(0, 10).map(o => ({ auf: o.name, art: o.kind, nennwert: money(o.value) })),
              hinweis_optionen: 'Nennwert der zugrunde liegenden Aktien, nicht der gezahlte Preis. Puts sind Wetten auf fallende, Calls auf steigende Kurse oder eine Absicherung. Sie zählen nicht zum Depotwert oben.',
            }
          : {}),
        ...(quartal || doubtful ? {} : (({ optionen: _o, ...rest }) => rest)(warnings(h, lib))),
        hinweis: NOTE_13F, hinweis_gruende: NOTE_REASON, grafik: id,
      },
      blocks: [{
        id, type: 'balken', titel: `${h.name}: größte Positionen, ${now.label}`, einheit: '%', nachkommastellen: 1,
        werte: top.slice(0, 8).map(p => ({ name: p.name, wert: (p.value / now.total) * 100 })),
      }],
      sources: [{ label: `13F-Meldung ${now.label}, ${h.name}`, url: `https://finclue.de/superinvestor/${h.slug}`, stand: germanDate(now.filingDate) }],
    }
  },
})

export const superinvestorVerlauf = defineTool({
  name: 'superinvestor_verlauf',
  description: 'Wie sich ein Superinvestor über die Quartale verändert hat. Mit symbol: Stückzahl und Anteil einer Aktie je Quartal, seit wann gehalten, größter Schritt, letzte Veränderung. Ohne symbol: Depotwert, Zahl der Positionen, Käufe und Verkäufe je Quartal, am längsten gehaltene Aktien.',
  schema: z.object({ name: nameSchema, symbol: symbolSchema.optional(), quartale: z.number().int().min(2).max(16).optional() }),
  inputSchema: {
    type: 'object',
    properties: { name: NAME_PROP, symbol: SYMBOL_PROP, quartale: { type: 'integer', minimum: 2, maximum: 16, description: 'Ohne Aktie: wie viele Quartale, Standard 8' } },
    required: ['name'], additionalProperties: false,
  },
  label: i => (i.symbol ? `${i.symbol} bei ${i.name} über die Quartale verfolgen` : `Quartale von ${i.name} vergleichen`),
  async run({ name, symbol, quartale = 8 }, ctx) {
    const [lib, { US_LISTING_BY_LOCAL }] = await Promise.all([loadLib(), import('@/lib/superinvestorMatch')])
    const h = requireInvestor(lib, name)
    const first = h.quarters[0]
    const latest = last(h.quarters)
    const source = { label: `13F-Meldungen ${first.label} bis ${latest.label}, ${h.name}`, url: `https://finclue.de/superinvestor/${h.slug}`, stand: germanDate(latest.filingDate) }
    const id = ctx.nextBlockId()

    if (symbol) {
      const us = lib.canonicalTicker(US_LISTING_BY_LOCAL[symbol] ?? symbol)
      const classes = lib.shareClasses(us)
      const splits = await lib.loadSplits(us)
      const rows = h.quarters.map(q => {
        const p = position(q, classes)
        return { label: q.label, index: q.index, shares: p.shares * (splits ? lib.splitFactor(splits, q.end) : 1), value: p.value, share: q.total > 0 ? p.value / q.total : 0 }
      })
      const held = rows.filter(r => r.shares > 0)
      if (held.length === 0) throw new ToolError(`${h.name} hat ${us} in den erfassten Meldungen (${first.label} bis ${latest.label}) nie gehalten.`)
      const title = h.quarters.flatMap(q => classes.map(c => q.holdings.get(c)?.name)).find(Boolean)?.replace(/ \([A-Z.-]+\)$/, '') ?? us
      const steps = rows.slice(1).map((r, i) => {
        const b = rows[i]
        const pct = b.shares > 0 ? (r.shares / b.shares - 1) * 100 : null
        const art = b.shares <= 0 && r.shares > 0 ? 'neu gekauft' : b.shares > 0 && r.shares <= 0 ? 'ganz verkauft' : pct != null && Math.abs(pct) >= REAL_CHANGE ? (pct > 0 ? 'aufgestockt' : 'reduziert') : null
        return { quartal: r.label, art, von_mio_stueck: round(b.shares / 1e6, 3), auf_mio_stueck: round(r.shares / 1e6, 3), veraenderung_prozent: round(pct, 1), size: Math.abs(r.shares - b.shares) }
      }).filter(s => s.art)
      const biggest = [...steps].sort((a, b) => b.size - a.size)[0]
      const recent = steps[steps.length - 1]
      const peak = rows.reduce((m, r) => (r.shares > m.shares ? r : m), rows[0])
      const now = rows[rows.length - 1]
      const entry = held[0]
      const plain = ({ size: _size, ...rest }: (typeof steps)[number]) => rest
      const inMillions = peak.shares >= 1e6
      const gaps = rows.slice(1).some((r, i) => r.index !== rows[i].index + 1)
      return {
        data: {
          investor: h.name, firma: h.firm, aktie: title, symbol: us, daten_von: first.label, daten_bis: latest.label,
          ...(us === 'GOOGL' ? { hinweis_gattungen: NOTE_CLASSES } : {}),
          ...(entry.label === first.label
            ? { gehalten_seit: `mindestens ${entry.label} (Beginn der erfassten Daten, der Kauf kann früher liegen)` }
            : { gehalten_seit: entry.label }),
          heute: now.shares > 0 ? { mio_stueck: round(now.shares / 1e6, 3), wert: money(now.value), anteil_am_depot_prozent: round(now.share * 100, 1) } : 'nicht mehr gehalten',
          hoechststand: { quartal: peak.label, mio_stueck: round(peak.shares / 1e6, 3) },
          veraenderung_seit_hoechststand_prozent: round((now.shares / peak.shares - 1) * 100, 1),
          ...(entry.shares > 0 && now.shares > 0 && entry !== now ? { veraenderung_seit_erster_meldung_prozent: round((now.shares / entry.shares - 1) * 100, 1) } : {}),
          ...(biggest ? { groesster_schritt: plain(biggest) } : {}),
          ...(recent ? { letzte_veraenderung: plain(recent) } : { letzte_veraenderung: 'keine in den erfassten Quartalen' }),
          schritte: steps.slice(-12).map(plain),
          verlauf: rows.slice(-16).map(r => ({ quartal: r.label, mio_stueck: round(r.shares / 1e6, 3), anteil_am_depot_prozent: round(r.share * 100, 1), wert: money(r.value) })),
          ...(splits ? (splits.length > 0 ? { hinweis_splits: 'Stückzahlen sind um Aktiensplits bereinigt.' } : {}) : { hinweis_splits: 'Aktiensplits konnten nicht geprüft werden. Sage das, falls du Stückzahlen vergleichst.' }),
          hinweis_anteil: 'Bei gleicher Stückzahl verschiebt sich der Anteil durch Kurse, der eigenen Aktie oder der übrigen. Nenne keine einzelne Ursache.',
          ...(gaps ? { hinweis_luecken: 'Einzelne Quartale fehlen in den Daten.' } : {}),
          ...warnings(h, lib), hinweis: NOTE_13F, hinweis_gruende: NOTE_REASON, grafik: id,
        },
        blocks: [{
          id, type: 'saeulen', titel: `${h.name}: ${title} in ${inMillions ? 'Mio.' : 'Tsd.'} Stück`, einheit: inMillions ? 'Mio.' : 'Tsd.', nachkommastellen: inMillions ? 1 : 0,
          kategorien: rows.slice(-16).map(r => r.label), serien: [{ name: 'Stück', werte: rows.slice(-16).map(r => round(r.shares / (inMillions ? 1e6 : 1e3), 2)) }],
        }],
        sources: [source],
      }
    }

    const from = Math.max(0, h.quarters.length - quartale)
    const list = await Promise.all(h.quarters.slice(from).map(async (q, i) => {
      const before = h.quarters[from + i - 1] ?? null
      const doubtful = h.suspicious.includes(q.label) || (!!before && h.suspicious.includes(before.label))
      const changes = before && !doubtful ? await lib.changesBetween(before, q) : []
      const n = (k: string) => changes.filter(c => c.kind === k).length
      const best = (kinds: string[]) => changes.find(c => kinds.includes(c.kind))
      const buy = best(['neu gekauft', 'aufgestockt'])
      const sell = best(['reduziert', 'ganz verkauft'])
      return {
        quartal: q.label, depotwert: money(q.total), positionen: q.holdings.size, anteil_der_drei_groessten_prozent: round(topShare(q, 3) * 100, 1),
        ...(doubtful ? { achtung: 'Meldung vermutlich unvollständig, Käufe und Verkäufe nicht verlässlich' } : before ? { neu: n('neu gekauft'), aufgestockt: n('aufgestockt'), reduziert: n('reduziert'), ganz_verkauft: n('ganz verkauft') } : {}),
        ...(buy ? { groesster_kauf: `${buy.name} (${buy.kind}, ${money(buy.amount)})` } : {}), ...(sell ? { groesster_verkauf: `${sell.name} (${sell.kind}, ${money(sell.amount)})` } : {}),
      }
    }))
    const streak = byValue(latest).slice(0, 12).map(p => {
      let quarters = 0
      for (let i = h.quarters.length - 1; i >= 0 && (h.quarters[i].holdings.get(p.key)?.shares ?? 0) > 0; i--) quarters++
      return { name: p.name, symbol: p.ticker, quartale_ohne_unterbrechung: quarters, ...(quarters === h.quarters.length ? { hinweis: 'seit Beginn der erfassten Daten' } : {}), anteil_prozent: round((p.value / latest.total) * 100, 1) }
    }).sort((a, b) => b.quartale_ohne_unterbrechung - a.quartale_ohne_unterbrechung)
    return {
      data: {
        investor: h.name, firma: h.firm, daten_von: first.label, daten_bis: latest.label, erfasste_quartale: h.quarters.length,
        vergleich: { von: { quartal: list[0].quartal, depotwert: list[0].depotwert, positionen: list[0].positionen }, bis: { quartal: latest.label, depotwert: money(latest.total), positionen: latest.holdings.size } },
        quartale: list, dauer_der_groessten_positionen: streak,
        hinweis_wert: 'Der Depotwert ändert sich durch Kurse und durch Käufe und Verkäufe, er ist keine Rendite.',
        ...warnings(h, lib), hinweis: NOTE_13F, hinweis_gruende: NOTE_REASON, grafik: id,
      },
      blocks: [{
        id, type: 'saeulen', titel: `${h.name}: gemeldeter Depotwert in Mrd. $`, einheit: 'Mrd. $', nachkommastellen: latest.total >= 1e10 ? 0 : 1,
        kategorien: h.quarters.slice(from).map(q => q.label), serien: [{ name: 'Depotwert', werte: h.quarters.slice(from).map(q => round(q.total / 1e9, 2)) }],
      }],
      sources: [source],
    }
  },
})

export const superinvestorenVergleich = defineTool({
  name: 'superinvestoren_vergleich',
  description: 'Zwei bis vier Superinvestoren vergleichen: gemeinsame Aktien mit Anteil je Depot, gegenläufige Käufe und Verkäufe, Depotgröße, Zahl der Positionen, Konzentration.',
  schema: z.object({ namen: z.array(nameSchema).min(2).max(4) }),
  inputSchema: { type: 'object', properties: { namen: { type: 'array', items: NAME_PROP, minItems: 2, maxItems: 4 } }, required: ['namen'], additionalProperties: false },
  label: i => `Vergleichen: ${i.namen.join(', ')}`,
  async run({ namen }, ctx) {
    const lib = await loadLib()
    const people = namen.map(n => requireInvestor(lib, n)).filter((h, i, all) => all.findIndex(x => x.slug === h.slug) === i)
    if (people.length < 2) throw new ToolError('Für einen Vergleich brauche ich zwei verschiedene Investoren.')
    const data = await Promise.all(people.map(async h => {
      const now = last(h.quarters)
      const before = h.quarters[h.quarters.length - 2] ?? null
      const changes = new Map((before ? await lib.changesBetween(before, now) : []).filter(c => c.pct == null || Math.abs(c.pct) >= REAL_CHANGE).map(c => [c.key, c]))
      return { h, now, changes, firms: byCompany(now, lib) }
    }))
    const move = (d: (typeof data)[number], key: string) => lib.shareClasses(key).map(c => d.changes.get(c)).find(Boolean)
    const keys = [...new Set(data.flatMap(d => [...d.firms.keys()]))]
    const common = keys
      .map(key => ({ key, in: data.filter(d => (d.firms.get(key)?.shares ?? 0) > 0) }))
      .filter(x => x.in.length >= 2)
      .map(x => ({
        key: x.key, name: x.in[0].firms.get(x.key)!.name, zahl: x.in.length,
        min: Math.min(...x.in.map(d => d.firms.get(x.key)!.value / d.now.total)),
        je: data.map(d => {
          const p = d.firms.get(x.key)
          return { investor: d.h.name, anteil_prozent: p ? round((p.value / d.now.total) * 100, 1) : null, letztes_quartal: p ? move(d, x.key)?.kind ?? 'unverändert' : 'hält nicht' }
        }),
      }))
      .sort((a, b) => b.zahl - a.zahl || b.min - a.min)
    const opposite = keys.flatMap(key => {
      const moves = data.map(d => ({ d, c: move(d, key) })).filter(m => m.c)
      const buys = moves.filter(m => m.c!.kind === 'neu gekauft' || m.c!.kind === 'aufgestockt')
      const sells = moves.filter(m => m.c!.kind === 'reduziert' || m.c!.kind === 'ganz verkauft')
      return buys.length && sells.length ? [{ name: moves[0].c!.name, kauft: buys.map(m => m.d.h.name), verkauft: sells.map(m => m.d.h.name) }] : []
    })
    const id = ctx.nextBlockId()
    const shown = common.slice(0, 8)
    const blocks: AiBlock[] = shown.length > 0 ? [{
      id, type: 'tabelle', titel: 'Gemeinsame Aktien, Anteil am Depot', spalten: ['', ...data.map(d => d.h.name)],
      zeilen: shown.map(c => [c.name, ...c.je.map(x => (x.anteil_prozent == null ? 'hält nicht' : `${de(x.anteil_prozent, 1)} %`))]),
    }] : []
    return {
      data: {
        investoren: data.map(d => ({
          name: d.h.name, firma: d.h.firm, quartal: d.now.label, depotwert: money(d.now.total), positionen: d.now.holdings.size,
          anteil_der_drei_groessten_prozent: round(topShare(d.now, 3) * 100, 1),
          groesste: byValue(d.now).slice(0, 5).map(p => ({ name: p.name, anteil_prozent: round((p.value / d.now.total) * 100, 1) })),
          anteil_gemeinsamer_aktien_prozent: round(common.reduce((s, c) => s + (d.firms.get(c.key)?.value ?? 0) / d.now.total, 0) * 100, 1),
          ...warnings(d.h, lib),
        })),
        zahl_gemeinsamer_aktien: common.length, gemeinsame_aktien: common.slice(0, 15).map(({ name, je }) => ({ name, je })),
        gegenlaeufig_im_letzten_quartal: opposite.slice(0, 8), hinweis: NOTE_13F, hinweis_gruende: NOTE_REASON, ...(blocks[0] ? { grafik: id } : {}),
      },
      blocks,
      sources: data.map(d => ({ label: `13F-Meldung ${d.now.label}, ${d.h.name}`, url: `https://finclue.de/superinvestor/${d.h.slug}`, stand: germanDate(d.now.filingDate) })),
    }
  },
})

const RANKINGS = {
  neu_gekauft: 'am häufigsten neu gekauft', aufgestockt: 'am häufigsten aufgestockt', reduziert: 'am häufigsten reduziert',
  ganz_verkauft: 'am häufigsten ganz verkauft', am_meisten_gehalten: 'in den meisten Depots', groesster_wert: 'größter Gesamtwert',
} as const
type Ranking = keyof typeof RANKINGS
const RANKING_KEYS = Object.keys(RANKINGS) as [Ranking, ...Ranking[]]

export const superinvestorenQuartal = defineTool({
  name: 'superinvestoren_quartal',
  description: 'Rangliste über alle Superinvestoren im neuesten Meldequartal: welche Aktien am häufigsten neu gekauft, aufgestockt, reduziert oder ganz verkauft wurden, in den meisten Depots liegen oder den größten Gesamtwert haben. Für die einzelne Aktie superinvestoren_aktie.',
  schema: z.object({ art: z.enum(RANKING_KEYS) }),
  inputSchema: { type: 'object', properties: { art: { type: 'string', enum: [...RANKING_KEYS] } }, required: ['art'], additionalProperties: false },
  label: i => `Alle Superinvestoren auswerten (${RANKINGS[i.art]})`,
  async run({ art }, ctx) {
    const lib = await loadLib()
    const newest = lib.newestQuarter()
    const label = lib.quarterLabel(newest)
    const people = lib.investorSlugs().map(s => lib.getInvestorHistory(s)).filter((h): h is NonNullable<typeof h> => {
      if (!h) return false
      const now = last(h.quarters)
      return now.index === newest && !h.suspicious.includes(now.label)
    })
    const rows = new Map<string, { name: string; ticker: string | null; names: string[]; amount: number }>()
    const add = (key: string, name: string, ticker: string | null, who: string, amount: number) => {
      const main = ticker ? lib.canonicalTicker(ticker) : key
      const r = rows.get(main) ?? { name: name.replace(/ \([A-Z.-]+\)$/, ''), ticker: ticker ? main : null, names: [], amount: 0 }
      if (!r.names.includes(who)) r.names.push(who)
      r.amount += amount
      rows.set(main, r)
    }
    let compared = 0
    await Promise.all(people.map(async h => {
      const now = last(h.quarters)
      const before = h.quarters[h.quarters.length - 2]
      if (art === 'am_meisten_gehalten' || art === 'groesster_wert') {
        compared++
        for (const p of now.holdings.values()) if (p.shares > 0) add(p.key, p.name, p.ticker, h.name, p.value)
        return
      }
      // Ohne direktes Vorquartal wären Käufe aus mehreren Quartalen vermischt
      if (!before || before.index !== newest - 1) return
      compared++
      const kind = { neu_gekauft: 'neu gekauft', aufgestockt: 'aufgestockt', reduziert: 'reduziert', ganz_verkauft: 'ganz verkauft' }[art]
      for (const c of await lib.changesBetween(before, now)) {
        if (c.kind !== kind || (c.pct != null && Math.abs(c.pct) < REAL_CHANGE)) continue
        add(c.key, c.name, c.ticker, h.name, c.amount)
      }
    }))
    const ranked = [...rows.values()]
      // Ohne Kürzel sind es meist Fonds, Wandelanleihen oder Bezugsrechte
      .filter(r => r.ticker)
      .sort((a, b) => (art === 'groesster_wert' ? b.amount - a.amount : b.names.length - a.names.length || b.amount - a.amount))
      .slice(0, 15)
    if (ranked.length === 0) throw new ToolError('Dazu liegen keine Daten vor.')
    const biggest = [...rows.values()].filter(r => r.ticker).sort((a, b) => b.amount - a.amount).slice(0, 6)
    const id = ctx.nextBlockId()
    const valueRank = art === 'groesster_wert'
    return {
      data: {
        quartal: label, rangliste: RANKINGS[art], investoren_ausgewertet: compared, investoren_erfasst: lib.investorSlugs().length,
        hinweis_auswahl: `Gezählt sind die ${compared} Investoren mit einer Meldung für ${label}${valueRank || art === 'am_meisten_gehalten' ? '' : ' und für das Quartal davor'}. Darunter sind auch Fonds mit sehr vielen Positionen.`,
        aktien: ranked.map((r, i) => ({ rang: i + 1, name: r.name, symbol: r.ticker, investoren: r.names.length, volumen: money(r.amount), beispiele: r.names.slice(0, 6) })),
        ...(valueRank ? {} : { groesste_nach_betrag: biggest.map(r => ({ name: r.name, betrag: money(r.amount), investoren: r.names.length })), hinweis_betrag: 'Die Rangliste zählt Investoren, nicht Beträge. Über alle Aktien nach Betrag: groesste_nach_betrag.' }),
        hinweis: NOTE_13F, hinweis_gruende: NOTE_REASON, grafik: id,
      },
      blocks: [{
        id, type: 'balken', titel: `Superinvestoren ${label}: ${RANKINGS[art]}`, einheit: valueRank ? 'Mrd. $' : '', nachkommastellen: valueRank ? 1 : 0,
        werte: ranked.slice(0, 10).map(r => ({ name: r.name, wert: valueRank ? r.amount / 1e9 : r.names.length })),
      }],
      sources: [{ label: `13F-Meldungen ${label}`, url: 'https://finclue.de/superinvestor' }],
    }
  },
})

/** Welche der Symbole hält der Investor, und was hat er zuletzt damit gemacht? (für depot_superinvestoren) */
export async function sharedWithInvestor(name: string, symbols: string[]) {
  const [lib, { US_LISTING_BY_LOCAL }] = await Promise.all([loadLib(), import('@/lib/superinvestorMatch')])
  const h = requireInvestor(lib, name)
  const now = last(h.quarters)
  const before = h.quarters[h.quarters.length - 2] ?? null
  const changes = new Map((before ? await lib.changesBetween(before, now) : []).map(c => [c.key, c]))
  const bySymbol = new Map<string, { anteil_prozent: number | null; letztes_quartal: string; veraenderung_stueck_prozent: number | null }>()
  for (const symbol of symbols) {
    const upper = symbol.toUpperCase()
    const classes = lib.shareClasses(US_LISTING_BY_LOCAL[upper] ?? upper)
    const p = position(now, classes)
    if (p.shares <= 0) continue
    const found = classes.map(c => changes.get(c)).find(Boolean)
    const change = found && (found.pct == null || Math.abs(found.pct) >= REAL_CHANGE) ? found : null
    bySymbol.set(upper, { anteil_prozent: round((p.value / now.total) * 100, 2), letztes_quartal: change?.kind ?? (before ? 'unverändert' : 'ohne Vorquartal'), veraenderung_stueck_prozent: round(change?.pct ?? null, 1) })
  }
  return {
    investor: h.name, quartal: now.label, bySymbol,
    source: { label: `13F-Meldung ${now.label}, ${h.name}`, url: `https://finclue.de/superinvestor/${h.slug}`, stand: germanDate(now.filingDate) },
  }
}

export const insiderPolitiker = defineTool({
  name: 'insider_politiker',
  description: 'Käufe und Verkäufe von Vorständen und Großaktionären (Insider) sowie von US-Politikern in einer US-Aktie in den letzten zwölf Monaten.',
  schema: z.object({ symbol: symbolSchema, monate: z.number().int().min(1).max(24).optional() }),
  inputSchema: {
    type: 'object',
    properties: { symbol: SYMBOL_PROP, monate: { type: 'integer', minimum: 1, maximum: 24, description: 'Standard 12' } },
    required: ['symbol'],
    additionalProperties: false,
  },
  label: i => `Insider und Politiker zu ${i.symbol} laden`,
  async run({ symbol, monate = 12 }, ctx) {
    const since = isoDaysAgo(monate * 30, ctx.now)
    const { getCongressEvents, getInsiderEvents } = await import('@/lib/smartMoney')
    const insider = (await getInsiderEvents(symbol)).filter((e: any) => e.date >= since)
    const politics = getCongressEvents(symbol).filter((e: any) => e.date >= since)
    const sum = (list: any[], action: string) => {
      const l = list.filter(e => e.action === action)
      return { anzahl: l.length, wert_mio_usd: round(l.reduce((s, e) => s + (Number(e.valueUsd ?? e.value ?? e.amountMidUsd) || 0), 0) / 1e6, 1) }
    }
    return {
      data: {
        symbol, seit: since,
        insider: {
          kaeufe: sum(insider, 'buy'), verkaeufe: sum(insider, 'sell'),
          letzte: [...insider].sort((a: any, b: any) => String(b.date).localeCompare(String(a.date))).slice(0, 12).map((e: any) => ({ datum: e.date, name: e.actor?.name, rolle: e.actor?.role, art: e.action === 'buy' ? 'Kauf' : 'Verkauf', stueck: e.shares ?? null, wert_usd: round(Number(e.valueUsd ?? e.value) || null, 0) })),
        },
        politiker: {
          kaeufe: sum(politics, 'buy').anzahl, verkaeufe: sum(politics, 'sell').anzahl,
          letzte: [...politics].sort((a: any, b: any) => String(b.date).localeCompare(String(a.date))).slice(0, 10).map((e: any) => ({ datum: e.date, gemeldet: e.disclosedDate, name: e.actor?.name, partei: e.actor?.party, art: e.action === 'buy' ? 'Kauf' : 'Verkauf', betrag: String(e.amountRange ?? '').replace('–', ' bis ') })),
        },
        hinweis: 'Nur gemeldete Geschäfte. Verkäufe von Insidern folgen oft festen Plänen und sagen allein wenig aus.',
      },
      sources: [{ label: 'Insider-Meldungen (SEC) und Kongress-Meldungen' }],
    }
  },
})
