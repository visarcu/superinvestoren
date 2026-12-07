// src/components/portfolio/DepotThemeToggle.tsx
// Umschalter zwischen dunklem und hellem Design des Depots: als Knopf für die
// Kopfzeile und als Zeile mit zwei Feldern für das Kontomenü (dort auch am Handy).
'use client'

import React from 'react'
import { MoonIcon, SunIcon } from '@heroicons/react/24/outline'
import { useDepotTheme, type DepotTheme } from '@/lib/depotTheme'

/** Ein Klick wechselt das Design. Das Symbol zeigt, wohin es geht. */
export function DepotThemeButton({ className = '' }: { className?: string }) {
  const { isLight, toggleTheme } = useDepotTheme()
  const label = isLight ? 'Dunkles Design' : 'Helles Design'
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.06] hover:text-white ${className}`}
    >
      {isLight ? <MoonIcon className="h-4 w-4" /> : <SunIcon className="h-4 w-4" />}
    </button>
  )
}

const OPTIONS: { value: DepotTheme; label: string; Icon: typeof SunIcon }[] = [
  { value: 'dark', label: 'Dunkel', Icon: MoonIcon },
  { value: 'light', label: 'Hell', Icon: SunIcon },
]

/** Zeile "Design" mit beiden Möglichkeiten nebeneinander */
export function DepotThemeSwitch() {
  const { theme, setTheme } = useDepotTheme()
  return (
    <div className="flex items-center justify-between gap-3 px-2.5 py-1.5">
      <span className="text-[13px] font-medium text-theme-secondary">Design</span>
      <div role="radiogroup" aria-label="Design" className="flex rounded-lg border border-theme bg-theme-secondary p-0.5">
        {OPTIONS.map(({ value, label, Icon }) => {
          const active = theme === value
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setTheme(value)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium transition-colors ${
                active ? 'bg-theme-card text-theme-primary shadow-sm' : 'text-neutral-500 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
