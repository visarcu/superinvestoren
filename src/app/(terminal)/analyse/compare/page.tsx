// src/app/(terminal)/analyse/compare/page.tsx
import ChartBuilder from '@/components/chart-builder/ChartBuilder'

export const metadata = {
  title: 'Aktienvergleich',
  description: 'Umsatz, Margen, Cashflow und Bewertung mehrerer Aktien über die Jahre oder Quartale vergleichen',
}

export default function ComparePage() {
  return <ChartBuilder />
}
