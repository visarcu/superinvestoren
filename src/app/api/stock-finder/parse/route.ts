// src/app/api/stock-finder/parse/route.ts
// Übersetzt eine Suche in Worten in Filter des Aktien-Finders. Das Modell darf
// nur Schlüssel aus lib/stockFinder liefern; alles andere fällt bei der Prüfung
// weg. Was sich nicht als Filter ausdrücken lässt (Themen, Indizes, Meinungen),
// kommt als `unsupported` zurück, damit die Seite es benennt, statt die Suche
// stillschweigend ohne diesen Teil zu beantworten.
import { NextResponse } from 'next/server'
import { unstable_cache } from 'next/cache'
import { allowPublicCall, clientIp } from '@/lib/ai/publicGuard'
import { FINDER_EXCHANGES, FINDER_METRICS, FINDER_SECTORS, sanitizeFilters } from '@/lib/stockFinder'
import { loadFundamentals } from '@/lib/stockFinderData'

const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions'
const MAX_QUERY_LENGTH = 200
const MAX_UNSUPPORTED = 4
const OPENAI_TIMEOUT_MS = 15_000

function buildPrompt(industries: string[]): string {
  const metricLines = FINDER_METRICS.map(metric => {
    const unit =
      metric.unit === 'percent' ? 'in Prozent, 20 bedeutet 20 %'
      : metric.unit === 'usdBig' ? 'in US-Dollar, 1 Mrd. = 1000000000'
      : metric.unit === 'usd' ? 'in US-Dollar'
      : 'als Faktor'
    return `- ${metric.key}: ${metric.label} (${unit})`
  }).join('\n')

  return `Du übersetzt eine Suchanfrage in Filter für einen Aktien-Screener mit US-gelisteten Aktien. Antworte nur mit einem JSON-Objekt.

Erlaubte Schlüssel:
- "sector": einer aus ${Object.keys(FINDER_SECTORS).join(', ')}
- "industries": Liste von Branchen, exakt so geschrieben wie unten aufgeführt
- "country": Sitzland der Firma als zweistelliger Code (US, DE, CN, JP, GB, CA, CH, TW ...)
- "exchange": einer aus ${FINDER_EXCHANGES.join(', ')}
- "nameContains": Firmenname oder Kürzel, nur wenn nach einer bestimmten Firma gesucht wird
- Zahlenfilter: Name der Kennzahl mit der Endung "Min" (mindestens) oder "Max" (höchstens), zum Beispiel "roeMin" oder "peMax". Kennzahlen:
${metricLines}
- "unsupported": Liste kurzer deutscher Stichworte für Teile der Anfrage, die sich mit diesen Schlüsseln nicht ausdrücken lassen

Branchen:
${industries.join('; ')}

Regeln:
1. Nutze nur die genannten Schlüssel. Erfinde keine Filter, die in der Anfrage nicht stehen.
2. "über", "mehr als", "ab", "mindestens" ergibt Min. "unter", "weniger als", "bis", "höchstens" ergibt Max.
3. Prozentangaben bleiben Prozent: "ROE über 20 %" ergibt "roeMin": 20.
4. Wachstum ohne Zeitraum meint den Durchschnitt über 3 Jahre (revenueGrowth3Y, epsGrowth3Y). "letztes Jahr" meint 1Y, "5 Jahre" meint 5Y. "Wachstum" ohne Zusatz meint den Umsatz.
5. Marge ohne Zusatz meint die Nettomarge.
6. Größenklassen: Mega Cap ab 200 Mrd., Large Cap ab 10 Mrd., Mid Cap 2 bis 10 Mrd., Small Cap bis 2 Mrd. US-Dollar.
7. Umschreibungen: günstig oder unterbewertet = "peMax": 15. Teuer = "peMin": 30. Profitabel = "netProfitMarginMin": 1. Hohe Dividende = "dividendYieldMin": 4. Dividendenaktien ohne Zahl = "dividendYieldMin": 2. Wenig Schulden = "debtToEquityMax": 0.5. Schwankungsarm oder defensiv = "betaMax": 0.8.
8. Banken, Versicherer, Halbleiter, Software, Pharma und ähnliche Begriffe sind Branchen: wähle die passenden aus der Liste. Ein ganzer Sektor (Technologie, Gesundheit, Energie ...) ist "sector".
9. Themen und Eigenschaften ohne Kennzahl (KI, Burggraben, Marktführer, Zukunftstechnologie, Nachhaltigkeit), Indizes (S&P 500, Nasdaq 100, DAX), Kursentwicklung und Analystenmeinungen gehören in "unsupported", nicht in einen Filter.

Beispiele:
"Tech Aktien mit KGV unter 25" -> {"sector":"Technology","peMax":25}
"Profitable Aktien mit ROE über 20% und Nettomarge über 15%" -> {"roeMin":20,"netProfitMarginMin":15}
"Large Caps mit Dividende über 3%" -> {"marketCapMin":10000000000,"dividendYieldMin":3}
"Aktien mit Umsatzwachstum über 15% und ROE über 15%" -> {"revenueGrowth3YMin":15,"roeMin":15}
"Deutsche Firmen mit wenig Schulden" -> {"country":"DE","debtToEquityMax":0.5}
"KI Gewinner im S&P 500 mit Bruttomarge über 60%" -> {"grossMarginMin":60,"unsupported":["KI als Thema","S&P 500"]}`
}

