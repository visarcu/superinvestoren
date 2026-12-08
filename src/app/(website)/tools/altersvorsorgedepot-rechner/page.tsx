// Öffentlicher Altersvorsorgedepot-Rechner zum Start der geförderten Depots am
// 1.1.2027: Was bringt die Förderung gegenüber einem freien ETF-Sparplan, und
// was verlangen die Anbieter? Ohne Anmeldung, alles rechnet im Browser.
// Regeln und Erklärtexte stehen im Server-HTML, der Rechner ist ein Client-Baustein.
// Gleiches Design wie /depot: heller Kopf und heller Rechner auf Papiergrund,
// darunter die Regeln auf warmem Fast-Schwarz, jeder Abschnitt in voller Breite.

import type { Metadata } from 'next'
import AbschnittKopf from '@/components/landing/AbschnittKopf'
import AvDepotCheck from '@/components/av-depot/AvDepotCheck'
import AvDepotCta from '@/components/av-depot/AvDepotCta'
import { euro, schuetze } from '@/components/av-depot/format'
import QuarterMark from '@/components/landing/QuarterMark'
import { DISPLAY, MONO, landingFontVars } from '@/components/landing/landingFonts'
import { AV_REGELN, grundzulage } from '@/lib/avDepot'

const GESETZ_URL = 'https://www.recht.bund.de/bgbl/1/2026/156/regelungstext.pdf?__blob=publicationFile&v=1'

const PFAD = '/tools/altersvorsorgedepot-rechner'
const TITLE = 'Altersvorsorgedepot-Rechner: Lohnt sich das für dich?'
const DESCRIPTION =
  'Ab 2027 gibt der Staat bis zu 540 € im Jahr zum Altersvorsorgedepot dazu. Rechne aus, was dir das gegenüber einem freien ETF-Sparplan bringt und was die Anbieter kosten.'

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

// Die drei Zahlen im Kopf kommen aus denselben Gesetzeswerten wie der Rechner
const KURZ: { zahl: string; text: string }[] = [
  {
    zahl: euro(grundzulage(AV_REGELN.stufe2Bis)),
    text: 'legt der Staat im Jahr höchstens dazu. Die volle Zulage gibt es ab 150 € Eigenbeitrag im Monat.',
  },
  {
    zahl: euro(AV_REGELN.kinderzulageMax),
    text: 'kommen im Jahr für jedes Kind obendrauf, solange du Kindergeld bekommst.',
  },
  {
    zahl: String(AV_REGELN.rentenalterMin),
    text: 'Jahre musst du in der Regel alt sein, bevor ausgezahlt wird. Früher nur, wenn deine gesetzliche Altersrente früher beginnt.',
  },
]

const REGELN: { titel: string; text: string; quelle: string }[] = [
  {
    titel: 'Grundzulage',
    text: '50 Cent je Euro auf die ersten 360 € im Jahr, danach 25 Cent je Euro bis 1.800 €. Das sind höchstens 540 € im Jahr.',
    quelle: '§ 84 EStG',
  },
  {
    titel: 'Kinderzulage',
    text: 'Je Kind so viel, wie du selbst einzahlst, höchstens 300 € im Jahr. Sie läuft, solange für das Kind Kindergeld gezahlt wird. Bei verheirateten Eltern geht sie 2027 an die Mutter, auf Antrag beider an den Vater. Ab 2028 bekommt sie, wer das Kindergeld bezieht.',
    quelle: '§ 85 EStG',
  },
  {
    titel: 'Mindest- und Höchstbeitrag',
    text: 'Wer weniger als 120 € im Jahr einzahlt, bekommt keine Zulage. Mehr als 6.840 € im Jahr nimmt der Vertrag nicht an, gefördert werden davon 1.800 €.',
    quelle: '§ 86 EStG, § 1 Abs. 1 AltZertG',
  },
  {
    titel: 'Einsteigerbonus',
    text: 'Einmalig 200 €, wenn du zu Beginn des Beitragsjahres noch nicht 25 bist.',
    quelle: '§ 84 EStG',
  },
  {
    titel: 'Steuerabzug',
    text: 'Beiträge bis 1.800 € plus Zulage zählen als Sonderausgaben. Spart das mehr Steuer, als die Zulage ausmacht, erstattet das Finanzamt den Unterschied. Das gibt es nur mit einer Steuererklärung.',
    quelle: '§ 10a EStG',
  },
  {
    titel: 'Wer gefördert wird',
    text: 'Wie bisher alle, die in der gesetzlichen Rente pflichtversichert sind (fast alle Angestellten), und Beamte. Neu auch Selbstständige unter 67, die eine Steuererklärung abgeben, und Angestellte unter 67, die Pflichtmitglied in einem Versorgungswerk sind.',
    quelle: '§ 10a EStG',
  },
  {
    titel: 'Was hinein darf',
    text: 'Fonds und ETFs bis Risikoklasse 5 und bestimmte Staatsanleihen in Euro. Einzelaktien sind nicht erlaubt.',
    quelle: '§ 1 Abs. 1b AltZertG',
  },
  {
    titel: 'Standarddepot',
    text: 'Jeder Anbieter muss eines führen, selbst oder über einen Partner: zwei Fonds, Effektivkosten höchstens 1,0 % im Jahr, vor der Rente wird schrittweise umgeschichtet.',
    quelle: '§ 1 Abs. 1c, § 2a AltZertG',
  },
  {
    titel: 'Auszahlung',
    text: 'Frühestens mit 65 oder mit einer früheren gesetzlichen Altersrente, spätestens mit 70. Als lebenslange Rente oder als Auszahlplan, der mindestens bis 85 läuft. Bis zu 30 % gehen zum Start auf einmal.',
    quelle: '§ 1 Abs. 1 AltZertG',
  },
  {
    titel: 'Vorzeitig und im Todesfall',
    text: 'Wer vor der Rente an das Geld geht, zahlt die Zulagen und Steuervorteile darauf zurück, außer für eine selbst genutzte Wohnung. Das gilt auch, wenn du stirbst: Deine Erben bekommen das Depot, die Förderung geht an den Staat zurück. Ausnahme: Das Geld wird auf einen Altersvorsorgevertrag deines Ehepartners übertragen.',
    quelle: '§ 93 Abs. 1 EStG',
  },
  {
    titel: 'Steuer im Ruhestand',
    text: 'Im Depot fällt keine Abgeltungsteuer an. Dafür wird die Auszahlung mit deinem persönlichen Steuersatz versteuert.',
    quelle: '§ 22 Nr. 5 EStG',
  },
  {
    titel: 'Anbieterwechsel',
    text: 'In den ersten fünf Jahren darf der alte Anbieter höchstens 150 € verlangen, danach nichts mehr. Der neue darf einmalig bis zu 150 € Verwaltungspauschale nehmen.',
    quelle: '§ 1 Abs. 1 AltZertG',
  },
]

