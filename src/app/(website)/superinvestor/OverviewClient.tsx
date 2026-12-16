'use client'
// Superinvestoren-Übersicht (Client-Teil). Die Daten rechnet die Server-Seite
// page.tsx vor – kein Ladebildschirm mehr, Inhalt steht direkt im HTML.
//
// Aufbau wie die Startseite: Hero mit Skyline (hier die Aktien, die die meisten
// Superinvestoren halten), danach dunkle und helle Abschnitte im Wechsel. Alle Zahlen
// kommen aus den 13F-Daten: lib/superinvestorOverview und homepageHighlights.json.

import React from 'react'
import Link from 'next/link'
import { ArrowRightIcon } from '@heroicons/react/24/outline'
import type { OverviewData } from '@/hooks/useOverviewData'
import InvestorAvatar from '@/components/InvestorAvatar'
import NewsletterSignup from '@/components/NewsletterSignup'
import Logo from '@/components/Logo'
import QuarterMark from '@/components/landing/QuarterMark'
import { DISPLAY, MONO } from '@/components/landing/landingFonts'
import ConsensusSkylineLazy from '@/components/landing/skyline/ConsensusSkylineLazy'
import { investorNames, splitInvestorName } from '@/data/investorNames'
import { CurrencyProvider, useCurrency } from '@/lib/CurrencyContext'
import { formatIsoDate, formatUsdCompact, shortCompanyName } from '@/lib/displayFormat'
import InvestorAsk from '@/components/finclue-ai/InvestorAsk'
import { OVERVIEW_SUGGESTIONS } from '@/lib/ai/investorSuggestions'

type RankedStock = { ticker: string; name: string; logo: string | null; investorCount: number }
type NewPosition = { ticker: string; name: string; logo: string | null; value: number; investor: { slug: string; name: string } }

/** Die laufende 13F-Saison (aus src/data/homepageHighlights.json, wie auf der Startseite) */
export interface SeasonHighlights {
  /** Berichtsquartal, z. B. "Q3 2026" */
  reportQuarter: string
  /** Investoren, die für dieses Quartal schon gemeldet haben */
  reportedInvestors: number
  latestFilingDate: string | null
  mostBought: RankedStock[]
  mostSold: RankedStock[]
  biggestNewPositions: NewPosition[]
}

const de1 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function SectionTitle({ children, light = false }: { children: React.ReactNode; light?: boolean }) {
  return (
    <h2 className={`text-3xl font-semibold leading-[1.05] tracking-[-0.025em] md:text-5xl ${light ? 'text-[#111210]' : 'text-[#ECEDE8]'}`} style={DISPLAY}>
      {children}
    </h2>
  )
}

/**
 * Das Depot als kleine Skyline: ein Balken je Position, Höhe nach Gewicht. Fester
 * Maßstab (voll = 40 % des Depots), damit man zwischen den Karten sieht, wer sich
 * auf wenige Aktien festlegt und wer breit streut.
 */
function MiniSkyline({ bars }: { bars: number[] }) {
  if (bars.length === 0) return null
  return (
    <div aria-hidden className="flex h-11 shrink-0 items-end gap-[3px]">
      {bars.map((weight, i) => (
        <span
          key={i}
          className={`w-[5px] rounded-[1px] ${i < 3 ? 'bg-[#ECEDE8]' : 'bg-[#4B4E46]'}`}
          style={{ height: `${Math.max(5, Math.min(100, (weight / 40) * 100))}%` }}
        />
      ))}
    </div>
  )
}

