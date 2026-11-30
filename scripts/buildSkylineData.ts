// scripts/buildSkylineData.ts
// Verdichtet die 13F-Historie einiger bekannter Investoren zu einer kleinen
// JSON-Datei für die Skyline im Hero der Startseite: je Quartal die Gewichte
// der Positionen und ob aufgestockt, reduziert, neu gekauft oder verkauft wurde.
//
// Warum vorberechnet: Die Szene läuft im Browser. Die komplette Holdings-Historie
// (~38 MB) gehört dort nicht hin, gebraucht werden nur Gewichte in Prozent.
// Läuft automatisch im Anschluss an `npm run update-holdings`.
//
// Manuell: npx tsx scripts/buildSkylineData.ts

import fs from 'fs'
import path from 'path'
import { investorNames, splitInvestorName } from '@/data/investorNames'
import { stocks } from '@/data/stocks'
import { brandName } from '@/lib/displayFormat'
import { getPositionTicker } from '@/lib/holdingsTicker'
import { reportQuarter } from '@/lib/investorQuarterSummary'

/** Investoren der Skyline in der Reihenfolge der Auswahl im Hero, mit Kurzname für den Knopf */
const INVESTORS = [
  { slug: 'buffett', short: 'Buffett' },
  { slug: 'ackman', short: 'Ackman' },
  { slug: 'gates', short: 'Gates' },
  { slug: 'smith', short: 'Terry Smith' },
  { slug: 'lilu', short: 'Li Lu' },
  { slug: 'hohn', short: 'Chris Hohn' },
]
/** Ab diesem Gewicht (in Prozent) steht eine Position als Turm in der Stadt */
const MIN_WEIGHT = 0.5

const HOLDINGS_DIR = path.join(process.cwd(), 'src/data/holdings')
const OUT_FILE = path.join(process.cwd(), 'src/data/skylineData.json')

type Position = {
  name: string
  cusip?: string
  shares: number
  value: number
  putCall?: string | null
  optionType?: string
  ticker?: string
}

type Merged = { shares: number; value: number; name: string; ticker: string | null; weight: number }

const stockByTicker = new Map(stocks.map(s => [s.ticker, s]))

// Puts/Calls sind keine Aktienpositionen (gleiche Regel wie buildHomepageHighlights.ts)
function isStockPosition(p: Position): boolean {
  if (p.putCall) return false
  return !p.optionType || p.optionType === 'STOCK'
}

function titleCase(name: string): string {
  return name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
}

/** Aktiensplit oder Zusammenlegung: Stückzahl ×N bei Kurs etwa ÷N ist kein Kauf oder Verkauf */
function looksLikeSplit(prev: Merged, cur: Merged): boolean {
  const ratio = cur.shares / prev.shares
  const priceRatio = cur.value / cur.shares / (prev.value / prev.shares)
  const n = Math.round(ratio)
  if (n >= 2 && Math.abs(ratio - n) / n < 0.03 && Math.abs(priceRatio * n - 1) < 0.35) return true
  const inv = Math.round(1 / ratio)
  return inv >= 2 && Math.abs(1 / ratio - inv) / inv < 0.03 && Math.abs(priceRatio / inv - 1) < 0.35
}

function build({ slug, short }: { slug: string; short: string }) {
  const dir = path.join(HOLDINGS_DIR, slug)
  const files = fs
    .readdirSync(dir)
    .filter(f => /^\d{4}-Q[1-4]\.json$/.test(f))
    .sort()
  const { name, subtitle } = splitInvestorName(investorNames[slug] ?? slug)

  // 1. Durchlauf: je Quartal Positionen nach Ticker zusammenführen und gewichten
  const quarters = files.flatMap(f => {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as { date: string; positions?: Position[] }
    const merged = new Map<string, Merged>()
    for (const p of (d.positions ?? []).filter(isStockPosition)) {
      const ticker = getPositionTicker(p)
      const key = ticker ?? p.cusip ?? p.name
      const m = merged.get(key)
      if (m) {
        m.shares += p.shares
        m.value += p.value
      } else {
        merged.set(key, { shares: p.shares, value: p.value, name: p.name, ticker, weight: 0 })
      }
    }
    const total = [...merged.values()].reduce((sum, m) => sum + m.value, 0)
    if (!total) return []
    for (const m of merged.values()) m.weight = (m.value / total) * 100
    return [{ date: d.date, total, merged }]
  })

  // Titel, die irgendwann als Turm stehen, bekommen eine feste Nummer
  const symIndex = new Map<string, number>()
  const syms: [string | null, string][] = []
  for (const q of quarters) {
    for (const [key, m] of q.merged) {
      if (m.weight < MIN_WEIGHT || symIndex.has(key)) continue
      const stock = m.ticker ? stockByTicker.get(m.ticker) : null
      symIndex.set(key, syms.length)
      syms.push([m.ticker, brandName(stock?.name ?? titleCase(m.name))])
    }
  }

  // 2. Durchlauf: Status gegenüber dem Vorquartal (0 unverändert, 1 neu, 2 aufgestockt, 3 reduziert)
  const q = quarters.map((cur, i) => {
    const prev = i > 0 ? quarters[i - 1].merged : null
    const p: [number, number, number, number | null][] = []
    for (const [key, m] of cur.merged) {
      const sym = symIndex.get(key)
      if (sym === undefined) continue
      let status = 0
      let change: number | null = null
      if (prev) {
        const before = prev.get(key)
        if (!before || before.shares === 0) status = 1
        else if (!looksLikeSplit(before, m)) {
          const ratio = m.shares / before.shares
          if (ratio > 1.005) status = 2
          else if (ratio < 0.995) status = 3
          if (status) change = Math.round((ratio - 1) * 1000) / 10
        }
      }
      p.push([sym, Math.round(m.weight * 100) / 100, status, change])
    }
    p.sort((a, b) => b[1] - a[1])

    const sold: number[] = []
    if (prev) {
      for (const key of prev.keys()) {
        const sym = symIndex.get(key)
        if (sym !== undefined && !cur.merged.has(key)) sold.push(sym)
      }
    }

    const rq = reportQuarter(cur.date)
    return {
      l: `Q${rq.q} ${rq.year}`,
      d: cur.date,
      // 13F-Meldungen vor 2023 nennen Werte in Tausend US-Dollar
      tv: Math.round((cur.date < '2023-01-01' ? cur.total * 1000 : cur.total) / 1e7) / 100, // Mrd. USD
      n: cur.merged.size,
      p,
      sold,
    }
  })

  return { slug, short, name, firm: subtitle || null, syms, q }
}

const data = { generatedAt: new Date().toISOString().slice(0, 10), investors: INVESTORS.map(build) }
fs.writeFileSync(OUT_FILE, JSON.stringify(data) + '\n')

for (const inv of data.investors) {
  const last = inv.q[inv.q.length - 1]
  const towers = last.p.filter(p => p[1] >= MIN_WEIGHT)
  console.log(
    `${inv.slug}: ${inv.q.length} Quartale (${inv.q[0].l} bis ${last.l}), ${towers.length} Türme, größte: ` +
      towers
        .slice(0, 3)
        .map(p => `${inv.syms[p[0]][0] ?? inv.syms[p[0]][1]} ${p[1]} %`)
        .join(', '),
  )
}
console.log(`→ ${path.relative(process.cwd(), OUT_FILE)} (${(fs.statSync(OUT_FILE).size / 1024).toFixed(1)} kB)`)
