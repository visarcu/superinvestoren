'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { usePortfolio, type Holding, type Portfolio } from '@/hooks/usePortfolio'
import { useLookthrough } from '@/hooks/useLookthrough'
import { useDepotValues } from '@/hooks/useDepotValues'
import { useDepotShares } from '@/hooks/useDepotShares'
import { getBrokerDisplayName } from '@/lib/brokerConfig'
import QuickStats from '@/components/portfolio/QuickStats'
import PositionsTable from '@/components/portfolio/PositionsTable'
import PortfolioValueChart from '@/components/portfolio/PortfolioValueChart'
import PortfolioAllocation from '@/components/portfolio/PortfolioAllocation'
import DepotManager from '@/components/portfolio/DepotManager'
import TransactionsList from '@/components/portfolio/TransactionsList'
import AnalysisTab from '@/components/portfolio/AnalysisTab'
import FundamentalTab from '@/components/portfolio/FundamentalTab'
import WealthWorkspace, { WEALTH_VIEWS, type WealthView } from '@/components/portfolio/wealth/WealthWorkspace'
import type { WealthDepot } from '@/components/portfolio/wealth/model'
import QuickTradeEntry from '@/components/portfolio/QuickTradeEntry'
import EarningsRadar from '@/components/portfolio/EarningsRadar'
import UpcomingDividendsPreview from '@/components/portfolio/UpcomingDividendsPreview'
import SoldPositions from '@/components/portfolio/SoldPositions'
import FreshMoneyCard from '@/components/portfolio/FreshMoneyCard'
import DividendsTab from '@/components/portfolio/DividendsTab'
import AIAnalyseTab from '@/components/portfolio/AIAnalyseTab'
import RealizedGainsTab from '@/components/portfolio/RealizedGainsTab'
import TaxesTab from '@/components/portfolio/TaxesTab'
import AddActivityFAB from '@/components/portfolio/AddActivityFAB'
import PremiumUpgradeModal from '@/components/portfolio/PremiumUpgradeModal'
import EditPositionModal from '@/components/portfolio/EditPositionModal'
import TopUpPositionModal from '@/components/portfolio/TopUpPositionModal'
import CashEditModal from '@/components/portfolio/CashEditModal'
import BrokerCreditModal from '@/components/portfolio/BrokerCreditModal'
import RenamePortfolioModal from '@/components/portfolio/RenamePortfolioModal'
import ShareDepotModal from '@/components/portfolio/ShareDepotModal'
import CSVImportModal from '@/components/portfolio/CSVImportModal'
import DepotAccountMenu from '@/components/portfolio/DepotAccountMenu'
import { DepotThemeButton } from './DepotThemeToggle'
import DepotAsk, { DepotAiView, useAiAccess } from '@/components/finclue-ai/DepotAsk'
import { DepotCards, DepotIcon, DepotOverviewCard, DepotSidebarList, SampleBadge, sortDepots } from '@/components/portfolio/DepotList'
import DepotOnboarding from '@/components/portfolio/DepotOnboarding'
import SampleDepotButton from '@/components/portfolio/SampleDepotButton'
import SampleDepotBanner from '@/components/portfolio/SampleDepotBanner'
import { SAMPLE_DEPOT_NOTE_PREFIX, depotLabel, isSampleDepot } from '@/lib/sampleDepotShared'
import {
  WORKSPACE_PATH,
  assignDepotSlugs,
  parseViewKey,
  parseWorkspacePathname,
  resolveDepotKey,
  workspacePath,
  type WorkspaceView,
} from '@/lib/depotRoutes'
import { currentHostPath, leaveDepotHref } from '@/lib/siteHosts'
import BrokerSyncCard from '@/components/portfolio/BrokerSyncCard'
import T212SyncCard from '@/components/portfolio/T212SyncCard'
import { perfColor } from '@/utils/formatters'
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  ArrowPathIcon,
  ArrowsRightLeftIcon,
  ArrowUpTrayIcon,
  BanknotesIcon,
  CalculatorIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpDownIcon,
  Cog6ToothIcon,
  ChartBarIcon,
  ChartPieIcon,
  CreditCardIcon,
  CpuChipIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
  LightBulbIcon,
  LockClosedIcon,
  PencilIcon,
  PlusIcon,
  ReceiptPercentIcon,
  RectangleGroupIcon,
  ShareIcon,
  Squares2X2Icon,
  ViewfinderCircleIcon,
  WalletIcon,
} from '@heroicons/react/24/outline'
import { formatDecimal } from '@/lib/displayFormat'
import { landingFontVars } from '@/components/landing/landingFonts'
import { authHeaders } from '@/lib/clientAuth'

/** Das Vier-Felder-Motiv aus dem Finclue-Logo, in Textfarbe (hell wie dunkel) */
function DepotMark() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" className="shrink-0">
      <rect x="0" y="0" width="5" height="5" rx="1.2" fill="currentColor" />
      <rect x="7" y="0" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.35" />
      <rect x="0" y="7" width="5" height="5" rx="1.2" fill="currentColor" opacity="0.35" />
      <rect x="7" y="7" width="5" height="5" rx="1.2" fill="currentColor" />
    </svg>
  )
}

/** Das Motiv als Symbol in der Navigation */
function AiNavIcon({ className }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={className}>
      <rect x="2" y="2" width="5.2" height="5.2" rx="1.3" fill="currentColor" />
      <rect x="8.8" y="2" width="5.2" height="5.2" rx="1.3" fill="currentColor" opacity="0.35" />
      <rect x="2" y="8.8" width="5.2" height="5.2" rx="1.3" fill="currentColor" opacity="0.35" />
      <rect x="8.8" y="8.8" width="5.2" height="5.2" rx="1.3" fill="currentColor" />
    </svg>
  )
}

type PortfolioNavItem = {
  key: string
  label: string
  description: string
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
  view: WorkspaceView
  group: 'depot' | 'wealth'
  premium?: boolean
}

// Reihenfolge = Wichtigkeit. "Depot" ist der Tracker, "Vermögen" die
// manuell gepflegten Konten und Sachwerte drumherum.
const PORTFOLIO_NAV_ITEMS: PortfolioNavItem[] = [
  { key: 'overview', view: 'overview', group: 'depot', label: 'Übersicht', description: 'Wert, Performance, Allokation', icon: Squares2X2Icon },
  { key: 'positions', view: 'positions', group: 'depot', label: 'Positionen', description: 'Aktien, ETFs und Renditen', icon: RectangleGroupIcon },
  { key: 'analysis', view: 'analysis', group: 'depot', label: 'Analyse', description: 'Risiko, Stresstests, Monte Carlo', icon: ChartPieIcon },
  { key: 'fundamental', view: 'fundamental', group: 'depot', label: 'Fundamental', description: 'Kennzahlen des Depots, wertgewichtet', icon: CalculatorIcon },
  { key: 'dividends', view: 'dividends', group: 'depot', label: 'Dividenden', description: 'Erträge und Prognosen', icon: BanknotesIcon, premium: true },
  { key: 'transactions', view: 'transactions', group: 'depot', label: 'Transaktionen', description: 'Käufe, Verkäufe, Cash', icon: DocumentTextIcon, premium: true },
  { key: 'realized', view: 'realized', group: 'depot', label: 'Realisierte Gewinne', description: 'Verkäufe nach Jahren', icon: ChartBarIcon },
  { key: 'taxes', view: 'taxes', group: 'depot', label: 'Steuern', description: 'Freibetrag und Verlusttöpfe', icon: ReceiptPercentIcon },
  { key: 'ai', view: 'ai', group: 'depot', label: 'KI-Analyse', description: 'Portfolio-Check', icon: CpuChipIcon, premium: true },
  { key: 'assets', view: 'assets', group: 'wealth', label: 'Vermögen', description: 'Nettovermögen aus Depots, Konten und Sachwerten', icon: WalletIcon },
  { key: 'accounts', view: 'accounts', group: 'wealth', label: 'Konten', description: 'Kontostände, Umsätze und Daueraufträge', icon: CreditCardIcon },
  { key: 'cashflow', view: 'cashflow', group: 'wealth', label: 'Cashflow', description: 'Einnahmen, Ausgaben und Sparquote', icon: ArrowsRightLeftIcon },
]

