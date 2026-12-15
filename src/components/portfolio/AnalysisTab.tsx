// src/components/portfolio/AnalysisTab.tsx
// Premium Portfolio-Analyse: Konzentration, Asset-Klassen, Sektoren, Top/Worst Performer, Währungen.
'use client'

import { detectTickerCurrency } from '@/lib/fmp'
import React, { useMemo } from 'react'
import { type Holding } from '@/hooks/usePortfolio'
import Logo from '@/components/Logo'
import LookthroughSection from '@/components/portfolio/LookthroughSection'
import QuantSection from '@/components/portfolio/QuantSection'
import AllocationBarList, { ALLOCATION_PALETTE } from '@/components/portfolio/AllocationBarList'
import { type UseLookthroughState } from '@/hooks/useLookthrough'
import { isETF, getETFBySymbol } from '@/lib/etfUtils'
import { getSectorFromTicker, translateSector } from '@/utils/sectorUtils'
import { perfColor } from '@/utils/formatters'
import { ArrowTrendingUpIcon, ArrowTrendingDownIcon, ChartPieIcon, GlobeAltIcon } from '@heroicons/react/24/outline'
import Link from 'next/link'
import { formatDecimal } from '@/lib/displayFormat'
import { leaveDepotHref } from '@/lib/siteHosts'

interface AnalysisTabProps {
  holdings: Holding[]
  cashPosition: number
  totalValue: number
  formatCurrency: (amount: number) => string
  formatPercentage: (value: number) => string
  portfolioId?: string
  /** Alle Depot-IDs in der Alle-Depots-Ansicht (für transaktionsbasierte Serien) */
  portfolioIds?: string[]
  /** Vorgeladene Look-Through-Analyse (Workspace lädt sie einmal für alle Tabs) */
  lookthrough?: UseLookthroughState
}

// Währung aus Ticker ableiten: dieselbe Tabelle wie die Bewertung (lib/fmp),
// dazu Hongkong. Vorher fehlten .F und die Regionalbörsen, ein Depot nur mit
// SWF.F stand als "USD 100 %" im Währungs-Exposure.
function detectCurrency(symbol: string): string {
  const s = symbol.toUpperCase()
  const base = detectTickerCurrency(s)
  if (base !== 'USD') return base
  if (s.endsWith('.HK')) return 'HKD'
  return 'USD'
}

// Asset-Klasse ableiten
function detectAssetClass(symbol: string, name: string): 'ETF' | 'Aktie' {
  // "UCITS" auch ohne das Wort ETF im Namen ("Vanguard S&P 500 UCITS Acc")
  const isEtf = isETF(symbol) || /\b(ucits|etf|etfs|index|fund)\b/i.test(name)
  return isEtf ? 'ETF' : 'Aktie'
}

const PALETTE = ALLOCATION_PALETTE

// Wiederverwendbare Aggregations-Liste
function AggregationCard({
  title,
  subtitle,
  items,
  icon,
}: {
  title: string
  subtitle?: string
  items: { label: string; value: number; percent: number; color: string }[]
  icon?: React.ReactNode
}) {
  return (
    <div className="bg-theme-card border border-theme rounded-xl p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-medium text-white flex items-center gap-2">
            {icon}
            {title}
          </h3>
          {subtitle && <p className="text-[11px] text-neutral-500 mt-0.5">{subtitle}</p>}
        </div>
      </div>

      {/* Balken + Liste mit Hover-Sync */}
      <AllocationBarList items={items} />
    </div>
  )
}