const ANNAHMEN: string[] = [
  'Gerechnet wird der geförderte Bereich bis 150 € im Monat. Beide Wege zahlen denselben Eigenbeitrag, in gleichen Monatsraten.',
  'Zulage und Steuererstattung eines Jahres fließen zu Beginn des Folgejahres. Die Erstattung setzt voraus, dass du jedes Jahr eine Steuererklärung abgibst.',
  'Das Geld bleibt bis zur Auszahlung im Depot. Wer vorher entnimmt oder stirbt, verliert die Förderung darauf, außer bei den Ausnahmen in den Regeln oben.',
  'Einkommensteuer nach dem Grundtarif 2026 für eine Person, ohne Solidaritätszuschlag und Kirchensteuer. Einkommen und Tarif bleiben über die Jahre gleich.',
  'Das zu versteuernde Einkommen schätzt der Rechner für Angestellte aus dem Brutto: Arbeitnehmer-Pauschbetrag, Sonderausgaben-Pauschbetrag und pauschal rund 20 % Sozialabgaben bis zur Beitragsbemessungsgrenze.',
  'Die Wertentwicklung ist jedes Jahr gleich und vor Kosten für beide Wege dieselbe. Inflation ist nicht eingerechnet.',
  'Angenommen ist, dass du im Altersvorsorgedepot wie im freien Sparplan ganz in Aktien anlegst. Im Standarddepot entscheidest du selbst über die Aufteilung auf die zwei Fonds. Vereinbarst du nichts anderes, schichtet der Anbieter ab fünf Jahren vor der Auszahlung schrittweise in den Fonds mit wenig Risiko um. Das ist nicht eingerechnet.',
  'Freier Sparplan: thesaurierender Aktien-ETF, 30 % Teilfreistellung, 26,375 % Abgeltungsteuer mit Solidaritätszuschlag auf den Gewinn bei der Entnahme. Die jährliche Vorabpauschale ist nicht eingerechnet, das begünstigt den freien Sparplan leicht.',
  'Der Sparerpauschbetrag von 1.000 € wird für jedes Jahr der Auszahlzeit bis 85 angesetzt, wenn er eingeschaltet ist.',
  'Altersvorsorgedepot: Die ganze Auszahlung wird mit dem Steuersatz versteuert, den du für den Ruhestand einstellst. Krankenkassenbeiträge auf die Auszahlung sind nicht angesetzt.',
  'Nicht abgebildet: Beiträge über 1.800 € im Jahr, die Zulage für Ehepartner ohne eigene Förderberechtigung, alte Riester-Verträge und die Entnahme für Wohneigentum.',
]

const RAHMEN = 'mx-auto max-w-6xl px-4 sm:px-6 lg:px-8'
const linkHell = 'underline decoration-[#BFC1B7] underline-offset-4 hover:text-[#111210] hover:decoration-[#111210]'

