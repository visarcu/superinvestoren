// scripts/buildSkylineData.ts
// Verdichtet die 13F-Historie einiger bekannter Investoren zu einer kleinen
// JSON-Datei für die Skyline im Hero der Startseite: je Quartal die Gewichte
// der Positionen und ob aufgestockt, reduziert, neu gekauft oder verkauft wurde.
//
// Warum vorberechnet: Die Szene läuft im Browser. Die komplette Holdings-Historie
// (~38 MB) gehört dort nicht hin, gebraucht werden nur Gewichte in Prozent.
// Die Investor-Seiten rechnen dasselbe für ihren einen Investor auf dem Server.
// Läuft automatisch im Anschluss an `npm run update-holdings`.
//
// Manuell: npx tsx scripts/buildSkylineData.ts

import fs from 'fs'
import path from 'path'
import { MIN_WEIGHT } from '@/components/landing/skyline/plan'
import { buildSkylineInvestor, type SkylineFiling } from '@/lib/skylineInvestor'

/** Investoren der Skyline in der Reihenfolge der Auswahl im Hero, mit Kurzname für den Knopf */
const INVESTORS = [
  { slug: 'buffett', short: 'Buffett' },
  { slug: 'ackman', short: 'Ackman' },
  { slug: 'gates', short: 'Gates' },
  { slug: 'smith', short: 'Terry Smith' },
  { slug: 'lilu', short: 'Li Lu' },
  { slug: 'hohn', short: 'Chris Hohn' },
]

const HOLDINGS_DIR = path.join(process.cwd(), 'src/data/holdings')
const OUT_FILE = path.join(process.cwd(), 'src/data/skylineData.json')

// Die Rechnung selbst liegt in lib/skylineInvestor (dieselbe wie auf den Investor-Seiten)
function build({ slug, short }: { slug: string; short: string }) {
  const dir = path.join(HOLDINGS_DIR, slug)
  const filings = fs
    .readdirSync(dir)
    .filter(f => /^\d{4}-Q[1-4]\.json$/.test(f))
    .sort()
    .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as SkylineFiling)
  const investor = buildSkylineInvestor(slug, filings, short)
  if (!investor) throw new Error(`Keine Aktienpositionen für ${slug} gefunden`)
  return investor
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
