import { NextRequest, NextResponse } from 'next/server'

interface InsiderTransaction {
  symbol: string
  reportingName: string
  typeOfOwner: string
  transactionDate: string
  transactionType: string
  securitiesOwned: number
  securitiesTransacted: number
  price: number
  securityName: string
  acquiredDisposedCode: string
  formType: string
  link: string
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const page = searchParams.get('page') || '0'
    const limit = searchParams.get('limit') || '100'
    const symbol = searchParams.get('symbol') // Neu: Symbol-spezifische Abfrage
    
    console.log(`🔍 Loading FMP insider trading data - Page: ${page}${symbol ? `, Symbol: ${symbol}` : ''}`)
    
    // URL basierend auf Symbol erstellen
    let apiUrl = 'https://financialmodelingprep.com/api/v4/insider-trading?'
    
    if (symbol) {
      // Ticker-spezifische Abfrage
      apiUrl += `symbol=${symbol.toUpperCase()}&page=${page}&apikey=${process.env.FMP_API_KEY}`
    } else {
      // Allgemeine Abfrage
      apiUrl += `page=${page}&apikey=${process.env.FMP_API_KEY}`
    }
    
    const fetchPage = (url: string) => fetch(url, {
      headers: {
        'User-Agent': 'SuperInvestor-App/1.0'
      },
      next: { revalidate: symbol ? 1800 : 3600 } // Ticker-specific: 30min, General: 1h Cache
    })

    const response = await fetchPage(apiUrl)

    if (!response.ok) {
      throw new Error(`FMP API error: ${response.status}`)
    }

    let data: InsiderTransaction[] = await response.json()

    // Für eine Aktie optional mehrere Seiten zu je 100 Meldungen (pages=2 bis 5):
    // Bei Apple reicht eine Seite wegen der vielen Zuteilungen nur acht Monate zurück.
    const pages = symbol ? Math.min(5, Math.max(1, parseInt(searchParams.get('pages') || '1') || 1)) : 1
    if (pages > 1 && Array.isArray(data) && data.length > 0) {
      const first = parseInt(page) || 0
      const more = await Promise.all(
        Array.from({ length: pages - 1 }, (_, i) =>
          fetchPage(apiUrl.replace(`&page=${page}&`, `&page=${first + i + 1}&`))
            .then(res => (res.ok ? res.json() : []))
            .catch(() => [])
        )
      )
      // Kommt zwischen zwei Abrufen eine Meldung dazu, verschiebt sich der Seitenrand und
      // eine Zeile steht doppelt. Gleiche Zeilen innerhalb einer Seite bleiben (Teilverkäufe).
      const keyOf = (t: any) => [t.link, t.reportingName, t.transactionDate, t.transactionType, t.securitiesTransacted, t.price].join('|')
      const seen = new Set(data.map(keyOf))
      for (const rows of more) {
        if (!Array.isArray(rows)) continue
        const fresh = rows.filter((t: any) => !seen.has(keyOf(t)))
        fresh.forEach((t: any) => seen.add(keyOf(t)))
        data = data.concat(fresh)
      }
    }
    
    // Die Meldungen enthalten Tippfehler der Melder selbst (Jahr 2028 statt 2026).
    // Ein Geschäft kann weder in der Zukunft noch nach seiner eigenen Einreichung
    // liegen; solche Zeilen standen nach Datum sortiert ganz oben.
    const today = new Date().toISOString().slice(0, 10)
    const plausibleDate = (t: any): boolean => {
      const traded = String(t.transactionDate).slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(traded)) return false
      const filed = String(t.filingDate ?? '').slice(0, 10)
      const latest = /^\d{4}-\d{2}-\d{2}$/.test(filed) && filed < today ? filed : today
      return traded <= latest
    }

    // Daten verarbeiten und filtern
    const processedData = data
      .filter((t: any) => t.reportingName && t.transactionDate && (symbol ? t.symbol : true))
      .filter(plausibleDate)
      .sort((a: any, b: any) => 
        new Date(b.transactionDate).getTime() - new Date(a.transactionDate).getTime()
      )
      .slice(0, parseInt(limit))
    
    const cacheTime = symbol ? 1800 : 3600 // Kürzere Cache-Zeit für ticker-spezifische Daten
    
    return NextResponse.json({
      success: true,
      data: processedData,
      meta: {
        page: parseInt(page),
        count: processedData.length,
        symbol: symbol || null,
        timestamp: new Date().toISOString()
      }
    }, {
      headers: {
        'Cache-Control': `public, s-maxage=${cacheTime}, stale-while-revalidate=86400`
      }
    })
    
  } catch (error) {
    console.error('❌ Insider trading API error:', error)
    
    return NextResponse.json({ 
      success: false,
      message: 'Failed to fetch insider trading data',
      error: process.env.NODE_ENV === 'development' ? (error as Error).message : undefined
    }, { 
      status: 500 
    })
  }
}