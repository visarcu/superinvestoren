// Öffentliche Seite eines geteilten Depots (finclue.de/depot/<token>), Server-Teil.
// Gleiche Sprache wie die Depot-Landingpage: heller Hero mit dem Depot als Stadt,
// darunter die Positionen, die Überschneidung mit den Superinvestoren und der Einstieg
// ins eigene Depot. Auf der Seite stehen nur Prozentwerte (siehe lib/depotShareServer).

import Link from 'next/link'
import { ArrowRightIcon } from '@heroicons/react/24/outline'
import DepotCta from '@/components/depot/DepotCta'
import SharedDepotSkylineLazy from '@/components/depot/SharedDepotSkylineLazy'
import QuarterMark from '@/components/landing/QuarterMark'
import { DISPLAY, MONO, landingFontVars } from '@/components/landing/landingFonts'
import { WORKSPACE_PATH } from '@/lib/depotRoutes'
import { SHARE_DEFAULT_TITLE } from '@/lib/depotShare'
import type { SharedDepot, SharedPerformance, SharedPosition } from '@/lib/depotShareServer'
import { formatDecimal, formatIsoDate, joinGerman } from '@/lib/displayFormat'
import { IMPORT_BROKERS } from '@/lib/importBrokerConfig'

const SIGNUP_HREF = `/auth/signup?redirect=${encodeURIComponent(WORKSPACE_PATH)}`
const brokers = IMPORT_BROKERS.filter(b => b.id !== 'other').map(b => b.name)

/** Ab diesem Anteil (in Prozent) steht eine Position als Turm in der Stadt, wie im Workspace */
const MIN_TOWER_PERCENT = 0.5
const MAX_TOWERS = 40
/** So viele Positionen stehen sofort in der Liste, der Rest klappt auf */
const LIST_FIRST = 25

// — Formatierung —

const pct = (value: number, digits = 1) => `${formatDecimal(value, digits)} %`
/** +12,3 % / −4,2 % mit echtem Minuszeichen */
const signed = (value: number, digits = 1) => `${value >= 0 ? '+' : '−'}${formatDecimal(Math.abs(value), digits)} %`
const toneOnLight = (value: number) => (value >= 0 ? 'text-[#17693F]' : 'text-[#B13A2B]')
const toneOnDark = (value: number) => (value >= 0 ? 'text-emerald-400' : 'text-red-400')

function monthYear(isoDate: string): string {
  return new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/**
 * Was die beiden Renditen messen. Ohne Erklärung lasen sich "+17,8 % seit August 2022"
 * und "+13,7 % pro Jahr" wie ein Widerspruch: Bei laufenden Einzahlungen liegt der
 * Gewinn auf das eingesetzte Kapital weit unter der Jahresrendite mal den Jahren.
 */
function performanceNote(performance: SharedPerformance): string {
  const since = performance.since ? ` seit ${monthYear(performance.since)}` : ''
  const gain = `Gewinn${since} im Verhältnis zu allem, was je in Wertpapiere geflossen ist`
  if (performance.xirrPercent === null) return `${gain}, nach Gebühren und Zinsen.`
  return `${gain}. Die Rendite pro Jahr zählt jeden Euro erst ab dem Tag, an dem er investiert wurde. Beides nach Gebühren und Zinsen.`
}

function quotedLabel(iso: string): string {
  return new Date(iso).toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Berlin',
  })
}

// — Bausteine —

function SectionHead({ mark, label, title, text, light = false }: { mark: number; label: string; title: string; text?: string; light?: boolean }) {
  return (
    <div className="max-w-2xl">
      <div className={`flex items-center gap-3 text-[15px] ${light ? 'text-[#4B4D46]' : 'text-[#9A9C94]'}`}>
        <QuarterMark filled={mark} size={22} light={light} />
        {label}
      </div>
      <h2 className={`mt-4 text-3xl font-semibold leading-[1.05] tracking-[-0.025em] md:text-5xl ${light ? 'text-[#111210]' : 'text-[#ECEDE8]'}`} style={DISPLAY}>
        {title}
      </h2>
      {text && <p className={`mt-4 text-lg leading-relaxed ${light ? 'text-[#4B4D46]' : 'text-[#B4B6AE]'}`}>{text}</p>}
    </div>
  )
}

