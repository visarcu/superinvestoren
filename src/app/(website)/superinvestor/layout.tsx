// app/superinvestor/layout.tsx
import type { CSSProperties } from 'react'
import SuperinvestorSidebar from '@/components/SuperinvestorSidebar'
import SuperinvestorNavbar from '@/components/SuperinvestorNavbar'
import { landingFontVars } from '@/components/landing/landingFonts'

// Der Bereich trägt die Farben der Startseite (warmes Fast-Schwarz statt des kühlen
// Terminal-Tons). Die Theme-Variablen aus globals.css werden dafür hier überschrieben,
// alle Unterseiten mit bg-theme-*, text-theme-* und border-theme-* ziehen damit nach.
const PALETTE = {
  '--color-bg-primary': '#0D0E0C',
  '--color-bg-card': '#131512',
  '--color-bg-hover': '#1A1C18',
  '--color-bg-secondary': '#1A1C18',
  '--color-bg-tertiary': '#23261F',
  '--color-bg-input': '#131512',
  '--color-bg-elevated': '#1A1C18',
  '--color-text-primary': '#ECEDE8',
  '--color-text-secondary': '#B4B6AE',
  '--color-text-muted': '#8E9088',
  '--color-text-faint': '#4B4D46',
  '--color-border': '#262923',
  '--color-border-light': '#1F211D',
} as CSSProperties

export default function SuperinvestorLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    // landingFontVars: Überschriften-Schrift und Zahlen-Schrift der Startseite (--font-display, --font-mono)
    <div className={`${landingFontVars} min-h-screen bg-[#0D0E0C]`} style={PALETTE}>
      {/* Sidebar */}
      <SuperinvestorSidebar />

      {/* Top Navbar - offset by sidebar width on desktop */}
      <SuperinvestorNavbar />

      {/* Main Content - offset by sidebar width on desktop, and navbar height */}
      <main className="lg:ml-60">
        {children}
      </main>
    </div>
  )
}
