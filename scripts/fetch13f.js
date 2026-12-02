// scripts/fetch13f.js - ERWEITERT für Put/Call Detection
import fetch from 'node-fetch'
import { parseStringPromise, processors } from 'xml2js'
import fs from 'fs/promises'
import path from 'path'
import { investorCiks } from '../src/lib/cikMapping.js'

// Einheit der Werte im 13F: Bis Ende 2022 verlangte die SEC Tausend Dollar, seit dem
// 3. Januar 2023 Dollar. Daran halten sich nicht alle Verwalter: Triple Frond meldete
// bis August 2026 in Tausend, Greenbrier und Vulcan Value bis Februar 2026, Himalaya
// bis Mai 2024. Die Einheit hängt also an der einzelnen Meldung, nicht am Investor.
// Früher entschied hier eine von Hand gepflegte Liste von Investoren. Das hat 953
// Dateien um den Faktor 1000 verfälscht, in beide Richtungen (Chou 211,9 Mrd. $ statt
// 211,9 Mio. $, Buffett 2022 mit 296 Mio. $ statt 296 Mrd. $). Jetzt entscheidet
// detect13fValueFactor() je Meldung.
const DOLLAR_SEIT = '2023-01-03'

// Nur für Meldungen, bei denen die Erkennung von Hand übersteuert werden muss.
// Schlüssel: Accession-Nummer der Meldung. Wert: 1 (Dollar) oder 1000 (Tausend Dollar).
const valueFactorOverrides = {}

// Einzelne Zeilen, die ein Melder in Tausend Dollar angegeben hat, obwohl der Rest der Meldung
// in Dollar steht. Schlüssel: Accession-Nummer der Meldung, darunter die CUSIP. Wert: Faktor.
const rowFactorOverrides = {
  // Southeastern (Hawkins), Stichtag 30.09.2024: CNH Industrial mit 42.974 und 11.704 statt rund
  // 43 und 11,7 Mio. $ (3.871.492 Stück mal Schlusskurs 11,10 $). Die SEC hat dazu keinen Nachtrag.
  '0001398344-24-020733': { N20944109: 1000 },
}

// Investoren mit CIK-Wechsel: neue CIK liefert erst ab diesem Quartal das volle Portfolio.
// Ältere Quartals-Dateien stammen von der alten CIK und dürfen nicht überschrieben werden.
const minQuarterBySlug = {
  ackman: '2026-Q3', // Pershing Square Inc. (CIK 2026053) meldet erst ab Periode Q2/2026 alles; davor nur Howard Hughes
};

// Fonds (Form NPORT-P): Eine Fondsgesellschaft meldet unter einer einzigen CIK für jeden ihrer
// Fonds einzeln. Welche Meldung zu welchem Fonds gehört, steht nur im Kopf der Meldung (seriesId),
// die Meldungsliste der SEC nennt es nicht. Ohne diese Zuordnung landete je Quartal der zuletzt
// eingereichte Fonds in der Datei: unter "Meridian Contrarian" lagen Hedged Equity, Growth und
// Small Cap Growth, kein einziges Mal der Contrarian Fund.
// Ein Fonds-Slug ohne Eintrag hier wird nicht abgerufen.
const fundSeriesBySlug = {
  ariel_appreciation: 'S000005025', // Ariel Appreciation Fund
  ariel_focus: 'S000005026', // Ariel Focus Fund
  meridiancontrarian: 'S000001463', // Meridian Contrarian Fund
  cunniff_sequoia: 'S000012155', // Sequoia Fund
  tweedy_browne_fund_inc: 'S000026835', // Tweedy, Browne International Value Fund II - Currency Unhedged
}

// Wie viele Quartale je Lauf verarbeitet werden. Für einen Nachlauf älterer Quartale
// lässt sich das Fenster über FETCH13F_QUARTERS vergrößern.
const QUARTERS_PER_RUN = Number(process.env.FETCH13F_QUARTERS) || 8

async function fetchUrl(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Dein Name <deine.email@beispiel.de>' },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} bei ${url}`)
  return res.text()
}

// Hilfsfunktion: Quartal aus Datum bestimmen (konsistent)
function getQuarterFromDate(dateStr) {
  if (!dateStr) return null
  
  const [year, month] = dateStr.split('-')
  if (!year || !month) return null
  
  const quarterNum = Math.ceil(Number(month) / 3)
  return `${year}-Q${quarterNum}`
}

// Period End Date aus NPORT extrahieren
function extractNportPeriod(rawXml) {
  try {
    const repPdDateMatch = rawXml.match(/<repPdDate>([^<]+)<\/repPdDate>/)
    if (repPdDateMatch) {
      return repPdDateMatch[1]
    }
    
    const repPdEndMatch = rawXml.match(/<repPdEnd>([^<]+)<\/repPdEnd>/)
    if (repPdEndMatch) {
      return repPdEndMatch[1]
    }
    
    return null
  } catch (err) {
    return null
  }
}

// Wert einer Position in Dollar. factor kommt bei 13F-HR aus detect13fValueFactor().
function normalizeValue(rawValue, form, factor = 1) {
  const value = Number(String(rawValue).replace(/,/g, ''))

  if (form === '13F-HR') return value * factor

  if (form.startsWith('NPORT')) {
    // NPORT Werte sind bereits in USD - KEIN Multiplikator
    console.log(`    ${form} Wert: ${rawValue} -> $${(value/1000000).toFixed(1)}M`)
  }

  return value
}

