// src/components/stock/StockOwnershipClient.tsx
// Ansicht "Eigentümer" im Tab Investoren: wie viel der Aktie Institutionen
// laut ihren 13F-Meldungen halten und wer die größten sind.
//
// Oben vier Werte, darunter die Aufteilung als Balken (zehn größte, übrige
// Institutionen, nicht gemeldet) und die zehn größten Institutionen mit ihrem
// Anteil. Die frühere Einteilung nach Art der Institution (Fonds, ETFs,
// Pensionskassen) fällt weg: sie wurde aus dem Namen geraten und war oft falsch.
// Daten: /api/ownership/[ticker] (FMP). Ohne Premium: die drei größten.
'use client'

import React, { useEffect, useState } from 'react'
import { PremiumLink } from './Legend'
import { big, dateDE, integer, pct } from './format'
import { fetchJson, KpiStrip, NoticeCard, SectionHead, type Tile } from './InvestorParts'
import { usePremium } from './usePremium'
import './stock.css'

const FREE_ROWS = 3

interface Holder { holder: string; sharesNumber: number; percentage: number }

interface Ownership {
  topInstitutional: Holder[]
  holderCount: number
  reportDate: string | null
  totalInstitutionalShares: number
  outstandingShares: number
  freeFloat: number | null
  floatShares: number | null
  summary: { institutionalPercentage: number; publicPercentage: number }
}

/** Rechtsformen und Kürzel, die groß oder mit Punkt stehen bleiben */
const KEEP: Record<string, string> = {
  LLC: 'LLC', LP: 'LP', LLP: 'LLP', NA: 'N.A.', 'N.A.': 'N.A.', PLC: 'plc', AG: 'AG', SA: 'SA', NV: 'NV', AB: 'AB', ASA: 'ASA', SE: 'SE',
  INC: 'Inc.', 'INC.': 'Inc.', CORP: 'Corp.', 'CORP.': 'Corp.', CO: 'Co.', 'CO.': 'Co.', LTD: 'Ltd.', 'LTD.': 'Ltd.', GROUP: 'Group',
  FMR: 'FMR', UBS: 'UBS', BNY: 'BNY', TIAA: 'TIAA', 'T.': 'T.', JPMORGAN: 'JPMorgan', BLACKROCK: 'BlackRock', 'JP': 'JP',
}

/** "VANGUARD CAPITAL MANAGEMENT LLC" wird "Vanguard Capital Management LLC"; gemischte Schreibweise bleibt */
function holderName(raw: string): string {
  const name = raw.trim()
  if (name !== name.toUpperCase()) return name
  return name
    .split(/\s+/)
    .map(word => {
      const plain = word.replace(/,$/, '')
      const comma = word.endsWith(',') ? ',' : ''
      if (KEEP[plain]) return KEEP[plain] + comma
      if (plain === '&' || /\d/.test(plain)) return word
      return plain.charAt(0) + plain.slice(1).toLowerCase() + comma
    })
    .join(' ')
}