const NAV_GROUPS: Array<{ key: PortfolioNavItem['group']; label: string }> = [
  { key: 'depot', label: 'Ansichten' },
  { key: 'wealth', label: 'Vermögen' },
]

/** Direkt sichtbar unter lg, der Rest steckt unter "Mehr". Auf dem Handy nur die ersten drei. */
const MOBILE_PRIMARY_VIEWS: WorkspaceView[] = ['overview', 'positions', 'analysis', 'dividends', 'transactions']
const PHONE_PRIMARY_COUNT = 3

// Premium-Gating: gleiche Views wie die gesperrten Dashboard-Tabs
const PREMIUM_VIEW_MESSAGES: Partial<Record<WorkspaceView, string>> = {
  dividends: 'Dividenden-Übersicht ist ein Premium-Feature. Behalte alle Dividendenzahlungen im Blick.',
  transactions: 'Portfolio-Historie ist ein Premium-Feature. Verfolge alle deine Transaktionen.',
  ai: 'KI-Portfolio-Analyse ist ein Premium-Feature. Lass dein Portfolio von unserer KI analysieren.',
}

function NavButtonContent({
  item,
  isActive,
  isLocked,
  hideIconOnPhone = false,
}: {
  item: PortfolioNavItem
  isActive: boolean
  isLocked: boolean
  hideIconOnPhone?: boolean
}) {
  const Icon = item.icon
  return (
    <>
      <Icon className={`h-4 w-4 shrink-0 ${hideIconOnPhone ? 'hidden sm:block' : ''} ${isActive ? 'text-theme-primary' : ''}`} />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {isLocked && <LockClosedIcon className="h-3 w-3 shrink-0 text-amber-500" />}
    </>
  )
}