function MoveList({ title, unit, items }: { title: string; unit: string; items: RankedStock[] }) {
  return (
    <div className="border-t border-[#BFC1B7] pt-4">
      <h3 className="text-sm font-medium text-[#111210]">{title}</h3>
      <ol className="mt-2 divide-y divide-[#D9DBD2]">
        {items.map(s => (
          <li key={s.ticker}>
            <Link href={`/aktie/${s.ticker.toLowerCase()}`} className="group flex items-center gap-3 py-3">
              <Logo ticker={s.ticker} src={s.logo ?? undefined} alt={s.name} className="h-8 w-8 rounded-lg" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-[#111210] underline-offset-4 group-hover:underline">{shortCompanyName(s.name)}</span>
                <span className="block text-xs text-[#6B6D65]" style={MONO}>
                  {s.ticker}
                </span>
              </span>
              <span className="whitespace-nowrap text-sm tabular-nums text-[#4B4D46]">
                {s.investorCount} {unit}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  )
}

function SuperinvestorOverviewContent({
  overviewData,
  season,
  aiOffen,
}: {
  overviewData: OverviewData
  season: SeasonHighlights
  aiOffen: boolean
}) {
  const { formatCurrency } = useCurrency()
  const { featuredInvestors, consensus, totalInvestors } = overviewData
  const city = consensus && consensus.stocks.length > 0 ? consensus : null
  // Quartal der Meldungen (1 bis 4) für das Vierfeld-Zeichen
  const quarterNumber = Number(season.reportQuarter.match(/Q([1-4])/)?.[1]) || undefined
  const filed = formatIsoDate(season.latestFilingDate)

  return (
    <div className="bg-[#0D0E0C] text-[#ECEDE8]">
      {/* Hero: Text links, dazu die Stadt der meistgehaltenen Aktien. Ab xl liegt die Szene
          hinter dem Text, darunter folgt sie als eigener Block. Der Textblock lässt die Maus
          nur an seinen Inhalten greifen, damit die Türme dahinter erreichbar bleiben. */}
      <section className={`relative overflow-hidden border-b border-[#1F211D] ${city ? 'xl:min-h-[clamp(600px,calc(100vh_-_3.5rem),800px)]' : ''}`}>
        <div
          className={`relative z-[5] mx-auto max-w-7xl px-4 pt-10 sm:px-6 lg:px-8 xl:pt-[clamp(2rem,7vh,4.5rem)] xl:pointer-events-none xl:[&>*]:pointer-events-auto ${
            city ? 'pb-6 xl:pb-[150px]' : 'pb-14'
          }`}
        >
          <div className="flex w-fit items-center gap-2.5 text-[15px] text-[#9A9C94]">
            <QuarterMark only={quarterNumber} />
            {season.reportedInvestors} neue 13F-Meldungen für {season.reportQuarter}
          </div>
          <h1
            className="mt-7 max-w-[660px] text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.035em] text-[#ECEDE8] sm:text-6xl xl:text-[length:clamp(3rem,8vh,4.25rem)]"
            style={DISPLAY}
          >
            Was die besten Investoren halten.
            <span className="block text-[#7C7F76]">Und was sie ändern.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#B4B6AE] xl:max-w-[31rem]">
            Die Depots von {totalInvestors} Superinvestoren, von Warren Buffett bis Bill Ackman. Aus ihren Pflichtmeldungen an die
            US-Börsenaufsicht, jedes Quartal neu.
          </p>
          <div className="mt-8 flex w-fit max-w-full flex-wrap items-center gap-3">
            <Link
              href="/superinvestor/investors"
              className="inline-flex items-center gap-2 rounded-xl bg-[#ECEDE8] px-6 py-3 font-medium text-[#0D0E0C] transition-colors hover:bg-white"
            >
              Alle {totalInvestors} Investoren
              <ArrowRightIcon className="h-4 w-4" />
            </Link>
            <Link href="/superinvestor/activity" className="rounded-xl border border-[#3A3D36] px-6 py-3 text-[#ECEDE8] transition-colors hover:bg-[#1A1C18]">
              Käufe und Verkäufe
            </Link>
          </div>
        </div>

        {city && <ConsensusSkylineLazy stocks={city.stocks} tracked={city.tracked} quarter={season.reportQuarter} />}
      </section>

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mt-12 max-w-3xl mx-auto empty:hidden">
          <InvestorAsk name="Superinvestoren" suggestions={OVERVIEW_SUGGESTIONS} offen={aiOffen} />
        </div>
      </div>

      {/* Depots zum Einstieg: keine Kästen, eine Linie und das Depot als kleine Skyline */}
      <section className="py-20 md:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <SectionTitle>Depots zum Einstieg.</SectionTitle>
              <p className="mt-4 max-w-xl text-base text-[#9A9C94]">
                Bekannte Investoren und ihre größten Positionen. Die Balken zeigen, wer sich auf wenige Aktien festlegt und wer breit streut.
              </p>
            </div>
            <Link href="/superinvestor/investors" className="inline-flex items-center gap-1 text-[15px] text-[#C9CBC3] hover:text-white">
              Alle {totalInvestors} Investoren <ArrowRightIcon className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-10 md:grid-cols-2 xl:grid-cols-3">
            {featuredInvestors.map(inv => {
              // Name und Firma wie auf der Investor-Seite (investorNames kennt die Firma auch dort, wo die Liste sie nicht nennt)
              const { name, subtitle } = splitInvestorName(investorNames[inv.slug] ?? inv.name)
              return (
                <Link key={inv.slug} href={`/superinvestor/${inv.slug}`} className="group block border-t border-[#3A3D36] pt-5">
                  <div className="flex items-center gap-3.5">
                    <InvestorAvatar name={name} imageUrl={inv.imageUrl} size="md" className="shrink-0 ring-1 ring-[#3A3D36]" />
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-lg font-semibold tracking-[-0.01em] text-[#ECEDE8] underline-offset-4 group-hover:underline" style={DISPLAY}>
                        {name}
                      </h3>
                      {subtitle && <p className="truncate text-sm text-[#9A9C94]">{subtitle}</p>}
                    </div>
                    <MiniSkyline bars={inv.bars ?? []} />
                  </div>
                  <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#9A9C94]" style={MONO}>
                    {inv.peek.slice(0, 3).map(p => (
                      <li key={p.ticker} className="whitespace-nowrap">
                        <span className="font-medium text-[#ECEDE8]">{p.ticker}</span>{' '}
                        {inv.portfolioValue > 0 ? `${de1((p.value / inv.portfolioValue) * 100)} %` : ''}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-sm text-[#9A9C94]">
                    {formatCurrency(inv.portfolioValue)}
                    {inv.positions ? ` in ${inv.positions} Positionen` : ''}
                  </p>
                </Link>
              )
            })}
          </div>
        </div>
      </section>

      {/* Das Quartal (hell): dieselben Auswertungen wie auf der Startseite */}
      {season.mostBought.length > 0 && (
        <section className="bg-[#EDEEE8] text-[#111210]">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 md:py-24 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <SectionTitle light>Das Quartal im Überblick.</SectionTitle>
                <p className="mt-4 text-base text-[#4B4D46]">
                  Aus {season.reportedInvestors} eingereichten 13F-Meldungen für {season.reportQuarter}
                  {filed ? `, Stand ${filed}` : ''}
                </p>
              </div>
              <Link href="/superinvestor/activity" className="inline-flex items-center gap-1 text-[15px] text-[#3A3C36] hover:text-black">
                Alle Käufe und Verkäufe <ArrowRightIcon className="h-4 w-4" />
              </Link>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-12 md:grid-cols-2 xl:grid-cols-3">
              <MoveList title="Am häufigsten gekauft" unit="Käufer" items={season.mostBought} />
              <MoveList title="Am häufigsten verkauft" unit="Verkäufer" items={season.mostSold} />
              {season.biggestNewPositions.length > 0 && (
                <div className="border-t border-[#BFC1B7] pt-4">
                  <h3 className="text-sm font-medium text-[#111210]">Größte neue Positionen</h3>
                  <ol className="mt-2 divide-y divide-[#D9DBD2]">
                    {season.biggestNewPositions.map(p => (
                      <li key={`${p.investor.slug}-${p.ticker}`}>
                        <Link href={`/superinvestor/${p.investor.slug}`} className="group flex items-center gap-3 py-3">
                          <Logo ticker={p.ticker} src={p.logo ?? undefined} alt={p.name} className="h-8 w-8 rounded-lg" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-[#111210] underline-offset-4 group-hover:underline">{shortCompanyName(p.name)}</span>
                            <span className="block truncate text-xs text-[#6B6D65]">{p.investor.name}</span>
                          </span>
                          <span className="whitespace-nowrap text-sm tabular-nums text-[#4B4D46]">{formatUsdCompact(p.value)}</span>
                        </Link>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Was ein 13F ist und was nicht */}
      <section className="py-20 md:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionTitle>So liest du die Meldungen.</SectionTitle>
          <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-10 md:grid-cols-3">
            {[
              {
                title: 'Wer meldet',
                text: 'Vermögensverwalter, die US-Aktien für mehr als 100 Mio. $ halten, müssen ihre Positionen offenlegen. Die Meldung an die Börsenaufsicht SEC heißt Formular 13F.',
              },
              {
                title: 'Wann',
                text: 'Spätestens 45 Tage nach Quartalsende. Was du hier siehst, ist also ein Blick zurück und kein Depot von heute.',
              },
              {
                title: 'Was fehlt',
                text: 'Leerverkäufe, Anleihen, Bargeld und die meisten Aktien außerhalb der USA stehen nicht drin. Ein 13F zeigt nur einen Teil des Vermögens.',
              },
            ].map((item, i) => (
              <div key={item.title} className="border-t border-[#3A3D36] pt-5">
                <div className="flex items-center gap-2.5 text-[15px] font-medium text-[#ECEDE8]">
                  <QuarterMark filled={i + 1} />
                  {item.title}
                </div>
                <p className="mt-3 text-[15px] leading-relaxed text-[#9A9C94]">{item.text}</p>
              </div>
            ))}
          </div>
          <p className="mt-10 max-w-2xl text-sm text-[#7C7F76]">
            Keine Anlageberatung. Nimm die Meldungen als Quelle für Ideen und prüfe jede Aktie selbst, bevor du kaufst.
          </p>
        </div>
      </section>

      {/* Newsletter */}
      <section className="border-t border-[#1F211D] py-20 md:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-xl">
            <SectionTitle>Jedes Quartal das Wichtigste.</SectionTitle>
            <p className="mt-4 text-base text-[#9A9C94]">Die größten Käufe und Verkäufe der Superinvestoren per E-Mail. Kostenlos, jederzeit abmeldbar.</p>
            <div className="mt-8 max-w-md">
              <NewsletterSignup />
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

export default function SuperinvestorOverviewClient({ data, season, aiOffen }: { data: OverviewData; season: SeasonHighlights; aiOffen: boolean }) {
  return (
    <CurrencyProvider>
      <SuperinvestorOverviewContent overviewData={data} season={season} aiOffen={aiOffen} />
    </CurrencyProvider>
  )
}