export default function StockOwnershipClient({ ticker }: { ticker: string }) {
  const { isPremium, loading: premiumLoading } = usePremium()
  const [data, setData] = useState<Ownership | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setData(null)
    fetchJson(`/api/ownership/${encodeURIComponent(ticker)}`)
      .then(json => { if (!cancelled) setData(json?.success && json.data ? json.data : null) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [ticker])

  const head = (
    <SectionHead
      title="Eigentümer"
      caption={data?.reportDate ? `Wem ${ticker} gehört, laut den 13F-Meldungen der Institutionen zum ${dateDE(data.reportDate)}` : `Wem ${ticker} gehört, laut den 13F-Meldungen der Institutionen`}
    />
  )

  if (loading || premiumLoading) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard tall>Eigentümer laden</NoticeCard>
      </div>
    )
  }
  if (!data || !data.holderCount || !data.topInstitutional.length) {
    return (
      <div className="stock-ui st-cq flex flex-col gap-3">
        {head}
        <NoticeCard>
          {data
            ? `Für ${ticker} liegen keine 13F-Meldungen von Institutionen vor. Die Meldepflicht gilt nur für Aktien, die an US-Börsen gehandelt werden.`
            : `Die Eigentümer von ${ticker} konnten nicht geladen werden. Bitte versuche es später noch einmal.`}
        </NoticeCard>
      </div>
    )
  }

  const institutional = Math.min(100, data.summary.institutionalPercentage)
  const rest = Math.max(0, 100 - institutional)
  const top = data.topInstitutional.slice(0, 10)
  const topShare = Math.min(institutional, top.reduce((s, h) => s + h.percentage, 0))
  const otherInstitutions = Math.max(0, institutional - topShare)
  const topShares = top.reduce((s, h) => s + h.sharesNumber, 0)
  const capped = data.summary.institutionalPercentage > 100

  const tiles: Tile[] = [
    { label: 'Institutionen', value: pct(institutional, 1), sub: `${integer(data.holderCount)} melden eine Position` },
    { label: 'Nicht gemeldet', value: pct(rest, 1), sub: 'Privatanleger, Insider und andere' },
    { label: 'Zehn größte', value: pct(topShare, 1), sub: `zusammen ${big(topShares, 'Aktien')}` },
    {
      label: 'Aktien im Umlauf',
      value: big(data.outstandingShares, 'Stück'),
      sub: data.freeFloat != null ? `Streubesitz ${pct(data.freeFloat, 1)}` : data.reportDate ? `Stichtag ${dateDE(data.reportDate)}` : 'laut Unternehmen',
    },
  ]

  const parts = [
    { label: 'Zehn größte Institutionen', value: topShare, color: 'var(--st-a)' },
    { label: 'Übrige Institutionen', value: otherInstitutions, color: 'var(--st-b)' },
    { label: 'Nicht gemeldet', value: rest, color: 'var(--st-grid)' },
  ]
  const maxTop = Math.max(0.0001, ...top.map(h => h.percentage))
  const visible = isPremium ? top : top.slice(0, FREE_ROWS)

  return (
    <div className="stock-ui st-cq flex flex-col gap-3">
      {head}
      <KpiStrip tiles={tiles} label="Eigentümer in Kürze" />

      <div className="st-pair">
        <section className="st-card st-mcard">
          <h3 className="st-mtitle">Aufteilung der Aktien</h3>
          <div className="st-mval">
            <b className="st-num"><span className="st-pre">Bei Institutionen</span>{pct(institutional, 1)}</b>
            <span className="st-delta">der Aktien im Umlauf</span>
          </div>
          <div className="mt-3 flex h-3.5 w-full overflow-hidden rounded-[3px]" role="img" aria-label={parts.map(p => `${p.label} ${pct(p.value, 1)}`).join(', ')}>
            {parts.filter(p => p.value > 0).map((p, i) => (
              <span key={p.label} style={{ width: `${p.value}%`, background: p.color, marginLeft: i ? 2 : 0 }} />
            ))}
          </div>
          <div className="st-wlist mt-2">
            {parts.map(p => (
              <div key={p.label} className="st-wrow !grid-cols-[auto_minmax(0,1fr)_auto] items-center">
                <span className="mr-2 inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: p.color }} />
                <span className="st-wn">{p.label}</span>
                <span className="st-wv st-num">{pct(p.value, 1)}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-theme-muted">
            {capped
              ? 'Die gemeldeten Anteile ergeben zusammen mehr als 100 %, etwa weil Aktien verliehen und doppelt gemeldet werden. Angezeigt sind höchstens 100 %.'
              : 'Fonds zählen bei ihrer Gesellschaft, etwa die Fonds von Vanguard. Nicht gemeldet ist, wer keine 13F-Pflicht hat: Privatanleger, Insider, kleinere Häuser und viele ausländische Anleger.'}
          </p>
        </section>

        <section className="st-card st-mcard">
          <h3 className="st-mtitle">Größte Institutionen</h3>
          <div className="st-mval">
            <b className="st-num"><span className="st-pre">Größter Anteil</span>{pct(top[0].percentage, 2)}</b>
            <span className="st-delta">{holderName(top[0].holder)}</span>
          </div>
          <div className="st-wlist mt-1">
            {visible.map((h, index) => (
              <div key={h.holder} className="st-wrow">
                <span className="st-wn">
                  <span className="st-num mr-2 text-theme-muted">{index + 1}</span>{holderName(h.holder)}
                  <small className="st-num">{big(h.sharesNumber, 'Aktien')}</small>
                </span>
                <span className="st-wv st-num">{pct(h.percentage, 2)}</span>
                <i style={{ width: `${(h.percentage / maxTop) * 100}%` }} />
              </div>
            ))}
          </div>
          {!isPremium && top.length > FREE_ROWS && (
            <p className="mt-3 text-[11.5px] text-theme-muted">
              <PremiumLink>Platz {FREE_ROWS + 1} bis {top.length} mit Premium</PremiumLink>
            </p>
          )}
        </section>
      </div>

      <p className="text-xs leading-relaxed text-theme-muted">
        Institutionen mit mehr als 100 Mio. $ in US-Aktien melden ihren Bestand vierteljährlich bis 45 Tage nach Quartalsende bei der SEC (Formular 13F). Die Anteile beziehen sich auf die Aktien im Umlauf und zeigen den Stand am Quartalsende.
        {' '}Quelle: SEC über Financial Modeling Prep.
      </p>
    </div>
  )
}
