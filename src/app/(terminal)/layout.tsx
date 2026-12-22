// src/app/(terminal)/layout.tsx - FISCAL.AI STYLE COLLAPSED SIDEBAR
'use client'

import { hasPremiumAccess } from '@/lib/premiumAccess'
import React, { ReactNode, useState, useEffect, useRef, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import {
  ChartBarIcon,
  BookmarkIcon,
  CalendarIcon,
  MagnifyingGlassIcon,
  BriefcaseIcon,
  SparklesIcon,
  UserCircleIcon,
  Cog6ToothIcon,
  EnvelopeIcon,
  ChevronRightIcon,
  XMarkIcon,
  SunIcon,
  MoonIcon,
  HomeIcon,
  AcademicCapIcon,
  EyeIcon,
  CurrencyDollarIcon,
  CalculatorIcon,
  BeakerIcon,
  BellIcon,
  FunnelIcon,
} from '@heroicons/react/24/outline'
import { useTheme } from '@/lib/useTheme'
import { CurrencyProvider, useCurrency } from '@/lib/CurrencyContext'
import { LearnModeProvider, useLearnMode } from '@/lib/LearnModeContext'
import { useExchangeRate } from '@/hooks/useExchangeRate'
import { detectTickerCurrency, fmpPriceToTickerCurrency } from '@/lib/fmp'

import LearnSidebar from '@/components/LearnSidebar'
import MobileNav from '@/components/MobileNav'
import Sidebar from '@/components/layout/Sidebar'
import Logo from '@/components/Logo'
import { ProductTour } from '@/components/tour/ProductTour'
import { stocks } from '@/data/stocks'
import { WORKSPACE_PATH, depotHref, fromDepotPath, isOnDepotHost, mainSiteHref } from '@/lib/siteHosts'
import { isWorkspacePathname } from '@/lib/depotRoutes'
import { searchETFs } from '@/lib/etfUtils'
import { knownEtfName } from '@/lib/etfDetection'
import ScoreBadge from '@/components/ScoreBadge'
import StockTabBar from '@/components/terminal/StockTabBar'
import StockSubTabs from '@/components/terminal/StockSubTabs'
import WatchlistButton from '@/components/WatchlistButton'
import FundamentalAlertsButton from '@/components/FundamentalAlertsButton'
import { landingFontVars } from '@/components/landing/landingFonts'
import { currencySymbol } from '@/lib/displayFormat'
import { money, pct } from '@/components/stock/format'
import '@/components/stock/stock.css'
import '@/components/portfolio/depot-theme.css'
import dynamic from 'next/dynamic'
import { aiFetch } from '@/components/finclue-ai/useFinclueAi'
import Mark from '@/components/finclue-ai/Mark'
import type { PanelRequest } from '@/components/finclue-ai/FinclueAiPanel'

// Erst laden, wenn jemand fragt
const FinclueAiPanel = dynamic(() => import('@/components/finclue-ai/FinclueAiPanel'), { ssr: false })

// ===== INTERFACES =====
interface StockQuote {
  symbol: string
  name: string
  price: number
  changesPercentage: number
  change: number
  dayLow: number
  dayHigh: number
  yearHigh: number
  yearLow: number
  marketCap: number
  priceAvg50: number
  priceAvg200: number
  exchange: string
  volume: number
  avgVolume: number
  open: number
  previousClose: number
  eps: number
  pe: number
  earningsAnnouncement: string
  sharesOutstanding: number
  timestamp: number
}

interface CompanyProfile {
  symbol: string
  companyName: string
  exchange: string
  industry: string
  sector: string
  country: string
  description: string
  ceo: string
  employees: number
  city: string
  state: string
  zip: string
  dcfDiff: number
  dcf: number
  image: string
  ipoDate: string
  defaultImage: boolean
  isEtf: boolean
  isActivelyTrading: boolean
  isAdr: boolean
  isFund: boolean
}

interface User {
  id: string
  email: string
  isPremium: boolean
}

interface LayoutProps {
  children: ReactNode
}

interface NavItem {
  id: string
  label: string
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
  href: string
  premium?: boolean
  isNew?: boolean
}

interface CommandPaletteItem {
  id: string
  title: string
  subtitle?: string
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
  href?: string
  action?: () => void
  category: 'navigation' | 'actions' | 'settings'
}

// ===== NAVIGATION ITEMS =====
const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: HomeIcon, href: '/analyse' },
  { id: 'compare', label: 'Vergleich', icon: ChartBarIcon, href: '/analyse/compare' },
  { id: 'portfolio', label: 'Portfolio', icon: BriefcaseIcon, href: depotHref(WORKSPACE_PATH) },
  { id: 'watchlist', label: 'Watchlist', icon: BookmarkIcon, href: '/analyse/watchlist' },
  { id: 'calendar', label: 'Kalender', icon: CalendarIcon, href: '/analyse/calendar' },
  { id: 'dividends', label: 'Dividenden', icon: CurrencyDollarIcon, href: '/analyse/dividends' },
  { id: 'finder', label: 'Finder', icon: FunnelIcon, href: '/analyse/finder' },
  { id: 'dcf', label: 'DCF', icon: CalculatorIcon, href: '/analyse/dcf', premium: true },
  { id: 'simulator', label: 'Aktien-Simulator', icon: BeakerIcon, href: '/tools/aktien-simulator', isNew: true },
  { id: 'insider', label: 'Insider', icon: EyeIcon, href: '/analyse/insider' },
  { id: 'ai', label: 'AI', icon: SparklesIcon, href: '/analyse/finclue-ai', premium: true },
]

const SETTINGS_ITEMS: NavItem[] = [
  { id: 'notifications', label: 'Benachrichtigungen', icon: BellIcon, href: '/inbox' },
  { id: 'profile', label: 'Profil', icon: UserCircleIcon, href: '/profile' },
  { id: 'settings', label: 'Einstellungen', icon: Cog6ToothIcon, href: '/settings' },
]

