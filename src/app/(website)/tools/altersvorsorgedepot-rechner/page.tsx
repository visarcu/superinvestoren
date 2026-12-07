// Öffentlicher Altersvorsorgedepot-Rechner zum Start der geförderten Depots am
// 1.1.2027: Was bringt die Förderung gegenüber einem freien ETF-Sparplan, und
// was verlangen die Anbieter? Ohne Anmeldung, alles rechnet im Browser.
// Regeln und Erklärtexte stehen im Server-HTML, der Rechner ist ein Client-Baustein.

import type { Metadata } from 'next'
import AvDepotCheck from '@/components/av-depot/AvDepotCheck'
import AvDepotCta from '@/components/av-depot/AvDepotCta'
import { schuetze } from '@/components/av-depot/format'
import { landingFontVars } from '@/components/landing/landingFonts'

const GESETZ_URL = 'https://www.recht.bund.de/bgbl/1/2026/156/regelungstext.pdf?__blob=publicationFile&v=1'

const PFAD = '/tools/altersvorsorgedepot-rechner'
const TITLE = 'Altersvorsorgedepot-Rechner: Lohnt sich das für dich?'
const DESCRIPTION =
  'Ab 2027 gibt der Staat bis zu 540 € im Jahr zum Altersvorsorgedepot dazu. Rechne aus, was dir das gegenüber einem freien ETF-Sparplan bringt und was die Anbieter kosten.'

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
    images: [{ url: '/laptop-finclue-preview.png', width: 1200, height: 630, alt: 'Finclue' }],
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
}

const linkKlasse = 'text-theme-secondary underline decoration-neutral-600 underline-offset-4 hover:text-theme-primary hover:decoration-neutral-400'

