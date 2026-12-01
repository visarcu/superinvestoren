// src/components/stock/StockSignature.tsx
// Das Erkennungsmerkmal der Aktienseite in einer Karte: links der Kurschart
// mit den drei Spuren, rechts dieselben Meldungen als Text. Hält die Auswahl
// (Quartal oder Tage) und gleicht die Höhe des Charts an die Spalte an.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { CongressEvent, InsiderEvent, SmartMoneyEvent } from '@/lib/smartMoney.types'
import StockPriceChart from './StockPriceChart'
import SmartMoneyRail from './SmartMoneyRail'
import { isoToDay } from './format'
import { buildSmartMoneyModel, EMPTY_SELECTION, type SmartSelection } from './smartMoneyModel'
import './stock.css'

interface Props {
  ticker: string
  companyName?: string | null
  history: Array<{ date: string; close: number }>
  livePrice?: number | null
  previousClose?: number | null
  week52High?: number | null
  week52Low?: number | null
  ipoYear?: string | null
  smartMoneyEvents: SmartMoneyEvent[]
  insiderEvents: InsiderEvent[]
  congressEvents: CongressEvent[]
}

// Innenabstand der Spalte oben und unten (siehe .st-rail in stock.css)
const RAIL_PADDING = 26

export default function StockSignature({
  ticker, companyName, history, livePrice, previousClose, week52High, week52Low, ipoYear,
  smartMoneyEvents, insiderEvents, congressEvents,
}: Props) {
  const model = useMemo(
    () => buildSmartMoneyModel(smartMoneyEvents, insiderEvents, congressEvents),
    [smartMoneyEvents, insiderEvents, congressEvents],
  )
  const [selection, setSelection] = useState<SmartSelection>(EMPTY_SELECTION)
  const [matchHeight, setMatchHeight] = useState<number | null>(null)
  const railRef = useRef<HTMLElement>(null)
  const railInnerRef = useRef<HTMLDivElement>(null)
  const selectionRef = useRef(selection)
  selectionRef.current = selection

  useEffect(() => setSelection(EMPTY_SELECTION), [ticker])

  const lastDay = useMemo(() => {
    let latest = ''
    for (const point of history) if (point.date > latest) latest = point.date
    return latest ? isoToDay(latest) : Math.floor(Date.now() / 86_400_000)
  }, [history])

  // Steht die Spalte neben dem Chart, bekommt der Chart ihre Höhe. Mit einer
  // Auswahl zeigt die Spalte weniger Zeilen; die Höhe bleibt dann stehen.
  useEffect(() => {
    const rail = railRef.current
    const inner = railInnerRef.current
    if (!rail || !inner || !rail.parentElement) return
    const parent = rail.parentElement
    const measure = () => {
      const beside = rail.getBoundingClientRect().left - parent.getBoundingClientRect().left > parent.clientWidth * 0.4
      if (!beside) { setMatchHeight(null); return }
      const picked = selectionRef.current.sup || selectionRef.current.ins || selectionRef.current.con
      setMatchHeight(current => (picked && current ? current : inner.offsetHeight + RAIL_PADDING))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(rail.parentElement)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [model])

  return (
    <div className="st-cq">
      <section className="st-card st-sig" aria-label="Kursverlauf mit Käufen und Verkäufen">
        <StockPriceChart
          ticker={ticker}
          companyName={companyName}
          data={history}
          livePrice={livePrice}
          previousClose={previousClose}
          week52High={week52High}
          week52Low={week52Low}
          ipoYear={ipoYear}
          model={model}
          selection={selection}
          onSelect={setSelection}
          matchHeight={matchHeight}
        />
        <aside ref={railRef} className="st-rail" aria-label="Wer kauft, wer verkauft">
          <SmartMoneyRail
            ticker={ticker}
            model={model}
            selection={selection}
            onSelect={setSelection}
            lastDay={lastDay}
            innerRef={railInnerRef}
          />
        </aside>
      </section>
    </div>
  )
}