// Stock Analysis Tabs
interface StockView {
  /** Kennung der Ansicht, zugleich data-tour="stock-tab-…" */
  id: string
  label: string
  href: string
}

interface StockTabGroup {
  id: string
  label: string
  views: StockView[]
}

// Aus zwölf Tabs werden sieben: sechs Gruppen und die Quartalszahlen als eigener Tab
// (Transkript des Earnings Calls und KI-Zusammenfassung). Am Desktop stehen alle
// nebeneinander, am Handy lässt sich die Leiste wischen. Die Ansichten einer Gruppe
// stehen in einer zweiten Zeile; sie tragen die Kennungen der früheren Tabs, damit
// Routen und Produkt-Tour unverändert bleiben. Gruppen mit nur einer Ansicht
// übernehmen deren Kennung.
const STOCK_TAB_GROUPS: StockTabGroup[] = [
  { id: 'overview', label: 'Überblick', views: [{ id: 'overview', label: 'Überblick', href: '' }] },
  {
    id: 'zahlen', label: 'Zahlen', views: [
      { id: 'financials', label: 'Finanzen', href: '/financials' },
      { id: 'growth', label: 'Wachstum', href: '/growth' },
      { id: 'dividends', label: 'Dividende', href: '/dividends' },
      { id: 'segments', label: 'Segmente', href: '/segments' },
    ],
  },
  { id: 'quartalszahlen', label: 'Quartalszahlen', views: [{ id: 'quartalszahlen', label: 'Quartalszahlen', href: '/earnings' }] },
  {
    id: 'bewertung', label: 'Bewertung', views: [
      { id: 'valuation', label: 'Multiples', href: '/valuation' },
      { id: 'ratings', label: 'Finclue Score', href: '/ratings' },
      { id: 'dcf', label: 'DCF-Rechner', href: '/dcf' },
    ],
  },
  { id: 'estimates', label: 'Prognosen', views: [{ id: 'estimates', label: 'Schätzungen', href: '/estimates' }] },
  {
    id: 'investoren', label: 'Investoren', views: [
      { id: 'super-investors', label: 'Superinvestoren', href: '/super-investors' },
      { id: 'insider', label: 'Insider', href: '/insider' },
      { id: 'politiker', label: 'Kongress', href: '/politiker' },
      { id: 'ownership', label: 'Eigentümer', href: '/ownership' },
    ],
  },
  {
    id: 'news', label: 'News', views: [
      { id: 'news', label: 'Nachrichten', href: '/news' },
      { id: 'social', label: 'Stimmung', href: '/social' },
    ],
  },
]

// ===== HOOKS =====
function useStockData(ticker: string | null) {
  const [quote, setQuote] = useState<StockQuote | null>(null)
  const [profile, setProfile] = useState<CompanyProfile | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!ticker) {
      setQuote(null)
      setProfile(null)
      return
    }

    let mounted = true

    async function fetchStockData() {
      setLoading(true)
      setError(null)

      try {
        const quoteResponse = await fetch(`/api/quote/${ticker}`)
        if (!quoteResponse.ok) throw new Error('Quote fetch failed')
        const quoteData = await quoteResponse.json()
        
        const profileResponse = await fetch(`/api/company-profile/${ticker}`)
        if (!profileResponse.ok) throw new Error('Profile fetch failed')
        const profileData = await profileResponse.json()

        if (mounted) {
          setQuote(quoteData[0] || null)
          setProfile(profileData[0] || null)
        }
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unknown error')
        }
      } finally {
        if (mounted) {
          setLoading(false)
        }
      }
    }

    fetchStockData()
    return () => { mounted = false }
  }, [ticker])

  return { quote, profile, loading, error }
}

// ===== COMPONENTS =====
const GlobalLearnToggle = React.memo(() => {
  const { isLearnMode, toggleLearnMode } = useLearnMode()
  
  return (
    <button
      onClick={toggleLearnMode}
      className={`
        flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border transition-all duration-200 text-xs font-medium
        ${isLearnMode 
          ? 'bg-brand/20 border-green-500/40 text-brand-light shadow-sm' 
          : 'bg-theme-tertiary/30 border-white/[0.06] text-theme-muted hover:text-theme-primary hover:border-green-500/30'
        }
      `}
      title={`Lern-Modus ${isLearnMode ? 'deaktivieren' : 'aktivieren'}`}
    >
      <AcademicCapIcon className={`w-3.5 h-3.5 ${isLearnMode ? 'text-brand-light' : 'text-theme-muted'}`} />
      <span className="hidden sm:block">Lernen</span>
      <div className={`relative w-6 h-3 rounded-full transition-all duration-200 ${isLearnMode ? 'bg-brand' : 'bg-theme-tertiary'}`}>
        <div className={`absolute top-0.5 w-2 h-2 bg-white rounded-full transition-all duration-200 shadow-sm ${isLearnMode ? 'left-3' : 'left-0.5'}`}></div>
      </div>
    </button>
  )
})

/** Klingt die Eingabe nach einer Frage (statt nach einem Firmennamen oder Kürzel)? */
function looksLikeQuestion(text: string): boolean {
  const t = text.trim()
  if (t.length < 6) return false
  if (t.endsWith('?')) return true
  return /^(was|wer|wie|wo|wann|warum|wieso|weshalb|welche[rsnm]?|wieviel|woher|worin|womit|ist|sind|hat|haben|kann|soll|zeig\w*|vergleich\w*|erklär\w*|nenn\w*|fasse?)\s/i.test(t) && t.split(/\s+/).length >= 3
}

