// src/app/(terminal)/analyse/lists/[[...slug]]/page.tsx
// Frühere Aktienlisten (/analyse/lists und /analyse/lists/<liste>). Die Seiten
// waren nirgends mehr verlinkt und sind entfernt (Entscheidung vom 2026-12-15).
// Alte Lesezeichen landen im Aktien-Finder, der dieselbe Aufgabe übernimmt.
import { redirect } from 'next/navigation'

export default function LegacyListsPage() {
  redirect('/analyse/finder')
}
