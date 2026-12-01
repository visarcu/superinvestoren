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

// Investoren mit CIK-Wechsel: neue CIK liefert erst ab diesem Quartal das volle Portfolio.
// Ältere Quartals-Dateien stammen von der alten CIK und dürfen nicht überschrieben werden.
const minQuarterBySlug = {
  ackman: '2026-Q3', // Pershing Square Inc. (CIK 2026053) meldet erst ab Periode Q2/2026 alles; davor nur Howard Hughes
};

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
        const { form = [], filingDate = [], accessionNumber = [], periodOfReport = [] } =
          meta.filings.recent
        recent = form.map((fm, i) => ({
          form: fm,
          filingDate: filingDate[i],
          accessionNumber: accessionNumber[i],
          periodOfReport: periodOfReport[i],
        }))
      }
      const allFilings = histFiles.concat(recent)

      // 3) Relevante Filings filtern
      const relevantFilings = allFilings
      .filter(f => f.form && (f.form === '13F-HR' || f.form.startsWith('NPORT'))) // ✅ f.form && hinzugefügt
      .map(f => ({
        form: f.form,
        date: f.filingDate,
        period: f.periodOfReport || f.filingDate,
        accession: f.accessionNumber?.replace(/-/g, '') || '', // ✅ Null-safe
        rawAccession: f.accessionNumber || '', // ✅ Null-safe
        priority: getFilingPriority(f.form),
        // KONSISTENT: quarterKey immer basierend auf Filing-Datum
        quarterKey: getQuarterFromDate(f.filingDate),
      }))
      .filter(f => f.quarterKey && f.form) // ✅ Zusätzliche Validierung
      .sort((a, b) => new Date(b.date) - new Date(a.date))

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

      sortedQuarters.slice(0, 8).forEach(([quarterKey, filing]) => {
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
        .slice(0, 8) // Nur die letzten 8 Quartale für bessere Performance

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
          const urls = [
            `https://www.sec.gov/Archives/edgar/data/${cik}/${filing.accession}/${filing.rawAccession}.xml`,
            `https://www.sec.gov/Archives/edgar/data/${cik}/${filing.accession}/${filing.rawAccession}.txt`,
            `https://www.sec.gov/Archives/edgar/data/${cik}/${filing.accession}/form13fInfoTable.xml`,
            `https://www.sec.gov/Archives/edgar/data/${cik}/${filing.accession}/primary_doc.xml`
          ]
          
          let success = false
          for (const url of urls) {
            try {
              raw = await fetchUrl(url)
              if (raw.includes('informationTable') || raw.includes('13F')) {
                console.log(`  ✅ 13F-HR erfolgreich geladen: ${url.split('/').pop()}`)
                success = true
                break
              }
            } catch {
              continue
            }
          }
          
          if (!success) {
            console.warn(`  ⚠ Alle 13F-HR URLs fehlgeschlagen für ${quarterKey}`)
            continue
          }
          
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

        if (filing.form === '13F-HR') {
          // 13F-HR Verarbeitung - ERWEITERT für Options
          const infoMatch = raw.match(/<(?:\w+:)?informationTable\b[\s\S]*?<\/(?:\w+:)?informationTable>/i)
          if (!infoMatch) {
            console.warn(`  ⚠ Keine informationTable für ${quarterKey}`)
            continue
          }
          
          try {
            const parsed = await parseStringPromise(`<root>${infoMatch[0]}</root>`, {
              explicitArray: false,
              tagNameProcessors: [processors.stripPrefix],
            })
            
            const table = parsed.root.informationTable.infoTable
            const arr = Array.isArray(table) ? table : [table]
            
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

            // ✅ ERWEITERT: Option Type Detection
            let stockCount = 0, callCount = 0, putCount = 0, optionCount = 0

            positions = arr.map(pos => {
              try {
                const name = normalizeCompanyName(pos.nameOfIssuer)
                const cusip = normalizeCusip(pos.cusip, name)
                const shares = Number(pos.shrsOrPrnAmt?.sshPrnamt?.replace(/,/g, '') || 0)
                const rawValue = pos.value?.replace(/,/g, '') || '0'
                const value = normalizeValue(rawValue, filing.form, unit.factor)
                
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