function isOptionRow(titleOfClass, putCall) {
  return detectOptionType(titleOfClass, putCall) !== 'STOCK'
}

// Unterer Median: bei vier Positionen mit Berkshire A und NVR soll nicht NVR entscheiden
function lowerMedian(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null
}

/**
 * Faktor für die Rohwerte einer 13F-Meldung: 1 (Dollar) oder 1000 (Tausend Dollar).
 *
 * Zwei Proben, die sich nicht widersprechen dürfen:
 *  1. Wert je Stück über die Aktienzeilen. Unter 1 heißt Tausend Dollar, ab 5 Dollar
 *     (in Tausend wären das über 5.000 $ je Aktie). Dazwischen gilt die Regel der SEC
 *     nach Meldedatum.
 *  2. Dieselben Titel in der Datei des Vorquartals, die schon in Dollar vorliegt. Ein
 *     Sprung des Werts je Stück um rund 1000 ist ein Einheitenbruch, kein Kursverlauf.
 *
 * @param rows     [{ cusip, shares, rawValue, isStock }], isStock = Aktien in Stück, keine Option
 * @param previous Positionen der Vorquartals-Datei oder null
 * @returns { factor, note } oder { error }
 */
function detect13fValueFactor(rows, filingDate, previous, accession) {
  if (valueFactorOverrides[accession]) {
    return { factor: valueFactorOverrides[accession], note: 'von Hand festgelegt' }
  }

  const stock = rows.filter(r => r.isStock && r.shares > 0 && r.rawValue > 0)
  const median = lowerMedian(stock.map(r => r.rawValue / r.shares))
  const byDate = filingDate < DOLLAR_SEIT ? 1000 : 1

  let byMedian = byDate
  if (median !== null && median < 1) byMedian = 1000
  else if (median !== null && median >= 5) byMedian = 1

  let byPrevious = null
  let commonTitles = 0
  if (previous) {
    const before = new Map()
    for (const p of previous) {
      if ((p.optionType && p.optionType !== 'STOCK') || !(p.shares > 0) || !(p.value > 0)) continue
      const e = before.get(p.cusip) || { shares: 0, value: 0 }
      e.shares += p.shares
      e.value += p.value
      before.set(p.cusip, e)
    }
    const now = new Map()
    for (const r of stock) {
      const e = now.get(r.cusip) || { shares: 0, value: 0 }
      e.shares += r.shares
      e.value += r.rawValue
      now.set(r.cusip, e)
    }
    const logs = []
    for (const [cusip, e] of now) {
      const b = before.get(cusip)
      if (b) logs.push(Math.log10(e.value / e.shares / (b.value / b.shares)))
    }
    commonTitles = logs.length
    const shift = lowerMedian(logs)
    if (shift !== null && Math.abs(shift) < 1.2) byPrevious = 1
    else if (shift !== null && Math.abs(shift + 3) < 1.2) byPrevious = 1000
  }

  const medianText = median === null ? 'keine Aktienzeilen' : `${median.toPrecision(3)} je Stück roh`
  if (byPrevious !== null && byPrevious !== byMedian) {
    return {
      error: `Einheit unklar: Wert je Stück (${medianText}) spricht für Faktor ${byMedian}, das Vorquartal (${commonTitles} gemeinsame Titel) für Faktor ${byPrevious}. Meldung und Vorquartals-Datei prüfen, dann in valueFactorOverrides festlegen.`,
    }
  }

  const factor = byPrevious ?? byMedian
  if (median !== null && (median * factor < 0.5 || median * factor > 20000)) {
    return {
      error: `Einheit unklar: ${(median * factor).toPrecision(3)} $ je Stück im Mittel ist nicht plausibel. Meldung prüfen, dann in valueFactorOverrides festlegen.`,
    }
  }

  const unit = factor === 1000 ? 'Tausend Dollar' : 'Dollar'
  const checks = byPrevious !== null ? `, vom Vorquartal bestätigt (${commonTitles} Titel)` : ''
  const offRule = factor !== byDate ? ' ⚠ weicht von der SEC-Regel für dieses Meldedatum ab' : ''
  return { factor, note: `${unit} (${medianText}${checks})${offRule}` }
}

// Positionen der letzten vorhandenen Datei vor quarterKey, sonst null
async function readPreviousPositions(invDir, quarterKey) {
  try {
    const earlier = (await fs.readdir(invDir))
      .filter(f => /^\d{4}-Q\d\.json$/.test(f) && f.replace('.json', '') < quarterKey)
      .sort()
    for (const file of earlier.reverse()) {
      const data = JSON.parse(await fs.readFile(path.join(invDir, file), 'utf-8'))
      if (Array.isArray(data.positions) && data.positions.length > 0) return data.positions
    }
  } catch {
    // kein Vorquartal lesbar: dann entscheidet der Wert je Stück allein
  }
  return null
}

// ---------------------------------------------------------------------------------------------
// Nachträge (13F-HR/A)
//
// Ein Melder kann seine Meldung nachträglich ändern. Die Art steht auf dem Deckblatt:
//  - RESTATEMENT ersetzt die bisherige Fassung vollständig.
//  - NEW HOLDINGS ergänzt sie um weitere Zeilen (meist Positionen, die zuerst vertraulich waren).
// Ohne die Nachträge fehlen Positionen (Buffett: Chubb, Nucor) oder es bleiben Tippfehler stehen
// (First Eagle 2026: 20 Mrd. Stück Strategy Inc., H&H 2025: alle Positionen als Put).
//
// Zwei Fallen, beide bei der SEC belegt:
//  - Manche Melder schicken unter NEW HOLDINGS die ganze Liste noch einmal (Akre, ValueAct,
//    First Eagle). Anhängen würde alles doppelt zählen, deshalb ersetzt so ein Nachtrag.
//  - Manche Nachträge sind selbst kaputt (Donald Smith 2017: 67 Zeilen, das Deckblatt nennt 77,
//    die CUSIPs sind verrutscht). Die bleiben draußen.
// ---------------------------------------------------------------------------------------------

