'use client'

// src/components/terminal/StockTabBar.tsx
// Tab-Leiste im Kopf der Aktienseite. Alle Tabs stehen einzeilig; passen sie
// nicht in die Breite, lässt sich die Leiste waagerecht wischen oder scrollen.
// Der aktive Tab wird ins Bild geholt. Die Pfeile erscheinen nur, wenn auf der
// jeweiligen Seite Tabs verdeckt sind (ab Tablet-Breite). Am Handy wird gewischt,
// dort zeigt ein Verlauf am Rand, dass weitere Tabs folgen.

import React, { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronLeftIcon, ChevronRightIcon, SparklesIcon } from '@heroicons/react/24/outline'

export interface StockTabItem {
  id: string
  label: string
  href: string
  active: boolean
  /** Premium-Tab für Nutzer ohne Premium */
  locked?: boolean
}

interface StockTabBarProps {
  tabs: StockTabItem[]
  /** Steht rechts neben der Leiste und scrollt nicht mit (z. B. Upgrade-Knopf) */
  trailing?: React.ReactNode
}

export default function StockTabBar({ tabs, trailing }: StockTabBarProps) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLElement>(null)
  const activeRef = useRef<HTMLAnchorElement>(null)
  const [hidden, setHidden] = useState({ left: false, right: false })

  const updateHidden = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const max = scroller.scrollWidth - scroller.clientWidth
    const next = { left: scroller.scrollLeft > 2, right: scroller.scrollLeft < max - 2 }
    setHidden(current => (current.left === next.left && current.right === next.right ? current : next))
  }, [])

  // Aktiven Tab mittig ins Bild holen. Bewegt nur die Leiste, nie die Seite.
  const centerActive = useCallback(() => {
    const scroller = scrollerRef.current
    const tab = activeRef.current
    if (!scroller || !tab) return
    const scrollerBox = scroller.getBoundingClientRect()
    const tabBox = tab.getBoundingClientRect()
    const tabLeft = tabBox.left - scrollerBox.left + scroller.scrollLeft
    const target = tabLeft - (scroller.clientWidth - tabBox.width) / 2
    const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
    scroller.scrollLeft = Math.max(0, Math.min(target, max))
  }, [])

  const activeId = tabs.find(tab => tab.active)?.id ?? null

  useEffect(() => {
    centerActive()
    updateHidden()
  }, [activeId, centerActive, updateHidden])

  // Breite ändert sich (Fenster, Seitenleiste, nachgeladene Schrift): neu ausrichten
  useEffect(() => {
    const scroller = scrollerRef.current
    const list = listRef.current
    if (!scroller || !list) return
    const observer = new ResizeObserver(() => {
      centerActive()
      updateHidden()
    })
    observer.observe(scroller)
    observer.observe(list)
    return () => observer.disconnect()
  }, [centerActive, updateHidden])

  const page = (direction: 1 | -1) => {
    const scroller = scrollerRef.current
    if (!scroller) return
    scroller.scrollBy({ left: direction * Math.round(scroller.clientWidth * 0.6), behavior: 'smooth' })
  }

  const arrowClass =
    'absolute inset-y-0 z-10 hidden w-8 items-center justify-center text-theme-muted transition-colors hover:text-theme-primary sm:flex'

  return (
    <div className="flex items-center gap-3 px-4 sm:px-6">
      <div className="relative min-w-0 flex-1">
        {hidden.left && (
          <button
            type="button"
            onClick={() => page(-1)}
            aria-label="Weitere Tabs links zeigen"
            className={`${arrowClass} left-0`}
            style={{ backgroundColor: 'var(--color-bg-primary)' }}
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </button>
        )}

        {/* st-tabs (stock.css): Ab 640 px steht die Seitenleiste daneben. Reicht die
            eigene Breite dann nicht für die Desktop-Abstände, verteilen sich die Tabs
            wie am Handy über die Breite. */}
        <div
          ref={scrollerRef}
          onScroll={updateHidden}
          className="st-tabs overflow-x-auto overscroll-x-contain scrollbar-none"
        >
          {/* Mit den Quartalszahlen sind es sieben Tabs, die am Handy nicht nebeneinander
              passen (bei lesbarer Schrift 527 px). Die Leiste behält dort deshalb feste
              Schrift und Abstände und lässt sich wischen, statt alles zusammenzudrücken.
              Ein angeschnittener Tab und der Verlauf am Rand zeigen, dass es weitergeht. */}
          <nav ref={listRef} className="flex w-max min-w-full items-center justify-between gap-4 sm:justify-start sm:gap-0" aria-label="Bereiche der Aktie">
            {tabs.map(tab => (
              <Link
                key={tab.id}
                ref={tab.active ? activeRef : undefined}
                href={tab.href}
                data-tour={`stock-tab-${tab.id}`}
                aria-current={tab.active ? 'page' : undefined}
                style={{ fontFamily: 'var(--font-display, inherit), inherit' }}
                className={`
                  flex-shrink-0 whitespace-nowrap text-[13px] font-medium transition-colors sm:pr-[22px] sm:text-[13.5px]
                  ${tab.active
                    ? 'text-theme-primary'
                    : tab.locked
                      ? 'text-theme-muted/60 hover:text-yellow-400'
                      : 'text-theme-secondary hover:text-theme-primary'
                  }
                `}
              >
                <span className="relative flex h-10 items-center gap-1.5">
                  {tab.label}
                  {tab.locked && <SparklesIcon className="h-3 w-3 text-yellow-400" />}
                  {tab.active && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--color-text-primary)]" />}
                </span>
              </Link>
            ))}
          </nav>
        </div>

        {/* Am Handy gibt es keine Pfeile: Ein Verlauf am Rand zeigt verdeckte Tabs an */}
        {hidden.left && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-7 sm:hidden"
            style={{ background: 'linear-gradient(to right, var(--color-bg-primary), transparent)' }}
          />
        )}
        {hidden.right && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-7 sm:hidden"
            style={{ background: 'linear-gradient(to left, var(--color-bg-primary), transparent)' }}
          />
        )}

        {hidden.right && (
          <button
            type="button"
            onClick={() => page(1)}
            aria-label="Weitere Tabs rechts zeigen"
            className={`${arrowClass} right-0`}
            style={{ backgroundColor: 'var(--color-bg-primary)' }}
          >
            <ChevronRightIcon className="h-4 w-4" />
          </button>
        )}
      </div>

      {trailing}
    </div>
  )
}