const REGELN: { titel: string; text: string; quelle: string }[] = [
  {
    titel: 'Grundzulage',
    text: '50 Cent je Euro auf die ersten 360 € im Jahr, danach 25 Cent je Euro bis 1.800 €. Das sind höchstens 540 € im Jahr.',
    quelle: '§ 84 EStG',
  },
  {
    titel: 'Kinderzulage',
    text: 'Je Kind so viel, wie du selbst einzahlst, höchstens 300 € im Jahr. Sie läuft, solange du für das Kind Kindergeld bekommst.',
    quelle: '§ 85 EStG',
  },
  {
    titel: 'Mindestbeitrag',
    text: 'Wer weniger als 120 € im Jahr einzahlt, bekommt keine Zulage.',
    quelle: '§ 86 EStG',
  },
  {
    titel: 'Einsteigerbonus',
    text: 'Einmalig 200 €, wenn du zu Beginn des Beitragsjahres noch nicht 25 bist.',
    quelle: '§ 84 EStG',
  },
  {
    titel: 'Steuerabzug',
    text: 'Beiträge bis 1.800 € plus Zulage zählen als Sonderausgaben. Spart das mehr Steuer, als die Zulage ausmacht, erstattet das Finanzamt den Unterschied.',
    quelle: '§ 10a EStG',
  },
  {
    titel: 'Wer gefördert wird',
    text: 'Angestellte und Beamte wie bisher, neu auch Selbstständige unter 67, die eine Steuererklärung abgeben.',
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
    text: 'Frühestens mit 65, spätestens mit 70. Als lebenslange Rente oder als Auszahlplan, der mindestens bis 85 läuft. Bis zu 30 % gehen zum Start auf einmal.',
    quelle: '§ 1 Abs. 1 AltZertG',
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
  {
    titel: 'Obergrenze',
    text: 'Mehr als 6.840 € im Jahr nimmt der Vertrag nicht an. Gefördert werden davon 1.800 €.',
    quelle: '§ 1 Abs. 1 AltZertG',
  },
]

const ANNAHMEN: string[] = [
  'Gerechnet wird der geförderte Bereich bis 150 € im Monat. Beide Wege zahlen denselben Eigenbeitrag, in gleichen Monatsraten.',
  'Zulage und Steuererstattung eines Jahres fließen zu Beginn des Folgejahres.',
  'Einkommensteuer nach dem Grundtarif 2026 für eine Person, ohne Solidaritätszuschlag und Kirchensteuer. Einkommen und Tarif bleiben über die Jahre gleich.',
  'Das zu versteuernde Einkommen schätzt der Rechner für Angestellte aus dem Brutto: Arbeitnehmer-Pauschbetrag, Sonderausgaben-Pauschbetrag und pauschal rund 20 % Sozialabgaben bis zur Beitragsbemessungsgrenze.',
  'Die Wertentwicklung ist jedes Jahr gleich und vor Kosten für beide Wege dieselbe. Inflation ist nicht eingerechnet.',
  'Freier Sparplan: thesaurierender Aktien-ETF, 30 % Teilfreistellung, 26,375 % Abgeltungsteuer mit Solidaritätszuschlag auf den Gewinn bei der Entnahme. Die jährliche Vorabpauschale ist nicht eingerechnet, das begünstigt den freien Sparplan leicht.',
  'Der Sparerpauschbetrag von 1.000 € wird für jedes Jahr der Auszahlzeit bis 85 angesetzt, wenn er eingeschaltet ist.',
  'Altersvorsorgedepot: Die ganze Auszahlung wird mit dem Steuersatz versteuert, den du für den Ruhestand einstellst. Krankenkassenbeiträge auf die Auszahlung sind nicht angesetzt.',
  'Nicht abgebildet: Beiträge über 1.800 € im Jahr, die Zulage für Ehepartner ohne eigene Förderberechtigung, alte Riester-Verträge und die Entnahme für Wohneigentum.',
]

export default function AltersvorsorgedepotRechnerPage() {
  return (
    <div className={landingFontVars}>
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
        <p className="text-sm text-theme-muted">Altersvorsorgedepot-Rechner</p>
        <h1 className="mt-2 max-w-3xl text-2xl font-semibold tracking-tight text-theme-primary sm:text-3xl">Altersvorsorgedepot: Lohnt sich das für dich?</h1>
        <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-theme-secondary">
          Ab dem 1. Januar 2027 legt der Staat bis zu 540&nbsp;€ im Jahr auf dein Depot drauf, für Kinder noch mehr. Dafür ist das Geld bis 65 gebunden, und die Auszahlung
          wird versteuert. Der Rechner zeigt, was unterm Strich bleibt, verglichen mit einem ganz normalen ETF-Sparplan, und ab welchen Kosten der Anbieter die
          Förderung auffrisst.
        </p>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <span className="text-theme-muted">
            Grundlage:{' '}
            <a href={GESETZ_URL} target="_blank" rel="noopener noreferrer" className={linkKlasse}>
              Altersvorsorgereformgesetz, Bundesgesetzblatt 2026 I Nr. 156
            </a>
          </span>
          <a href="#av-regeln" className={linkKlasse}>
            Die Regeln in Kürze
          </a>
        </div>

        <div className="mt-8">
          <AvDepotCheck />
        </div>

        <section id="av-regeln" className="mt-6 scroll-mt-24 rounded-xl border border-theme bg-theme-card p-4 sm:p-6" aria-labelledby="av-regeln-titel">
          <h2 id="av-regeln-titel" className="text-lg font-semibold text-theme-primary">
            Die Regeln in Kürze
          </h2>
          <p className="mt-1 text-sm text-theme-muted">So steht es im Gesetz vom 29. Mai 2026. Es gilt für Verträge, die ab 2027 abgeschlossen werden.</p>
          <dl className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {REGELN.map(regel => (
              <div key={regel.titel}>
                <dt className="text-sm font-medium text-theme-primary">{regel.titel}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-theme-secondary">
                  {schuetze(regel.text)} <span className="whitespace-nowrap text-xs text-theme-muted">{regel.quelle}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="mt-6 rounded-xl border border-theme bg-theme-card p-4 sm:p-6" aria-labelledby="av-annahmen">
          <h2 id="av-annahmen" className="text-lg font-semibold text-theme-primary">
            So rechnet der Rechner
          </h2>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed text-theme-secondary marker:text-neutral-600">
            {ANNAHMEN.map(annahme => (
              <li key={annahme}>{schuetze(annahme)}</li>
            ))}
          </ul>
        </section>

        <p className="mt-6 text-xs leading-relaxed text-theme-muted">
          Modellrechnung, keine Anlage- oder Steuerberatung. Niemand kennt die Wertentwicklung, die Kosten und die Steuern der nächsten Jahrzehnte. Der Rechner zeigt,
          wie die Regeln zusammenwirken, nicht was sicher herauskommt.
        </p>

        <div className="mt-8">
          <AvDepotCta />
        </div>
      </div>
    </div>
  )
}
