// ENTWURF, nicht verlinkt und nicht im Index: die Startseite als Scroll-Erzählung.
// Gleiche Aussage und gleiche echten Daten wie src/app/(website)/page.tsx, aber der Scroll
// führt Regie: Der Hero haftet und fährt durch die 13F-Historie (ScrollHero), die drei
// Schritte liegen als Kartenstapel übereinander (StepStack), am Ende setzt sich das Logo
// zusammen (FourthField). Preise, FAQ und Newsletter der Startseite fehlen hier bewusst:
// sie blieben beim Übernehmen unverändert.

import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRightIcon } from '@heroicons/react/24/outline'
import HeroSearch from '@/components/landing/HeroSearch'
import QuarterMark from '@/components/landing/QuarterMark'
import { DISPLAY, landingFontVars } from '@/components/landing/landingFonts'
import FourthField from '@/components/landing/scroll/FourthField'
import ScrollHero from '@/components/landing/scroll/ScrollHero'
import StepStack, { type StepItem } from '@/components/landing/scroll/StepStack'
import { DepotPanel, StockPanel, card } from '@/components/landing/scroll/panels'
import InvestorQuarterSummary from '@/components/superinvestor/InvestorQuarterSummary'
import holdingsHistory, { type Snapshot } from '@/data/holdings'
import highlights from '@/data/homepageHighlights.json'
import { investorNames, splitInvestorName } from '@/data/investorNames'
import { investors } from '@/data/investors'
import { IMPORT_BROKERS } from '@/lib/importBrokerConfig'
import type { SearchResult } from '@/lib/searchSuggestions'
import { shortCompanyName } from '@/lib/displayFormat'
import { buildDepotShowcase } from '@/lib/depotShowcase'
import { buildInvestorQuarterSummary } from '@/lib/investorQuarterSummary'
import { getFinancialHistory, getPublicStockData, type FinancialYear } from '@/lib/publicStockData'

export const metadata: Metadata = {
  title: 'Entwurf: Startseite mit Scroll-Erzählung',
  robots: { index: false, follow: false },
}

export const revalidate = 3600

const brokerNames = IMPORT_BROKERS.filter(b => b.id !== 'other').map(b => b.shortName ?? b.name)
const reportQuarter = highlights.reportQuarter ?? 'dem letzten Quartal'
const quarterIndex = Number(highlights.reportQuarter?.match(/^Q([1-4])/)?.[1] ?? 0)
const SHOWCASE_INVESTOR = 'buffett'

const LOGO_DEV_TOKEN = process.env.NEXT_PUBLIC_LOGO_DEV_TOKEN
function logoSrc(item: { ticker: string; logo: string | null }): string | undefined {
  if (item.logo) return item.logo
  return LOGO_DEV_TOKEN ? `https://img.logo.dev/ticker/${item.ticker}?token=${LOGO_DEV_TOKEN}` : undefined
}

const quickPicks: SearchResult[] = [
  ...['buffett', 'ackman'].flatMap(slug => {
    const inv = investors.find(i => i.slug === slug)
    if (!inv) return []
    const [name, firm] = inv.name.split(/\s*–\s*|\s+-\s+/)
    return [{ type: 'investor' as const, id: slug, title: name.trim(), subtitle: firm?.trim() ?? 'Investor Portfolio', href: `/superinvestor/${slug}` }]
  }),
  ...highlights.mostBought.slice(0, 2).map(s => ({
    type: 'stock' as const,
    id: s.ticker,
    title: s.ticker,
    subtitle: `${shortCompanyName(s.name)}, von ${s.investorCount} Superinvestoren gekauft`,
    href: `/aktie/${s.ticker.toLowerCase()}`,
  })),
]

const pillars = [
  { href: '/superinvestor', title: 'Superinvestoren folgen', n: 1 },
  { href: '/analyse', title: 'Aktien analysieren', n: 2 },
  { href: '/depot', title: 'Depot tracken', n: 3 },
]

