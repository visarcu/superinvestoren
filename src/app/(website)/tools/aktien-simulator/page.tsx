// Öffentlicher Aktien-Simulator zum Löweninvest-Video über die Vanguard-Studie
// "The power of diversification": 1.000 gleich gute Aktien, wenige Gewinner.
// Ohne Anmeldung, alles rechnet im Browser. Der Text steht im Server-HTML,
// die Video-Daten lädt Bereich A erst im Browser nach.
// Gleiches Design wie /depot und der Altersvorsorgedepot-Rechner: heller Kopf,
// helle Werkzeuge auf Papiergrund, darunter die Erklärung auf warmem Fast-Schwarz.

import type { Metadata } from 'next'
import AbschnittKopf from '@/components/landing/AbschnittKopf'
import QuarterMark from '@/components/landing/QuarterMark'
import { DISPLAY, MONO, landingFontVars } from '@/components/landing/landingFonts'
import VideoZahl from '@/components/aktien-simulator/VideoZahl'
import DepotWuerfel from '@/components/aktien-simulator/DepotWuerfel'
import SimulatorCta from '@/components/aktien-simulator/SimulatorCta'
import { SIM_AKTIEN, SIM_GRENZEN, SIM_RENDITE, SIM_SERIE, SIM_ZINS, marktKennzahlen, zinsfaktor } from '@/lib/aktienSimulator'
import videoDaten from '../../../../../public/data/skew/zahlen_ergebnis.json'

// Löweninvest-Video zur Studie. Bei null blendet die Seite den Link aus.
const VIDEO_URL: string | null = 'https://www.youtube.com/watch?v=7lRMkrEpIa0'

const VANGUARD_URL =
  'https://www.vanguard.co.uk/content/dam/intl/europe/documents/en/the-power-of-diversification-oct-2026.pdf'

const PFAD = '/tools/aktien-simulator'
const TITLE = 'Aktien-Simulator: Wie viele Aktien brauchst du?'
const DESCRIPTION =
  '1.000 Aktien, alle gleich gut, und trotzdem landen 60 % im Minus. Probier aus, wie wenige Gewinner den ganzen Ertrag machen und wie viele Aktien du brauchst.'

// Das Vorschaubild für geteilte Links kommt aus opengraph-image.tsx in diesem Ordner (gilt auch für X/Twitter).
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PFAD },
  openGraph: {
    type: 'website',
    siteName: 'Finclue',
    locale: 'de_DE',
    url: PFAD,
    title: TITLE,
    description: DESCRIPTION,
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
}

// — Zahlen aus der Video-Simulation (dieselbe Datei, die "Deine Zahl" lädt) —
// Die Formatierer aus aktien-simulator/shared sind Client-Code, daher hier eigene.