function PortfolioNavigation({
  activeView,
  onOpenView,
  isViewLocked,
  compact = false,
  depotList,
  aiAccess = false,
}: {
  activeView: WorkspaceView
  onOpenView: (view: WorkspaceView) => void
  isViewLocked: (view: WorkspaceView) => boolean
  compact?: boolean
  /** Depotliste über den Ansichten (nur Seitenleiste) */
  depotList?: React.ReactNode
  /** Neue Finclue AI (Beta) statt der bisherigen KI-Analyse */
  aiAccess?: boolean
}) {
  const [moreOpen, setMoreOpen] = useState(false)
  const navItems = useMemo(
    () => (aiAccess
      ? PORTFOLIO_NAV_ITEMS.map(item => (item.view === 'ai' ? { ...item, label: 'Finclue AI', description: 'Fragen zu deinem Depot', icon: AiNavIcon } : item))
      : PORTFOLIO_NAV_ITEMS),
    [aiAccess],
  )
  const moreRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!moreOpen) return
    const handlePointer = (event: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) setMoreOpen(false)
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false)
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [moreOpen])

  const itemClass = (isActive: boolean) =>
    isActive
      ? 'bg-white/[0.07] text-theme-primary'
      : 'text-theme-secondary hover:bg-white/[0.04] hover:text-theme-primary'

  if (compact) {
    const primary = MOBILE_PRIMARY_VIEWS
      .map(view => navItems.find(item => item.view === view))
      .filter((item): item is PortfolioNavItem => !!item)
    // Auf dem Handy wandern die hinteren Hauptreiter mit ins "Mehr"-Menü
    const phoneOnlyMore = primary.slice(PHONE_PRIMARY_COUNT)
    const more = [...phoneOnlyMore, ...navItems.filter(item => !MOBILE_PRIMARY_VIEWS.includes(item.view))]
    const isPhoneOnly = (item: PortfolioNavItem) => phoneOnlyMore.includes(item)
    const activeMore = more.find(item => item.view === activeView)
    const activeMoreIsPhoneOnly = !!activeMore && isPhoneOnly(activeMore)

    return (
      <nav className="sticky top-14 z-30 mb-4 rounded-xl border border-theme bg-theme-card p-1 lg:hidden">
        <div className="flex items-center gap-0.5">
          <div className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto">
            {primary.map((item, index) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onOpenView(item.view)}
                className={`${index >= PHONE_PRIMARY_COUNT ? 'hidden sm:inline-flex' : 'inline-flex'} min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] sm:px-3 font-medium transition-colors ${itemClass(item.view === activeView)}`}
              >
                <NavButtonContent item={item} isActive={item.view === activeView} isLocked={isViewLocked(item.view)} hideIconOnPhone />
              </button>
            ))}
          </div>
          <div ref={moreRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMoreOpen(open => !open)}
              aria-expanded={moreOpen}
              className={`inline-flex min-h-[38px] max-w-[9rem] items-center gap-1 rounded-lg px-2.5 py-1.5 text-[13px] font-medium sm:px-3 transition-colors ${itemClass(!!activeMore)} ${activeMoreIsPhoneOnly ? 'sm:bg-transparent sm:text-theme-secondary' : ''}`}
            >
              {activeMore ? (
                activeMoreIsPhoneOnly ? (
                  <>
                    <span className="truncate sm:hidden">{activeMore.label}</span>
                    <span className="hidden sm:inline">Mehr</span>
                  </>
                ) : (
                  <span className="truncate">{activeMore.label}</span>
                )
              ) : (
                'Mehr'
              )}
              <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
            </button>
            {moreOpen && (
              <div className="absolute right-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-theme bg-theme-card p-1.5 shadow-2xl">
                {NAV_GROUPS.map(group => {
                  const items = more.filter(item => item.group === group.key)
                  if (items.length === 0) return null
                  return (
                    <div key={group.key} className="py-1">
                      <p className="px-2.5 pb-1 text-[10px] font-medium uppercase tracking-[0.14em] text-theme-muted">{group.label}</p>
                      {items.map(item => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            setMoreOpen(false)
                            onOpenView(item.view)
                          }}
                          className={`${isPhoneOnly(item) ? 'flex sm:hidden' : 'flex'} w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors ${itemClass(item.view === activeView)}`}
                        >
                          <NavButtonContent item={item} isActive={item.view === activeView} isLocked={isViewLocked(item.view)} />
                        </button>
                      ))}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </nav>
    )
  }

  return (
    <aside className="sticky top-[4.5rem] hidden max-h-[calc(100vh-5rem)] w-[220px] shrink-0 self-start overflow-y-auto py-2 lg:block">
      {depotList}
      {NAV_GROUPS.map((group, index) => (
        <div key={group.key} className={index > 0 ? 'mt-5' : ''}>
          <p className="mb-1.5 px-3 text-[10px] font-medium uppercase tracking-[0.14em] text-theme-muted">{group.label}</p>
          <div className="space-y-0.5">
            {navItems.filter(item => item.group === group.key).map(item => (
              <button
                key={item.key}
                type="button"
                onClick={() => onOpenView(item.view)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors ${itemClass(item.view === activeView)}`}
              >
                <NavButtonContent item={item} isActive={item.view === activeView} isLocked={isViewLocked(item.view)} />
              </button>
            ))}
          </div>
        </div>
      ))}
    </aside>
  )
}

function DepotSwitcher({
  portfolios,
  selectedDepotId,
  selectedDepotName,
  onSelectDepot,
  depotValues,
  formatCurrency,
}: {
  portfolios: Portfolio[]
  selectedDepotId: string
  selectedDepotName: string
  onSelectDepot: (depotId: string) => void
  depotValues: Map<string, number>
  formatCurrency: (value: number) => string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handlePointer(event: Event) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  const handleSelect = (depotId: string) => {
    setOpen(false)
    if (depotId !== selectedDepotId) onSelectDepot(depotId)
  }

  const itemBase =
    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors'

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="group -ml-1 inline-flex max-w-[220px] items-center gap-1 rounded-lg px-1 py-0.5 text-[11px] text-theme-muted transition-colors hover:bg-white/[0.06] hover:text-theme-primary sm:max-w-[280px]"
      >
        <span className="truncate">{selectedDepotName}</span>
        <ChevronUpDownIcon className="h-3.5 w-3.5 shrink-0 text-theme-muted transition-colors group-hover:text-theme-primary" />
      </button>

      {open && (
        <div
          role="menu"
          className="terminal-glass-strong absolute left-0 top-full z-[60] mt-2 w-[280px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl p-1"
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-wider text-theme-muted">
            Depot wechseln
          </p>

          <div className="max-h-[320px] space-y-0.5 overflow-y-auto">
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('all')}
              className={`${itemBase} ${
                selectedDepotId === 'all'
                  ? 'bg-teal-400/10 text-teal-300'
                  : 'text-neutral-200 hover:bg-white/[0.05]'
              }`}
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.06]">
                <Squares2X2Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">Alle Depots</span>
                <span className="block truncate text-[11px] text-theme-muted">Zusammengefasst</span>
              </span>
              {selectedDepotId === 'all' && <CheckIcon className="h-4 w-4 shrink-0 text-teal-300" />}
            </button>

            {sortDepots(portfolios).map(depot => {
              const isActive = depot.id === selectedDepotId
              const brokerName = isSampleDepot(depot) ? '' : getBrokerDisplayName(depot.broker_type, depot.broker_name)
              const depotValue = depotValues.get(depot.id)
              const subtitle = [
                depotValue !== undefined ? formatCurrency(depotValue) : null,
                brokerName || null,
              ].filter(Boolean).join(' · ')
              return (
                <button
                  key={depot.id}
                  type="button"
                  role="menuitem"
                  onClick={() => handleSelect(depot.id)}
                  className={`${itemBase} ${
                    isActive ? 'bg-teal-400/10 text-teal-300' : 'text-neutral-200 hover:bg-white/[0.05]'
                  }`}
                >
                  <DepotIcon depot={depot} />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[13px] font-medium">{depotLabel(depot)}</span>
                      {isSampleDepot(depot) && <SampleBadge />}
                    </span>
                    {subtitle && (
                      <span className="block truncate text-[11px] tabular-nums text-theme-muted">{subtitle}</span>
                    )}
                  </span>
                  {isActive && <CheckIcon className="h-4 w-4 shrink-0 text-teal-300" />}
                </button>
              )
            })}
          </div>

          <div className="my-1 h-px bg-white/[0.07]" />

          <Link
            href="/analyse/portfolio/depots/neu"
            onClick={() => setOpen(false)}
            role="menuitem"
            className={`${itemBase} text-[13px] font-medium text-neutral-200 hover:bg-white/[0.05]`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-400/10 text-teal-300">
              <PlusIcon className="h-4 w-4" />
            </span>
            Neues Depot
          </Link>

          <Link
            href="/analyse/portfolio/depots"
            onClick={() => setOpen(false)}
            role="menuitem"
            className={`${itemBase} text-[13px] font-medium text-neutral-200 hover:bg-white/[0.05]`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-neutral-300">
              <Cog6ToothIcon className="h-4 w-4" />
            </span>
            Depots verwalten
          </Link>
        </div>
      )}
    </div>
  )
}

function WorkspaceSkeleton() {
  return (
    <main className="w-full px-6 py-8 pb-24">
      <div className="mx-auto max-w-[1720px] animate-pulse">
        <div className="mb-6 h-16 rounded-xl bg-white/[0.03] border border-white/[0.06]" />
        <div className="mb-6 h-14 rounded-xl bg-white/[0.03] border border-white/[0.06]" />
        <div className="grid gap-4 lg:grid-cols-4">
          {[1, 2, 3, 4].map(item => (
            <div key={item} className="h-28 rounded-xl bg-white/[0.03] border border-white/[0.06]" />
          ))}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.55fr,0.85fr]">
          <div className="h-[430px] rounded-xl bg-white/[0.03] border border-white/[0.06]" />
          <div className="h-[430px] rounded-xl bg-white/[0.03] border border-white/[0.06]" />
        </div>
      </div>
    </main>
  )
}

// Platzhalter im Kopf, solange Wert und Anzahl noch nicht zum gewählten Depot gehören
function HeaderPlaceholder({ className, animate }: { className: string; animate: boolean }) {
  return <span aria-hidden="true" className={`block rounded-md bg-white/[0.06] ${animate ? 'animate-pulse' : ''} ${className}`} />
}

// Skeleton für den Content-Bereich: wird gezeigt, solange Holdings noch laden
// (Header/Tabs stehen dann schon — vorher blitzte hier "Noch keine Positionen" auf).
function ContentSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="grid gap-4 lg:grid-cols-4">
        {[1, 2, 3, 4].map(item => (
          <div key={item} className="h-28 rounded-xl bg-white/[0.03] border border-white/[0.06]" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.55fr,0.85fr]">
        <div className="h-[380px] rounded-xl bg-white/[0.03] border border-white/[0.06]" />
        <div className="h-[380px] rounded-xl bg-white/[0.03] border border-white/[0.06]" />
      </div>
    </div>
  )
}

// Deep-Link-Schutz: gesperrte View direkt per URL geöffnet → Karte statt Inhalt
function LockedViewCard({ message }: { message: string }) {
  return (
    <div className="bg-theme-card border border-theme rounded-xl p-8 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15">
        <LockClosedIcon className="h-6 w-6 text-amber-400" />
      </div>
      <h2 className="mb-2 text-lg font-semibold text-theme-primary">Premium Feature</h2>
      <p className="mx-auto max-w-md text-sm text-theme-muted">{message}</p>
      <Link
        href={leaveDepotHref('/pricing')}
        className="mt-5 inline-flex items-center justify-center rounded-xl bg-emerald-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-400"
      >
        Jetzt upgraden
      </Link>
    </div>
  )
}

/**
 * onImport fehlt in der Sicht "Alle Depots": ein Import braucht ein Zieldepot.
 * offerSample nur, solange es noch kein Beispieldepot gibt.
 */
function EmptyPortfolio({
  onAddActivity,
  onImport,
  offerSample,
}: {
  onAddActivity: () => void
  onImport?: () => void
  offerSample: boolean
}) {
  return (
    <div className="bg-theme-card border border-theme rounded-xl p-8 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-white/[0.06]">
        <ChartBarIcon className="h-7 w-7 text-teal-300" />
      </div>
      <h2 className="mb-2 text-lg font-semibold text-theme-primary">Noch keine Positionen</h2>
      <p className="mx-auto max-w-md text-sm text-theme-muted">
        {onImport
          ? 'Lade den Export deines Brokers hoch, dann sind Käufe, Verkäufe und Dividenden auf einmal da. Oder erfasse sie einzeln von Hand.'
          : 'Erfasse deinen ersten Kauf, eine Dividende oder einen Depotübertrag.'}
      </p>
      <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
        {onImport && (
          <button
            type="button"
            onClick={onImport}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black transition-colors hover:bg-neutral-200"
          >
            <ArrowUpTrayIcon className="h-4 w-4" />
            CSV/PDF hochladen
          </button>
        )}
        <button
          type="button"
          onClick={onAddActivity}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors ${
            onImport
              ? 'border border-theme text-theme-primary hover:bg-theme-hover'
              : 'bg-white text-black hover:bg-neutral-200'
          }`}
        >
          <PlusIcon className="h-4 w-4" />
          Aktivität hinzufügen
        </button>
      </div>
      {offerSample && (
        <div className="mx-auto mt-6 max-w-xs border-t border-theme pt-5">
          <p className="mb-2 text-xs text-theme-muted">Oder erst mal ausprobieren, mit echten Daten:</p>
          <SampleDepotButton />
        </div>
      )}
    </div>
  )
}

export default function PortfolioWorkspace() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // Depot und Ansicht stehen im Pfad (/analyse/portfolio/<depot>/<ansicht>).
  // ?depot=/?view= nur noch als Rückfall für alte Links innerhalb der App.
  const route = useMemo(() => parseWorkspacePathname(pathname ?? ''), [pathname])
  const activeView: WorkspaceView = route.view !== 'overview' ? route.view : parseViewKey(searchParams.get('view'))
  // Vermögen, Konten und Cashflow gelten immer für alle Depots zusammen
  const isWealthView = WEALTH_VIEWS.includes(activeView)
  const routeDepotKey = isWealthView
    ? 'all'
    : route.depotKey !== 'all' ? route.depotKey : (searchParams.get('depot') ?? 'all')

  const p = usePortfolio(routeDepotKey)
  const aiAccess = useAiAccess()

  // Positions-Aktionen (Edit/Delete/Top-Up/Cash) — gleiche Modale wie im Dashboard
  const [editingPosition, setEditingPosition] = useState<Holding | null>(null)
  const [topUpTarget, setTopUpTarget] = useState<Holding | null>(null)
  const [showCashModal, setShowCashModal] = useState(false)
  const [showCreditModal, setShowCreditModal] = useState(false)
  const [showCSVImport, setShowCSVImport] = useState(false)
  // Zieldepot, wenn der Import aus "Alle Depots" gestartet wird
  const [importDepotId, setImportDepotId] = useState<string | null>(null)
  const [showNameModal, setShowNameModal] = useState(false)
  // Depot, dessen Dialog "Depot teilen" offen ist
  const [shareDepotId, setShareDepotId] = useState<string | null>(null)
  // Dialog mit Depotauswahl (aus "Alle Depots" geöffnet)
  const [shareChoice, setShareChoice] = useState(false)

  // Cash-Toggle für die Allokation (mit/ohne Cash im Donut)
  const [includeCashInAllocation, setIncludeCashInAllocation] = useState(true)

  // Aktivitäts-Dialog (Kauf/Verkauf/Dividende/Cash/Übertrag) — gleicher FAB wie im Dashboard
  const [activityDialogTrigger, setActivityDialogTrigger] = useState(0)
  const [showPremiumModal, setShowPremiumModal] = useState(false)
  const [premiumFeatureMessage, setPremiumFeatureMessage] = useState('')

  const handlePremiumRequired = () => {
    setPremiumFeatureMessage('Mit Premium kannst du unbegrenzt Positionen zu deinem Portfolio hinzufügen.')
    setShowPremiumModal(true)
  }

  const handleDeletePosition = async (holdingId: string) => {
    if (!confirm('Position wirklich löschen?')) return
    try {
      await p.deletePosition(holdingId)
    } catch {
      alert('Fehler beim Löschen')
    }
  }

  // Look-Through einmal für den ganzen Workspace laden (Überblick-Insights +
  // Analyse-Tab teilen sich das Ergebnis)
  const lookthrough = useLookthrough(p.holdings)

  // Superinvestor-Overlap für die Positions-Badges (gleiches Muster wie Dashboard)
  const [superInvestorCounts, setSuperInvestorCounts] = useState<Record<string, { count: number; investors: { name: string; slug: string }[] }>>({})
  const fetchSuperInvestorOverlap = useCallback(async (holdings: { symbol: string }[]) => {
    if (holdings.length === 0) return
    try {
      const res = await fetch('/api/portfolio/super-investor-overlap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ tickers: holdings.map(h => h.symbol) }),
      })
      if (res.ok) setSuperInvestorCounts(await res.json())
    } catch (error) {
      console.error('Error fetching super investor overlap:', error)
    }
  }, [])

  useEffect(() => {
    if (p.holdings.length > 0) {
      fetchSuperInvestorOverlap(p.holdings)
    }
  }, [p.holdings, fetchSuperInvestorOverlap])

  // Kurznamen aller Depots ("trade-republic", "trade-republic-2" …)
  const depotSlugs = useMemo(() => assignDepotSlugs(p.allPortfolios), [p.allPortfolios])
  const selectedDepotId = resolveDepotKey(routeDepotKey, p.allPortfolios) ?? 'all'

  /** Pfad für Depot + Ansicht, passend zum Host; übrige Query-Parameter bleiben */
  const buildHref = useCallback(
    (depotId: string, view: WorkspaceView) => {
      const params = new URLSearchParams(searchParams.toString())
      params.delete('depot')
      params.delete('view')
      const query = params.toString()
      const depotKey = depotId === 'all' ? 'all' : depotSlugs.get(depotId) ?? depotId
      return currentHostPath(`${workspacePath(depotKey, view)}${query ? `?${query}` : ''}`)
    },
    [searchParams, depotSlugs],
  )

  // Depot-ID oder veralteter Kurzname in der URL (z. B. nach Umbenennen oder
  // aus einem Mail-Link) → auf den aktuellen Kurznamen umschreiben, ohne neu
  // zu laden. "Alle Depots" bleibt, auch wenn es nur ein Depot gibt.
  useEffect(() => {
    if (p.loading || !p.portfolio || p.allPortfolios.length === 0) return
    const hasLegacyParams = searchParams.has('depot') || searchParams.has('view')
    const loadedId = p.isAllDepotsView ? 'all' : p.portfolio.id
    const resolved = resolveDepotKey(routeDepotKey, p.allPortfolios)
    // Bei nur einem Depot zeigt "alle" eben dieses Depot, ohne Kurznamen zu erzwingen
    const showsAll = resolved === 'all'
    // URL nennt schon ein anderes Depot, das gleich geladen wird: nichts tun
    if (resolved !== null && !showsAll && resolved !== loadedId) return
    if (showsAll && p.isAllDepotsView === false && p.allPortfolios.length > 1) return
    const wantedKey = showsAll || loadedId === 'all' ? 'all' : depotSlugs.get(loadedId)
    if (!wantedKey) return
    if (wantedKey === route.depotKey && !hasLegacyParams) return
    router.replace(buildHref(wantedKey === 'all' ? 'all' : loadedId, activeView), { scroll: false })
  }, [p.loading, p.portfolio, p.isAllDepotsView, p.allPortfolios, depotSlugs, route.depotKey, routeDepotKey, searchParams, activeView, buildHref, router])

  // Wert pro Depot für Seitenleiste, Karten und Umschalter
  const depotValues = useDepotValues({
    holdings: p.holdings,
    allPortfolios: p.allPortfolios,
    portfolioId: p.portfolio?.id,
    isAllDepotsView: p.isAllDepotsView,
    loading: p.loading,
    summaries: p.depotSummaries,
  })
  // Depotwechsel: die Adresse nennt schon das neue Depot, geladen ist noch das alte.
  // Bei nur einem Depot zeigt "alle" eben dieses.
  const targetDepotId = selectedDepotId === 'all' && p.allPortfolios.length === 1
    ? p.allPortfolios[0].id
    : selectedDepotId
  const isSwitchingDepot = p.loading && !!p.portfolio && targetDepotId !== p.portfolio.id
  // Die geladenen Werte gehören (noch) nicht zum gewählten Depot
  const valuesPending = !p.dataReady || isSwitchingDepot

  const isSampleOpen = !isSwitchingDepot && !p.isAllDepotsView && isSampleDepot(p.portfolio)

  // Öffentliche Links der Depots (lib/depotShare): Schild am Depotnamen und Dialog "Depot teilen"
  const depotShares = useDepotShares(p.allPortfolios.length > 0)
  const openDepotShare = !p.isAllDepotsView && p.portfolio?.id ? depotShares.shares.get(p.portfolio.id) ?? null : null
  const shareDepot = shareDepotId ? p.allPortfolios.find(depot => depot.id === shareDepotId) ?? null : null
  const closeShare = useCallback(() => setShareDepotId(null), [])
  // Teilen lässt sich jedes eigene Depot, das Beispieldepot nicht
  const shareableDepots = p.allPortfolios.filter(depot => !isSampleDepot(depot))
  /** Dialog für genau dieses Depot (Schild am Namen, Menü in "Depots verwalten") */
  const openShareFor = (depotId: string) => {
    setShareChoice(false)
    setShareDepotId(depotId)
  }
  /**
   * "Teilen" in der Kopfleiste: das offene Depot. In "Alle Depots" (und beim Beispieldepot)
   * steht kein teilbares Depot fest, dann startet der Dialog mit dem Hauptdepot und bietet die Wahl an.
   */
  const startShare = () => {
    const open = !p.isAllDepotsView && !isSampleOpen && p.portfolio?.id ? p.portfolio.id : null
    const target = open ?? (shareableDepots.find(depot => depot.is_default) ?? shareableDepots[0])?.id
    if (!target) return
    setShareChoice(!open)
    setShareDepotId(target)
  }
  const loadedDepotName = p.isAllDepotsView
    ? 'Alle Depots'
    : p.portfolio ? depotLabel(p.portfolio) : 'Portfolio'
  const targetDepot = isSwitchingDepot ? p.allPortfolios.find(depot => depot.id === targetDepotId) : undefined
  const selectedDepotName = !isSwitchingDepot
    ? loadedDepotName
    : targetDepot ? depotLabel(targetDepot) : 'Alle Depots'

  const aiDepotId = p.isAllDepotsView ? 'all' : p.portfolio?.id ?? 'all'

  const stockValue = useMemo(
    () => p.holdings.reduce((sum, holding) => sum + holding.value, 0),
    [p.holdings]
  )

  // Das Beispieldepot ist kein Vermögen, auch wenn es das einzige Depot ist
  const wealthDepots = useMemo(
    (): WealthDepot[] =>
      p.allPortfolios.filter(depot => !isSampleDepot(depot)).map(depot => {
        const summary = p.isAllDepotsView ? p.depotSummaries.get(depot.id) : undefined
        return {
          id: depot.id,
          label: depotLabel(depot),
          portfolio: depot,
          securities: p.isAllDepotsView ? summary?.stockValue ?? 0 : stockValue,
          cash: (p.isAllDepotsView ? depot.cash_position : p.cashPosition) || 0,
          credit: Math.abs(depot.broker_credit || 0),
          positions: p.isAllDepotsView ? summary?.positions ?? 0 : p.holdings.length,
          dayGain: p.isAllDepotsView ? summary?.dayGainLoss ?? null : p.dayGainLoss,
        }
      }),
    [p.allPortfolios, p.isAllDepotsView, p.depotSummaries, p.cashPosition, p.holdings.length, p.dayGainLoss, stockValue],
  )
  const wealthHoldings = useMemo(() => {
    const own = new Set(wealthDepots.map(depot => depot.id))
    return p.holdings.filter(holding => own.has(holding.portfolio_id ?? p.portfolio?.id ?? ''))
  }, [p.holdings, p.portfolio?.id, wealthDepots])

  // Depot- und Ansichtswechsel sind eigene Einträge im Verlauf, damit die
  // Zurück-Taste zur vorherigen Ansicht führt und nicht aus dem Depot heraus
  const goTo = (href: string) => {
    if (href === `${window.location.pathname}${window.location.search}`) return
    router.push(href, { scroll: false })
  }

  const openDepot = (depotId: string) => {
    goTo(buildHref(depotId, isWealthView ? 'overview' : activeView))
  }

  // Aus dem Vermögen zurück in eine Depotansicht: wieder das Depot von vorher
  const lastDepotId = useRef('all')
  useEffect(() => {
    if (!isWealthView) lastDepotId.current = selectedDepotId
    // Der Aktivitäts-Dialog hängt hier aus, sonst ginge er beim Zurückkommen von selbst auf
    else setActivityDialogTrigger(0)
  }, [isWealthView, selectedDepotId])

  // Unverändertes Beispieldepot: nur die angelegten Käufe und Dividenden (gleiche
  // Regel wie serverseitig in /api/portfolio-history). Dort sind die
  // Dividenden auch ohne Premium offen, es sind öffentliche Musterdaten.
  const isUntouchedSampleDepot =
    !p.isAllDepotsView &&
    isSampleDepot(p.portfolio) &&
    p.transactions.length > 0 &&
    p.transactions.every(
      tx => (tx.type === 'buy' || tx.type === 'dividend') && !!tx.notes?.startsWith(SAMPLE_DEPOT_NOTE_PREFIX),
    )
  const SAMPLE_UNLOCKED_VIEWS: WorkspaceView[] = ['dividends']

  const isViewLocked = (view: WorkspaceView) =>
    !p.isPremium &&
    !!PREMIUM_VIEW_MESSAGES[view] &&
    // Die neue KI hat eigene Testfragen, gesperrt ist nur die bisherige Analyse
    !(view === 'ai' && aiAccess !== false) &&
    !(isUntouchedSampleDepot && SAMPLE_UNLOCKED_VIEWS.includes(view))

  const openView = (view: WorkspaceView) => {
    if (isViewLocked(view)) {
      setPremiumFeatureMessage(PREMIUM_VIEW_MESSAGES[view] ?? '')
      setShowPremiumModal(true)
      return
    }
    goTo(buildHref(WEALTH_VIEWS.includes(view) ? 'all' : isWealthView ? lastDepotId.current : selectedDepotId, view))
  }

  // Gesperrte View per Deep-Link geöffnet (Free-User): Inhalt nicht rendern
  const lockedViewMessage = isViewLocked(activeView) ? PREMIUM_VIEW_MESSAGES[activeView] : undefined

  const importDepot = p.isAllDepotsView
    ? p.allPortfolios.find(depot => depot.id === importDepotId) ?? null
    : p.portfolio
  const depotOverview = p.isAllDepotsView ? (
    <DepotOverviewCard
      depots={p.allPortfolios}
      summaries={p.depotSummaries}
      dayLabel={p.dayLabel}
      onSelect={openDepot}
      onImport={depotId => {
        setImportDepotId(depotId)
        setShowCSVImport(true)
      }}
      formatCurrency={p.formatCurrency}
      formatPercentage={p.formatPercentage}
    />
  ) : null

  if ((p.loading || p.redirecting) && !p.portfolio) return <WorkspaceSkeleton />
  // Depotliste nicht ladbar (Netz, Supabase): Fehler mit Neuversuch statt
  // des Onboardings für Neukunden
  if (p.error && !p.portfolio) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="flex items-start gap-3 rounded-lg border border-red-500/20 bg-red-500/10 p-4">
          <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-400" />
          <div className="flex-1">
            <p className="text-sm text-red-200">Deine Depots konnten gerade nicht geladen werden.</p>
            <button
              onClick={() => p.loadPortfolio(p.depotIdParam)}
              className="mt-2 text-xs text-red-400 underline hover:text-red-300"
            >
              Erneut versuchen
            </button>
          </div>
        </div>
      </div>
    )
  }
  // Noch kein Depot angelegt → gleiches Onboarding wie im Dashboard
  if (p.hasNoDepots) return <DepotOnboarding />
  // Die Vermögensansichten zeigen ihren Ladezustand selbst
  const contentPending = valuesPending && !isWealthView

  return (
    <div className={`depot-surface ${landingFontVars} min-h-screen bg-theme-primary text-theme-primary`}>
      <header className="sticky top-0 z-50 border-b border-theme bg-theme-primary">
        <div className="flex h-14 w-full items-center justify-between gap-4 px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={leaveDepotHref('/analyse')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              title="Zurück ins Terminal"
            >
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="flex items-center gap-1.5 text-sm font-semibold leading-tight text-theme-primary">
                  <DepotMark />
                  Depot
                </p>
                {p.loading && (
                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-neutral-400">
                    Lädt
                  </span>
                )}
              </div>
              {/* Mit Seitenleiste stehen die Depots dort */}
              <div className="lg:hidden">
                <DepotSwitcher
                  portfolios={p.allPortfolios}
                  selectedDepotId={isWealthView ? '' : selectedDepotId}
                  selectedDepotName={selectedDepotName}
                  onSelectDepot={openDepot}
                  depotValues={depotValues}
                  formatCurrency={p.formatCurrency}
                />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden items-center gap-2 md:flex">
              <DepotThemeButton />
              <button
                type="button"
                onClick={p.refresh}
                disabled={p.refreshing}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
                title="Kurse aktualisieren"
              >
                <ArrowPathIcon className={`h-4 w-4 ${p.refreshing ? 'animate-spin' : ''}`} />
              </button>
              {/* Import, Teilen, Export und Aktivität gelten dem Depot. Die Vermögensansichten haben eigene Knöpfe. */}
              {!isWealthView && !p.isAllDepotsView && (
                <button
                  type="button"
                  onClick={() => setShowCSVImport(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] text-neutral-400 transition-colors hover:text-white"
                  title="CSV-Import"
                >
                  <ArrowUpTrayIcon className="h-3.5 w-3.5" />
                  Import
                </button>
              )}
              {/* Teilen steht in jeder Sicht hier, auch in "Alle Depots" (dort mit Depotauswahl im Dialog) */}
              {!isWealthView && shareableDepots.length > 0 && (
                <button
                  type="button"
                  onClick={startShare}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] text-neutral-400 transition-colors hover:text-white"
                  title="Depot über einen öffentlichen Link teilen"
                >
                  <ShareIcon className="h-3.5 w-3.5" />
                  Teilen
                  {depotShares.shares.size > 0 && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-label="Es gibt einen öffentlichen Link" />}
                </button>
              )}
              {!isWealthView && (
              <>
              <button
                type="button"
                onClick={p.exportToCSV}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                title="Als CSV exportieren"
              >
                <ArrowDownTrayIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setActivityDialogTrigger(t => t + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[13px] font-medium text-black transition-colors hover:bg-neutral-200"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                Aktivität
              </button>
              </>
              )}
            </div>
            <DepotAccountMenu isPremium={p.isPremium} />
          </div>
        </div>
      </header>

      <div className="flex w-full gap-6 px-6 lg:px-8">
        <PortfolioNavigation
          activeView={activeView}
          onOpenView={openView}
          isViewLocked={isViewLocked}
          aiAccess={!!aiAccess}
          depotList={
            <DepotSidebarList
              depots={p.allPortfolios}
              selectedId={isWealthView ? '' : selectedDepotId}
              values={depotValues}
              onSelect={openDepot}
              formatCurrency={p.formatCurrency}
            />
          }
        />

        <main className="min-w-0 flex-1 py-5 pb-20">
      <div className="w-full">
        {/* Fehler-Banner mit Retry (Wechselkurs / Kurse) */}
        {(p.error || p.exchangeRateError || p.priceLoadError) && (
          <div className="mb-4 space-y-2">
            {p.error && (
              <div className="flex items-center gap-3 rounded-lg border border-red-500/20 bg-red-500/10 p-3">
                <ExclamationTriangleIcon className="h-5 w-5 flex-shrink-0 text-red-400" />
                <p className="flex-1 text-sm text-red-200">Das Depot konnte nicht geladen werden.</p>
                <button onClick={() => p.loadPortfolio(p.depotIdParam)} className="text-xs text-red-400 underline hover:text-red-300">Erneut versuchen</button>
              </div>
            )}
            {p.exchangeRateError && (
              <div className="flex items-center gap-3 rounded-lg border border-amber-500/20 bg-amber-500/10 p-3">
                <ExclamationTriangleIcon className="h-5 w-5 flex-shrink-0 text-amber-400" />
                <p className="flex-1 text-sm text-amber-200">{p.exchangeRateError}</p>
                <button onClick={p.loadExchangeRate} className="text-xs text-amber-400 underline hover:text-amber-300">Erneut versuchen</button>
              </div>
            )}
            {p.priceLoadError && (
              <div className="flex items-center gap-3 rounded-lg border border-red-500/20 bg-red-500/10 p-3">
                <ExclamationTriangleIcon className="h-5 w-5 flex-shrink-0 text-red-400" />
                <p className="flex-1 text-sm text-red-200">{p.priceLoadError}</p>
                <button onClick={() => p.loadPortfolio(p.depotIdParam)} className="text-xs text-red-400 underline hover:text-red-300">Erneut versuchen</button>
              </div>
            )}
          </div>
        )}

        {!isWealthView && (
        <>
        <DepotCards
          depots={p.allPortfolios}
          selectedId={selectedDepotId}
          values={depotValues}
          onSelect={openDepot}
          formatCurrency={p.formatCurrency}
        />

        <section className="mb-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-xl font-semibold text-theme-primary">{selectedDepotName}</h1>
                {isSampleOpen && <SampleBadge className="self-center" />}
                {!p.isAllDepotsView && !isSwitchingDepot && (
                  <button
                    type="button"
                    onClick={() => setShowNameModal(true)}
                    className="self-center rounded-lg p-1 text-neutral-500 opacity-50 transition-all hover:bg-white/[0.06] hover:text-white hover:opacity-100"
                    title="Depot umbenennen"
                  >
                    <PencilIcon className="h-3.5 w-3.5" />
                  </button>
                )}
                {/* Öffentlicher Link: als Schild sichtbar, solange er aktiv ist, damit ihn niemand vergisst */}
                {!isSwitchingDepot && openDepotShare && p.portfolio?.id && (
                  <button
                    type="button"
                    onClick={() => openShareFor(p.portfolio!.id)}
                    className="inline-flex items-center gap-1.5 self-center rounded-md bg-emerald-500/10 px-1.5 py-1 text-[11px] font-medium leading-none transition-colors hover:bg-emerald-500/20 text-emerald-400"
                    title="Dieses Depot hat einen öffentlichen Link"
                  >
                    <ShareIcon className="h-3 w-3" />
                    Öffentlich
                  </button>
                )}
                {/* Auf schmalen Bildschirmen fehlen die Knöpfe der Kopfleiste: Teilen steht dann hier */}
                {!isSwitchingDepot && !openDepotShare && shareableDepots.length > 0 && (
                  <button
                    type="button"
                    onClick={startShare}
                    className="inline-flex items-center gap-1 self-center rounded-lg px-1.5 py-1 text-[12px] text-neutral-400 transition-colors hover:bg-white/[0.06] hover:text-white md:hidden"
                    title="Depot über einen öffentlichen Link teilen"
                  >
                    <ShareIcon className="h-3.5 w-3.5" />
                    Teilen
                  </button>
                )}
                {valuesPending ? (
                  <HeaderPlaceholder className="h-4 w-44" animate={p.loading} />
                ) : (
                  <span className="text-sm text-neutral-500">
                    {p.activeInvestments} Position{p.activeInvestments === 1 ? '' : 'en'} · {p.transactions.length} Transaktionen
                    {p.isAllDepotsView && p.countedPortfolios.length < p.allPortfolios.length && ' · Beispieldepot zählt nicht mit'}
                  </span>
                )}
              </div>
              {valuesPending ? (
                <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  {p.loading && <span className="sr-only">Depotwert wird geladen</span>}
                  <HeaderPlaceholder className="h-[30px] w-48" animate={p.loading} />
                  <HeaderPlaceholder className="h-4 w-36" animate={p.loading} />
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="depot-num text-[30px] font-semibold leading-none text-theme-primary">
                    {p.formatCurrency(p.totalValue)}
                  </span>
                  <span className="text-sm text-neutral-500">
                    {p.dayLabel}{' '}
                    <span className={`font-medium tabular-nums ${perfColor(p.dayGainLoss)}`}>
                      {p.dayGainLoss >= 0 ? '+' : ''}{p.formatCurrency(p.dayGainLoss)} · {p.formatPercentage(p.dayGainLossPercent)}
                    </span>
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-6">
              {p.exchangeRate && (
                <button
                  type="button"
                  onClick={p.loadExchangeRate}
                  className="hidden items-center gap-1 text-[11px] text-neutral-500 transition-colors hover:text-white sm:inline-flex"
                  title="Wechselkurs aktualisieren"
                >
                  USD/EUR {formatDecimal(p.exchangeRate, 4)}
                  <ArrowPathIcon className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Beispieldepot: erklären, woher es kommt, und den Weg zum eigenen Depot zeigen */}
        {isSampleOpen && p.portfolio && (
          <SampleDepotBanner
            depotName={p.portfolio.name}
            excluded={p.countedPortfolios.length < p.allPortfolios.length}
            purchaseDate={p.holdings[0]?.purchase_date}
            newDepotHref="/analyse/portfolio/depots/neu"
            onDelete={async () => {
              if (!p.portfolio?.id) return
              await p.deletePortfolio(p.portfolio.id)
              window.location.assign(currentHostPath(WORKSPACE_PATH))
            }}
          />
        )}
        </>
        )}

        <PortfolioNavigation activeView={activeView} onOpenView={openView} isViewLocked={isViewLocked} aiAccess={!!aiAccess} compact />

        {/* Beim Depotwechsel bleibt der Inhalt eingehängt und nur unsichtbar, damit Filter
            und Zeitraum erhalten bleiben und die Seite nicht zusammenfällt */}
        <div className="relative">
        {contentPending && p.loading && (
          <div className="absolute inset-x-0 top-0">
            <ContentSkeleton />
          </div>
        )}
        <div className={contentPending ? 'invisible' : undefined}>
        {/* Ein Depot ohne offene Positionen, aber mit Buchungen (alles verkauft)
            zeigt seine Ansichten: Vorher verdeckte die Leerkarte Transaktionen,
            realisierte Gewinne und Dividenden und bat erneut um einen Upload. */}
        {p.holdings.length === 0 && p.transactions.length === 0 && !isWealthView ? (
          p.loading ? <ContentSkeleton /> : (
            <div className="space-y-4">
              {activeView === 'overview' && depotOverview}
              {/* Leeres Einzeldepot: Broker-Sync anbieten — genau hier startet der Import */}
              {!p.isAllDepotsView && p.portfolio?.id && (
                <>
                  <BrokerSyncCard
                    portfolioId={p.portfolio.id}
                    formatCurrency={p.formatCurrency}
                  />
                  <T212SyncCard
                    portfolioId={p.portfolio.id}
                    brokerType={p.portfolio.broker_type}
                    formatCurrency={p.formatCurrency}
                    onSynced={p.refresh}
                  />
                </>
              )}
              <EmptyPortfolio
                onAddActivity={() => setActivityDialogTrigger(t => t + 1)}
                onImport={!p.isAllDepotsView && p.portfolio?.id ? () => setShowCSVImport(true) : undefined}
                offerSample={!p.allPortfolios.some(isSampleDepot)}
              />
            </div>
          )
        ) : lockedViewMessage ? (
          <LockedViewCard message={lockedViewMessage} />
        ) : (
          <>
            {activeView === 'overview' && (
              <div className="space-y-4">
                {depotOverview}
                <QuickStats
                  totalValue={p.totalValue}
                  securitiesValue={stockValue}
                  cashPosition={p.cashPosition}
                  brokerCredit={p.portfolio?.broker_credit || 0}
                  depotReturn={p.depotReturn}
                  xirrPercent={p.xirrPercent}
                  activeInvestments={p.activeInvestments}
                  formatCurrency={p.formatCurrency}
                  formatPercentage={p.formatPercentage}
                  onCashClick={p.isAllDepotsView ? undefined : () => setShowCashModal(true)}
                  onCreditClick={p.isAllDepotsView ? undefined : () => setShowCreditModal(true)}
                  onRealizedClick={() => openView('realized')}
                />

                {aiAccess && <DepotAsk depotId={aiDepotId} depotName={loadedDepotName} />}

                {/* Durchblick-Insights: die wichtigsten Look-Through-Erkenntnisse
                    direkt im Überblick, Details im Analyse-Tab */}
                {(lookthrough.result?.insights.length ?? 0) > 0 && (
                  <section className="bg-theme-card border border-theme rounded-xl p-5">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="flex items-center gap-2 text-sm font-medium text-theme-primary">
                        <ViewfinderCircleIcon className="h-4 w-4 text-theme-muted" />
                        Durchblick
                      </h3>
                      <button
                        type="button"
                        onClick={() => openView('analysis')}
                        className="rounded-lg px-2 py-1 text-xs font-medium text-theme-secondary transition-colors hover:bg-white/[0.05] hover:text-theme-primary"
                      >
                        Zur Analyse →
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                      {lookthrough.result!.insights.slice(0, 3).map((insight, i) => {
                        const isWarn = insight.severity === 'warn'
                        const Icon = isWarn ? ExclamationTriangleIcon : LightBulbIcon
                        return (
                          // Ruhige Karten: nur das Symbol zeigt, ob es ein Hinweis
                          // oder eine Beobachtung ist (kein großflächiges Warn-Gelb)
                          <div key={i} className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-3.5">
                            <div className="flex items-start gap-2.5">
                              <Icon className={`mt-0.5 h-4 w-4 flex-shrink-0 ${isWarn ? 'text-amber-400/90' : 'text-theme-muted'}`} />
                              <div className="min-w-0">
                                <p className="text-[13px] font-semibold leading-snug text-theme-primary">{insight.title}</p>
                                <p className="mt-1 text-[12px] leading-relaxed text-theme-muted">{insight.text}</p>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </section>
                )}

                {/* xl:items-start: die Allokation behält ihre eigene Höhe, statt auf die der linken Spalte gezogen zu werden */}
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.55fr,0.85fr] xl:items-start">
                  <section className="bg-theme-card border border-theme rounded-xl p-5">
                    <PortfolioValueChart
                      portfolioId={p.portfolio?.id || ''}
                      portfolioIds={p.isAllDepotsView ? p.countedPortfolios.map(depot => depot.id) : undefined}
                      holdings={p.holdings.map(holding => ({
                        portfolio_id: holding.portfolio_id,
                        symbol: holding.symbol,
                        quantity: holding.quantity,
                        purchase_price: holding.purchase_price,
                        current_value: holding.value,
                        purchase_date: holding.purchase_date,
                      }))}
                      cashPosition={p.cashPosition}
                      formatCurrency={p.formatCurrency}
                      onImportClick={p.portfolio?.id && p.portfolio.id !== 'all' ? () => setShowCSVImport(true) : undefined}
                    />
                  </section>

                  <section className="bg-theme-card border border-theme rounded-xl p-5">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-medium text-theme-primary">Allokation</h2>
                        <p className="mt-1 text-xs text-theme-muted">
                          {includeCashInAllocation && p.cashPosition > 0 ? 'Dein Depot als Stadt, inklusive Cash' : 'Dein Depot als Stadt, nur Wertpapiere'}
                        </p>
                      </div>
                      {p.cashPosition > 0 && (
                        <div className="flex shrink-0 whitespace-nowrap rounded-lg border border-white/[0.08] p-0.5 text-[11px] font-medium">
                          <button
                            type="button"
                            onClick={() => setIncludeCashInAllocation(true)}
                            className={`rounded-md px-2.5 py-1 transition-colors ${
                              includeCashInAllocation ? 'bg-white/[0.08] text-white' : 'text-neutral-500 hover:text-white'
                            }`}
                          >
                            Mit Cash
                          </button>
                          <button
                            type="button"
                            onClick={() => setIncludeCashInAllocation(false)}
                            className={`rounded-md px-2.5 py-1 transition-colors ${
                              !includeCashInAllocation ? 'bg-white/[0.08] text-white' : 'text-neutral-500 hover:text-white'
                            }`}
                          >
                            Ohne Cash
                          </button>
                        </div>
                      )}
                    </div>
                    <PortfolioAllocation
                      holdings={p.holdings}
                      cashPosition={p.cashPosition}
                      totalValue={p.totalValue}
                      formatCurrency={p.formatCurrency}
                      includeCash={includeCashInAllocation && p.cashPosition > 0}
                    />
                  </section>
                </div>

                {/* Earnings-Radar + anstehende Dividenden */}
                <div className="grid gap-4 lg:grid-cols-2">
                  <section className="bg-theme-card border border-theme rounded-xl overflow-hidden">
                    <EarningsRadar
                      holdings={p.holdings}
                      totalValue={p.totalValue}
                      formatCurrency={p.formatCurrency}
                    />
                  </section>
                  <section className="bg-theme-card border border-theme rounded-xl overflow-hidden">
                    <UpcomingDividendsPreview
                      holdings={p.holdings}
                      formatCurrency={p.formatCurrency}
                      onShowAll={() => openView('dividends')}
                    />
                  </section>
                </div>

                <section className="bg-theme-card border border-theme rounded-xl p-5">
                  <PositionsTable
                    holdings={p.holdings}
                    cashPosition={p.cashPosition}
                    formatCurrency={p.formatCurrency}
                    formatStockPrice={p.formatStockPrice}
                    formatPercentage={p.formatPercentage}
                    onEditPosition={setEditingPosition}
                    onDeletePosition={handleDeletePosition}
                    onTopUpPosition={setTopUpTarget}
                    onEditCash={() => setShowCashModal(true)}
                    isAllDepotsView={p.isAllDepotsView}
                    portfolioId={p.portfolio?.id}
                    historicalPerfByDepot={p.historicalPerfByDepot}
                    superInvestorCounts={superInvestorCounts}
                  />
                </section>

                {/* Verkaufte Wertpapiere */}
                <SoldPositions
                  transactions={p.transactions}
                  formatCurrency={p.formatCurrency}
                  portfolioId={p.portfolio?.id}
                  totalValue={p.totalValue}
                />
              </div>
            )}

            {/* Depots verwalten: erreichbar über das Zahnrad neben "Depots" und "Verwalten" in der Übersicht */}
            {activeView === 'depots' && (
              <DepotManager
                depots={p.allPortfolios}
                summaries={p.depotSummaries}
                onOpen={openDepot}
                onChanged={() => p.loadPortfolio(p.depotIdParam)}
                formatCurrency={p.formatCurrency}
                formatPercentage={p.formatPercentage}
                shares={depotShares.shares}
                onShare={openShareFor}
              />
            )}

            {isWealthView && (
              <WealthWorkspace
                view={activeView as WealthView}
                depots={wealthDepots}
                holdings={wealthHoldings}
                depotsReady={!valuesPending}
                sampleExcluded={wealthDepots.length === 0 && p.allPortfolios.length > 0}
                formatCurrency={p.formatCurrency}
                onOpenView={openView}
                onOpenDepot={openDepot}
              />
            )}

            {activeView === 'positions' && !p.isAllDepotsView && p.portfolio?.id && (
              <>
                <BrokerSyncCard
                  portfolioId={p.portfolio.id}
                  formatCurrency={p.formatCurrency}
                />
                <T212SyncCard
                  portfolioId={p.portfolio.id}
                  brokerType={p.portfolio.broker_type}
                  formatCurrency={p.formatCurrency}
                  onSynced={p.refresh}
                />
              </>
            )}

            {activeView === 'positions' && (
              <section className="bg-theme-card border border-theme rounded-xl p-5">
                <PositionsTable
                  holdings={p.holdings}
                  cashPosition={p.cashPosition}
                  formatCurrency={p.formatCurrency}
                  formatStockPrice={p.formatStockPrice}
                  formatPercentage={p.formatPercentage}
                  onEditPosition={setEditingPosition}
                  onDeletePosition={handleDeletePosition}
                  onTopUpPosition={setTopUpTarget}
                  onEditCash={() => setShowCashModal(true)}
                  isAllDepotsView={p.isAllDepotsView}
                  portfolioId={p.portfolio?.id}
                  historicalPerfByDepot={p.historicalPerfByDepot}
                  superInvestorCounts={superInvestorCounts}
                />
              </section>
            )}

            {activeView === 'analysis' && (
              <AnalysisTab
                lookthrough={lookthrough}
                holdings={p.holdings}
                cashPosition={p.cashPosition}
                totalValue={p.totalValue}
                formatCurrency={p.formatCurrency}
                formatPercentage={p.formatPercentage}
                portfolioId={p.isAllDepotsView ? undefined : p.portfolio?.id}
                portfolioIds={p.isAllDepotsView ? p.countedPortfolios.map(depot => depot.id) : undefined}
              />
            )}

            {activeView === 'fundamental' && (
              <FundamentalTab
                holdings={p.holdings}
                formatCurrency={p.formatCurrency}
              />
            )}

            {activeView === 'dividends' && (
              <DividendsTab
                transactions={p.transactions}
                holdings={p.holdings}
                totalPortfolioValue={p.totalValue}
                formatCurrency={p.formatCurrency}
                isAllDepotsView={p.isAllDepotsView}
              />
            )}

            {activeView === 'realized' && (
              <RealizedGainsTab
                transactions={p.transactions}
                realizedGainByTxId={p.realizedGainByTxId}
                formatCurrency={p.formatCurrency}
                formatPercentage={p.formatPercentage}
                isAllDepotsView={p.isAllDepotsView}
              />
            )}

            {activeView === 'taxes' && (
              <TaxesTab
                holdings={p.holdings}
                allPortfolios={p.allPortfolios}
                currentPortfolioId={p.isAllDepotsView ? undefined : p.portfolio?.id}
                formatCurrency={p.formatCurrency}
                reloadKey={p.transactions.length}
              />
            )}

            {activeView === 'transactions' && (
              <>
                <QuickTradeEntry
                  holdings={p.holdings}
                  allPortfolios={p.countedPortfolios}
                  isAllDepotsView={p.isAllDepotsView}
                  currentPortfolioId={p.isAllDepotsView ? undefined : p.portfolio?.id}
                  formatCurrency={p.formatCurrency}
                  onSaved={() => p.loadPortfolio(p.depotIdParam)}
                />
                <FreshMoneyCard
                  transactions={p.transactions}
                  formatCurrency={p.formatCurrency}
                />
                <TransactionsList
                  portfolioId={p.portfolio?.id || ''}
                  transactions={p.transactions}
                  realizedGainByTxId={p.realizedGainByTxId}
                  onDeleteTransaction={p.deleteTransaction}
                  onUpdateTransaction={p.updateTransaction}
                  formatCurrency={p.formatCurrency}
                  isAllDepotsView={p.isAllDepotsView}
                />
              </>
            )}

            {activeView === 'ai' && (
              aiAccess === null ? <ContentSkeleton />
              : aiAccess ? <DepotAiView depotId={aiDepotId} depotName={loadedDepotName} />
              : <AIAnalyseTab holdings={p.holdings} portfolioId={p.portfolio?.id} />
            )}
          </>
        )}
        </div>
        </div>
      </div>
        </main>
      </div>
      <EditPositionModal
        holding={editingPosition}
        onClose={() => setEditingPosition(null)}
        onSave={p.updatePosition}
      />
      <TopUpPositionModal
        holding={topUpTarget}
        onClose={() => setTopUpTarget(null)}
        onTopUp={p.topUpPosition}
        formatStockPrice={p.formatStockPrice}
      />
      <CashEditModal
        open={showCashModal}
        cashPosition={p.cashPosition}
        formatCurrency={p.formatCurrency}
        onClose={() => setShowCashModal(false)}
        onSave={p.updateCashPosition}
      />
      <BrokerCreditModal
        open={showCreditModal}
        brokerCredit={p.portfolio?.broker_credit || 0}
        formatCurrency={p.formatCurrency}
        onClose={() => setShowCreditModal(false)}
        onSave={p.updateBrokerCredit}
      />
      <RenamePortfolioModal
        open={showNameModal}
        currentName={p.portfolio?.name || ''}
        onClose={() => setShowNameModal(false)}
        onSave={p.updatePortfolioName}
      />
      <ShareDepotModal
        depot={shareDepot ? { id: shareDepot.id, name: depotLabel(shareDepot) } : null}
        share={shareDepot ? depotShares.shares.get(shareDepot.id) ?? null : null}
        choices={shareChoice ? shareableDepots.map(depot => ({ id: depot.id, name: depotLabel(depot), shared: depotShares.shares.has(depot.id) })) : undefined}
        onChoose={setShareDepotId}
        onSave={depotShares.save}
        onClose={closeShare}
      />
      {importDepot && (
        <CSVImportModal
          isOpen={showCSVImport}
          onClose={() => {
            setShowCSVImport(false)
            setImportDepotId(null)
          }}
          portfolioId={importDepot.id}
          portfolioName={importDepot.name}
          onImportComplete={() => p.loadPortfolio(p.depotIdParam)}
        />
      )}
      <PremiumUpgradeModal
        isOpen={showPremiumModal}
        onClose={() => setShowPremiumModal(false)}
        feature={premiumFeatureMessage}
      />

      {/* FAB - Aktivität hinzufügen */}
      {!isWealthView && <AddActivityFAB
        portfolioId={p.portfolio?.id || ''}
        holdings={p.holdings}
        isPremium={p.isPremium}
        holdingsCount={p.holdings.length}
        cashPosition={p.cashPosition}
        tracksCash={p.tracksCash}
        formatCurrency={p.formatCurrency}
        formatStockPrice={p.formatStockPrice}
        isAllDepotsView={p.isAllDepotsView}
        allPortfolios={p.countedPortfolios}
        onAddPosition={p.addPosition}
        onTopUpPosition={p.topUpPosition}
        onSellPosition={p.sellPosition}
        onAddDividend={p.addDividend}
        onAddCash={p.addCash}
        onAddTransfer={p.addTransfer}
        onComplete={() => p.loadPortfolio(p.depotIdParam)}
        onPremiumRequired={handlePremiumRequired}
        openTrigger={activityDialogTrigger}
        onPickDepot={openDepot}
      />}
    </div>
  )
}
