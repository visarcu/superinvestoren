// src/components/stock/StockSegmentsClient.tsx
// Ansicht "Segmente" im Bereich Zahlen: die Kennzahlen aus den SEC-Berichten
// (Umsatz nach Produkten und Regionen, Stückzahlen) und die Effizienz. Beides
// stand früher im Überblick.
'use client'

import React from 'react'
import CompanyKPICharts from '@/components/CompanyKPICharts'
import CompanyEfficiencyMetrics from '@/components/CompanyEfficiencyMetrics'
import LoadingSpinner from '@/components/LoadingSpinner'
import { usePremium } from './usePremium'

export default function StockSegmentsClient({ ticker }: { ticker: string }) {
  const { isPremium, loading } = usePremium()
  if (loading) {
    return <div className="flex h-64 items-center justify-center"><LoadingSpinner /></div>
  }
  return (
    <div className="space-y-6">
      <CompanyKPICharts ticker={ticker} isPremium={isPremium} />
      <CompanyEfficiencyMetrics ticker={ticker} isPremium={isPremium} />
    </div>
  )
}
