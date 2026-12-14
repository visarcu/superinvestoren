// src/components/portfolio/wealth/WealthWorkspace.tsx
// Rahmen für Vermögen, Konten und Cashflow: lädt die Daten einmal, hält Dialoge
// und Rückmeldungen und bleibt beim Wechsel zwischen den drei Ansichten stehen.
'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ExclamationTriangleIcon, XMarkIcon } from '@heroicons/react/24/outline'
import type { Holding } from '@/hooks/usePortfolio'
import { useWealth } from '@/hooks/useWealth'
import type { QuickBooking } from '@/lib/wealth/quickEntry'
import { isAccount, type Booking } from '@/lib/wealth/types'
import AccountsView, { NO_FILTER, type BookingFilter } from './AccountsView'
import AssetDialog from './AssetDialog'
import AssetDrawer from './AssetDrawer'
import BookingDialog from './BookingDialog'
import CashflowView from './CashflowView'
import ImportDialog from './ImportDialog'
import { buildModel, type WealthDepot } from './model'
import { Button, IconButton, Skeleton } from './ui'
import UpdateValuesDialog from './UpdateValuesDialog'
import WealthOverview from './WealthOverview'

export type WealthView = 'assets' | 'accounts' | 'cashflow'

export const WEALTH_VIEWS: readonly string[] = ['assets', 'accounts', 'cashflow']

type OpenDialog =
  | { kind: 'asset'; id?: string; accountsOnly?: boolean }
  | { kind: 'values' }
  | { kind: 'booking'; booking?: Booking; draft?: QuickBooking; recurring?: boolean }
  | { kind: 'import' }

interface Notice {
  message: string
  action?: { label: string; run: () => Promise<unknown> }
}