function rowShares(pos) {
  return Number(String(pos.shrsOrPrnAmt?.sshPrnamt ?? '0').replace(/,/g, '') || 0)
}

function rowRawValue(pos) {
  return Number(String(pos.value ?? '0').replace(/,/g, '') || 0)
}

// Ein Titel ist CUSIP plus Put/Call. Hier in Großschreibung, unabhängig von normalizeCusip.
function rowKey(pos) {
  const cusip = String(pos.cusip || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return `${cusip}|${String(pos.putCall || '').toUpperCase()}`
}

// rows: [{ pos, factor }] -> Map Titel -> { shares, value in Dollar }
function aggregateRows(rows) {
  const map = new Map()
  for (const { pos, factor } of rows) {
    const key = rowKey(pos)
    const entry = map.get(key) || { shares: 0, value: 0 }
    entry.shares += rowShares(pos)
    entry.value += rowRawValue(pos) * factor
    map.set(key, entry)
  }
  return map
}

/**
 * Einheit eines Nachtrags: 1 (Dollar) oder 1000 (Tausend Dollar).
 * Nachtrag und bisherige Fassung gelten für denselben Stichtag, der Kurs je Stück ist also
 * derselbe. Zuerst wird der Wert je Stück verglichen. Hat der Nachtrag gerade die Stückzahl
 * korrigiert (Daily Journal 2019: hundertfach), entscheidet der Wert selbst. Gibt es keine
 * gemeinsamen Titel, bleibt der Wert je Stück für sich und zuletzt die Einheit der Erstmeldung.
 */
function detectAmendmentFactor(amendArr, current, fallbackFactor) {
  const amend = aggregateRows(amendArr.map(pos => ({ pos, factor: 1 })))
  const perShare = []
  const perValue = []
  for (const [key, a] of amend) {
    const c = current.get(key)
    if (!c || !(a.value > 0) || !(c.value > 0)) continue
    perValue.push(Math.log10(c.value / a.value))
    if (a.shares > 0 && c.shares > 0) perShare.push(Math.log10(c.value / c.shares / (a.value / a.shares)))
  }
  const near = (x, target) => x !== null && Math.abs(x - target) < 0.5
  const byShare = lowerMedian(perShare)
  const byValue = lowerMedian(perValue)
  if (near(byShare, 0)) return 1
  if (near(byShare, 3)) return 1000
  if (near(byValue, 0)) return 1
  if (near(byValue, 3)) return 1000

  const stock = amendArr.filter(pos => {
    const isShares = (pos.shrsOrPrnAmt?.sshPrnamtType || 'SH').trim().toUpperCase() === 'SH'
    return isShares && !isOptionRow(pos.titleOfClass || '', pos.putCall || '') && rowShares(pos) > 0 && rowRawValue(pos) > 0
  })
  const median = lowerMedian(stock.map(pos => rowRawValue(pos) / rowShares(pos)))
  if (median !== null && median < 1) return 1000
  if (median !== null && median >= 5) return 1
  return fallbackFactor
}

/**
 * Wendet einen Nachtrag auf die bisherige Fassung an.
 *
 * @param rows      bisherige Fassung, [{ pos, factor, accession }]
 * @param amendment { arr, type, entryTotal, rawAccession }
 * @returns { rows, effect: 'ersetzt' | 'ergänzt' | 'übersprungen', note }
 */
function apply13fAmendment(rows, amendment, fallbackFactor) {
  const { arr, type, entryTotal, rawAccession } = amendment
  if (type !== 'RESTATEMENT' && type !== 'NEW HOLDINGS') {
    return { rows, effect: 'übersprungen', note: `Art des Nachtrags nicht erkennbar (${type || 'leer'})` }
  }
  if (entryTotal > 0 && arr.length !== entryTotal) {
    return { rows, effect: 'übersprungen', note: `Tabelle hat ${arr.length} Zeilen, das Deckblatt nennt ${entryTotal}` }
  }
  if (arr.length === 0) return { rows, effect: 'übersprungen', note: 'keine Zeilen' }

  const current = aggregateRows(rows)
  const factor = detectAmendmentFactor(arr, current, fallbackFactor)
  const amendRows = arr.map(pos => ({ pos, factor, accession: rawAccession }))
  const unit = factor === 1000 ? 'Tausend Dollar' : 'Dollar'

  if (type === 'RESTATEMENT') {
    return { rows: amendRows, effect: 'ersetzt', note: `RESTATEMENT, ${arr.length} Zeilen in ${unit}` }
  }

  // NEW HOLDINGS: Stehen alle Zeilen schon genau so in der bisherigen Fassung, bringt er nichts Neues
  const signature = r => `${rowKey(r.pos)}|${rowShares(r.pos)}|${rowRawValue(r.pos) * r.factor}`
  const known = new Set(rows.map(signature))
  if (amendRows.length < rows.length && amendRows.every(r => known.has(signature(r)))) {
    return { rows, effect: 'übersprungen', note: `NEW HOLDINGS, alle ${arr.length} Zeilen stehen schon in der bisherigen Fassung` }
  }

  // NEW HOLDINGS mit der ganzen Liste: mindestens die Hälfte der Titel unverändert vorhanden
  const amendAgg = aggregateRows(amendRows)
  let unchanged = 0
  for (const [key, a] of amendAgg) {
    const c = current.get(key)
    if (c && c.shares === a.shares) unchanged++
  }
  if (unchanged >= 0.5 * amendAgg.size) {
    return {
      rows: amendRows,
      effect: 'ersetzt',
      note: `NEW HOLDINGS mit der ganzen Liste (${unchanged} von ${amendAgg.size} Titeln unverändert), ${arr.length} Zeilen in ${unit}`,
    }
  }

  return { rows: rows.concat(amendRows), effect: 'ergänzt', note: `NEW HOLDINGS, ${arr.length} neue Zeilen in ${unit}` }
}

// Positionstabelle einer 13F-Meldung als Liste von Zeilen, null wenn die Meldung keine Tabelle enthält
async function parseInfoTable(raw) {
  const infoMatch = raw.match(/<(?:\w+:)?informationTable\b[\s\S]*?<\/(?:\w+:)?informationTable>/i)
  if (!infoMatch) return null
  const parsed = await parseStringPromise(`<root>${infoMatch[0]}</root>`, {
    explicitArray: false,
    tagNameProcessors: [processors.stripPrefix],
  })
  const table = parsed.root.informationTable?.infoTable
  if (!table) return []
  return Array.isArray(table) ? table : [table]
}

// Vollständige 13F-Meldung laden. Die SEC legt sie je nach Jahrgang unter verschiedenen Namen ab.
async function fetch13fRaw(cik, accession, rawAccession) {
  const urls = [
    `https://www.sec.gov/Archives/edgar/data/${cik}/${accession}/${rawAccession}.xml`,
    `https://www.sec.gov/Archives/edgar/data/${cik}/${accession}/${rawAccession}.txt`,
    `https://www.sec.gov/Archives/edgar/data/${cik}/${accession}/form13fInfoTable.xml`,
    `https://www.sec.gov/Archives/edgar/data/${cik}/${accession}/primary_doc.xml`,
  ]
  for (const url of urls) {
    try {
      const raw = await fetchUrl(url)
      if (raw.includes('informationTable') || raw.includes('13F')) {
        return { raw, source: url.split('/').pop() }
      }
    } catch {
      continue
    }
  }
  return null
}

// Deckblatt-Angaben eines Nachtrags
function readAmendmentCover(raw) {
  const tag = name => {
    const m = raw.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([^<]*)</(?:\\w+:)?${name}>`, 'i'))
    return m ? m[1].trim() : null
  }
  return {
    type: (tag('amendmentType') || '').toUpperCase(),
    number: Number(tag('amendmentNo') || 0),
    entryTotal: Number(tag('tableEntryTotal') || 0),
  }
}

// ✅ PROFESSIONELLE Option Type Detection (ohne Emojis)
function detectOptionType(titleOfClass, putCall) {
  // Direkte put/call Angabe (wenn verfügbar)
  if (putCall) {
    const pc = putCall.toLowerCase()
    if (pc.includes('put') || pc === 'p') return 'PUT'
    if (pc.includes('call') || pc === 'c') return 'CALL'
  }
  
  // Fallback: Aus titleOfClass ableiten
  if (titleOfClass) {
    const title = titleOfClass.toLowerCase()
    if (title.includes('put') || title.includes('put option')) return 'PUT'
    if (title.includes('call') || title.includes('call option')) return 'CALL'
    // Manchmal steht nur "option" - dann schauen wir nach Hinweisen
    if (title.includes('option')) return 'OPTION' // Unbekannter Typ
  }
  
  return 'STOCK' // Standard Aktie
}

// ✅ PROFESSIONELLE Position Type Display (ohne Emojis, professionell)
function getPositionTypeDisplay(optionType) {
  const types = {
    'STOCK': { 
      label: 'Stock', 
      badge: 'bg-blue-100 text-blue-800 border-blue-200',
      strategy: 'equity' 
    },
    'CALL': { 
      label: 'Call Option', 
      badge: 'bg-green-100 text-green-800 border-green-200',
      strategy: 'leveraged_long' 
    },
    'PUT': { 
      label: 'Put Option', 
      badge: 'bg-orange-100 text-orange-800 border-orange-200',
      strategy: 'hedging_or_short' // Neutral - kann Hedge oder Short sein
    },
    'OPTION': { 
      label: 'Option', 
      badge: 'bg-gray-100 text-gray-800 border-gray-200',
      strategy: 'unknown' 
    }
  }
  return types[optionType] || types['STOCK']
}

// Hilfsfunktion: CUSIP bereinigen und validieren
function normalizeCusip(cusip, positionName = '') {
  if (!cusip || cusip === 'N/A') {
    const sanitizedName = positionName.replace(/[^A-Z0-9]/g, '').slice(0, 6).padEnd(6, '0')
    return `${sanitizedName}999`
  }
  const cleaned = cusip.replace(/[^A-Z0-9]/g, '').slice(0, 9)
  return cleaned.length >= 6 ? cleaned : `${cleaned.padEnd(6, '0')}999`
}

// Hilfsfunktion: Firmenname bereinigen
function normalizeCompanyName(name) {
  if (!name) return 'Unknown Company'
  return name.replace(/\s+/g, ' ').replace(/\b(INC|CORP|LTD|LLC|LP)\b\.?/gi, '$1').trim()
}

// Filing-Priorität bestimmen - KORRIGIERT für bessere 13F-HR Priorität
function getFilingPriority(form) {
  const priorities = {
    '13F-HR': 3,    // HÖCHSTE Priorität - vollständige Quartals-Daten
    'NPORT-PX': 2,  // Quartalsweise, vollständig  
    'NPORT-P': 1    // Monatlich, oft unvollständig
  }
  return priorities[form] || 0
}

// Serie (Fonds) einer NPORT-Meldung aus dem Kopf der vollständigen Meldung. Die ersten 24 KB
// reichen, die Meldung selbst ist oft mehrere MB groß.
async function fetchNportSeriesId(cik, rawAccession) {
  const url = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${rawAccession.replace(/-/g, '')}/${rawAccession}.txt`
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Dein Name <deine.email@beispiel.de>', Range: 'bytes=0-23999' },
  })
  if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status} bei ${url}`)
  const head = (await res.text()).slice(0, 24000)
  const match = head.match(/<seriesId>([^<]+)<\/seriesId>/i) || head.match(/<SERIES-ID>\s*([^\s<]+)/)
  return match ? match[1].trim() : null
}

// NEU: Test mehrere URL-Varianten für NPORT Filings
async function tryNportUrls(cik, accession, slug, quarterKey) {
  const baseAccession = accession.replace(/-/g, '')
  
  // Verschiedene URL-Patterns die die SEC verwendet
  const urlPatterns = [
    // Standard primary_doc.xml
    `https://www.sec.gov/Archives/edgar/data/${cik}/${baseAccession}/primary_doc.xml`,
    // Alternative: .txt zur .xml Endung
    `https://www.sec.gov/Archives/edgar/data/${cik}/${baseAccession}/${accession}.xml`,
    // Alternative: FormN-PORT.xml (manchmal verwendet)
    `https://www.sec.gov/Archives/edgar/data/${cik}/${baseAccession}/FormN-PORT.xml`,
    // Alternative: xslFormNPORT.xml
    `https://www.sec.gov/Archives/edgar/data/${cik}/${baseAccession}/xslFormNPORT.xml`,
  ]
  
  console.log(`  🔍 Teste URLs für ${slug} ${quarterKey}:`)
  
  for (const [index, url] of urlPatterns.entries()) {
    try {
      console.log(`     ${index + 1}. Teste: ${url}`)
      const content = await fetchUrl(url)
      
      // Validiere, dass es echte NPORT-Daten enthält
      if (content.includes('<invstOrSecs>') && content.includes('<totAssets>')) {
        const totalAssetsMatch = content.match(/<totAssets>([^<]+)<\/totAssets>/)
        if (totalAssetsMatch) {
          const assets = Number(totalAssetsMatch[1]) / 1000000
          console.log(`     ✅ Erfolg! Total Assets: $${assets.toFixed(1)}M`)
          return content
        }
      }
      
      console.log(`     ❌ Keine gültigen Portfolio-Daten gefunden`)
      
    } catch (err) {
      console.log(`     ❌ Fehler: ${err.message}`)
    }
  }
  
  throw new Error(`Keine gültige URL für ${slug} ${quarterKey} gefunden`)
}

