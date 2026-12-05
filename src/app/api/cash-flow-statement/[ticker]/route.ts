// src/app/api/cash-flow-statement/[ticker]/route.ts
//
// Letzter Jahres-Cashflow in der Kurswährung. FMP liefert ihn in der
// Berichtswährung der Firma (TSM: TWD, Novo Nordisk: DKK, Shell London: USD),
// die Übersicht teilt den Free Cashflow aber durch die Marktkapitalisierung in
// der Kurswährung. Ohne Umrechnung stand bei TSM eine FCF-Rendite von 53 %
// (TWD durch USD), bei Novo Nordisk 16 %, bei Alibaba −24 %.
import { NextResponse } from 'next/server'
import { convertStatementRow, getReportingCurrencyInfo, isForeignReporting } from '@/lib/fmpCurrency'

// Ohne Angabe fror Next 13.5 diese GET-Route samt FMP-Antworten pro Deployment
// ein (Kurs, Kursziele, Surprises blieben auf dem Stand des ersten Aufrufs)
export const revalidate = 900
export async function GET(
  req: Request,
  { params }: { params: { ticker: string } }
) {
  const { ticker } = params
  const apiKey = process.env.FMP_API_KEY

  if (!/^[A-Z0-9.-]{1,10}$/i.test(ticker)) {
    return NextResponse.json({ error: 'Invalid ticker format' }, { status: 400 })
  }

  if (!apiKey) {
    return NextResponse.json(
      { error: 'API key not configured' },
      { status: 500 }
    )
  }

  try {
    const url = `https://financialmodelingprep.com/api/v3/cash-flow-statement/${ticker}?limit=1&apikey=${apiKey}`
    const [response, currencyInfo] = await Promise.all([
      fetch(url),
      getReportingCurrencyInfo(ticker, apiKey).catch(() => null),
    ])

    if (!response.ok) {
      throw new Error(`FMP API error: ${response.status}`)
    }

    const data = await response.json()

    if (!Array.isArray(data) || data.length === 0) {
      return NextResponse.json(data)
    }

    // Die Währung der Zeile selbst entscheidet, nicht die der GuV: so bleibt
    // die Prüfung richtig, falls FMP beide Abschlüsse verschieden kennzeichnet.
    const rowCurrency: string | null = data[0]?.reportedCurrency || currencyInfo?.reportedCurrency || null
    // Fällt der Profil-Abruf aus (FMP-Ratenlimit), gilt für Kürzel ohne
    // Börsenzusatz USD. Sonst verlöre jede US-Aktie in dem Moment die Kennzahl.
    const tradingCurrency = currencyInfo?.tradingCurrency ?? (ticker.includes('.') ? null : 'USD')

    if (!rowCurrency || !tradingCurrency) {
      // Währung nicht feststellbar: Der Abnehmer rechnet Cashflow durch
      // Marktkapitalisierung, eine Rendite in unbekannter Währung wäre geraten.
      console.error(`[CashFlow API] ${ticker}: Währung unbekannt (Bericht ${rowCurrency}, Kurs ${tradingCurrency})`)
      return NextResponse.json({ error: 'Currency unavailable' }, { status: 502 })
    }

    if (rowCurrency === tradingCurrency) {
      return NextResponse.json(data)
    }

    const fx = currencyInfo && isForeignReporting(currencyInfo) && currencyInfo.reportedCurrency === rowCurrency
      ? currencyInfo.fxToTrading
      : null

    if (fx == null) {
      // Lieber keine FCF-Rendite als eine in der falschen Währung
      console.error(`[CashFlow API] ${ticker}: kein FX-Kurs ${rowCurrency}->${tradingCurrency}`)
      return NextResponse.json({ error: 'Exchange rate unavailable' }, { status: 502 })
    }

    return NextResponse.json(data.map((row: Record<string, any>) => convertStatementRow(row, fx, tradingCurrency)))
  } catch (error) {
    console.error(`[CashFlow API] Error for ${ticker}:`, error)
    return NextResponse.json(
      { error: 'Failed to fetch cash flow data' },
      { status: 500 }
    )
  }
}
