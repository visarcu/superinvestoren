// Insider-Käufe (Server): Form-4-Meldungen über FMP, bereinigt in lib/insiderFeed.
// Die alte Client-Seite hing an einem eingestellten FMP-Endpunkt (v4) und zeigte Tippfehler
// der Melder ungefiltert, etwa einen CFO-Kauf über 103,9 Mrd. $.

import { loadInsiderData } from '@/lib/insiderFeed'
import InsiderView from './InsiderView'

export const revalidate = 1800

export default async function InsiderPage() {
  return <InsiderView data={await loadInsiderData()} />
}
