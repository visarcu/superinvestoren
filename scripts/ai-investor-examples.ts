// scripts/ai-investor-examples.ts
// Erzeugt je Superinvestor eine Beispielantwort für Besucher ohne Konto und
// speichert sie in ai_investor_examples. Einmal je Meldequartal laufen lassen.
//
//   npx tsx scripts/ai-investor-examples.ts                      zeigt nur, was fehlt
//   npx tsx scripts/ai-investor-examples.ts --ja                 erzeugt alle fehlenden (rund 2 ct je Investor)
//   npx tsx scripts/ai-investor-examples.ts --ja --nur=buffett,ackman
//
// Jede Antwort kostet Geld. Vorhandene zur selben Meldung bleiben unverändert.

import fs from 'fs'
for (const f of ['.env', '.env.local']) {
  if (!fs.existsSync(f)) continue
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_0-9]+)=(.*)$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

const arg = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1]

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY fehlt in .env.local')
  const { runAgent } = await import('../src/lib/ai/agent')
  const { getInvestorHistory, investorSlugs, newestQuarter, quarterLabel } = await import('../src/lib/investorHistory')
  const { supabaseAdmin } = await import('../src/lib/supabaseAdmin')

  const { data, error } = await supabaseAdmin.from('ai_investor_examples').select('slug, filing_date')
  if (error) throw new Error('ai_investor_examples nicht lesbar')
  const have = new Map((data ?? []).map(r => [r.slug as string, r.filing_date as string]))
  const only = arg('nur')?.split(',')
  const open = investorSlugs().flatMap(slug => {
    if (only && !only.includes(slug)) return []
    const h = getInvestorHistory(slug)
    const now = h?.quarters[h.quarters.length - 1]
    // Nur aktuelle und verlässliche Meldungen
    if (!h || !now || now.index !== newestQuarter() || h.suspicious.includes(now.label) || have.get(slug) === now.filingDate) return []
    return [{ slug, name: h.name, filingDate: now.filingDate }]
  })
  console.log(`${quarterLabel(newestQuarter())}: ${have.size} vorhanden, ${open.length} offen, rund ${(open.length * 0.02).toFixed(2)} $`)
  if (!process.argv.includes('--ja')) return

  let cost = 0
  for (const { slug, name, filingDate } of open) {
    const question = `Was hat ${name} im letzten Quartal gekauft und verkauft?`
    try {
      const result = await runAgent({
        question, context: { investor: slug }, history: [], userId: '', mode: 'standard',
        onStep: () => {}, onBlock: () => {}, onText: () => {}, onReplace: () => {},
      })
      cost += result.usage.costUsd
      if (!result.payload.pruefung || result.payload.pruefung.offen.length > 0) {
        console.log(`${slug}: unbelegte Zahl (${result.payload.pruefung?.offen.join(', ') ?? 'ungeprüft'}), nicht gespeichert`)
        continue
      }
      const { error: failed } = await supabaseAdmin.from('ai_investor_examples').upsert({
        slug, filing_date: filingDate, question, content: result.text, payload: result.payload, model: result.usage.model, cost_usd: result.usage.costUsd.toFixed(6), created_at: new Date().toISOString(),
      })
      console.log(`${slug}: ${failed ? `nicht gespeichert (${failed.code})` : 'gespeichert'}, ${(result.usage.costUsd * 100).toFixed(1)} ct`)
    } catch (e) {
      console.log(`${slug}: Fehler (${e instanceof Error ? e.message.slice(0, 120) : 'unbekannt'})`)
    }
  }
  console.log(`Kosten ${cost.toFixed(2)} $`)
}

main().then(() => process.exit(0), e => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