export default function AltersvorsorgedepotRechnerPage() {
  return (
    <div className={`${landingFontVars} bg-[#0D0E0C] text-[#ECEDE8]`}>
      {/* Kopf (hell): links worum es geht, rechts die drei Zahlen, auf die es ankommt */}
      <section className="bg-[#EDEEE8] text-[#111210]">
        <div className={`${RAHMEN} grid gap-x-12 gap-y-10 pb-12 pt-14 md:pb-14 md:pt-20 lg:grid-cols-12`}>
          <div className="lg:col-span-7">
            <div className="flex w-fit items-center gap-2.5 text-[15px] text-[#4B4D46]">
              <QuarterMark filled={1} light />
              Altersvorsorgedepot-Rechner
            </div>
            {/* Das lange Wort muss auch auf 320 px in eine Zeile passen, daher wächst die Schrift mit der Breite */}
            <h1 className="mt-7 text-[length:clamp(1.6rem,8.4vw,2.6rem)] font-semibold leading-[1.02] tracking-[-0.035em] text-[#111210] sm:text-6xl" style={DISPLAY}>
              Altersvorsorge&shy;depot.
              <span className="block text-[#8A8C84]">Lohnt sich das für dich?</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#3A3C36] md:text-xl">
              Ab 2027 zahlt der Staat Zulagen in ein Depot mit Fonds und ETFs, wenn du fürs Alter sparst. Der Rechner zeigt, was dir das gegenüber einem normalen
              ETF-Sparplan bringt und ab welchen Kosten der Anbieter die Förderung auffrisst.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <a href="#rechner" className="inline-flex items-center rounded-xl bg-[#111210] px-6 py-3 font-medium text-[#EDEEE8] transition-colors hover:bg-black">
                Jetzt ausrechnen
              </a>
              <a href="#anbieter" className="rounded-xl border border-[#BFC1B7] px-6 py-3 text-[#111210] transition-colors hover:bg-[#E4E5DE]">
                Anbieter ansehen
              </a>
            </div>
            <p className="mt-7 text-sm leading-relaxed text-[#4B4D46]">
              Grundlage:{' '}
              <a href={GESETZ_URL} target="_blank" rel="noopener noreferrer" className={linkHell}>
                Altersvorsorgereformgesetz, Bundesgesetzblatt 2026 I Nr. 156
              </a>
              . Ohne Anmeldung, gerechnet wird in deinem Browser.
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
                  <dd className="text-[15px] leading-relaxed text-[#3A3C36] sm:pt-1">{schuetze(k.text)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <AvDepotCheck />

      {/* Die Regeln (dunkel) */}
      <section id="av-regeln" className="scroll-mt-16" aria-labelledby="av-regeln-titel">
        <div className={`${RAHMEN} py-20 md:py-24`}>
          <AbschnittKopf
            marke={3}
            etikett="Die Regeln"
            titel="Was im Gesetz steht."
            titelId="av-regeln-titel"
            text="Die zwölf Punkte, auf die es ankommt, mit dem Paragrafen dazu. Sie gelten für Verträge, die ab 2027 abgeschlossen werden."
          />
          <dl className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-[#1F211D] bg-[#1F211D] md:grid-cols-2 lg:grid-cols-3">
            {REGELN.map(regel => (
              <div key={regel.titel} className="bg-[#0D0E0C] p-6 md:p-7">
                <dt className="text-lg font-semibold text-[#ECEDE8]" style={DISPLAY}>
                  {regel.titel}
                </dt>
                <dd className="mt-2 text-[15px] leading-relaxed text-[#B4B6AE]">{schuetze(regel.text)}</dd>
                <dd className="mt-3 text-xs text-[#7C7F76]" style={MONO}>
                  {regel.quelle}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* So rechnet der Rechner (dunkel): Kopf links, Annahmen rechts */}
      <section className="border-t border-[#1F211D]" aria-labelledby="av-annahmen">
        <div className={`${RAHMEN} grid gap-x-12 gap-y-10 py-20 md:py-24 lg:grid-cols-12`}>
          <div className="lg:col-span-5">
            <AbschnittKopf
              marke={4}
              etikett="Die Rechnung"
              titel="So rechnet der Rechner."
              titelId="av-annahmen"
              text="Jede Annahme steht hier. Die wichtigsten stehen oben im Rechner bei „Annahmen der Rechnung“ und lassen sich dort ändern."
            />
          </div>
          <div className="lg:col-span-7">
            <ul className="divide-y divide-[#1F211D] border-y border-[#1F211D]">
              {ANNAHMEN.map(annahme => (
                <li key={annahme} className="py-4 text-[15px] leading-relaxed text-[#B4B6AE]">
                  {schuetze(annahme)}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-xs leading-relaxed text-[#7C7F76]">
              Modellrechnung, keine Anlage- oder Steuerberatung. Niemand kennt die Wertentwicklung, die Kosten und die Steuern der nächsten Jahrzehnte. Der Rechner
              zeigt, wie die Regeln zusammenwirken, nicht was sicher herauskommt.
            </p>
          </div>
        </div>
      </section>

      <AvDepotCta />
    </div>
  )
}
