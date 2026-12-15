// src/components/Logo.tsx
'use client'
import Image from 'next/image'
import { useState } from 'react'
import { getETFBySymbol } from '@/lib/etfUtils'

// Logo.dev API Token (public key - safe to expose in client)
const LOGO_DEV_TOKEN = process.env.NEXT_PUBLIC_LOGO_DEV_TOKEN || ''

type LogoProps = {
  src?: string
  ticker?: string
  alt: string
  className?: string
  padding?: 'none' | 'small' | 'medium' // kept for backwards compatibility
  /**
   * 'icon': quadratisches Bildzeichen (lokale .png) statt der breiten Wortmarke
   * (.svg). Für kleine Kacheln und Listen, in denen die Wortmarke winzig wird.
   */
  variant?: 'default' | 'icon'
}

// Lokale Logos für häufig verwendete Ticker (Performance), getrennt nach der
// Datei, die in public/logos wirklich liegt. Vorher wurde für alle ".svg"
// angefragt; bei den Kürzeln, die es nur als ".png" gibt (ORCL, CRM, ADBE, ...),
// lieferte das erst einen 404 und dann das Ausweichbild.
// Wortmarken (.svg):
const LOCAL_SVG_LOGOS = new Set([
  'AAPL', 'MSFT', 'GOOGL', 'GOOG', 'AMZN', 'TSLA', 'META', 'NVDA',
  'V', 'MA', 'CVX', 'BAC', 'KO', 'DIS', 'NKE', 'NFLX', 'AMD'
])
// Einfarbig schwarze Zeichen ohne eigenen Hintergrund: auf dunklem Grund waren sie
// unsichtbar (Apple im Depot). Sie bekommen eine helle Kachel wie die Logos von logo.dev.
const DARK_ON_TRANSPARENT_SVG_LOGOS = new Set(['AAPL', 'AMD', 'MA', 'TSLA', 'V', 'NKE'])
// Quadratische Bildzeichen (.png):
const LOCAL_PNG_LOGOS = new Set([
  'AAPL', 'MSFT', 'GOOGL', 'GOOG', 'AMZN', 'TSLA', 'META', 'NVDA',
  'BRK.B', 'JNJ', 'V', 'WMT', 'JPM', 'MA', 'PG', 'HD', 'CVX',
  'LLY', 'ABBV', 'BAC', 'KO', 'PEP', 'TMO', 'COST', 'AVGO', 'DIS', 'ABT',
  'VZ', 'ADBE', 'CMCSA', 'DHR', 'NKE', 'TXN', 'ORCL', 'NEE', 'XOM', 'NFLX',
  'CRM', 'WFC', 'RTX', 'UPS', 'INTU', 'IBM', 'AMD', 'QCOM', 'CAT', 'GS'
])

const ETF_ISSUER_DOMAINS: Record<string, string> = {
  amundi: 'amundietf.com',
  ark: 'ark-funds.com',
  fidelity: 'fidelity.com',
  globalx: 'globalxetfs.com',
  hsbc: 'hsbc.com',
  invesco: 'invesco.com',
  ishares: 'ishares.com',
  lyxor: 'amundietf.com',
  schwab: 'schwabassetmanagement.com',
  spdr: 'ssga.com',
  state_street: 'ssga.com',
  united_states_commodity_funds: 'uscfinvestments.com',
  vaneck: 'vaneck.com',
  vanguard: 'vanguard.com',
  xtrackers: 'xtrackers.com',
}

const normalizeIssuerKey = (issuer: string): string => {
  return issuer
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

// Konsistente Farbe basierend auf Ticker
const getTickerColor = (ticker: string): string => {
  const colors = [
    'bg-blue-600', 'bg-emerald-600', 'bg-violet-600', 'bg-amber-600',
    'bg-rose-600', 'bg-cyan-600', 'bg-indigo-600', 'bg-teal-600',
    'bg-orange-600', 'bg-pink-600', 'bg-lime-600', 'bg-sky-600'
  ]
  let hash = 0
  for (let i = 0; i < ticker.length; i++) {
    hash = ticker.charCodeAt(i) + ((hash << 5) - hash)
  }
  return colors[Math.abs(hash) % colors.length]
}

export default function Logo({
  src,
  ticker,
  alt,
  className,
  padding: _padding, // Accepted but ignored - kept for backwards compatibility
  variant = 'default',
}: LogoProps) {
  const [fallbackStage, setFallbackStage] = useState(0)

  const upperTicker = ticker?.toUpperCase()
  const etfInfo = upperTicker ? getETFBySymbol(upperTicker) : undefined
  const etfIssuerDomain = etfInfo?.issuer
    ? ETF_ISSUER_DOMAINS[normalizeIssuerKey(etfInfo.issuer)]
    : undefined

  // Smart Logo URL mit Fallback-Kette
  const getLogoUrl = (): string | null => {
    if (src) return src
    if (!upperTicker) return '/logos/default.svg'

    switch (fallbackStage) {
      case 0:
        // 1. Lokales Logo falls vorhanden
        if (variant === 'icon' && LOCAL_PNG_LOGOS.has(upperTicker)) {
          return `/logos/${upperTicker.toLowerCase()}.png`
        }
        if (LOCAL_SVG_LOGOS.has(upperTicker)) {
          return `/logos/${upperTicker.toLowerCase()}.svg`
        }
        if (LOCAL_PNG_LOGOS.has(upperTicker)) {
          return `/logos/${upperTicker.toLowerCase()}.png`
        }
        // 2. ETF-Anbieterlogo: Vanguard, Invesco, iShares, Xtrackers, ...
        if (etfIssuerDomain && LOGO_DEV_TOKEN) {
          return `https://img.logo.dev/${etfIssuerDomain}?token=${LOGO_DEV_TOKEN}`
        }
        // 3. Logo.dev API (beste Abdeckung)
        if (LOGO_DEV_TOKEN) {
          return `https://img.logo.dev/ticker/${upperTicker}?token=${LOGO_DEV_TOKEN}`
        }
        // Fallback zu FMP wenn kein Token
        return `https://financialmodelingprep.com/image-stock/${upperTicker}.png`
      case 1:
        // Fallback: FMP
        return `https://financialmodelingprep.com/image-stock/${upperTicker}.png`
      default:
        return null
    }
  }

  const getInitials = () => {
    if (!upperTicker) return '?'
    return upperTicker.substring(0, 2)
  }

  const logoUrl = getLogoUrl()
  const needsLightTile =
    !!upperTicker &&
    DARK_ON_TRANSPARENT_SVG_LOGOS.has(upperTicker) &&
    logoUrl === `/logos/${upperTicker.toLowerCase()}.svg`

  // Initialen als finaler Fallback
  if (!logoUrl && upperTicker) {
    return (
      <div
        className={`
          relative
          rounded-lg
          overflow-hidden
          ${getTickerColor(upperTicker)}
          flex items-center justify-center
          ${className ?? ''}
        `}
      >
        <span className="text-white font-bold" style={{ fontSize: '0.4em' }}>
          {getInitials()}
        </span>
      </div>
    )
  }

  return (
    <div
      className={`
        relative
        overflow-hidden
        ${needsLightTile ? 'rounded-md bg-white' : ''}
        ${className ?? ''}
      `}
    >
      <Image
        src={logoUrl || '/logos/default.svg'}
        alt={alt}
        fill
        className={needsLightTile ? 'object-contain p-[14%]' : 'object-contain'}
        onError={() => setFallbackStage(prev => prev + 1)}
        unoptimized={!logoUrl?.startsWith('/')}
      />
    </div>
  )
}
