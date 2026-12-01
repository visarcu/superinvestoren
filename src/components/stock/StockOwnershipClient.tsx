// src/components/stock/StockOwnershipClient.tsx
// Ansicht "Eigentümer" im Bereich Investoren: Anteile von Institutionen,
// Insidern und Streubesitz. Stand früher am Ende des Überblicks.
'use client'

import React from 'react'
import OwnershipSection from '@/components/OwnershipSection'
import LoadingSpinner from '@/components/LoadingSpinner'
import { usePremium } from './usePremium'

export default function StockOwnershipClient({ ticker }: { ticker: string }) {
  const { isPremium, loading } = usePremium()
  if (loading) {
    return <div className="flex h-64 items-center justify-center"><LoadingSpinner /></div>
  }
  return <OwnershipSection ticker={ticker} isPremium={isPremium} />
}