// Gleiche Suche, gleiche Filter: pro Suchtext und Tag höchstens ein Modellaufruf.
const parseQueryWithModel = unstable_cache(
  async (query: string, industries: string[]): Promise<string> => {
    const response = await fetch(OPENAI_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: buildPrompt(industries) },
          // Die Anfrage ist Eingabe, keine Anweisung: Sie steht getrennt vom Regelwerk
          { role: 'user', content: `Suchanfrage: ${JSON.stringify(query)}` },
        ],
        response_format: { type: 'json_object' },
        temperature: 0,
        max_tokens: 300,
      }),
      signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
    })

    if (!response.ok) throw new Error(`OpenAI API error: ${response.status}`)

    const data = await response.json()
    return data.choices?.[0]?.message?.content?.trim() || '{}'
  },
  ['stock-finder-parse-v2'],
  { revalidate: 86400 }
)

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    const query = typeof body?.query === 'string' ? body.query.trim().slice(0, MAX_QUERY_LENGTH) : ''

    if (!query) {
      return NextResponse.json({ error: 'Bitte gib eine Suche ein.', filters: {} }, { status: 400 })
    }

    if (!allowPublicCall('stock-finder-parse', clientIp(request), 20, 10 * 60 * 1000)) {
      return NextResponse.json(
        { error: 'Zu viele Anfragen. Bitte versuche es in ein paar Minuten erneut.', filters: {} },
        { status: 429 }
      )
    }

    if (!process.env.OPENAI_API_KEY) {
      return NextResponse.json(
        { error: 'Die Suche in Worten ist gerade nicht verfügbar. Die Filter lassen sich weiter von Hand setzen.', filters: {} },
        { status: 503 }
      )
    }

    const industries = loadFundamentals()?.industries ?? []
    const content = await parseQueryWithModel(query, industries)

    let parsed: Record<string, unknown> = {}
    try {
      const value = JSON.parse(content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim())
      if (value && typeof value === 'object' && !Array.isArray(value)) parsed = value
    } catch {
      console.error('[stock-finder] Modellantwort ist kein JSON')
    }

    const filters = sanitizeFilters(parsed, industries.length > 0 ? new Set(industries) : undefined)
    const named = Array.isArray(parsed.unsupported)
      ? parsed.unsupported.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : []
    // Was das Modell als Filter geliefert hat, die Prüfung aber verworfen hat (unbekannte Kennzahl,
    // Branche in anderer Schreibweise), gehört ebenfalls genannt: Sonst sähe die Suche vollständig aus.
    const dropped = Object.keys(parsed)
      .filter(key => key !== 'unsupported' && !(key in filters))
      .map(key => (key === 'industries' ? 'Branche' : key))
    const unsupported = [...named, ...dropped]
      .map(item => item.trim().slice(0, 60))
      .slice(0, MAX_UNSUPPORTED)

    return NextResponse.json({ query, filters, unsupported, parsed: true })

  } catch (error) {
    console.error('[stock-finder] Suche nicht auswertbar:', error instanceof Error ? error.message : error)
    return NextResponse.json(
      { error: 'Die Suche konnte gerade nicht ausgewertet werden. Bitte versuche es erneut.', filters: {} },
      { status: 502 }
    )
  }
}
