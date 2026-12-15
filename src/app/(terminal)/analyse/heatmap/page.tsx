// src/app/(terminal)/analyse/heatmap/page.tsx
// Frühere Heatmap des S&P 500. Die Seite war nirgends mehr verlinkt und ist
// entfernt (Entscheidung vom 2026-12-15). Alte Lesezeichen landen im Dashboard.
import { redirect } from 'next/navigation'

export default function LegacyHeatmapPage() {
  redirect('/analyse')
}