export default function AnalysisTab({
  holdings,
  cashPosition,
  totalValue,
  formatCurrency,
  formatPercentage,
  portfolioId,
  portfolioIds,
  lookthrough,
}: AnalysisTabProps) {
  const stockValue = useMemo(() => holdings.reduce((s, h) => s + h.value, 0), [holdings])

  // In der Alle-Depots-Ansicht liefert usePortfolio eine Zeile pro Depot UND
  // Position — für Konzentrationskennzahlen zählt aber die Gesamtposition je
  // Wertpapier (VWCE mit je 30 % in zwei Depots ist EINE 60-%-Position, nicht
  // zwei kleine). Daher vor HHI/Top-N nach Symbol aggregieren.
  const positionsBySymbol = useMemo(() => {
    const map = new Map<string, { symbol: string; value: number }>()
    for (const h of holdings) {
      const existing = map.get(h.symbol)
      if (existing) existing.value += h.value
      else map.set(h.symbol, { symbol: h.symbol, value: h.value })
    }
    return Array.from(map.values())
  }, [holdings])

  // === Konzentration ===
  const concentration = useMemo(() => {
    if (stockValue === 0) return null
    const sorted = [...positionsBySymbol].sort((a, b) => b.value - a.value)
    const top1 = sorted[0]?.value || 0
    const top3 = sorted.slice(0, 3).reduce((s, h) => s + h.value, 0)
    const top5 = sorted.slice(0, 5).reduce((s, h) => s + h.value, 0)
    const top10 = sorted.slice(0, 10).reduce((s, h) => s + h.value, 0)

    // Herfindahl-Index für Diversifikation (0–10000, niedriger = diversifizierter)
    const hhi = sorted.reduce((s, h) => s + Math.pow((h.value / stockValue) * 100, 2), 0)
    // Score 0–100 für UI: ≤1000 = perfekt diversifiziert, ≥5000 = stark konzentriert
    const hhiScore = Math.max(0, Math.min(100, 100 - (hhi - 1000) / 50))
    // Der Index allein übersieht einen einzelnen Klumpen: zehn Aktien mit 29 % in
    // einer Position kamen auf rund 90 von 100 ("gut diversifiziert"), direkt neben
    // der Warnung vor genau dieser Position. Deshalb deckelt die größte Position den
    // Wert: ab 10 % Gewicht 3 Punkte je Prozentpunkt (20 % → höchstens 70, 30 % →
    // höchstens 40). Es zählt der schwächere der beiden Werte.
    const top1Percent = (top1 / stockValue) * 100
    const top1Cap = Math.max(0, Math.min(100, 100 - (top1Percent - 10) * 3))
    const diversificationScore = Math.min(hhiScore, top1Cap)

    return {
      top1Percent,
      cappedByTop1: top1Cap < hhiScore,
      top1Symbol: sorted[0]?.symbol || '',
      top3Percent: (top3 / stockValue) * 100,
      top5Percent: (top5 / stockValue) * 100,
      top10Percent: (top10 / stockValue) * 100,
      hhi,
      diversificationScore,
      totalPositions: positionsBySymbol.length,
    }
  }, [positionsBySymbol, stockValue])

  // === Asset-Klassen-Verteilung ===
  const assetClasses = useMemo(() => {
    if (stockValue === 0 && cashPosition <= 0) return []
    const classes = new Map<string, number>()
    for (const h of holdings) {
      const c = detectAssetClass(h.symbol, h.name)
      classes.set(c, (classes.get(c) || 0) + h.value)
    }
    if (cashPosition > 0) classes.set('Cash', cashPosition)
    const total = stockValue + Math.max(0, cashPosition)

    return Array.from(classes.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, value], i) => ({
        label,
        value,
        percent: (value / total) * 100,
        color: label === 'Cash' ? 'rgb(var(--tw-neutral-600, 82 82 82))' : PALETTE[i % PALETTE.length],
      }))
  }, [holdings, stockValue, cashPosition])

  // === Sektor-Verteilung ===
  const sectors = useMemo(() => {
    if (stockValue === 0) return []
    const map = new Map<string, number>()
    for (const h of holdings) {
      // ETFs erstmal als "ETF" gruppieren — sektoraler Breakdown ist komplex
      let sector: string
      if (detectAssetClass(h.symbol, h.name) === 'ETF') {
        sector = 'ETFs / Fonds'
      } else {
        sector = translateSector(getSectorFromTicker(h.symbol)) || 'Sonstige'
      }
      map.set(sector, (map.get(sector) || 0) + h.value)
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, value], i) => ({
        label,
        value,
        percent: (value / stockValue) * 100,
        color: PALETTE[i % PALETTE.length],
      }))
  }, [holdings, stockValue])

  // === Währungs-Exposure ===
  const currencies = useMemo(() => {
    if (stockValue === 0) return []
    const map = new Map<string, number>()
    for (const h of holdings) {
      const cur = detectCurrency(h.symbol)
      map.set(cur, (map.get(cur) || 0) + h.value)
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, value], i) => ({
        label,
        value,
        percent: (value / stockValue) * 100,
        color: PALETTE[i % PALETTE.length],
      }))
  }, [holdings, stockValue])

  // === Top/Worst Performer ===
  const performers = useMemo(() => {
    const valid = holdings.filter(h => h.purchase_price_display > 0 && h.gain_loss_percent !== undefined)
    const sortedByPct = [...valid].sort((a, b) => b.gain_loss_percent - a.gain_loss_percent)
    const sortedByAbs = [...valid].sort((a, b) => b.gain_loss - a.gain_loss)
    return {
      topPct: sortedByPct.slice(0, 5),
      worstPct: [...sortedByPct].reverse().slice(0, 5),
      // Unter "Gewinner" und "Verluste" in Euro steht nur, was wirklich im Plus
      // oder Minus liegt: ohne Position im Minus standen dort die kleinsten Gewinne.
      topAbs: sortedByAbs.filter(h => h.gain_loss > 0).slice(0, 5),
      worstAbs: [...sortedByAbs].reverse().filter(h => h.gain_loss < 0).slice(0, 5),
    }
  }, [holdings])

  if (holdings.length === 0) {
    return (
      <div className="bg-theme-card border border-theme rounded-xl border-dashed p-12 text-center">
        <ChartPieIcon className="w-8 h-8 text-neutral-700 mx-auto mb-3" />
        <h3 className="text-sm font-semibold text-white mb-1 tracking-tight">Keine Daten für Analyse</h3>
        <p className="text-[12px] text-neutral-500 max-w-sm mx-auto leading-relaxed">
          Sobald du Positionen im Depot hast, erscheinen hier detaillierte Analysen.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Konzentration */}
      {concentration && (
        <div className="bg-theme-card border border-theme rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-sm font-medium text-white">Konzentration & Diversifikation</h3>
            <p className="text-[11px] text-neutral-500 mt-0.5">{concentration.totalPositions} Position{concentration.totalPositions !== 1 ? 'en' : ''} im Depot</p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
              <p className="text-[11px] text-neutral-500 uppercase tracking-wider mb-1">Größte Position</p>
              <p className="text-xl font-semibold text-white tabular-nums">{formatDecimal(concentration.top1Percent, 1)}%</p>
              <p className="text-[11px] text-neutral-500 mt-1 truncate">{concentration.top1Symbol}</p>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
              <p className="text-[11px] text-neutral-500 uppercase tracking-wider mb-1">Top 3</p>
              <p className="text-xl font-semibold text-white tabular-nums">{formatDecimal(concentration.top3Percent, 1)}%</p>
              <p className="text-[11px] text-neutral-500 mt-1">vom Wertpapier-Wert</p>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
              <p className="text-[11px] text-neutral-500 uppercase tracking-wider mb-1">Top 10</p>
              <p className="text-xl font-semibold text-white tabular-nums">{formatDecimal(concentration.top10Percent, 1)}%</p>
              <p className="text-[11px] text-neutral-500 mt-1">vom Wertpapier-Wert</p>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
              <p className="text-[11px] text-neutral-500 uppercase tracking-wider mb-1">Diversifikation</p>
              <p className={`text-xl font-semibold tabular-nums ${
                concentration.diversificationScore >= 70 ? 'text-emerald-400'
                  : concentration.diversificationScore >= 40 ? 'text-amber-400'
                  : 'text-red-400'
              }`}>
                {concentration.diversificationScore.toFixed(0)}<span className="text-sm text-neutral-500">/100</span>
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">
                {concentration.diversificationScore >= 70 ? 'gut diversifiziert'
                  : concentration.diversificationScore >= 40 ? 'mäßig diversifiziert'
                  : 'stark konzentriert'}
                {concentration.cappedByTop1 && concentration.diversificationScore < 70
                  ? ` · größte Position ${formatDecimal(concentration.top1Percent, 1)} %`
                  : ''}
              </p>
            </div>
          </div>

          {/* Erklärung */}
          <p className="text-[11px] text-neutral-500 leading-relaxed">
            Diversifikations-Score basiert auf dem Herfindahl-Hirschman-Index (HHI) der Wertanteile.
            Höher = breiter gestreut, niedriger = konzentriert auf wenige Positionen. Eine einzelne
            Position über 10 % deckelt den Wert zusätzlich: bei 20 % sind höchstens 70 Punkte möglich,
            bei 30 % höchstens 40.
          </p>
        </div>
      )}

      {/* Durchblick: Look-Through-Analyse (ETFs in Einzelaktien zerlegt) */}
      <LookthroughSection holdings={holdings} formatCurrency={formatCurrency} preloaded={lookthrough} />

      {/* Quant-Analysen: Stresstests, Korrelation, Monte-Carlo, Faktoren (Premium) */}
      <QuantSection
        holdings={holdings}
        cashPosition={cashPosition}
        formatCurrency={formatCurrency}
        portfolioId={portfolioId}
        portfolioIds={portfolioIds}
      />

      {/* Asset-Klassen + Währungen nebeneinander */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <AggregationCard
          title="Asset-Klassen"
          subtitle={cashPosition > 0 ? 'Inkl. Cash' : 'Wertpapiere'}
          items={assetClasses}
          icon={<ChartPieIcon className="w-3.5 h-3.5 text-neutral-400" />}
        />
        <AggregationCard
          title="Währungs-Exposure"
          subtitle="Original-Notierungswährung der Wertpapiere"
          items={currencies}
          icon={<GlobeAltIcon className="w-3.5 h-3.5 text-neutral-400" />}
        />
      </div>

      {/* Sektor-Verteilung, nur ohne Durchblick. Der zerlegt ETFs nach Sektoren
          und zeigte daneben andere Zahlen für dasselbe Depot. */}
      {!lookthrough?.loading && !(lookthrough?.result?.sectors.length) && (
        <AggregationCard
          title="Sektor-Verteilung"
          subtitle="Aktien nach Sektor (ETFs werden gruppiert)"
          items={sectors}
        />
      )}

      {/* Top + Worst Performer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Top */}
        <div className="bg-theme-card border border-theme rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-white flex items-center gap-2">
                <ArrowTrendingUpIcon className="w-3.5 h-3.5 text-emerald-400" />
                Top Performer
              </h3>
              <p className="text-[11px] text-neutral-500 mt-0.5">% Kursgewinn</p>
            </div>
          </div>
          <div>
            {performers.topPct.length === 0 ? (
              <p className="px-5 py-6 text-[12px] text-neutral-500 text-center">Keine Daten</p>
            ) : performers.topPct.map(h => (
              <PerformerRow key={h.id} holding={h} formatCurrency={formatCurrency} portfolioId={portfolioId} />
            ))}
          </div>
        </div>

        {/* Worst */}
        <div className="bg-theme-card border border-theme rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.06]">
            <h3 className="text-sm font-medium text-white flex items-center gap-2">
              <ArrowTrendingDownIcon className="w-3.5 h-3.5 text-red-400" />
              Schwächste Performer
            </h3>
            <p className="text-[11px] text-neutral-500 mt-0.5">% Kursverlust / niedrigster Gewinn</p>
          </div>
          <div>
            {performers.worstPct.length === 0 ? (
              <p className="px-5 py-6 text-[12px] text-neutral-500 text-center">Keine Daten</p>
            ) : performers.worstPct.map(h => (
              <PerformerRow key={h.id} holding={h} formatCurrency={formatCurrency} portfolioId={portfolioId} />
            ))}
          </div>
        </div>
      </div>

      {/* Größte Gewinner / Verlierer absolut */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-theme-card border border-theme rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.06]">
            <h3 className="text-sm font-medium text-white">Größte Gewinner (€)</h3>
            <p className="text-[11px] text-neutral-500 mt-0.5">Absoluter Kursgewinn in EUR</p>
          </div>
          <div>
            {performers.topAbs.length === 0 ? (
              <p className="px-5 py-6 text-[12px] text-neutral-500 text-center">Keine Position im Plus</p>
            ) : performers.topAbs.map(h => (
              <PerformerRow key={h.id} holding={h} formatCurrency={formatCurrency} mode="abs" portfolioId={portfolioId} />
            ))}
          </div>
        </div>

        <div className="bg-theme-card border border-theme rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.06]">
            <h3 className="text-sm font-medium text-white">Größte Verluste (€)</h3>
            <p className="text-[11px] text-neutral-500 mt-0.5">Absoluter Kursverlust in EUR</p>
          </div>
          <div>
            {performers.worstAbs.length === 0 ? (
              <p className="px-5 py-6 text-[12px] text-neutral-500 text-center">Keine Position im Minus</p>
            ) : performers.worstAbs.map(h => (
              <PerformerRow key={h.id} holding={h} formatCurrency={formatCurrency} mode="abs" portfolioId={portfolioId} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// =====================================================
// PerformerRow — gemeinsame Zeile für Performer-Listen
// =====================================================
function PerformerRow({
  holding,
  formatCurrency,
  mode = 'pct',
  portfolioId,
}: {
  holding: Holding
  formatCurrency: (n: number) => string
  mode?: 'pct' | 'abs'
  portfolioId?: string
}) {
  const etfInfo = getETFBySymbol(holding.symbol)
  const displayName = etfInfo?.name || holding.name || holding.symbol
  const href = portfolioId
    ? `/analyse/portfolio/stocks/${holding.symbol.toLowerCase()}?portfolioId=${portfolioId}`
    : leaveDepotHref(`/analyse/stocks/${holding.symbol.toLowerCase()}`)

  return (
    <Link
      href={href}
      className="flex items-center justify-between px-5 py-2.5 border-b border-white/[0.05] last:border-b-0 hover:bg-white/[0.04] transition-colors"
    >
      <div className="flex items-center gap-3 min-w-0">
        <Logo ticker={holding.symbol} alt={holding.symbol} className="w-7 h-7 flex-shrink-0" padding="none" />
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-white truncate">{displayName}</p>
          <p className="text-[11px] text-neutral-500 truncate">{holding.symbol}</p>
        </div>
      </div>
      <div className="text-right flex-shrink-0 ml-3">
        {mode === 'pct' ? (
          <>
            <p className={`text-[13px] font-semibold tabular-nums ${perfColor(holding.gain_loss_percent)}`}>
              {holding.gain_loss_percent >= 0 ? '+' : ''}{formatDecimal(holding.gain_loss_percent, 1)}%
            </p>
            <p className={`text-[11px] tabular-nums ${perfColor(holding.gain_loss)}`}>
              {holding.gain_loss >= 0 ? '+' : ''}{formatCurrency(holding.gain_loss)}
            </p>
          </>
        ) : (
          <>
            <p className={`text-[13px] font-semibold tabular-nums ${perfColor(holding.gain_loss)}`}>
              {holding.gain_loss >= 0 ? '+' : ''}{formatCurrency(holding.gain_loss)}
            </p>
            <p className={`text-[11px] tabular-nums ${perfColor(holding.gain_loss_percent)}`}>
              {holding.gain_loss_percent >= 0 ? '+' : ''}{formatDecimal(holding.gain_loss_percent, 1)}%
            </p>
          </>
        )}
      </div>
    </Link>
  )
}
