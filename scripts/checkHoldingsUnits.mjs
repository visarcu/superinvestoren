// scripts/checkHoldingsUnits.mjs
//
// Prüft, ob alle Holdings-Dateien ihre Werte in US-Dollar führen.
//
// Hintergrund: Die SEC verlangte im 13F bis Ende 2022 Tausend Dollar, seit 2023 Dollar,
// und einzelne Verwalter melden noch Jahre später in Tausend. Bis Dezember 2026 lagen
// deshalb 953 Dateien um den Faktor 1000 daneben (Chou 211,9 Mrd. $ statt 211,9 Mio. $,
// Buffett 2022 mit 296 Mio. $ statt 296 Mrd. $). fetch13f.js erkennt die Einheit jetzt je
// Meldung. Dieses Skript ist die zweite Sicherung und läuft vor `npm run update-holdings`.
//
// Zwei Proben:
//  1. Median von Wert je Stück über die Aktienzeilen einer Meldung. In Dollar liegt er
//     bei rund 15 bis 500, in Tausend Dollar unter 0,6, tausendfach zu hoch über 5.000.
//  2. Dieselbe Aktie beim selben Investor im Quartal davor. Ein Sprung des Werts je
//     Stück um mehr als das 30-fache ist kein Kursverlauf, sondern ein Einheitenbruch.
//
// Aufruf: node scripts/checkHoldingsUnits.mjs
// Endet mit Code 1, wenn eine Datei auffällt.

import fs from 'fs'
import path from 'path'

const HOLDINGS_DIR = path.join(process.cwd(), 'src/data/holdings')

// Meldungen, die auffallen, obwohl die Werte stimmen. Jeder Eintrag braucht einen Grund.
const KNOWN_EXCEPTIONS = {
  // Im SEC-Original stehen die Stückzahlen hundertfach (230 Mio. statt 2,3 Mio. Bank of America),
  // der Wert je Stück ist deshalb um den Faktor 100 zu klein. Die Werte selbst stimmen.
  'munger/2019-Q3': 'Stückzahlen im SEC-Original hundertfach',
}

const isOption = p => !!p.putCall || (p.optionType && p.optionType !== 'STOCK')
const lowerMedian = values => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null
}

const problems = []
let checked = 0

for (const slug of fs.readdirSync(HOLDINGS_DIR).sort()) {
  const dir = path.join(HOLDINGS_DIR, slug)
  if (!fs.statSync(dir).isDirectory()) continue

  let previous = null
  for (const file of fs.readdirSync(dir).sort()) {
    if (!/^\d{4}-Q[1-4]\.json$/.test(file)) continue
    const quarter = file.replace('.json', '')
    const key = `${slug}/${quarter}`
    const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
    if (!Array.isArray(data.positions) || data.positions.length === 0) continue

    // Aktienzeilen je CUSIP zusammenführen
    const byCusip = new Map()
    const perShare = []
    for (const p of data.positions) {
      if (isOption(p) || !(p.shares > 0) || !(p.value > 0)) continue
      perShare.push(p.value / p.shares)
      if (!p.cusip) continue
      const entry = byCusip.get(p.cusip) || { shares: 0, value: 0 }
      entry.shares += p.shares
      entry.value += p.value
      byCusip.set(p.cusip, entry)
    }
    if (perShare.length === 0) continue
    checked++

    const current = { key, byCusip }
    const known = KNOWN_EXCEPTIONS[key]

    // Probe 1: Wert je Stück
    const median = lowerMedian(perShare)
    if (!known) {
      if (median > 5000) {
        problems.push(`${key}: ${Math.round(median).toLocaleString('de-DE')} $ je Stück im Mittel, vermutlich tausendfach zu hoch`)
      } else if (median < 0.6 && data.form === '13F-HR') {
        problems.push(`${key}: ${median.toPrecision(2)} $ je Stück im Mittel, vermutlich noch in Tausend Dollar`)
      }
    }

    // Probe 2: dieselben Titel im Quartal davor
    if (previous && !known && !KNOWN_EXCEPTIONS[previous.key]) {
      const shifts = []
      for (const [cusip, entry] of byCusip) {
        const before = previous.byCusip.get(cusip)
        if (before) shifts.push(Math.log10(entry.value / entry.shares / (before.value / before.shares)))
      }
      const shift = lowerMedian(shifts)
      if (shift !== null && Math.abs(shift) > 1.5) {
        problems.push(
          `${key}: Wert je Stück springt gegenüber ${previous.key} um den Faktor ${(10 ** shift).toPrecision(2)} (${shifts.length} gemeinsame Titel)`
        )
      }
    }

    previous = current
  }
}

if (problems.length > 0) {
  console.error(`❌ Einheiten-Prüfung der Holdings: ${problems.length} Auffälligkeiten in ${checked} Meldungen`)
  for (const line of problems) console.error(`   ${line}`)
  console.error('   Werte müssen in US-Dollar stehen. Meldung bei der SEC nachsehen, Datei mit fetch13f.js neu erzeugen')
  console.error('   oder, wenn die Werte stimmen, mit Begründung in KNOWN_EXCEPTIONS eintragen.')
  process.exit(1)
}

console.log(`✅ Einheiten-Prüfung der Holdings: ${checked} Meldungen, alle Werte in US-Dollar`)