/** Spalten der Positionsliste ab sm: Rang, Name, Balken, Gewicht und, falls geteilt, Kursgewinn */
const ROW_COLS = {
  withGain: 'sm:grid-cols-[1.75rem_minmax(0,1.6fr)_minmax(0,1fr)_5.5rem_5.5rem]',
  plain: 'sm:grid-cols-[1.75rem_minmax(0,1.6fr)_minmax(0,1fr)_5.5rem]',
}

function PositionRow({ position, rank, maxPercent, showGain }: { position: SharedPosition; rank: number; maxPercent: number; showGain: boolean }) {
  const name = position.stockHref ? (
    <Link href={position.stockHref} className="underline-offset-4 hover:underline">
      {position.name}
    </Link>
  ) : (
    position.name
  )
  return (
    <li
      className={`grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t border-[#23261F] py-3 first:border-t-0 ${
        showGain ? ROW_COLS.withGain : ROW_COLS.plain
      }`}
    >
      <span className="text-right text-xs tabular-nums text-[#6E7168]" style={MONO}>
        {rank}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm text-[#ECEDE8]">{name}</p>
        <p className="truncate text-xs text-[#7C7F76]">
          <span style={MONO}>{position.symbol}</span>
          {position.investors > 0 && (
            <span>
              {' · '}
              {position.investors === 1 ? '1 Superinvestor hält sie' : `${position.investors} Superinvestoren halten sie`}
            </span>
          )}
        </p>
      </div>
      {/* Schmal: Gewicht und Kursgewinn untereinander rechts. Ab sm: eigene Spalten. */}
      <div className="col-start-3 row-start-1 text-right sm:contents">
        <p className="text-sm tabular-nums text-[#ECEDE8] sm:col-start-4 sm:row-start-1" style={MONO}>
          {pct(position.percent)}
        </p>
        {showGain && (
          <p
            className={`text-xs tabular-nums sm:col-start-5 sm:row-start-1 sm:text-sm ${position.gainPercent === null ? 'text-[#6E7168]' : toneOnDark(position.gainPercent)}`}
            style={MONO}
          >
            {position.gainPercent === null ? 'k. A.' : signed(position.gainPercent)}
          </p>
        )}
      </div>
      {/* Balken im Verhältnis zur größten Position */}
      <div aria-hidden className="col-span-2 col-start-2 row-start-2 h-1 rounded-full bg-[#23261F] sm:col-span-1 sm:col-start-3 sm:row-start-1">
        <div className="h-1 rounded-full bg-[#ECEDE8]" style={{ width: `${Math.max(2, Math.min(100, (position.percent / maxPercent) * 100))}%` }} />
      </div>
    </li>
  )
}

// — Seite —

export default function SharedDepotView({ depot }: { depot: SharedDepot }) {
  const { positions, performance, overlaps } = depot
  const empty = positions.length === 0
  const showGain = performance !== null
  const maxPercent = Math.max(positions[0]?.percent ?? 1, 1)

  const visible = positions.filter(p => p.percent >= MIN_TOWER_PERCENT)
  const towers = (visible.length > 0 ? visible : positions).slice(0, MAX_TOWERS).map(p => ({ symbol: p.symbol, name: p.name, percent: p.percent, href: p.stockHref }))

  const first = positions.slice(0, LIST_FIRST)
  const rest = positions.slice(LIST_FIRST)
  const closest = overlaps[0]
  // Ohne eigenen Titel stünde "Geteiltes Depot" doppelt da (Zeile darüber)
  const headline = !empty && depot.title === SHARE_DEFAULT_TITLE ? 'Ein Depot' : depot.title
  // Lange Titel bekommen eine kleinere Schrift, sonst füllt die Überschrift den halben Hero
  const headlineSize =
    headline.length > 26
      ? 'text-[2rem] sm:text-5xl lg:text-[length:clamp(2.2rem,5.4vh,3.1rem)]'
      : 'text-[2.6rem] sm:text-6xl lg:text-[length:clamp(3rem,7.6vh,4.25rem)]'

  return (
    <div className={`${landingFontVars} min-h-screen bg-[#0D0E0C] text-[#ECEDE8]`}>
      {/* Hero (hell): Text links, dazu das Depot als Stadt bei Tag. Ab lg liegt die Skyline
          hinter dem Text, auf dem Handy darunter. */}
      <section className={`relative overflow-hidden bg-[#EDEEE8] text-[#111210] ${empty ? '' : 'lg:min-h-[clamp(600px,calc(100vh_-_6.5rem),820px)]'}`}>
        <div className="relative z-[5] mx-auto max-w-6xl px-4 pb-6 pt-16 sm:px-6 lg:pointer-events-none lg:px-8 lg:pb-[130px] lg:pt-[clamp(1.5rem,6vh,4.5rem)] lg:[&>*]:pointer-events-auto">
          <div className="flex w-fit items-center gap-2.5 text-[15px] text-[#4B4D46]">
            <QuarterMark filled={3} light />
            Geteiltes Depot
          </div>
          <h1
            className={`mt-7 break-words font-semibold leading-[1.04] tracking-[-0.035em] text-[#111210] lg:mt-[clamp(1rem,2.8vh,1.75rem)] lg:max-w-[600px] ${headlineSize}`}
            style={DISPLAY}
          >
            {headline}
            {!empty && <span className="block text-[#8A8C84]">als Stadt.</span>}
          </h1>

          {empty ? (
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#3A3C36]">Dieses Depot ist gerade leer. Sobald Positionen darin liegen, steht hier die Stadt dazu.</p>
          ) : (
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#3A3C36] lg:mt-[clamp(0.9rem,2.6vh,1.5rem)] lg:max-w-[30rem] lg:text-[length:clamp(1.02rem,2.5vh,1.2rem)]">
              Jede Position ist ein Turm. Je größer ihr Anteil am Depot, desto höher steht sie.
              {closest ? ` Am nächsten ist dieses Depot an ${closest.name}: ${pct(closest.percent, 0)} Überschneidung.` : ''}
            </p>
          )}

          {performance && (
            <>
            <dl className="mt-7 flex flex-wrap gap-x-10 gap-y-4 lg:mt-[clamp(1rem,3vh,1.75rem)]">
              <div>
                <dt className="text-xs text-[#4B4D46]">Gewinn auf eingesetztes Kapital</dt>
                <dd className={`mt-1 text-3xl font-medium tabular-nums ${toneOnLight(performance.totalReturnPercent)}`} style={MONO}>
                  {signed(performance.totalReturnPercent)}
                </dd>
              </div>
              {performance.xirrPercent !== null && (
                <div>
                  <dt className="text-xs text-[#4B4D46]">Rendite pro Jahr</dt>
                  <dd className={`mt-1 text-3xl font-medium tabular-nums ${toneOnLight(performance.xirrPercent)}`} style={MONO}>
                    {signed(performance.xirrPercent)}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-[#4B4D46]">Letzter Handelstag</dt>
                <dd className={`mt-1 text-3xl font-medium tabular-nums ${toneOnLight(performance.dayChangePercent)}`} style={MONO}>
                  {signed(performance.dayChangePercent, 2)}
                </dd>
              </div>
            </dl>
            <p className="mt-3 max-w-xl text-xs leading-relaxed text-[#4B4D46] lg:max-w-[30rem]">{performanceNote(performance)}</p>
            </>
          )}

          <div className="mt-9 flex max-w-xl flex-wrap items-center gap-3 lg:mt-[clamp(1.1rem,3.6vh,2.25rem)]">
            <DepotCta
              signupHref={SIGNUP_HREF}
              className="inline-flex items-center gap-2 rounded-xl bg-[#111210] px-6 py-3 font-medium text-[#EDEEE8] transition-colors hover:bg-black"
            />
            {!empty && (
              <a href="#positionen" className="rounded-xl border border-[#BFC1B7] px-6 py-3 text-[#111210] transition-colors hover:bg-[#E4E5DE]">
                Positionen ansehen
              </a>
            )}
          </div>
          <p className="mt-7 max-w-xl text-sm text-[#4B4D46] lg:mt-[clamp(0.9rem,2.8vh,1.75rem)] lg:max-w-[30rem]">
            Vom Inhaber freigegeben. Zu sehen sind nur Prozentwerte, keine Beträge.
          </p>
        </div>
        {!empty && <SharedDepotSkylineLazy towers={towers} positionCount={positions.length} signupHref={SIGNUP_HREF} />}
      </section>

      {!empty && (
        <>
          {/* Positionen (dunkel) */}
          <section id="positionen" aria-labelledby="positionen-titel" className="scroll-mt-20">
            <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-24 lg:px-8">
              <div className="max-w-2xl">
                <div className="flex items-center gap-3 text-[15px] text-[#9A9C94]">
                  <QuarterMark filled={1} size={22} />
                  Positionen
                </div>
                <h2 id="positionen-titel" className="mt-4 text-3xl font-semibold leading-[1.05] tracking-[-0.025em] text-[#ECEDE8] md:text-5xl" style={DISPLAY}>
                  Was in diesem Depot steckt.
                </h2>
                <p className="mt-4 text-lg leading-relaxed text-[#B4B6AE]">
                  {positions.length === 1 ? 'Eine Position' : `${positions.length} Positionen`}, sortiert nach ihrem Anteil am Depot.
                  {showGain ? ' Die letzte Spalte zeigt den Kursgewinn seit dem Kauf.' : ''}
                </p>
              </div>

              <div className="mt-10 rounded-2xl bg-[#161814] px-4 py-2 shadow-[0_24px_48px_-24px_rgba(17,18,16,0.45)] sm:px-6">
                <div className={`hidden gap-x-3 pb-1 pt-3 text-xs text-[#7C7F76] sm:grid ${showGain ? ROW_COLS.withGain : ROW_COLS.plain}`}>
                  <span />
                  <span>Position</span>
                  <span />
                  <span className="text-right">Gewicht</span>
                  {showGain && <span className="text-right">Seit Kauf</span>}
                </div>
                <ol>
                  {first.map((position, i) => (
                    <PositionRow key={position.symbol} position={position} rank={i + 1} maxPercent={maxPercent} showGain={showGain} />
                  ))}
                </ol>
                {rest.length > 0 && (
                  <details className="group border-t border-[#23261F]">
                    <summary className="cursor-pointer list-none py-3 text-sm text-[#B4B6AE] transition-colors hover:text-white [&::-webkit-details-marker]:hidden">
                      <span className="group-open:hidden">Alle {positions.length} Positionen anzeigen</span>
                      <span className="hidden group-open:inline">Weniger anzeigen</span>
                    </summary>
                    <ol>
                      {rest.map((position, i) => (
                        <PositionRow key={position.symbol} position={position} rank={LIST_FIRST + i + 1} maxPercent={maxPercent} showGain={showGain} />
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            </div>
          </section>

          {/* Überschneidung mit den Superinvestoren (hell) */}
          <section aria-label="Überschneidung mit Superinvestoren" className="bg-[#EDEEE8] text-[#111210]">
            <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-24 lg:px-8">
              <SectionHead
                mark={2}
                label="Superinvestoren"
                title={closest ? `Am nächsten an ${closest.name}.` : 'Kein Superinvestor in Sicht.'}
                text={
                  closest
                    ? 'Verglichen mit den Portfolios von über 100 Superinvestoren aus ihren letzten Meldungen an die US-Börsenaufsicht. 100 % hieße: dieselben Aktien, gleich gewichtet.'
                    : 'Keine Aktie aus diesem Depot steht in nennenswertem Umfang in den letzten Meldungen der über 100 Superinvestoren. ETFs werden für den Vergleich nicht in ihre Einzelaktien zerlegt.'
                }
                light
              />
              {overlaps.length > 0 ? (
                <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {overlaps.map(overlap => (
                    <li key={overlap.slug} className="flex flex-col rounded-2xl border border-[#D9DBD2] bg-[#F5F6F1] p-6">
                      <p className="text-5xl font-medium tabular-nums tracking-[-0.03em] text-[#111210]" style={MONO}>
                        {pct(overlap.percent, 0)}
                      </p>
                      <h3 className="mt-3 text-xl font-semibold tracking-[-0.01em] text-[#111210]" style={DISPLAY}>
                        {overlap.name}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-[#4B4D46]">
                        {overlap.shared.length === 1 ? 'Eine gemeinsame Aktie: ' : `${overlap.shared.length} gemeinsame Aktien, darunter `}
                        <span style={MONO}>{joinGerman(overlap.shared.slice(0, 4).map(s => s.ticker))}</span>.
                      </p>
                      <p className="mt-1 text-xs text-[#6E7168]">Meldung zum {formatIsoDate(overlap.filingDate) ?? overlap.filingDate}</p>
                      <Link
                        href={`/superinvestor/${overlap.slug}`}
                        className="mt-5 inline-flex items-center gap-1 pt-1 text-sm font-medium text-[#111210] underline-offset-4 hover:underline"
                      >
                        Portfolio ansehen <ArrowRightIcon className="h-3.5 w-3.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Link href="/superinvestor" className="mt-8 inline-flex items-center gap-1 text-sm font-medium text-[#111210] underline-offset-4 hover:underline">
                  Alle Superinvestoren ansehen <ArrowRightIcon className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </section>
        </>
      )}

      {/* Einstieg ins eigene Depot (dunkel) */}
      <section>
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-24 lg:px-8">
          <SectionHead
            mark={4}
            label="Dein Depot"
            title="Und wie sieht deine Stadt aus?"
            text={`Importiere dein Depot von ${joinGerman(brokers.slice(0, 3))} oder einem anderen Broker. Du siehst deine echte Rendite, was in deinen ETFs steckt und welche Superinvestoren dieselben Aktien halten. Kostenlos, ohne Zugangsdaten zum Broker.`}
          />
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <DepotCta
              signupHref={SIGNUP_HREF}
              className="inline-flex items-center gap-2 rounded-xl bg-[#ECEDE8] px-6 py-3 font-medium text-[#0D0E0C] transition-colors hover:bg-white"
            />
            <Link href="/depot" className="rounded-xl border border-[#3A3D36] px-6 py-3 text-[#ECEDE8] transition-colors hover:bg-[#161814]">
              Mehr zum Depot-Tracker
            </Link>
          </div>

          <p className="mt-16 max-w-3xl text-xs leading-relaxed text-[#7C7F76]">
            Gewichte: Anteil am Wert aller Wertpapiere dieses Depots zum aktuellen Kurs, Stand {quotedLabel(depot.quotedAt)} Uhr. Bargeld zählt nicht mit.
            {depot.missingPrices > 0 &&
              ` Für ${depot.missingPrices === 1 ? 'eine Position' : `${depot.missingPrices} Positionen`} lag kein aktueller Kurs vor, dort zählt der Einstand.`}
            {performance &&
              ' Gesamtrendite: Kursgewinne, realisierte Gewinne und Dividenden im Verhältnis zum eingesetzten Kapital, gerechnet wie im Depot des Inhabers.'}
            {overlaps.length > 0 &&
              ' Überschneidung: je gemeinsamer Aktie das kleinere der beiden Gewichte, aufsummiert. ETFs werden dafür nicht in Einzelaktien zerlegt.'}{' '}
            Diese Seite hat der Inhaber des Depots selbst freigegeben. Sie ist keine Anlageberatung und keine Empfehlung, die gezeigten Wertpapiere zu kaufen oder
            zu verkaufen. Etwas stimmt nicht?{' '}
            <a href={`mailto:team@finclue.de?subject=${encodeURIComponent(`Geteiltes Depot ${depot.token}`)}`} className="text-[#B4B6AE] underline-offset-4 hover:text-white hover:underline">
              Seite melden
            </a>
          </p>
        </div>
      </section>
    </div>
  )
}
