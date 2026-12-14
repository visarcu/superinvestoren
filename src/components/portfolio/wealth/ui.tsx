// src/components/portfolio/wealth/ui.tsx
// Bausteine für Vermögen, Konten und Cashflow. Geschrieben für dunklen Grund,
// im hellen Design stellt depot-theme.css die Farben um.
'use client'

import React, { useEffect, useId, useRef, useState } from 'react'
import {
  AcademicCapIcon,
  ArrowPathIcon,
  ArrowsRightLeftIcon,
  ArrowTrendingUpIcon,
  BanknotesIcon,
  BriefcaseIcon,
  BuildingLibraryIcon,
  CakeIcon,
  ChartBarIcon,
  CreditCardIcon,
  CubeIcon,
  CurrencyDollarIcon,
  EllipsisHorizontalIcon,
  HeartIcon,
  HomeIcon,
  LockClosedIcon,
  PuzzlePieceIcon,
  ReceiptPercentIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  ShoppingCartIcon,
  SparklesIcon,
  TicketIcon,
  TruckIcon,
  UserGroupIcon,
  WalletIcon,
  WifiIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import type { AssetCategory } from '@/lib/wealth/types'

type IconType = React.ComponentType<React.SVGProps<SVGSVGElement>>

export const ASSET_ICONS: Record<AssetCategory, IconType> = {
  cash: WalletIcon,
  tagesgeld: BanknotesIcon,
  festgeld: LockClosedIcon,
  kreditkarte: CreditCardIcon,
  depot_extern: ChartBarIcon,
  vorsorge: ShieldCheckIcon,
  immobilie: HomeIcon,
  fahrzeug: TruckIcon,
  krypto: CubeIcon,
  edelmetall: SparklesIcon,
  sonstiges: PuzzlePieceIcon,
  kredit: BuildingLibraryIcon,
}

const CASHFLOW_ICONS: Record<string, IconType> = {
  gehalt: BriefcaseIcon,
  nebeneinkunft: CurrencyDollarIcon,
  zuschuss: UserGroupIcon,
  kapital: ArrowTrendingUpIcon,
  erstattung: ArrowPathIcon,
  einnahme: BanknotesIcon,
  wohnen: HomeIcon,
  lebensmittel: ShoppingCartIcon,
  gastro: CakeIcon,
  mobilitaet: TruckIcon,
  shopping: ShoppingBagIcon,
  abos: WifiIcon,
  versicherung: ShieldCheckIcon,
  gesundheit: HeartIcon,
  freizeit: TicketIcon,
  familie: AcademicCapIcon,
  kreditrate: BuildingLibraryIcon,
  steuern: ReceiptPercentIcon,
  bargeld: BanknotesIcon,
  sparen: ArrowTrendingUpIcon,
  umbuchung: ArrowsRightLeftIcon,
}

export function CashflowIcon({ category, className = 'h-4 w-4' }: { category: string; className?: string }) {
  const Icon = CASHFLOW_ICONS[category] ?? EllipsisHorizontalIcon
  return <Icon className={className} />
}

export function IconTile({ children, size = 32 }: { children: React.ReactNode; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-lg bg-theme-secondary text-theme-secondary"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Flächen
// ---------------------------------------------------------------------------

export function Card({
  title,
  subtitle,
  action,
  children,
  className = '',
  flush = false,
}: {
  title?: React.ReactNode
  subtitle?: React.ReactNode
  action?: React.ReactNode
  children?: React.ReactNode
  className?: string
  /** Inhalt ohne Innenabstand (Tabellen, Listen) */
  flush?: boolean
}) {
  return (
    <section className={`rounded-xl border border-theme bg-theme-card ${flush ? 'overflow-hidden' : 'p-5'} ${className}`}>
      {(title || action) && (
        <div className={`flex flex-wrap items-start justify-between gap-3 ${flush ? 'border-b border-theme px-5 py-4' : 'mb-4'}`}>
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-theme-primary">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-theme-muted">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Tile({
  label,
  value,
  valueClass = 'text-theme-primary',
  children,
  onClick,
}: {
  label: string
  value: React.ReactNode
  valueClass?: string
  children?: React.ReactNode
  onClick?: () => void
}) {
  const body = (
    <>
      <p className="mb-1 text-xs text-theme-muted">{label}</p>
      <p className={`depot-num truncate text-lg font-semibold ${valueClass}`}>{value}</p>
      {children && <div className="mt-1 text-xs text-theme-muted">{children}</div>}
    </>
  )
  const className = 'w-full rounded-xl border border-theme bg-theme-card p-4 text-left'
  return onClick ? (
    <button type="button" onClick={onClick} className={`${className} flex flex-col justify-start transition-colors hover:bg-theme-hover`}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { key: T; label: string }[]
  onChange: (value: T) => void
  /** Name der Gruppe für Vorleseprogramme */
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="flex w-fit gap-1 rounded-lg border border-theme p-0.5">
      {options.map(option => (
        <button
          key={option.key}
          type="button"
          aria-pressed={value === option.key}
          onClick={() => onChange(option.key)}
          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs transition-colors ${
            value === option.key ? 'bg-theme-hover text-theme-primary' : 'text-theme-muted hover:text-theme-primary'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  children,
  actions,
}: {
  icon: React.ReactNode
  title: string
  children: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="rounded-xl border border-theme bg-theme-card px-6 py-14 text-center">
      <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-theme-secondary text-theme-secondary">{icon}</div>
      <h2 className="text-sm font-semibold text-theme-primary">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-theme-muted">{children}</p>
      {actions && <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  )
}

/** Veränderung mit Vorzeichen und Farbe. `inverse`: weniger ist gut (Schulden, Ausgaben). */
export function Delta({
  value,
  format,
  percent,
  inverse = false,
  className = '',
}: {
  value: number
  format: (value: number) => string
  percent?: number | null
  inverse?: boolean
  className?: string
}) {
  const flat = Math.abs(value) < 0.005
  const good = inverse ? value < 0 : value > 0
  const tone = flat ? 'text-theme-muted' : good ? 'text-emerald-400' : 'text-red-400'
  return (
    <span className={`tabular-nums ${tone} ${className}`}>
      {flat ? '±0' : `${value > 0 ? '+' : '−'}${format(Math.abs(value))}`}
      {!flat && percent !== null && percent !== undefined && Number.isFinite(percent) && ` (${percent > 0 ? '+' : '−'}${formatPercent(Math.abs(percent))})`}
    </span>
  )
}

export function formatPercent(value: number, digits = 1): string {
  return `${value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`
}

/** Achsenbeschriftung: 1.500 → "1,5k", 320.000 → "320k", 1.200.000 → "1,2 Mio." */
export function formatAxis(value: number): string {
  const abs = Math.abs(value)
  const short = (divisor: number, digits: number) => (abs / divisor).toLocaleString('de-DE', { maximumFractionDigits: digits })
  const text = abs >= 1_000_000 ? `${short(1_000_000, 2)} Mio.` : abs >= 1_000 ? `${short(1_000, 1)}k` : short(1, abs < 10 ? 2 : 0)
  return value < 0 ? `−${text}` : text
}

/** Kleine Verlaufslinie ohne Achsen, nur zur Orientierung neben dem Wert */
export function Sparkline({ values, width = 88, height = 26 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min
  const x = (index: number) => (index / (values.length - 1)) * (width - 4) + 2
  const y = (value: number) => (span < 0.005 ? height / 2 : height - 3 - ((value - min) / span) * (height - 6))
  const path = values.map((value, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join('')
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="shrink-0 text-theme-muted">
      <path d={path} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={2} fill="currentColor" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Knöpfe und Felder
// ---------------------------------------------------------------------------

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; tone?: 'primary' | 'secondary' | 'danger'; small?: boolean }

export function Button({ busy = false, tone = 'secondary', small = false, className = '', disabled, children, ...rest }: ButtonProps) {
  const tones = {
    primary: 'bg-white text-black hover:bg-neutral-200 disabled:bg-theme-secondary disabled:text-theme-muted',
    secondary: 'border border-theme text-theme-secondary hover:bg-theme-hover hover:text-theme-primary disabled:opacity-50',
    danger: 'border border-red-500/30 text-red-400 hover:bg-red-500/10 disabled:opacity-50',
  }
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-colors disabled:cursor-not-allowed ${
        small ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-[13px]'
      } ${tones[tone]} ${className}`}
    >
      {busy && <ArrowPathIcon className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  )
}

export function IconButton({ label, className = '', children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-theme-muted transition-colors hover:bg-theme-hover hover:text-theme-primary disabled:cursor-not-allowed disabled:opacity-30 ${className}`}
    >
      {children}
    </button>
  )
}

export const inputClass =
  'w-full rounded-lg border border-theme bg-theme-input px-3 py-2 text-sm text-theme-primary placeholder:text-theme-muted focus:border-teal-400/50 focus:outline-none focus-visible:rounded-lg disabled:opacity-60'

export function Field({
  label,
  hint,
  error,
  children,
  className = '',
}: {
  label: string
  hint?: React.ReactNode
  error?: string | null
  children: (id: string) => React.ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-theme-secondary">
        {label}
      </label>
      {children(id)}
      {error ? <p className="mt-1 text-[11px] text-red-400">{error}</p> : hint ? <p className="mt-1 text-[11px] leading-relaxed text-theme-muted">{hint}</p> : null}
    </div>
  )
}

/**
 * Textfeld statt type=number: nur so funktionieren "1.234,56" und das deutsche Komma
 * überall. `signed` zeigt einen Knopf fürs Vorzeichen, die Zifferntastatur am iPhone
 * hat kein Minus.
 */
export function AmountInput({
  id,
  value,
  onChange,
  suffix = '€',
  placeholder = '0,00',
  autoFocus,
  signed = false,
  label,
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  suffix?: string
  placeholder?: string
  autoFocus?: boolean
  signed?: boolean
  /** Nur nötig ohne umgebendes Field */
  label?: string
}) {
  return (
    <div className="relative">
      {signed && (
        <button
          type="button"
          onClick={() => onChange(/^\s*[-−]/.test(value) ? value.replace(/^\s*[-−]\s*/, '') : `-${value.trim()}`)}
          aria-label="Vorzeichen wechseln"
          title="Vorzeichen wechseln"
          className="absolute inset-y-1 left-1 flex w-8 items-center justify-center rounded-md text-sm text-theme-muted transition-colors hover:bg-theme-hover hover:text-theme-primary"
        >
          ±
        </button>
      )}
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        data-autofocus={autoFocus || undefined}
        className={`${inputClass} pr-9 tabular-nums ${signed ? '!pl-11' : ''}`}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-theme-muted">{suffix}</span>
    </div>
  )
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-300">
      {children}
    </p>
  )
}

/** Aktion mit Ladezustand und Fehlertext. `run` liefert true, wenn sie geklappt hat. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const active = useRef(false)
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    // Doppelklick: der zweite kommt an, bevor der Knopf gesperrt gezeichnet ist
    if (active.current) return false
    active.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Das hat nicht geklappt.')
      return false
    } finally {
      active.current = false
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

// ---------------------------------------------------------------------------
// Dialog und Seitenpanel
// ---------------------------------------------------------------------------

/** Escape schließt, der Fokus bleibt im Dialog und kehrt danach zurück, dahinter scrollt nichts */
function useModal(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const panel = ref.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const wanted = panel?.querySelector<HTMLElement>('[data-autofocus]')
    // Am Handy würde der Fokus sofort die Tastatur über den halben Dialog schieben
    if (wanted && window.matchMedia('(pointer: fine)').matches) wanted.focus()
    else panel?.focus()
    const onKey = (event: KeyboardEvent) => {
      // Liegt ein weiterer Dialog darüber, gehört die Taste ihm
      const open = document.querySelectorAll('[data-wealth-modal]')
      if (open[open.length - 1] !== panel) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab' || !panel) return
      const items = [...panel.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex="0"]')].filter(
        item => !item.hasAttribute('disabled') && item.offsetParent !== null,
      )
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [])
  return ref
}

export function Dialog({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide = false,
  onSubmit,
}: {
  title: string
  subtitle?: React.ReactNode
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  wide?: boolean
  /** Macht den Dialog zum Formular (Enter speichert) */
  onSubmit?: () => void
}) {
  const ref = useModal(onClose)
  const titleId = useId()
  const body = (
    <>
      <div className="flex items-start justify-between gap-4 border-b border-theme px-5 py-4">
        <div className="min-w-0">
          <h2 id={titleId} className="text-[15px] font-semibold text-theme-primary">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-theme-muted">{subtitle}</p>}
        </div>
        <IconButton label="Schließen" onClick={onClose} className="-mr-1.5 -mt-0.5">
          <XMarkIcon className="h-5 w-5" />
        </IconButton>
      </div>
      <div className="px-5 py-5">{children}</div>
      {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-theme px-5 py-4">{footer}</div>}
    </>
  )
  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-black/80 backdrop-blur-md" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <div className="flex min-h-full items-end justify-center sm:items-center sm:p-4" onMouseDown={event => event.target === event.currentTarget && onClose()}>
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          data-wealth-modal=""
          tabIndex={-1}
          className={`terminal-glass-strong w-full rounded-t-2xl focus-visible:rounded-b-none focus-visible:rounded-t-2xl focus-visible:outline-none sm:rounded-2xl sm:focus-visible:rounded-2xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
        >
          {onSubmit ? (
            <form
              noValidate
              onSubmit={event => {
                event.preventDefault()
                onSubmit()
              }}
            >
              {body}
            </form>
          ) : (
            body
          )}
        </div>
      </div>
    </div>
  )
}

/** Panel am rechten Rand, am Handy über die ganze Breite */
export function Drawer({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useModal(onClose)
  return (
    <div className="fixed inset-0 z-[55] bg-black/60" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-wealth-modal=""
        tabIndex={-1}
        className="absolute inset-y-0 right-0 w-full overflow-y-auto border-l border-theme bg-theme-card focus-visible:rounded-none focus-visible:outline-none sm:max-w-md"
      >
        {children}
      </div>
    </div>
  )
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string
  children: React.ReactNode
  confirmLabel: string
  onConfirm: () => Promise<unknown>
  onClose: () => void
}) {
  const { busy, error, run } = useAction()
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>Abbrechen</Button>
          <Button
            tone="danger"
            busy={busy}
            onClick={async () => {
              if (await run(onConfirm)) onClose()
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed text-theme-secondary">
        <div>{children}</div>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Dialog>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl border border-theme bg-theme-card ${className}`} />
}
