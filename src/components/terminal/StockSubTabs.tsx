'use client'

// src/components/terminal/StockSubTabs.tsx
// Zweite Ebene unter den sechs Tab-Gruppen der Aktienseite: die Ansichten der
// gewählten Gruppe. Die Kennungen entsprechen den früheren Tabs, damit die
// Produkt-Tour (data-tour="stock-tab-…") sie weiter findet.

import React, { useEffect, useRef } from 'react'
import Link from 'next/link'

export interface StockSubTabItem {
  id: string
  label: string
  href: string
  active: boolean
}

export default function StockSubTabs({ items }: { items: StockSubTabItem[] }) {
  const activeRef = useRef<HTMLAnchorElement>(null)
  const scrollerRef = useRef<HTMLElement>(null)
  const activeId = items.find(item => item.active)?.id ?? null

  // Aktive Ansicht ins Bild holen. Bewegt nur die Leiste, nie die Seite.
  useEffect(() => {
    const scroller = scrollerRef.current
    const tab = activeRef.current
    if (!scroller || !tab) return
    const left = tab.offsetLeft - (scroller.clientWidth - tab.offsetWidth) / 2
    scroller.scrollLeft = Math.max(0, left)
  }, [activeId])

  return (
    <nav
      ref={scrollerRef}
      aria-label="Ansichten dieses Bereichs"
      className="flex gap-1.5 overflow-x-auto overscroll-x-contain border-t border-theme px-4 py-2 scrollbar-none sm:px-6"
    >
      {items.map(item => (
        <Link
          key={item.id}
          ref={item.active ? activeRef : undefined}
          href={item.href}
          data-tour={`stock-tab-${item.id}`}
          aria-current={item.active ? 'page' : undefined}
          className={`flex h-[26px] flex-none items-center whitespace-nowrap rounded-md border px-2.5 text-xs font-medium transition-colors ${
            item.active
              ? 'border-theme bg-theme-tertiary text-theme-primary'
              : 'border-theme text-theme-muted hover:text-theme-primary'
          }`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  )
}
