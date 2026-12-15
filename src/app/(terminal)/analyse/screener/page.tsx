// src/app/(terminal)/analyse/screener/page.tsx
// Früherer Screener. Seit dem 2026-12-06 ersetzt ihn der Aktien-Finder in der
// Seitenleiste, die alte Seite war nirgends mehr verlinkt und ist entfernt
// (Entscheidung vom 2026-12-15). Alte Lesezeichen landen im Finder. Die Route
// /api/screener bleibt: die App nutzt sie.
import { redirect } from 'next/navigation'

export default function LegacyScreenerPage() {
  redirect('/analyse/finder')
}