export default async function ScrollDraftPage() {
  const featured = highlights.mostBought[0] ?? null
  const investorSnapshots = (holdingsHistory as Record<string, Snapshot[]>)[SHOWCASE_INVESTOR]
  const investorSummary = investorSnapshots ? buildInvestorQuarterSummary(SHOWCASE_INVESTOR, investorSnapshots) : null
  const investorName = splitInvestorName(investorNames[SHOWCASE_INVESTOR] ?? SHOWCASE_INVESTOR).name

  const [market, financials, depot] = await Promise.all([
    featured ? getPublicStockData(featured.ticker) : Promise.resolve(null),
    featured ? getFinancialHistory(featured.ticker, 10) : Promise.resolve([] as FinancialYear[]),
    buildDepotShowcase(),
  ])

  // Ein Schritt erscheint nur, wenn seine echten Daten da sind
  const steps: StepItem[] = []
  if (investorSummary) {
    steps.push({
      n: 1,
      label: 'Idee finden',
      title: 'Lass dich von den Besten inspirieren.',
      text: `Buffett, Ackman, Burry und ${highlights.trackedInvestors - 3} weitere Investoren. Jede Portfolio-Änderung aus den offiziellen SEC-Meldungen, verständlich auf Deutsch.`,
      href: '/superinvestor',
      linkLabel: 'Superinvestoren entdecken',
      visual: (
        <div className={`${card} p-2 [&>section]:mt-0`}>
          <InvestorQuarterSummary name={investorName} summary={investorSummary} />
        </div>
      ),
    })
  }
  if (featured && market) {
    steps.push({
      n: 2,
      label: 'Selbst prüfen',
      title: 'Prüf jede Idee, bevor du kaufst.',
      text: 'Über 20 Jahre Bilanzen, 60+ Kennzahlen und Quartalszahlen mit KI-Zusammenfassung. Klar visualisiert statt Tabellenchaos.',
      href: '/analyse',
      linkLabel: 'Aktienanalyse öffnen',
      visual: <StockPanel stock={featured} logo={logoSrc(featured)} market={market} financials={financials} reportQuarter={reportQuarter} />,
    })
  }
  if (depot) {
    steps.push({
      n: 3,
      label: 'Im Blick behalten',
      title: 'Dein Depot, endlich mit Klarheit.',
      text: `Importiere dein Depot von ${brokerNames.slice(0, 3).join(', ')} & Co. Mit echter Performance, Dividenden und Risikoanalyse bis zum Stresstest.`,
      href: '/depot',
      linkLabel: 'Mehr zum Depot-Tracker',
      visual: <DepotPanel s={depot} />,
    })
  }

  return (
    <div className={`${landingFontVars} bg-[#0D0E0C] text-[#ECEDE8]`}>
      {/* 1. Hero: haftet am Bildrand, der Scroll fährt durch die 13F-Historie */}
      <div className="relative z-10">
        <ScrollHero skipHref="#so-funktionierts">
          <div className="mx-auto max-w-6xl px-4 pb-6 pt-8 sm:px-6 lg:pointer-events-none lg:px-8 lg:pt-[clamp(1.5rem,6vh,4.5rem)] lg:[&>*]:pointer-events-auto">
            {highlights.reportQuarter && (
              <a href="#so-funktionierts" className="inline-flex items-center gap-2.5 text-[15px] text-[#9A9C94] transition-colors hover:text-white">
                <QuarterMark only={quarterIndex} />
                {highlights.reportedInvestors} neue 13F-Meldungen für {highlights.reportQuarter}
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </a>
            )}
            <h1
              className="mt-6 text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.035em] text-[#ECEDE8] sm:text-6xl lg:mt-[clamp(1rem,2.8vh,1.75rem)] lg:max-w-[640px] lg:text-[length:clamp(3.25rem,8.6vh,4.5rem)]"
              style={DISPLAY}
            >
              Sieh, was die <br className="hidden lg:inline" />
              Profis kaufen.
              <span className="block text-[#7C7F76]">Entscheide selbst.</span>
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-[#B4B6AE] md:text-xl lg:mt-6">Superinvestoren, Aktienanalyse und dein Depot. An einem Ort.</p>
            <div className="mt-7 max-w-xl lg:mt-[clamp(1.25rem,3.6vh,2.25rem)] lg:max-w-md xl:max-w-xl [&>div]:mx-0">
              <HeroSearch quickPicks={quickPicks} />
            </div>
            <nav aria-label="Bereiche" className="mt-5 hidden flex-wrap gap-x-7 gap-y-2 text-sm sm:flex lg:max-w-2xl">
              {pillars.map(p => (
                <Link key={p.href} href={p.href} className="inline-flex items-center gap-2 text-[#C9CBC3] transition-colors hover:text-white">
                  <QuarterMark filled={p.n} />
                  {p.title}
                </Link>
              ))}
            </nav>
          </div>
        </ScrollHero>
      </div>

      {/* 2. So funktioniert Finclue: drei Schritte als Kartenstapel, auf Papier */}
      <section aria-labelledby="so-funktionierts" className="relative z-10 bg-[#EDEEE8] text-[#111210]">
        <div className="mx-auto max-w-6xl px-4 pb-14 pt-20 sm:px-6 md:pt-24 lg:px-8 lg:pb-4">
          <p className="text-[15px] text-[#4B4D46]">So funktioniert Finclue</p>
          <h2 id="so-funktionierts" className="mt-2 scroll-mt-24 text-3xl font-semibold leading-[1.05] tracking-[-0.025em] text-[#111210] md:text-5xl" style={DISPLAY}>
            Von der Idee bis ins Depot.
          </h2>
          <p className="mt-4 max-w-2xl text-lg text-[#4B4D46]">Drei Schritte, ein Werkzeug. Statt fünf Tabs, drei Apps und einer Excel-Tabelle.</p>
        </div>
        <StepStack steps={steps} />
      </section>

      {/* 3. Schluss: liegt unter dem Papier und wird freigegeben */}
      {/* Bild und Film der Papierstadt sind mit Higgsfield erzeugt (Illustration, keine Daten) */}
      <FourthField
        media={{
          poster: '/images/landing/papierstadt-vierter-platz.jpg',
          video: '/videos/landing/papierstadt-vierter-platz.mp4',
        }}
      />
    </div>
  )
}