export default function WealthWorkspace({
  view,
  depots,
  holdings,
  depotsReady,
  sampleExcluded,
  formatCurrency: formatDepotCurrency,
  onOpenView,
  onOpenDepot,
}: {
  view: WealthView
  /** Eigene Depots ohne das Beispieldepot */
  depots: WealthDepot[]
  holdings: Holding[]
  /** Bewertung aller Depots ist geladen */
  depotsReady: boolean
  sampleExcluded: boolean
  formatCurrency: (value: number) => string
  onOpenView: (view: WealthView) => void
  onOpenDepot: (depotId: string) => void
}) {
  const wealth = useWealth()
  const model = useMemo(() => buildModel(wealth, depots), [wealth, depots])
  const [filter, setFilter] = useState<BookingFilter>(NO_FILTER)
  const [dialog, setDialog] = useState<OpenDialog | null>(null)
  const [drawerId, setDrawerId] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  // Überall das echte Minuszeichen, wie in den Veränderungen daneben
  const formatCurrency = useCallback((value: number) => formatDepotCurrency(value).replace(/^-/, '−'), [formatDepotCurrency])
  const notify = useCallback((message: string, action?: Notice['action']) => setNotice({ message, action }), [])
  const closeDialog = useCallback(() => setDialog(null), [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), notice.action ? 10_000 : 5_000)
    return () => window.clearTimeout(timer)
  }, [notice])

  // Ansicht gewechselt (auch über die Zurück-Taste): offene Fenster gehören zur alten
  useEffect(() => {
    setDialog(null)
    setDrawerId(null)
  }, [view])

  const runAction = async (action: NonNullable<Notice['action']>) => {
    try {
      await action.run()
      setNotice({ message: 'Erledigt' })
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : 'Das hat nicht geklappt.' })
    }
  }

  if (wealth.status === 'loading') {
    return (
      <div role="status">
        <span className="sr-only">Deine Daten werden geladen</span>
        <div className="space-y-4">
          <Skeleton className="h-14 max-w-xs" />
          <Skeleton className="h-72" />
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24" />)}</div>
        </div>
      </div>
    )
  }
  if (wealth.status === 'error') {
    return (
      <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/10 p-4">
        <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
        <div className="space-y-3">
          <p className="text-sm text-theme-primary">Deine Konten und Vermögenswerte ließen sich gerade nicht laden. Gespeichertes ist nicht verloren.</p>
          <Button small onClick={wealth.reload}>Erneut versuchen</Button>
        </div>
      </div>
    )
  }

  const drawerEntry = model.entries.find(entry => entry.asset.id === drawerId)
  const editedEntry = dialog?.kind === 'asset' && dialog.id ? model.entries.find(entry => entry.asset.id === dialog.id) : undefined

  const showBookings = (next: Partial<BookingFilter>) => {
    setFilter({ ...NO_FILTER, ...next })
    onOpenView('accounts')
    window.scrollTo({ top: 0 })
  }

  return (
    <>
      {view === 'assets' && (
        <WealthOverview
          wealth={wealth}
          model={model}
          holdings={holdings}
          depotsReady={depotsReady}
          sampleExcluded={sampleExcluded}
          formatCurrency={formatCurrency}
          onAdd={() => setDialog({ kind: 'asset' })}
          onUpdateValues={() => setDialog({ kind: 'values' })}
          onOpenEntry={setDrawerId}
          onOpenDepot={onOpenDepot}
          onOpenAccounts={() => onOpenView('accounts')}
        />
      )}
      {view === 'accounts' && (
        <AccountsView
          wealth={wealth}
          model={model}
          filter={filter}
          onFilter={setFilter}
          formatCurrency={formatCurrency}
          onAddAccount={() => setDialog({ kind: 'asset', accountsOnly: true })}
          onOpenEntry={setDrawerId}
          onBook={draft => setDialog({ kind: 'booking', draft })}
          onOpenBooking={booking => setDialog({ kind: 'booking', booking })}
          onAddRecurring={() => setDialog({ kind: 'booking', recurring: true })}
          onImport={() => setDialog({ kind: 'import' })}
          onNotice={notify}
        />
      )}
      {view === 'cashflow' && (
        <CashflowView
          wealth={wealth}
          model={model}
          formatCurrency={formatCurrency}
          onImport={() => setDialog({ kind: 'import' })}
          onAddAccount={() => setDialog({ kind: 'asset', accountsOnly: true })}
          onShowBookings={showBookings}
        />
      )}

      {drawerEntry && (
        <AssetDrawer
          key={drawerEntry.asset.id}
          entry={drawerEntry}
          wealth={wealth}
          formatCurrency={formatCurrency}
          onClose={() => setDrawerId(null)}
          onEdit={() => setDialog({ kind: 'asset', id: drawerEntry.asset.id })}
          onOpenBookings={() => {
            setDrawerId(null)
            showBookings({ account: drawerEntry.asset.id })
          }}
          onNotice={notify}
        />
      )}
      {dialog?.kind === 'asset' && (
        <AssetDialog
          wealth={wealth}
          entry={editedEntry}
          accountsOnly={dialog.accountsOnly || (!!editedEntry && isAccount(editedEntry.asset.category))}
          onClose={closeDialog}
          onSaved={message => notify(message)}
        />
      )}
      {dialog?.kind === 'values' && (
        <UpdateValuesDialog wealth={wealth} model={model} formatCurrency={formatCurrency} onClose={closeDialog} onSaved={message => notify(message)} />
      )}
      {dialog?.kind === 'booking' && (
        <BookingDialog
          wealth={wealth}
          model={model}
          booking={dialog.booking}
          draft={dialog.draft}
          startRecurring={dialog.recurring}
          defaultAccount={filter.account}
          formatCurrency={formatCurrency}
          onClose={closeDialog}
          onSaved={message => notify(message)}
        />
      )}
      {dialog?.kind === 'import' && (
        <ImportDialog
          wealth={wealth}
          model={model}
          defaultAccount={model.accounts.some(entry => entry.asset.id === filter.account) ? filter.account : null}
          formatCurrency={formatCurrency}
          onClose={closeDialog}
          onDone={accountId => showBookings({ account: accountId })}
        />
      )}

      {/* Immer im Dokument, damit Vorleseprogramme die Meldung mitbekommen */}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-6 z-[70] flex justify-center">
        {notice && (
          <div className="terminal-glass-strong pointer-events-auto flex max-w-md items-center gap-3 rounded-xl py-2 pl-4 pr-2 text-[13px] text-theme-primary">
            <span className="min-w-0 flex-1">{notice.message}</span>
            {notice.action && (
              <button type="button" onClick={() => runAction(notice.action!)} className="shrink-0 rounded-lg px-2 py-1 font-medium text-teal-300 transition-colors hover:bg-theme-hover">
                {notice.action.label}
              </button>
            )}
            <IconButton label="Meldung schließen" onClick={() => setNotice(null)}><XMarkIcon className="h-4 w-4" /></IconButton>
          </div>
        )}
      </div>
    </>
  )
}