// COMMAND PALETTE
const CommandPalette = React.memo(({
  isOpen, 
  onClose, 
  onNavigate,
  onAskAi,
  theme,
  toggleTheme,
  allowsThemeToggle
}: { 
  isOpen: boolean
  onClose: () => void
  onNavigate: (href: string) => void
  onAskAi: (frage: string) => void
  theme: 'light' | 'dark'
  toggleTheme: () => void
  allowsThemeToggle: boolean
}) => {
  const [query, setQuery] = useState('')
  const [apiResults, setApiResults] = useState<Array<{ ticker: string; name: string; exchange?: string; type?: 'stock' | 'etf' }>>([])
  const inputRef = useRef<HTMLInputElement>(null)

  // Debounced live search via /api/v1/search-instruments
  // (kennt etfMaster + xetraETFs + lokale stocks + SEC + FMP-Fallback +
  // OpenFIGI für ISIN/WKN). Ergänzt die lokale Suche um internationale
  // Wertpapiere (z.B. Vulcan Energy / VUL.AX) und ISIN/WKN-Lookups.
  useEffect(() => {
    if (!query || query.trim().length < 2) {
      setApiResults([])
      return
    }
    const trimmed = query.trim()
    const isLong = trimmed.length >= 6
    const delay = isLong ? 220 : 150
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/search-instruments?q=${encodeURIComponent(trimmed)}&limit=8`)
        if (!res.ok || cancelled) return
        const data = await res.json()
        if (!cancelled) setApiResults(data.data || [])
      } catch {
        /* ignore */
      }
    }, delay)
    return () => { cancelled = true; clearTimeout(t) }
  }, [query])

  const commands: CommandPaletteItem[] = useMemo(() => {
    const baseCommands = [
      { id: 'nav-dashboard', title: 'Dashboard', subtitle: 'Marktübersicht', icon: HomeIcon, href: '/analyse', category: 'navigation' },
      { id: 'nav-watchlist', title: 'Watchlist', subtitle: 'Gespeicherte Aktien', icon: BookmarkIcon, href: '/analyse/watchlist', category: 'navigation' },
      { id: 'nav-notifications', title: 'Benachrichtigungen', subtitle: 'E-Mail Einstellungen', icon: BellIcon, href: '/inbox', category: 'settings' },
      { id: 'nav-dcf', title: 'DCF Calculator', subtitle: 'Aktien bewerten', icon: CalculatorIcon, href: '/analyse/dcf', category: 'navigation' },
      { id: 'nav-simulator', title: 'Aktien-Simulator', subtitle: 'Wie viele Aktien brauchst du?', icon: BeakerIcon, href: '/tools/aktien-simulator', category: 'navigation' },
      { id: 'nav-insider', title: 'Insider Trading', subtitle: 'Aktuelle Insider-Aktivitäten', icon: EyeIcon, href: '/analyse/insider', category: 'navigation' },
      { id: 'nav-earnings', title: 'Earnings Kalender', subtitle: 'Anstehende Termine', icon: CalendarIcon, href: '/analyse/calendar', category: 'navigation' },
      { id: 'nav-dividends', title: 'Dividenden Kalender', subtitle: 'Dividenden-Termine', icon: CurrencyDollarIcon, href: '/analyse/dividends', category: 'navigation' },
      { id: 'nav-ai', title: 'Finclue AI', subtitle: 'KI-gestützte Analyse', icon: SparklesIcon, href: '/analyse/finclue-ai', category: 'navigation' },
      { id: 'nav-profile', title: 'Profil', subtitle: 'Account verwalten', icon: UserCircleIcon, href: '/profile', category: 'settings' },
      { id: 'nav-settings', title: 'Einstellungen', subtitle: 'Konfiguration', icon: Cog6ToothIcon, href: '/settings', category: 'settings' },
      { id: 'action-upgrade', title: 'Premium upgraden', subtitle: 'Alle Features freischalten', icon: SparklesIcon, href: '/pricing', category: 'actions' },
      { id: 'action-support', title: 'Support kontaktieren', subtitle: 'Hilfe erhalten', icon: EnvelopeIcon, action: () => window.location.href = 'mailto:team@finclue.de', category: 'actions' },
    ] as CommandPaletteItem[]
    
    if (allowsThemeToggle) {
      baseCommands.push({
        id: 'action-theme', 
        title: `${theme === 'dark' ? 'Helles' : 'Dunkles'} Design`, 
        subtitle: 'Theme umschalten', 
        icon: theme === 'dark' ? SunIcon : MoonIcon, 
        action: toggleTheme, 
        category: 'actions'
      })
    }
    
    const searchTerm = query.toUpperCase()
    if (searchTerm.length > 0) {
      // ETFs durchsuchen. Die Liste führt für den Import auch einzelne Aktien (ohne
      // Kostenquote): die gehören nicht unter die ETF-Treffer.
      const matchingETFs = searchETFs(query, 8)
        .filter(etf => typeof etf.ter === 'number' && etf.ter > 0)
        .slice(0, 6)
      const etfTickers = new Set(matchingETFs.map(e => e.symbol.toUpperCase()))

      // Aktien durchsuchen (ohne die ETFs, die schon oben stehen)
      const q = query.toLowerCase()
      const matchingStocks = stocks
        .filter(stock =>
          !etfTickers.has(stock.ticker) &&
          (stock.ticker.includes(searchTerm) ||
          stock.name.toLowerCase().includes(q))
        )
        .sort((a, b) => {
          const score = (s: typeof a) =>
            s.ticker === searchTerm ? 0
            : s.ticker.startsWith(searchTerm) ? 1
            : s.name.toLowerCase().startsWith(q) ? 2
            : 3
          return score(a) - score(b)
        })
        .slice(0, 6)

      // Die Aktienliste enthält auch ETFs (aus den 13F-Meldungen): die stehen unter den ETFs
      const stockCommands = matchingStocks.map(stock => {
        const isFund = knownEtfName(stock.ticker) !== null
        return {
          id: `${isFund ? 'etf' : 'stock'}-${stock.ticker}`,
          title: `${stock.ticker} - ${stock.name}`,
          subtitle: isFund ? 'Zusammensetzung, Kosten und Ausschüttungen' : `${stock.sector} • Aktienanalyse öffnen`,
          icon: ChartBarIcon,
          href: `/analyse/stocks/${stock.ticker.toLowerCase()}`,
          category: 'navigation' as const
        }
      })

      const etfCommands = matchingETFs.map(etf => ({
        id: `etf-${etf.symbol}`,
        title: `${etf.symbol} - ${etf.name}`,
        subtitle: `${etf.issuer} • ${etf.category}${etf.ter !== undefined ? ` • TER ${etf.ter.toFixed(2).replace('.', ',')}%` : ''}`,
        icon: ChartBarIcon,
        href: `/analyse/stocks/${etf.symbol.toLowerCase()}`,
        category: 'navigation' as const
      }))

      // API-Ergebnisse als Ergänzung (deduped gegen lokale Treffer).
      // Die Detail-Page lädt alle Daten live per Ticker, daher können auch
      // Tickers außerhalb der lokalen stocks/ETF-Listen (z.B. VUL.AX über
      // FMP-Fallback) direkt auf /analyse/stocks/<ticker> linken.
      const localTickers = new Set([
        ...matchingStocks.map(s => s.ticker.toUpperCase()),
        ...matchingETFs.map(e => e.symbol.toUpperCase()),
      ])
      const apiCommands = apiResults
        .filter(r => !localTickers.has(r.ticker.toUpperCase()))
        .slice(0, 6)
        .map(r => ({
          id: `${r.type === 'etf' ? 'etf' : 'stock'}-${r.ticker}`,
          title: `${r.ticker} - ${r.name}`,
          subtitle: `${r.exchange ? r.exchange + ' • ' : ''}${r.type === 'etf' ? 'ETF öffnen' : 'Aktienanalyse öffnen'}`,
          icon: ChartBarIcon,
          href: `/analyse/stocks/${encodeURIComponent(r.ticker.toLowerCase())}`,
          category: 'navigation' as const
        }))

      return [...stockCommands, ...etfCommands, ...apiCommands, ...baseCommands]
    }

    return baseCommands
  }, [theme, toggleTheme, allowsThemeToggle, query, apiResults])

  const filteredCommands = useMemo(() => 
    commands.filter(cmd => 
      cmd.title.toLowerCase().includes(query.toLowerCase()) ||
      cmd.subtitle?.toLowerCase().includes(query.toLowerCase())
    ), [commands, query]
  )

  const groupedCommands = useMemo(() => {
    const stocks = filteredCommands.filter(cmd => cmd.id.startsWith('stock-'))
    const etfs = filteredCommands.filter(cmd => cmd.id.startsWith('etf-'))
    const navigation = filteredCommands.filter(cmd => cmd.category === 'navigation' && !cmd.id.startsWith('stock-') && !cmd.id.startsWith('etf-'))
    const actions = filteredCommands.filter(cmd => cmd.category === 'actions')
    const settings = filteredCommands.filter(cmd => cmd.category === 'settings')

    return { stocks, etfs, navigation, actions, settings }
  }, [filteredCommands])

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus()
    }
  }, [isOpen])

  const handleSelect = useCallback((command: CommandPaletteItem) => {
    if (command.href) {
      onNavigate(command.href)
    } else if (command.action) {
      command.action()
    }
    onClose()
  }, [onNavigate, onClose])

  const isQuestion = looksLikeQuestion(query)
  const askAi = () => {
    onAskAi(query.trim())
    setQuery('')
    onClose()
  }
  const askRow = (
    <div className={`p-2 ${isQuestion ? 'border-b' : 'border-t'} border-white/[0.06]`}>
      <button
        onClick={askAi}
        className="fai w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left hover:bg-theme-secondary"
      >
        <span className="w-8 h-8 rounded-lg bg-theme-secondary flex items-center justify-center shrink-0"><Mark size={13} /></span>
        <span className="flex-1 min-w-0 text-sm font-medium text-theme-primary truncate">Frag Finclue: {query.trim()}</span>
        {isQuestion && <kbd className="px-1.5 py-0.5 bg-theme-secondary border border-white/[0.08] rounded text-xs text-theme-muted">↵</kbd>}
      </button>
    </div>
  )

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-start justify-center pt-[15vh]">
      <div className="bg-theme-card border border-white/[0.06] rounded-xl w-full max-w-lg mx-4 shadow-2xl">

        <div className="p-3 border-b border-white/[0.06]">
          <div className="relative">
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-theme-muted" />
            <input
              ref={inputRef}
              type="text"
              placeholder="Aktie oder ETF suchen oder Frage stellen"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing || !query.trim()) return
                e.preventDefault()
                const first = groupedCommands.stocks[0] ?? groupedCommands.etfs[0] ?? filteredCommands[0]
                if (isQuestion || !first) askAi()
                else handleSelect(first)
              }}
              className="w-full pl-10 pr-10 py-2.5 bg-theme-input border border-white/[0.06] rounded-lg text-theme-primary placeholder:text-theme-muted focus:outline-none focus:border-white/[0.15] focus:ring-0 text-sm"
            />
            <button
              onClick={onClose}
              className="absolute right-3 top-1/2 transform -translate-y-1/2 p-0.5 text-theme-muted hover:text-theme-primary rounded transition-colors"
            >
              <XMarkIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto">
          {isQuestion && askRow}
          {Object.entries(groupedCommands).map(([category, commands]) => {
            if (commands.length === 0) return null
            
            const categoryLabels = {
              stocks: 'AKTIEN',
              etfs: 'ETFs',
              navigation: 'Navigation',
              actions: 'Aktionen',
              settings: 'Einstellungen'
            }
            
            return (
              <div key={category} className="p-2">
                <div className="px-2 py-1 text-xs text-theme-muted font-medium uppercase tracking-wide">
                  {categoryLabels[category as keyof typeof categoryLabels]}
                </div>
                {commands.map((command) => {
                  const Icon = command.icon
                  const isStock = command.id.startsWith('stock-')
                  const isETF = command.id.startsWith('etf-')
                  const isAsset = isStock || isETF
                  return (
                    <button
                      key={command.id}
                      onClick={() => handleSelect(command)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all text-left group ${
                        isStock
                          ? 'bg-brand/5 hover:bg-brand/10'
                          : isETF
                            ? 'bg-violet-500/5 hover:bg-violet-500/10'
                            : 'hover:bg-theme-secondary'
                      }`}
                    >
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                        isStock
                          ? 'bg-brand/20 group-hover:bg-brand/30'
                          : isETF
                            ? 'bg-violet-500/20 group-hover:bg-violet-500/30'
                            : 'bg-theme-secondary group-hover:bg-theme-tertiary'
                      }`}>
                        <Icon className={`w-4 h-4 ${
                          isAsset ? (isETF ? 'text-violet-400' : 'text-brand-light') : 'text-theme-muted group-hover:text-brand-light'
                        }`} />
                      </div>
                      <div className="flex-1">
                        <div className="text-sm font-medium text-theme-primary">
                          {isStock ? command.title.split(' - ')[0] : command.title}
                        </div>
                        {command.subtitle && (
                          <div className="text-xs text-theme-muted">
                            {isStock ? command.title.split(' - ')[1] || command.subtitle : command.subtitle}
                          </div>
                        )}
                      </div>
                      <ChevronRightIcon className="w-4 h-4 text-theme-muted group-hover:text-theme-secondary" />
                    </button>
                  )
                })}
              </div>
            )
          })}
          
          {filteredCommands.length === 0 && (
            <div className="p-8 text-center text-theme-muted">
              <MagnifyingGlassIcon className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">Keine Ergebnisse für "{query}"</p>
            </div>
          )}
          
          {query.trim().length > 2 && !isQuestion && askRow}
        </div>

        <div className="p-2 border-t border-white/[0.06] flex items-center justify-between text-xs text-theme-muted">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-theme-secondary border border-white/[0.08] rounded text-xs">↵</kbd>
              Auswählen
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-theme-secondary border border-white/[0.08] rounded text-xs">Esc</kbd>
              Schließen
            </span>
          </div>
          <kbd className="px-1.5 py-0.5 bg-theme-secondary border border-white/[0.08] rounded text-xs">⌘K</kbd>
        </div>
      </div>
    </div>
  )
})

// MARKET STATUS
const getMarketStatus = (() => {
  let lastCheck = 0
  let cachedStatus = { status: 'Closed', reason: 'Weekend' }
  
  return () => {
    const now = Date.now()
    if (now - lastCheck < 30000) return cachedStatus
    
    lastCheck = now
    const estTime = new Date(new Date().toLocaleString("en-US", {timeZone: "America/New_York"}))
    const day = estTime.getDay()
    const hour = estTime.getHours()
    const minute = estTime.getMinutes()
    const currentMinutes = hour * 60 + minute
    
    if (day === 0 || day === 6) {
      cachedStatus = { status: 'Closed', reason: 'Weekend' }
    } else {
      const marketOpen = 9 * 60 + 30
      const marketClose = 16 * 60
      
      if (currentMinutes >= marketOpen && currentMinutes < marketClose) {
        cachedStatus = { status: 'Open', reason: '' }
      } else {
        cachedStatus = { status: 'Closed', reason: 'After Hours' }
      }
    }
    
    return cachedStatus
  }
})()

// Login liegt immer auf der Hauptseite. Vom Depot-Host aus deshalb per
// Vollnavigation dorthin, mit Rücksprung in den Tracker nach dem Login.
function redirectToSignIn(router: ReturnType<typeof useRouter>) {
  if (isOnDepotHost()) {
    const back = fromDepotPath(window.location.pathname) + window.location.search
    window.location.replace(mainSiteHref(`/auth/signin?redirect=${encodeURIComponent(back)}`))
    return
  }
  router.replace('/auth/signin')
}

// ===== MAIN LAYOUT =====
function LayoutContent({ children }: LayoutProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [showCommandPalette, setShowCommandPalette] = useState(false)
  const [aiRequest, setAiRequest] = useState<PanelRequest | null>(null)
  const aiAccess = useRef<boolean | null>(null)
  const [currentTime, setCurrentTime] = useState(new Date())
  
  const { theme, toggleTheme, allowsThemeToggle } = useTheme()
  const { setCurrency } = useCurrency()

  const { isStockPage, currentTicker, tickerSegment, stockSubPath } = useMemo(() => {
    const stockMatch = pathname.match(/^\/analyse\/stocks\/([a-zA-Z0-9.-]+)(.*)$/)
    return {
      isStockPage: !!stockMatch,
      currentTicker: stockMatch?.[1]?.toUpperCase() || null,
      // Kürzel in der Schreibweise der Adresse und der Rest des Pfads (z. B. "/earnings")
      tickerSegment: stockMatch?.[1] ?? null,
      stockSubPath: stockMatch?.[2] ?? '',
    }
  }, [pathname])

  // Aktienseiten laufen kleingeschrieben (/analyse/stocks/googl), so verlinken Tabs und Seiten.
  // Next.js 13.5 legt seinen Router-Zwischenspeicher für das Kürzel kleingeschrieben ab, vergleicht
  // es aber mit Groß- und Kleinschreibung. Ein Klick von /analyse/stocks/GOOGL auf
  // /analyse/stocks/googl/earnings blieb deshalb endlos hängen, ohne Fehler: Es passierte einfach
  // nichts. Kommt jemand über eine Adresse mit Großbuchstaben (Lesezeichen, ältere Mitteilung,
  // Suchmaschine), laden wir einmal die kleingeschriebene Adresse. Bewusst als echtes Neuladen:
  // router.replace ändert nur die Adresse, der Router behält den Ast mit "GOOGL" und hängt beim
  // nächsten Klick genauso (lokal nachgestellt).
  useEffect(() => {
    if (!tickerSegment || tickerSegment === tickerSegment.toLowerCase()) return
    const { search, hash } = window.location
    window.location.replace(`/analyse/stocks/${tickerSegment.toLowerCase()}${stockSubPath}${search}${hash}`)
  }, [tickerSegment, stockSubPath])

  // Kopfzeile und alle Reiter einer Aktie formatieren in deren Handelswährung
  // (ULVR.L in GBP, SAP.DE in EUR, AAPL in USD). Vorher setzte nur die
  // Übersicht die Währung; auf Dividenden oder Schätzungen galt die der
  // zuletzt besuchten Seite. Außerhalb der Aktienseiten bleibt sie unberührt.
  const tickerCurrency = useMemo(() => (currentTicker ? detectTickerCurrency(currentTicker) : null), [currentTicker])
  useEffect(() => {
    if (tickerCurrency) setCurrency(tickerCurrency)
  }, [tickerCurrency, setCurrency])
  const { formatPriceWithExchangeInfo } = useExchangeRate(tickerCurrency ?? 'USD', 'EUR')
  // FMP notiert .L in Pence; Kopfzeile zeigt Pfund (ULVR.L 5040 → 50,40 GBP)
  const displayPrice = (price: number): number => fmpPriceToTickerCurrency(currentTicker ?? '', price)

  const { quote, profile, loading: stockLoading, error: stockError } = useStockData(currentTicker)

  // ETFs laufen über die Adresse der Aktienseite, haben aber nur eine Ansicht: keine Tabs für
  // Finanzen, Bewertung oder Schätzungen, kein Score, keine Kennzahlen-Alarme. Bekannte ETFs
  // stehen sofort fest, alle anderen sagt das Profil. Das Profil zählt nur, wenn es zu diesem
  // Kürzel gehört: Beim Wechsel von einem ETF zu einer Aktie steht bis zum Abruf noch das alte da.
  const profileIsEtf = profile?.isEtf === true && profile.symbol?.toUpperCase() === currentTicker
  const isEtfPage = useMemo(
    () => !!currentTicker && (knownEtfName(currentTicker) !== null || profileIsEtf),
    [currentTicker, profileIsEtf],
  )
  // Wer bei einem ETF auf einem Aktien-Tab landet (altes Lesezeichen, Link aus einer Mitteilung),
  // kommt zur ETF-Ansicht statt zu leeren Kennzahlen
  useEffect(() => {
    if (!isEtfPage || !tickerSegment || !stockSubPath || stockSubPath === '/') return
    if (tickerSegment !== tickerSegment.toLowerCase()) return // erst die Umleitung auf Kleinschreibung
    router.replace(`/analyse/stocks/${tickerSegment}`)
  }, [isEtfPage, tickerSegment, stockSubPath, router])
  const marketStatus = useMemo(() => getMarketStatus(), [currentTime])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setShowCommandPalette(true)
      }
      if (e.key === 'Escape') {
        setShowCommandPalette(false)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 10000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    let mounted = true

    async function checkAuth() {
      try {
        const { data: { session }, error } = await supabase.auth.getSession()
        
        if (error || !session?.user) {
          if (mounted) redirectToSignIn(router)
          return
        }

        try {
          const { data: profile } = await supabase
            .from('profiles')
            .select('is_premium, subscription_status, subscription_end_date')
            .eq('user_id', session.user.id)
            .maybeSingle()

          if (mounted) {
            setUser({
              id: session.user.id,
              email: session.user.email || '',
              isPremium: hasPremiumAccess(profile)
            })
            setLoading(false)
          }
        } catch {
          if (mounted) {
            setUser({
              id: session.user.id,
              email: session.user.email || '',
              isPremium: false
            })
            setLoading(false)
          }
        }
      } catch {
        if (mounted) redirectToSignIn(router)
      }
    }

    checkAuth()

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return
      if (event === 'SIGNED_OUT' || !session) {
        redirectToSignIn(router)
        return
      }
      if (event === 'SIGNED_IN' && session) {
        checkAuth()
      }
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [router])

  const handleSignOut = useCallback(async () => {
    await supabase.auth.signOut()
    router.push('/')
  }, [router])

  const handleNavigate = useCallback((href: string) => {
    router.push(href)
  }, [router])

  // ⌘K: Frage im seitlichen Blatt beantworten, auf Aktienseiten mit dieser Aktie
  const askAi = useCallback(async (frage: string) => {
    if (aiAccess.current === null) {
      const res = await aiFetch('/api/ai/threads').catch(() => null)
      aiAccess.current = res?.ok ? !!(await res.json()).zugang : false
    }
    if (!aiAccess.current) {
      router.push(`/analyse/finclue-ai?q=${encodeURIComponent(frage)}`)
      return
    }
    setAiRequest(previous => ({
      key: (previous?.key ?? 0) + 1,
      frage,
      kontext: currentTicker ? { symbol: currentTicker, name: profile?.companyName ?? null } : null,
    }))
  }, [router, currentTicker, profile?.companyName])

  if (loading) {
    return (
      <div className="h-screen bg-theme-primary flex items-center justify-center">
        <div className="text-center">
          <div className="w-6 h-6 border-2 border-green-500 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-theme-secondary text-sm">Finclue lädt...</p>
        </div>
      </div>
    )
  }

  if (!user) return null

  // Auf depot.finclue.de ist alles Tracker — ohne Terminal-Sidebar. Dort
  // liefert usePathname() für den Workspace "/" statt des internen Pfads.
  const isPortfolioFocusRoute =
    isOnDepotHost() ||
    isWorkspacePathname(pathname) ||
    pathname.startsWith('/analyse/portfolio/stocks/')

  // depot-theme: Geltungsbereich des hellen Depot-Themes (depot-theme.css),
  // im dunklen Theme ohne Wirkung
  if (isPortfolioFocusRoute) {
    return (
      <div className="depot-theme min-h-screen bg-theme-primary text-theme-primary">
        {children}
      </div>
    )
  }

  return (
    <div className={`h-screen bg-theme-primary flex overflow-hidden ${isStockPage ? `depot-surface ${landingFontVars}` : ''}`}>
      <CommandPalette 
        isOpen={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        onNavigate={handleNavigate}
        onAskAi={askAi}
        theme={theme}
        toggleTheme={toggleTheme}
        allowsThemeToggle={allowsThemeToggle}
      />
      
      {aiRequest && <FinclueAiPanel request={aiRequest} onClose={() => setAiRequest(null)} />}

      <LearnSidebar />
      
      <Sidebar
        user={user}
        pathname={pathname}
        navItems={NAV_ITEMS}
        settingsItems={SETTINGS_ITEMS}
        onSignOut={handleSignOut}
      />

      {/* MAIN CONTENT */}
      <div className="min-w-0 flex-1 flex flex-col bg-theme-primary">
        
        {/* TOP BAR: schmal, die Fläche gehört dem Inhalt */}
        <div className="flex h-12 flex-none items-center gap-3 border-b border-white/[0.04] bg-theme-primary px-4 sm:px-6">
          <div className="min-w-0 max-w-xl flex-1">
            <button
              onClick={() => setShowCommandPalette(true)}
              className="group flex h-8 w-full items-center gap-2 rounded-lg border border-white/[0.06] bg-theme-card px-2.5 text-left transition-colors hover:border-white/[0.16]"
            >
              <MagnifyingGlassIcon className="h-4 w-4 flex-none text-theme-muted" />
              <span className="min-w-0 flex-1 truncate text-[13px] text-theme-muted transition-colors group-hover:text-theme-secondary">
                <span className="sm:hidden">Suchen oder fragen</span>
                <span className="hidden sm:inline">Aktie oder ETF suchen oder Frage stellen</span>
              </span>
              <div className="fai hidden items-center gap-2 sm:flex">
                <Mark size={13} />
                <kbd className="rounded border border-white/[0.08] px-1.5 py-0.5 text-[11px] text-theme-muted">
                  ⌘K
                </kbd>
              </div>
            </button>
          </div>

          <div className="ml-auto flex flex-none items-center gap-2 sm:gap-3">
            <GlobalLearnToggle />

            <div className="hidden items-center gap-1.5 whitespace-nowrap text-xs text-theme-muted lg:flex">
              <span className={`h-1.5 w-1.5 rounded-full ${marketStatus.status === 'Open' ? 'bg-[var(--color-text-secondary)]' : 'bg-[var(--color-text-muted)] opacity-50'}`} />
              {marketStatus.status === 'Open' ? 'Markt offen' : 'Markt geschlossen'}
            </div>

            {!user.isPremium ? (
              <Link
                href="/pricing"
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black transition-colors hover:bg-green-400"
              >
                <SparklesIcon className="h-3.5 w-3.5" />
                Premium
              </Link>
            ) : (
              <span className="hidden whitespace-nowrap rounded-md border border-white/[0.08] px-2 py-1 text-[11px] font-medium text-theme-muted sm:inline">Premium</span>
            )}
          </div>
        </div>

        {/* STOCK HEADER: eine Zeile mit Name, Kurs und Aktionen, darunter die Tab-Gruppen */}
        {isStockPage && currentTicker && (() => {
          // Links in der Schreibweise der Adresse: Ein Wechsel nur der Groß-/Kleinschreibung
          // des Kürzels lässt die Navigation hängen (siehe oben)
          const stockBase = `/analyse/stocks/${tickerSegment ?? currentTicker.toLowerCase()}`
          const stockBaseLower = stockBase.toLowerCase()
          const stockPath = pathname.toLowerCase()
          const viewActive = (href: string) =>
            href === '' ? stockPath === stockBaseLower : stockPath === `${stockBaseLower}${href}` || stockPath.startsWith(`${stockBaseLower}${href}/`)
          const activeGroup = STOCK_TAB_GROUPS.find(group => group.views.some(view => viewActive(view.href))) ?? null
          const symbol = currencySymbol(tickerCurrency ?? 'USD')
          const equivalent = quote ? formatPriceWithExchangeInfo(displayPrice(quote.price)).equivalent : null
          return (
            <div className="stock-ui flex-none border-b border-theme bg-theme-primary">
              <div className="flex min-h-[56px] items-center gap-3 px-4 pb-1 pt-2 sm:px-6 md:min-h-[60px] md:gap-3.5 md:pt-2.5">
                {stockLoading ? (
                  <div className="flex items-center gap-3 py-1">
                    <div className="h-9 w-9 animate-pulse rounded-[9px] bg-theme-tertiary/40"></div>
                    <div className="h-4 w-40 animate-pulse rounded bg-theme-tertiary/40"></div>
                  </div>
                ) : stockError ? (
                  <p className="text-sm text-theme-secondary">Die Kursdaten konnten nicht geladen werden.</p>
                ) : quote && profile ? (
                  <>
                    <div className="h-[34px] w-[34px] flex-none rounded-[9px] bg-white p-1.5 md:h-9 md:w-9">
                      <Logo
                        ticker={currentTicker}
                        alt={`${currentTicker} Logo`}
                        className="w-full h-full"
                        padding="none"
                      />
                    </div>

                    <div className="min-w-0">
                      <h1 className="truncate text-base font-semibold leading-tight tracking-tight text-theme-primary md:text-lg">
                        {profile.companyName || quote.symbol}
                      </h1>
                      <p className="mt-px truncate text-[11.5px] text-theme-muted md:text-xs">
                        <b className="st-num font-medium text-theme-secondary">{quote.symbol}</b> · {quote.exchange || profile.exchange}
                        {isEtfPage
                          ? <span> · ETF</span>
                          : <span className="hidden min-[1400px]:inline"> · {profile.industry}</span>}
                      </p>
                    </div>

                    <div className="ml-auto flex-none text-right md:ml-3.5 md:grid md:grid-cols-[auto_auto] md:items-baseline md:gap-x-3 md:text-left">
                      <div className="st-num whitespace-nowrap text-[17px] font-semibold leading-tight tracking-tight text-theme-primary md:text-[22px]">
                        {money(displayPrice(quote.price), symbol)}
                      </div>
                      <div className={`st-num whitespace-nowrap text-[11.5px] font-medium md:text-[13px] ${quote.changesPercentage >= 0 ? 'st-up' : 'st-down'}`}>
                        <span className="mr-2.5 hidden md:inline">{money(displayPrice(quote.change), symbol, 2, true)}</span>
                        {pct(quote.changesPercentage, 2, true)}
                        <span className="ml-1.5 font-sans text-theme-muted" style={{ wordSpacing: 'normal' }}>heute</span>
                      </div>
                      {equivalent && <div className="col-span-2 mt-px hidden text-[11px] text-theme-muted md:block">{equivalent}</div>}
                    </div>

                    <div className="flex flex-none items-center gap-1.5 md:ml-auto md:gap-2">
                      {!isEtfPage && (
                        <div className="hidden md:block">
                          <ScoreBadge ticker={currentTicker} variant="chip" />
                        </div>
                      )}
                      <WatchlistButton ticker={currentTicker} variant="header" />
                      {!isEtfPage && <FundamentalAlertsButton ticker={currentTicker} compact />}
                      <button
                        type="button"
                        onClick={() => setShowCommandPalette(true)}
                        title={isEtfPage ? 'Finclue AI zu diesem ETF fragen' : 'Finclue AI zu dieser Aktie fragen'}
                        className="hidden h-8 flex-none items-center gap-1.5 whitespace-nowrap rounded-lg border border-theme px-2 text-[12.5px] font-medium text-theme-secondary transition-colors hover:text-theme-primary md:inline-flex lg:px-3"
                      >
                        <SparklesIcon className="h-4 w-4" />
                        <span className="hidden lg:inline">AI fragen</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-theme-muted">Keine Daten für {currentTicker}</p>
                )}
              </div>

              {/* Tabs: sieben Einträge, darunter die Ansichten der gewählten Gruppe. ETFs haben nur eine Ansicht. */}
              {!isEtfPage && <div data-tour="stock-tabs">
                <StockTabBar
                  tabs={STOCK_TAB_GROUPS.map(group => ({
                    id: group.id,
                    label: group.label,
                    href: `${stockBase}${group.views[0].href}`,
                    active: activeGroup?.id === group.id,
                  }))}
                  trailing={!user.isPremium ? (
                    // Am Handy steht "Premium" schon in der Kopfzeile, der Platz gehört den Tabs
                    <Link
                      href="/pricing"
                      className="hidden flex-shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black transition-colors hover:bg-green-400 md:flex"
                    >
                      <SparklesIcon className="w-3.5 h-3.5" />
                      Upgrade
                    </Link>
                  ) : undefined}
                />
                {activeGroup && activeGroup.views.length > 1 && (
                  <StockSubTabs
                    items={activeGroup.views.map(view => ({
                      id: view.id,
                      label: view.label,
                      href: `${stockBase}${view.href}`,
                      active: viewActive(view.href),
                    }))}
                  />
                )}
              </div>}
            </div>
          )
        })()}
      
        {/* CONTENT */}
        <div className="flex-1 bg-theme-primary overflow-x-hidden has-mobile-nav">
          {children}
        </div>

        {/* MOBILE BOTTOM NAVIGATION */}
        <MobileNav />

        {/* ONBOARDING TOUR — nur für neue User, wird nach Abschluss nicht mehr gezeigt */}
        <ProductTour />

        {/* FOOTER: auf Aktienseiten entfällt die Statusleiste, der Marktstatus steht oben */}
        {!isStockPage && <div className="hidden sm:flex h-5 bg-theme-secondary/50 border-t border-white/[0.04] items-center justify-between px-3 text-xs text-theme-muted">
          <div className="flex items-center gap-2">
            <span>US-Markt: {marketStatus.status === 'Open' ? 'offen' : 'geschlossen'}</span>
            <span>•</span>
            <span>Echtzeit</span>
            {user.isPremium && (
              <>
                <span>•</span>
                <span className="text-brand-light">Premium</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            {/* 24-Stunden-Format mit Ort; "EST" stimmte während der Sommerzeit nicht */}
            <span>New York {currentTime.toLocaleTimeString('de-DE', {
              timeZone: 'America/New_York',
              hour: '2-digit',
              minute: '2-digit'
            })} Uhr</span>
            <span>•</span>
            <span className="flex items-center gap-1">
              <div className={`w-1.5 h-1.5 rounded-full ${marketStatus.status === 'Open' ? 'bg-green-400' : 'bg-red-400'}`}></div>
              Verbunden
            </span>
          </div>
        </div>}
      </div>
    </div>
  )
}

export default function TerminalLayout({ children }: LayoutProps) {
  return (
    <CurrencyProvider>
      <LearnModeProvider>
        <LayoutContent>{children}</LayoutContent>
      </LearnModeProvider>
    </CurrencyProvider>
  )
}