const NBSP = ' '
const zahl = (wert: number, stellen = 0) => wert.toLocaleString('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen })
const prozent = (anteil: number, stellen = 0) => `${zahl(anteil * 100, stellen)}${NBSP}%`
const euro = (wert: number) => `${zahl(wert, wert < 1000 ? 2 : 0)}${NBSP}€`

const VIDEO = videoDaten.parameter
const ENDWERTE = Float64Array.from(videoDaten.aktien.map(aktie => aktie.endwert_eur))
const KENNZAHLEN = marktKennzahlen(ENDWERTE, VIDEO.jahre)
const ZINS_ENDWERT = zinsfaktor(VIDEO.jahre)
const BESTE = Math.max(...Array.from(ENDWERTE))
const REST = VIDEO.aktien - KENNZAHLEN.gewinner
// Was alle Aktien außer den Gewinnern zusammen aus je 1 € gemacht haben, gegen dasselbe Geld zum Zins
const REST_SUMME = Array.from(ENDWERTE)
  .sort((a, b) => b - a)
  .slice(KENNZAHLEN.gewinner)
  .reduce((summe, wert) => summe + wert, 0)
const REST_UNTER_ZINS = REST_SUMME < REST * ZINS_ENDWERT
// Typische Rendite einer einzelnen Aktie: erwartete Rendite minus halbe Varianz
const TYPISCH_PA = VIDEO.mu - (VIDEO.sigma * VIDEO.sigma) / 2

const KURZ: { zahl: string; text: string }[] = [
  {
    zahl: prozent(VIDEO.mu),
    text: `erwartete Rendite im Jahr hat jede der ${zahl(VIDEO.aktien)} Aktien. Alle schwanken gleich stark.`,
  },
  {
    zahl: prozent(KENNZAHLEN.anteilMinus),
    text: `liegen nach ${VIDEO.jahre} Jahren trotzdem im Minus. Aus 1${NBSP}€ wurde bei ihnen weniger als 1${NBSP}€.`,
  },
  {
    zahl: zahl(KENNZAHLEN.gewinner),
    text: `Aktien bringen zusammen den ganzen Ertrag über dem Zins. Die übrigen ${zahl(REST)} schaffen zusammen ${
      REST_UNTER_ZINS ? 'nicht einmal den Zins' : 'kaum mehr als den Zins'
    }.`,
  },
]

const GRUENDE: { titel: string; text: string }[] = [
  {
    titel: 'Alle gleich gut',
    text: `Jede Aktie hat dieselbe erwartete Rendite von ${prozent(VIDEO.mu)} und dieselbe Schwankung von ${prozent(VIDEO.sigma)} im Jahr. Keine hat das bessere Produkt oder das bessere Management. Was am Ende auseinanderläuft, ist reiner Zufall.`,
  },
  {
    titel: 'Schwankung kostet Rendite',
    text: `Fällt eine Aktie um 50${NBSP}%, muss sie danach um 100${NBSP}% steigen, nur um wieder bei null zu sein. Bei so starker Schwankung liegt die typische Aktie rechnerisch bei ${prozent(TYPISCH_PA, 1).replace('-', '−')} im Jahr. Im Video wurde aus 1${NBSP}€ bei der mittleren Aktie ${euro(KENNZAHLEN.median)}.`,
  },
  {
    titel: 'Wenige fliegen sehr hoch',
    text: `Nach unten kann eine Aktie höchstens alles verlieren, nach oben gibt es keine Grenze. Die beste Aktie im Video machte aus 1${NBSP}€ ${euro(BESTE)}. Deshalb liegt der Durchschnitt mit ${euro(KENNZAHLEN.markt)} so weit über der mittleren Aktie.`,
  },
  {
    titel: 'Was das für dein Depot heißt',
    text: `Mit wenigen Aktien ist die Chance groß, dass keiner der großen Gewinner dabei ist. Dann liegt dein Depot unter dem Markt, obwohl jede Aktie gleich gut war. Wie oft das passiert, zeigt „1.000-mal würfeln“ oben. Ein Depot mit allen ${zahl(VIDEO.aktien)} Aktien hat die Gewinner immer dabei.`,
  },
]

const ANNAHMEN: string[] = [
  `${zahl(SIM_AKTIEN)} Aktien mit derselben erwarteten Rendite von ${prozent(SIM_RENDITE)} im Jahr. Die Schwankung pro Jahr stellst du zwischen ${SIM_GRENZEN.vol.min} und ${SIM_GRENZEN.vol.max}${NBSP}% ein, im Video waren es ${prozent(VIDEO.sigma)}.`,
  'Gerechnet wird in Monatsschritten. Jeder Monat ist zufällig, die Renditen sind normalverteilt (logarithmisch) und hängen nicht vom Vormonat ab.',
  'Die Aktien bewegen sich unabhängig voneinander. Echte Aktien steigen und fallen teilweise gemeinsam. Das ändert die Zahlen, aber nicht die Schieflage.',
  'Kaufen und halten: Jede Aktie im Depot bekommt am Anfang denselben Betrag, danach wird nichts umgeschichtet und nichts nachgekauft.',
  `„Der Markt“ sind alle ${zahl(SIM_AKTIEN)} Aktien, ebenfalls mit gleichem Startbetrag gekauft und gehalten.`,
  `Der Zins zum Vergleich: ${prozent(SIM_ZINS)} im Jahr, stetig verzinst. Aus 1${NBSP}€ werden so in ${VIDEO.jahre} Jahren ${euro(ZINS_ENDWERT)}.`,
  `„1.000-mal würfeln“ zieht ${zahl(SIM_SERIE)} Depots aus denselben ${zahl(SIM_AKTIEN)} Aktien. „Neue 1.000 Aktien“ rechnet eine neue Simulation, der Link merkt sich deine Einstellungen.`,
  'Ohne Kosten, Steuern und Inflation. Eine Aktie verschwindet nicht von der Börse, sie wird nur sehr klein.',
  `Die Zahlen bei „Deine Zahl“ stammen aus der festen Simulation aus dem Video: ${zahl(VIDEO.aktien)} Aktien, ${VIDEO.jahre} Jahre, ${prozent(VIDEO.sigma)} Schwankung.`,
]

const RAHMEN = 'mx-auto max-w-6xl px-4 sm:px-6 lg:px-8'
const linkHell = 'underline decoration-[#BFC1B7] underline-offset-4 hover:text-[#111210] hover:decoration-[#111210]'

export default function AktienSimulatorPage() {
  return (
    <div className={`${landingFontVars} bg-[#0D0E0C] text-[#ECEDE8]`}>
      {/* Kopf (hell): links worum es geht, rechts die drei Zahlen aus dem Video */}
      <section className="bg-[#EDEEE8] text-[#111210]">
        <div className={`${RAHMEN} grid gap-x-12 gap-y-10 pb-12 pt-14 md:pb-14 md:pt-20 lg:grid-cols-12`}>
          <div className="lg:col-span-7">
            <div className="flex w-fit items-center gap-2.5 text-[15px] text-[#4B4D46]">
              <QuarterMark filled={1} light />
              Aktien-Simulator
            </div>
            <h1 className="mt-7 text-[length:clamp(2rem,9vw,2.6rem)] font-semibold leading-[1.02] tracking-[-0.035em] text-[#111210] sm:text-6xl" style={DISPLAY}>
              {/* Feste Zeilen, damit "gut." auf breiten Schirmen nicht allein umbricht */}
              <span className="block">{zahl(VIDEO.aktien)} Aktien,</span>
              <span className="block">alle gleich gut.</span>
              <span className="block text-[#8A8C84]">Wie viele brauchst du?</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#3A3C36] md:text-xl">
              Trotz gleicher Chancen liegen nach {VIDEO.jahre} Jahren die meisten Aktien im Minus, und ein paar wenige machen den ganzen Ertrag. Diese Schieflage
              entsteht allein durch Zinseszins und Schwankung. Probier aus, was das für ein Depot mit wenigen Aktien heißt.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <a href="#zahl" className="inline-flex items-center rounded-xl bg-[#111210] px-6 py-3 font-medium text-[#EDEEE8] transition-colors hover:bg-black">
                Deine Zahl prüfen
              </a>
              <a href="#wuerfeln" className="rounded-xl border border-[#BFC1B7] px-6 py-3 text-[#111210] transition-colors hover:bg-[#E4E5DE]">
                Depot würfeln
              </a>
            </div>
            <p className="mt-7 text-sm leading-relaxed text-[#4B4D46]">
              Grundlage:{' '}
              <a href={VANGUARD_URL} target="_blank" rel="noopener noreferrer" className={linkHell}>
                Vanguard, „The power of diversification“ (Oktober 2026)
              </a>
              .{' '}
              {VIDEO_URL && (
                <>
                  <a href={VIDEO_URL} target="_blank" rel="noopener noreferrer" className={linkHell}>
                    Zum Video auf YouTube
                  </a>
                  .{' '}
                </>
              )}
              Ohne Anmeldung, gerechnet wird in deinem Browser.
            </p>
          </div>

          <div className="lg:col-span-5 lg:pt-14">
            <h2 className="text-[15px] text-[#4B4D46]">Kurz erklärt</h2>
            <dl className="mt-3 divide-y divide-[#D9DBD2] border-y border-[#D9DBD2]">
              {KURZ.map(k => (
                <div key={k.zahl} className="flex items-start gap-5 py-5">
                  <dt className="w-[6.5rem] shrink-0 text-3xl font-medium leading-none tabular-nums tracking-[-0.03em] text-[#111210] sm:w-32 sm:text-4xl" style={MONO}>
                    {k.zahl}
                  </dt>
                  <dd className="text-[15px] leading-relaxed text-[#3A3C36] sm:pt-1">{k.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <VideoZahl />
      <DepotWuerfel />

      {/* Warum die meisten verlieren (dunkel) */}
      <section id="warum" className="scroll-mt-16" aria-labelledby="sim-warum">
        <div className={`${RAHMEN} py-20 md:py-24`}>
          <AbschnittKopf
            marke={4}
            etikett="Die Erklärung"
            titel="Warum die meisten verlieren."
            titelId="sim-warum"
            text="Niemand hat hier schlecht ausgewählt. Die Schieflage steckt in der Rechnung selbst."
          />
          <dl className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-[#1F211D] bg-[#1F211D] md:grid-cols-2">
            {GRUENDE.map(grund => (
              <div key={grund.titel} className="bg-[#0D0E0C] p-6 md:p-8">
                <dt className="text-lg font-semibold text-[#ECEDE8]" style={DISPLAY}>
                  {grund.titel}
                </dt>
                <dd className="mt-2 text-[15px] leading-relaxed text-[#B4B6AE]">{grund.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* So rechnet der Simulator (dunkel): Kopf links, Annahmen rechts */}
      <section className="border-t border-[#1F211D]" aria-labelledby="sim-annahmen">
        <div className={`${RAHMEN} grid gap-x-12 gap-y-10 py-20 md:py-24 lg:grid-cols-12`}>
          <div className="lg:col-span-5">
            <div className="max-w-2xl">
              <p className="text-[15px] text-[#9A9C94]">Die Rechnung</p>
              <h2 id="sim-annahmen" className="mt-4 text-3xl font-semibold leading-[1.05] tracking-[-0.025em] text-[#ECEDE8] md:text-[2.75rem]" style={DISPLAY}>
                So rechnet der Simulator.
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-[#B4B6AE]">Jede Annahme steht hier. Ein Modell, keine echten Kurse.</p>
            </div>
          </div>
          <div className="lg:col-span-7">
            <ul className="divide-y divide-[#1F211D] border-y border-[#1F211D]">
              {ANNAHMEN.map(annahme => (
                <li key={annahme} className="py-4 text-[15px] leading-relaxed text-[#B4B6AE]">
                  {annahme}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-xs leading-relaxed text-[#7C7F76]">
              Modellrechnung, keine Anlageberatung. Echte Aktien unterscheiden sich, die Grundidee zeigen aber auch echte Marktdaten.
            </p>
          </div>
        </div>
      </section>

      <SimulatorCta />
    </div>
  )
}
