// src/components/stock/FloatingTip.tsx
// Schwebender Hinweis am Zeiger. Hängt am body, weil Kästen mit
// container-type sonst zum Bezug für position: fixed werden.
'use client'

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './stock.css'

export default function FloatingTip({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const box = node.getBoundingClientRect()
    let left = x + 14
    if (left + box.width > window.innerWidth - 8) left = x - box.width - 14
    left = Math.max(8, Math.min(left, Math.max(8, window.innerWidth - box.width - 8)))
    let top = y - box.height - 12
    if (top < 8) top = y + 16
    node.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
  })

  if (!mounted) return null
  return createPortal(<div ref={ref} className="stock-ui st-tip">{children}</div>, document.body)
}