async function run() {
  const baseDir = path.resolve('src/data/holdings')
  await fs.mkdir(baseDir, { recursive: true })

  for (const [slug, cik] of Object.entries(investorCiks)) {
    // ✅ TANGEN AKTIVIEREN: Jetzt für AKO Capital (Tangen)
    if (slug !== 'burn' && slug !== 'rochon' && slug !== '') continue

    const invDir = path.join(baseDir, slug)
    await fs.mkdir(invDir, { recursive: true })
    console.log(`\n🔍 Bearbeite ${slug} (CIK ${cik})`)

    try {
      // 1) Metadaten holen
      const secMetaRes = await fetch(
        `https://data.sec.gov/submissions/CIK${cik}.json`,
        {
          headers: {
            'User-Agent': 'Dein Name <deine.email@beispiel.de>',
            Accept: 'application/json',
          },
        }
      )
      if (!secMetaRes.ok) throw new Error(`HTTP ${secMetaRes.status}`)
      const meta = await secMetaRes.json()

      // 2) Alle Filings vereinen
      const histFiles = Array.isArray(meta.filings?.files) ? meta.filings.files : []
      let recent = []
      if (meta.filings?.recent) {
        // Die SEC nennt den Stichtag einer Meldung reportDate. Ein Feld periodOfReport gibt es in
        // dieser Liste nicht, deshalb stand in period früher immer das Meldedatum.
        const { form = [], filingDate = [], accessionNumber = [], reportDate = [] } =
          meta.filings.recent
        recent = form.map((fm, i) => ({
          form: fm,
          filingDate: filingDate[i],
          accessionNumber: accessionNumber[i],
          reportDate: reportDate[i],
        }))
      }
      const allFilings = histFiles.concat(recent)

      // Nachträge je Stichtag sammeln, angewendet werden sie weiter unten auf die Erstmeldung
      const amendmentsByPeriod = new Map()
      for (const f of allFilings) {
        if (f.form !== '13F-HR/A' || !f.reportDate || !f.accessionNumber) continue
        const list = amendmentsByPeriod.get(f.reportDate) || []
        list.push({
          date: f.filingDate,
          accession: f.accessionNumber.replace(/-/g, ''),
          rawAccession: f.accessionNumber,
        })
        amendmentsByPeriod.set(f.reportDate, list)
      }

      // 3) Relevante Filings filtern
      let relevantFilings = allFilings
      .filter(f => f.form && (f.form === '13F-HR' || f.form.startsWith('NPORT'))) // ✅ f.form && hinzugefügt
      .map(f => ({
        form: f.form,
        date: f.filingDate,
        period: f.reportDate || f.filingDate,
        accession: f.accessionNumber?.replace(/-/g, '') || '', // ✅ Null-safe
        rawAccession: f.accessionNumber || '', // ✅ Null-safe
        priority: getFilingPriority(f.form),
        // KONSISTENT: quarterKey immer basierend auf Filing-Datum
        quarterKey: getQuarterFromDate(f.filingDate),
      }))
      .filter(f => f.quarterKey && f.form) // ✅ Zusätzliche Validierung
      .sort((a, b) => new Date(b.date) - new Date(a.date))

      // Fonds: nur die Meldungen des gemeinten Fonds behalten (siehe fundSeriesBySlug)
      if (relevantFilings.some(f => f.form.startsWith('NPORT'))) {
        const wantedSeries = fundSeriesBySlug[slug]
        const hasOwn13F = relevantFilings.some(f => f.form === '13F-HR')
        if (!wantedSeries && !hasOwn13F) {
          console.error(`❌ ${slug}: Fondsmeldungen (NPORT) ohne Eintrag in fundSeriesBySlug. Erst den gemeinten Fonds festlegen.`)
          continue
        }
        const quartersInWindow = [...new Set(relevantFilings.map(f => f.quarterKey))].sort().reverse().slice(0, QUARTERS_PER_RUN)
        const kept = []
        for (const filing of relevantFilings) {
          if (!filing.form.startsWith('NPORT')) { kept.push(filing); continue }
          if (!wantedSeries || !quartersInWindow.includes(filing.quarterKey)) continue
          try {
            if ((await fetchNportSeriesId(cik, filing.rawAccession)) === wantedSeries) kept.push(filing)
          } catch (err) {
            console.warn(`  ⚠ Serie von ${filing.rawAccession} nicht lesbar: ${err.message}`)
          }
        }
        relevantFilings = kept
      }

      console.log(`📋 Relevante Filings: ${relevantFilings.length}`)
      console.log(`   13F-HR: ${relevantFilings.filter(f => f.form === '13F-HR').length}`)
      console.log(`   NPORT: ${relevantFilings.filter(f => f.form.startsWith('NPORT')).length}`)

      // 4) Gruppierung nach Quarter - BESTES Filing pro Quartal
      const filingsByQuarter = new Map()
      
      relevantFilings.forEach(filing => {
        const existing = filingsByQuarter.get(filing.quarterKey)
        
        const shouldReplace = !existing || 
          filing.priority > existing.priority || 
          (filing.priority === existing.priority && new Date(filing.date) > new Date(existing.date))
        
        if (shouldReplace) {
          filingsByQuarter.set(filing.quarterKey, filing)
        }
      })

      console.log(`\n📋 Ausgewählte Filings pro Quartal (13F-HR priorisiert):`)
      const sortedQuarters = Array.from(filingsByQuarter.entries())
        .sort((a, b) => {
          const [yearA, quarterA] = a[0].split('-Q').map(Number)
          const [yearB, quarterB] = b[0].split('-Q').map(Number)
          return yearB - yearA || quarterB - quarterA
        })

      sortedQuarters.slice(0, QUARTERS_PER_RUN).forEach(([quarterKey, filing]) => {
        const priority = filing.form === '13F-HR' ? '🎯' : '📋'
        console.log(`   ${priority} ${quarterKey}: ${filing.form} vom ${filing.date} (${filing.rawAccession})`)
      })

      // 5) Verarbeite die letzten 8 Quartale (für Performance)
      const recentQuarters = Array.from(filingsByQuarter.entries())
        .sort((a, b) => {
          const [yearA, quarterA] = a[0].split('-Q').map(Number)
          const [yearB, quarterB] = b[0].split('-Q').map(Number)
          return yearB - yearA || quarterB - quarterA
        })
        .slice(0, QUARTERS_PER_RUN) // Nur die letzten Quartale für bessere Performance

      for (const [quarterKey, filing] of recentQuarters) {
        if (minQuarterBySlug[slug] && quarterKey < minQuarterBySlug[slug]) {
          console.log(`\n⏭ Überspringe ${slug} ${quarterKey} (vor ${minQuarterBySlug[slug]}, Daten stammen von alter CIK)`)
          continue
        }

        const outFile = path.join(invDir, `${quarterKey}.json`)

        console.log(`\n📄 Verarbeite ${slug} ${quarterKey} (${filing.form})`)

        let raw = ''
        let actualPeriod = filing.period

        if (filing.form === '13F-HR') {
          // Verschiedene 13F-HR URL-Patterns versuchen
          const loaded = await fetch13fRaw(cik, filing.accession, filing.rawAccession)
          if (!loaded) {
            console.warn(`  ⚠ Alle 13F-HR URLs fehlgeschlagen für ${quarterKey}`)
            continue
          }
          raw = loaded.raw
          console.log(`  ✅ 13F-HR erfolgreich geladen: ${loaded.source}`)

        } else if (filing.form.startsWith('NPORT')) {
          // NPORT: Teste verschiedene URL-Patterns
          try {
            raw = await tryNportUrls(cik, filing.rawAccession, slug, quarterKey)
          } catch (err) {
            console.warn(`  ⚠ ${err.message}`)
            continue
          }
        }

        let positions = []
        let totalValue = 0
        const appliedAmendments = []
        const corrections = []

        if (filing.form === '13F-HR') {
          // 13F-HR Verarbeitung - ERWEITERT für Options
          try {
            const arr = await parseInfoTable(raw)
            if (!arr) {
              console.warn(`  ⚠ Keine informationTable für ${quarterKey}`)
              continue
            }
            
            console.log(`  📊 13F-HR Positionen gefunden: ${arr.length}`)

            // Einheit der Werte für diese Meldung bestimmen (Dollar oder Tausend Dollar)
            const unitRows = arr.map(pos => {
              const name = normalizeCompanyName(pos.nameOfIssuer)
              const isShares = (pos.shrsOrPrnAmt?.sshPrnamtType || 'SH').trim().toUpperCase() === 'SH'
              return {
                cusip: normalizeCusip(pos.cusip, name),
                shares: Number(pos.shrsOrPrnAmt?.sshPrnamt?.replace(/,/g, '') || 0),
                rawValue: Number(pos.value?.replace(/,/g, '') || 0),
                isStock: isShares && !isOptionRow(pos.titleOfClass || '', pos.putCall || ''),
              }
            })
            const previousPositions = await readPreviousPositions(invDir, quarterKey)
            const unit = detect13fValueFactor(unitRows, filing.date, previousPositions, filing.rawAccession)
            if (unit.error) {
              console.error(`  ❌ ${slug} ${quarterKey} nicht geschrieben. ${unit.error}`)
              continue
            }
            console.log(`  💱 Einheit der Meldung: ${unit.note}`)

            // Nachträge zum selben Stichtag laden und anwenden (siehe apply13fAmendment)
            let rows = arr.map(pos => ({ pos, factor: unit.factor, accession: filing.rawAccession }))
            const amendments = []
            const candidates = (amendmentsByPeriod.get(filing.period) || []).filter(a => a.date >= filing.date)
            for (const candidate of candidates) {
              const loadedAmendment = await fetch13fRaw(cik, candidate.accession, candidate.rawAccession)
              const amendArr = loadedAmendment ? await parseInfoTable(loadedAmendment.raw) : null
              if (!amendArr) {
                console.warn(`  ⚠ Nachtrag ${candidate.rawAccession} vom ${candidate.date} nicht lesbar, bleibt unberücksichtigt`)
                continue
              }
              amendments.push({ ...candidate, arr: amendArr, ...readAmendmentCover(loadedAmendment.raw) })
            }
            amendments.sort(
              (a, b) => a.date.localeCompare(b.date) || a.number - b.number || a.rawAccession.localeCompare(b.rawAccession)
            )
            for (const amendment of amendments) {
              const result = apply13fAmendment(rows, amendment, unit.factor)
              rows = result.rows
              console.log(`  📎 Nachtrag ${amendment.rawAccession} vom ${amendment.date} ${result.effect}: ${result.note}`)
              if (result.effect !== 'übersprungen') {
                appliedAmendments.push({ accession: amendment.rawAccession, date: amendment.date, type: amendment.type })
              }
            }

            // ✅ ERWEITERT: Option Type Detection
            let stockCount = 0, callCount = 0, putCount = 0, optionCount = 0

            positions = rows.map(({ pos, factor, accession }) => {
              try {
                const name = normalizeCompanyName(pos.nameOfIssuer)
                const cusip = normalizeCusip(pos.cusip, name)
                const shares = Number(pos.shrsOrPrnAmt?.sshPrnamt?.replace(/,/g, '') || 0)
                const rawValue = pos.value?.replace(/,/g, '') || '0'
                const rowFactor = rowFactorOverrides[accession]?.[cusip] ?? 1
                const value = normalizeValue(rawValue, filing.form, factor * rowFactor)
                if (rowFactor !== 1) {
                  corrections.push({
                    cusip,
                    name,
                    reportedValue: Number(rawValue) * factor,
                    value,
                    note: 'Wert in der Meldung in Tausend Dollar angegeben, der Rest der Meldung in Dollar',
                  })
                }
                
                // ✅ NEU: Option Type Detection
                const titleOfClass = pos.titleOfClass || ''
                const putCall = pos.putCall || ''
                const optionType = detectOptionType(titleOfClass, putCall)
                const typeInfo = getPositionTypeDisplay(optionType)
                
                // Counter für Statistik
                if (optionType === 'STOCK') stockCount++
                else if (optionType === 'CALL') callCount++
                else if (optionType === 'PUT') putCount++
                else optionCount++
                
                if (!cusip || shares <= 0 || value <= 0) return null
                
                return { 
                  name, 
                  cusip, 
                  shares, 
                  value,
                  // ✅ NEU: Option Information
                  optionType,
                  typeInfo,
                  titleOfClass: titleOfClass || null,
                  putCall: putCall || null
                }
              } catch (err) {
                console.warn(`  ⚠ Fehler beim Verarbeiten einer 13F Position: ${err.message}`)
                return null
              }
            }).filter(Boolean)

            // ✅ PROFESSIONELLE Option Statistik ausgeben (ohne Emojis)
            console.log(`    📊 Position Types: ${stockCount} Stocks, ${callCount} Calls, ${putCount} Puts, ${optionCount} Unknown Options`)
              
          } catch (parseErr) {
            console.warn(`  ⚠ 13F-HR Parse Fehler für ${quarterKey}: ${parseErr.message}`)
            continue
          }
          
        } else if (filing.form.startsWith('NPORT')) {
          // NPORT Verarbeitung (bleibt unverändert - haben keine Option-Info)
          try {
            const parsed = await parseStringPromise(raw, { explicitArray: false })
            
            // Debug: Total Assets und Period Info
            const totalAssets = parsed.edgarSubmission?.formData?.fundInfo?.totAssets
            const reportPeriod = extractNportPeriod(raw)
            
            if (totalAssets) {
              console.log(`    💰 ${filing.form} Total Assets: $${(Number(totalAssets)/1000000).toFixed(1)}M`)
            }
            if (reportPeriod) {
              console.log(`    📅 Report Period: ${reportPeriod}`)
              actualPeriod = reportPeriod
            }
            
            // Extrahiere Positionen - KORRIGIERT für andere Feld-Namen
            let secs = parsed.edgarSubmission?.formData?.invstOrSecs?.invstOrSec
            const arr = Array.isArray(secs) ? secs : secs ? [secs] : []
            
            console.log(`    📊 ${filing.form} Positionen gefunden: ${arr.length}`)
            
            positions = arr.map(p => {
              try {
                // KORRIGIERT: Verschiedene Name-Felder probieren
                const name = normalizeCompanyName(p.name || p.n || p.nameOfIssuer || 'Unknown')
                const cusip = normalizeCusip(p.cusip, name)
                const shares = Number(p.balance?.replace(/,/g, '') || 0)
                const rawValue = p.valUSD?.replace(/,/g, '') || '0'
                const value = normalizeValue(rawValue, filing.form)

                // Basis-Filterung: Nur echte Werte
                if (value <= 0 || value < 100000) { // Minimum $100k für große Positionen
                  return null
                }
                
                // Spezifische Ausschlüsse
                const nameUpper = name.toUpperCase()
                if (nameUpper.includes('CASH COLLATERAL') ||
                    nameUpper.includes('REVERSE REPO') ||
                    nameUpper === 'N/A' ||
                    shares < 0) {
                  return null
                }
                
                return {
                  name,
                  cusip,
                  shares: Math.abs(shares),
                  value,
                  // NPORT hat keine Option-Info, daher default
                  optionType: 'STOCK',
                  typeInfo: getPositionTypeDisplay('STOCK')
                }
              } catch (err) {
                return null
              }
            }).filter(Boolean)
            
          } catch (parseErr) {
            console.warn(`  ⚠ ${filing.form} Parse Fehler für ${quarterKey}: ${parseErr.message}`)
            continue
          }
        }

        // Validierung und Ausgabe
        totalValue = positions.reduce((sum, pos) => sum + pos.value, 0)
        
        console.log(`    ✅ ${positions.length} Positionen verarbeitet`)
        console.log(`    💵 Gesamtwert: $${(totalValue / 1000000).toFixed(1)}M`)
        
        if (positions.length > 0) {
          const sortedPositions = positions.sort((a, b) => b.value - a.value)
          console.log(`    🔝 Top 5 Positionen:`)
          sortedPositions.slice(0, 5).forEach((pos, i) => {
            const typeLabel = pos.optionType === 'STOCK' ? '' : ` (${pos.optionType})`
            console.log(`       ${i+1}. ${pos.name}${typeLabel}: $${(pos.value / 1000000).toFixed(1)}M`)
          })
        }
        
        if (positions.length === 0) {
          console.warn(`  ⚠ Keine gültigen Positionen für ${quarterKey}`)
          continue
        }

        // ✅ ERWEITERT: Portfolio Summary mit Option Breakdown
        const portfolioSummary = positions.reduce((acc, pos) => {
          acc[pos.optionType] = (acc[pos.optionType] || 0) + pos.value
          return acc
        }, {})

        // JSON schreiben - ERWEITERT
        const payload = { 
          form: filing.form, 
          date: filing.date, 
          period: actualPeriod,
          accession: filing.rawAccession,
          quarterKey,
          // nur vorhanden, wenn Nachträge eingearbeitet oder einzelne Zeilen korrigiert wurden
          ...(appliedAmendments.length ? { amendments: appliedAmendments } : {}),
          ...(corrections.length ? { corrections } : {}),
          positions: positions.sort((a, b) => b.value - a.value),
          totalValue,
          positionsCount: positions.length,
          // ✅ NEU: Portfolio Breakdown
          portfolioSummary: {
            byType: portfolioSummary,
            percentages: Object.entries(portfolioSummary).reduce((acc, [type, value]) => {
              acc[type] = ((value / totalValue) * 100).toFixed(1) + '%'
              return acc
            }, {})
          }
        }
        
        await fs.writeFile(outFile, JSON.stringify(payload, null, 2), 'utf-8')
        console.log(`    ✅ Geschrieben: ${slug}/${quarterKey}.json`)
        
        // ✅ PROFESSIONELLE Portfolio Breakdown ausgeben
        console.log(`    📋 Portfolio Breakdown:`)
        Object.entries(portfolioSummary).forEach(([type, value]) => {
          const percent = ((value / totalValue) * 100).toFixed(1)
          console.log(`       ${type}: $${(value/1000000).toFixed(1)}M (${percent}%)`)
        })
      }

    } catch (error) {
      console.error(`❌ Fehler bei ${slug}: ${error.message}`)
    }
  }
}

run().catch(err => {
  console.error('Unerwarteter Fehler:', err)
  process.exit(1)
})