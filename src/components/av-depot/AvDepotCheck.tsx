// Altersvorsorgedepot-Rechner: Eingaben, Ergebnis gegen den freien ETF-Sparplan
// und die Anbietertabelle, deren Kosten sich in den Rechner übernehmen lassen.
// Alles rechnet im Browser. Die Eingaben stehen in der URL, damit ein Ergebnis
// teilbar ist.
// Aussehen wie /depot: helles Papier, die Eingaben als helle Karte links, das
// Ergebnis als dunkle Karte rechts daneben, damit man beim Schieben sieht, was sich ändert.
// Die Annahmen (vor allem die Wertentwicklung) stehen sichtbar bei den Eingaben und
// im Ergebnis, nicht erst nach dem Aufklappen: Sonst liest man das Ergebnis als Zusage.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDownIcon } from '@heroicons/react/24/outline'
import { track } from '@vercel/analytics'
import {
  AV_GRENZEN,
  AV_REGELN,
  AV_STANDARD,
  berechne,
  bereinige,
  kostenGrenze,
  kostenWirkung,
  leseEingaben,
  schreibeEingaben,
  type AvEingaben,
} from '@/lib/avDepot'
import type { AvAnbieter } from '@/data/avDepotAnbieter'
import { leseUrl, setzeUrl } from '@/components/aktien-simulator/shared'
import QuarterMark from '@/components/landing/QuarterMark'
import AvVerlaufChart from './AvVerlaufChart'
import AnbieterTabelle from './AnbieterTabelle'
import { AV_FARBE, AV_FARBE_HELL, ETF_FARBE, ETF_FARBE_HELL, TITEL, ZAHL, euro, prozent, schuetze } from './format'

const KARTE_HELL = 'rounded-2xl border border-[#D9DBD2] bg-[#F6F7F2] p-5 sm:p-8'
const KARTE_DUNKEL = 'rounded-2xl bg-[#161814] p-5 text-[#ECEDE8] shadow-[0_24px_48px_-24px_rgba(17,18,16,0.45)] sm:p-8'
const VERLUST = '#e5484d'
const VERLUST_HELL = '#c62a2f'
/** Kostenstufen für den Vergleich in Prozent pro Jahr. 1,0 ist die gesetzliche Obergrenze im Standarddepot. */
const KOSTENSTUFEN = [0, 0.25, 0.5, AV_REGELN.kostendeckelStandard]

type ReglerFeld = keyof typeof AV_GRENZEN

function Regler({
  feld,
  label,
  wert,
  anzeige,
  hinweis,
  onChange,
}: {
  feld: ReglerFeld
  label: string
  wert: number
  anzeige: string
  hinweis?: string
  onChange: (wert: number) => void
}) {
  const { min, max, schritt } = AV_GRENZEN[feld]
  const id = `av-${feld}`
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[15px] text-[#3A3C36]">
          {label}
        </label>
        <span className={`shrink-0 whitespace-nowrap text-[15px] font-semibold text-[#111210] ${ZAHL}`}>{anzeige}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={schritt}
        value={wert}
        onChange={e => onChange(Number(e.target.value))}
        className="mt-2 h-6 w-full cursor-pointer accent-[#111210]"
      />
      {hinweis && <p className="text-[13px] leading-relaxed text-[#5A5C55]">{schuetze(hinweis)}</p>}
    </div>
  )
}

function Schalter({ id, label, hinweis, an, onChange }: { id: string; label: string; hinweis: string; an: boolean; onChange: (an: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3">
      <input id={id} type="checkbox" checked={an} onChange={e => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#111210]" />
      <span>
        <span className="block text-[15px] text-[#3A3C36]">{label}</span>
        <span className="block text-[13px] leading-relaxed text-[#5A5C55]">{schuetze(hinweis)}</span>
      </span>
    </label>
  )
}

/** Kennzahl in der dunklen Ergebniskarte */
function Kennzahl({ titel, wert, children }: { titel: string; wert: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[#9A9C94]">{titel}</dt>
      <dd className={`mt-1 text-2xl text-[#ECEDE8] ${ZAHL}`}>{wert}</dd>
      <dd className="mt-1.5 text-[13px] leading-relaxed text-[#9A9C94]">{children}</dd>
    </div>
  )
}

function Zeile({ label, av, etf, betont, hinweis }: { label: string; av: string; etf: string; betont?: boolean; hinweis?: string }) {
  return (
    <tr className={betont ? 'border-t border-[#4B4D46]' : 'border-t border-[#262923]'}>
      <th scope="row" className={`py-2.5 pr-2 text-left font-normal sm:pr-3 ${betont ? 'font-semibold text-[#ECEDE8]' : 'text-[#C9CBC3]'}`}>
        {label}
        {hinweis && <span className="block text-xs font-normal text-[#9A9C94]">{hinweis}</span>}
      </th>
      <td className={`whitespace-nowrap py-2.5 pl-2 text-right align-top sm:pl-3 ${ZAHL} ${betont ? 'font-semibold text-[#ECEDE8]' : 'text-[#ECEDE8]'}`}>{av}</td>
      <td className={`whitespace-nowrap py-2.5 pl-2 text-right align-top sm:pl-3 ${ZAHL} ${betont ? 'font-semibold text-[#ECEDE8]' : 'text-[#9A9C94]'}`}>{etf}</td>
    </tr>
  )
}

export default function AvDepotCheck() {
  const [e, setE] = useState<AvEingaben>(AV_STANDARD)
  /** Anbieter, dessen Kosten zuletzt aus der Tabelle übernommen wurden */
  const [anbieter, setAnbieter] = useState<AvAnbieter | null>(null)
  const [kopiert, setKopiert] = useState(false)
  /** Regler für die Annahmen aufgeklappt; zugeklappt stehen dort die Werte */
  const [annahmenOffen, setAnnahmenOffen] = useState(false)
  const geaendert = useRef(false)
  const ergebnisRef = useRef<HTMLElement>(null)
  const annahmenRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setE(leseEingaben(leseUrl()))
  }, [])

  // Erst nach einer Änderung und gebündelt in die Adresse schreiben
  // (Safari begrenzt replaceState, ein Regler feuert bei jedem Schritt)
  useEffect(() => {
    if (!geaendert.current) return
    const timer = setTimeout(() => setzeUrl(schreibeEingaben(e)), 300)
    return () => clearTimeout(timer)
  }, [e])

  function aendere(patch: Partial<AvEingaben>) {
    geaendert.current = true
    if ('kosten' in patch || 'aktionJahre' in patch) setAnbieter(null)
    setE(alt => bereinige({ ...alt, ...patch }))
  }

  function uebernehmen(a: AvAnbieter) {
    if (!a.rechner) return
    geaendert.current = true
    setE(alt => bereinige({ ...alt, kosten: a.rechner!.kosten, aktionJahre: a.rechner!.aktionJahre }))
    setAnbieter(a)
    track('AV-Rechner: Anbieter angesetzt', { anbieter: a.id })
    ergebnisRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  /** Aus der Ergebniskarte: Annahmen aufklappen, dorthin springen und den ersten Regler anwählen */
  function annahmenZeigen() {
    setAnnahmenOffen(true)
    requestAnimationFrame(() => {
      annahmenRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      document.getElementById('av-rendite')?.focus({ preventScroll: true })
    })
  }

  async function linkKopieren() {
    setzeUrl(schreibeEingaben(e))
    try {
      await navigator.clipboard.writeText(window.location.href)
      setKopiert(true)
      setTimeout(() => setKopiert(false), 2000)
      track('AV-Rechner: Link kopiert')
    } catch {
      // Ohne Zugriff auf die Zwischenablage steht der Link trotzdem in der Adresszeile
    }
  }

  const r = useMemo(() => berechne(e), [e])
  const grenze = useMemo(() => kostenGrenze(e), [e])
  const wirkung = useMemo(() => kostenWirkung(e), [e])
  // Derselbe Fall mit anderen laufenden Kosten: zeigt, wie stark das Ergebnis an den Kosten hängt
  const stufen = useMemo(() => KOSTENSTUFEN.map(kosten => ({ kosten, vorteil: berechne({ ...e, kosten }).vorteil })), [e])

  const eigenJahr = e.beitrag * 12
  const erstes = r.erstesJahr
  const foerderungGesamt = r.summeZulagen + r.summeErstattung
  const gleichauf = Math.abs(r.vorteil) < 500
  const avGesamtNetto = r.av.netto + r.neben.netto
  const bonusMoeglich = e.alter < AV_REGELN.einsteigerBonusBisAlter
  const vollGefoerdert = eigenJahr >= AV_REGELN.stufe2Bis

  // Annahmen, die ohne Aufklappen sichtbar sind: bei den Eingaben die vier Regler aus dem Klappteil,
  // im Ergebnis alles, was die große Zahl am stärksten bewegt
  const annahmenEingaben: { label: string; wert: string }[] = [
    { label: 'Wertentwicklung im Jahr, vor Kosten', wert: prozent(e.rendite, 1) },
    { label: 'Beginn der Auszahlung', wert: `mit ${e.rentenalter}` },
    { label: 'Steuersatz im Ruhestand', wert: prozent(e.steuerRente, 0) },
    { label: 'Kosten des freien ETF-Sparplans', wert: prozent(e.kostenEtf) },
  ]
  const annahmenErgebnis: { label: string; wert: string }[] = [
    { label: 'Wertentwicklung im Jahr, vor Kosten', wert: prozent(e.rendite, 1) },
    {
      label: e.aktionJahre > 0 ? `Kosten Altersvorsorgedepot, nach ${e.aktionJahre} ${e.aktionJahre === 1 ? 'Jahr' : 'Jahren'} ohne Kosten` : 'Kosten Altersvorsorgedepot im Jahr',
      wert: prozent(e.kosten),
    },
    { label: 'Kosten ETF-Sparplan im Jahr', wert: prozent(e.kostenEtf) },
    { label: 'Steuer im Ruhestand', wert: prozent(e.steuerRente, 0) },
  ]
  const nebenAnnahmen = `${e.erstattungAnlegen ? 'Die Steuererstattung wird jedes Jahr angelegt' : 'Die Steuererstattung wird nicht angelegt'}, der Sparerpauschbetrag ist im Ruhestand ${e.pauschbetrag ? 'frei' : 'schon verbraucht'}.`

  return (
    <>
      <section id="rechner" className="scroll-mt-20 bg-[#EDEEE8] text-[#111210]" aria-label="Rechner">
        <div className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 md:pb-24 lg:px-8">
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Eingaben */}
            <div className={`min-w-0 lg:col-span-5 ${KARTE_HELL}`} role="group" aria-labelledby="av-eingaben">
              <h2 id="av-eingaben" className={`text-xl font-semibold text-[#111210] ${TITEL}`}>
                Deine Angaben
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-[#4B4D46]">Vier Angaben reichen. Womit der Rechner sonst rechnet, steht darunter bei den Annahmen und lässt sich ändern.</p>

              <div className="mt-6 grid gap-x-8 gap-y-6 md:grid-cols-2 lg:grid-cols-1">
                <Regler
                  feld="alter"
                  label="Dein Alter"
                  wert={e.alter}
                  anzeige={`${e.alter} Jahre`}
                  onChange={v => aendere({ alter: v })}
                  hinweis={bonusMoeglich ? `Unter 25 gibt es im ersten Jahr einmalig ${euro(AV_REGELN.einsteigerBonus)} Einsteigerbonus.` : undefined}
                />
                <Regler
                  feld="beitrag"
                  label="Eigenbeitrag im Monat"
                  wert={e.beitrag}
                  anzeige={euro(e.beitrag)}
                  onChange={v => aendere({ beitrag: v })}
                  hinweis={vollGefoerdert ? 'Mit 150 € im Monat holst du die volle Grundzulage von 540 € im Jahr.' : 'Gefördert werden bis zu 150 € im Monat. Mehr einzahlen geht, bringt aber keine Zulage mehr.'}
                />
                <Regler
                  feld="brutto"
                  label="Bruttoeinkommen im Jahr"
                  wert={e.brutto}
                  anzeige={euro(e.brutto)}
                  onChange={v => aendere({ brutto: v })}
                  hinweis={`Daraus ergibt sich ein Grenzsteuersatz von rund ${prozent(r.grenzsteuersatz * 100, 0)}. Er entscheidet, ob es zur Zulage noch Geld vom Finanzamt gibt.`}
                />
                <div className="space-y-6">
                  <Regler feld="kinder" label="Kinder mit Kindergeld" wert={e.kinder} anzeige={String(e.kinder)} onChange={v => aendere({ kinder: v })} />
                  {e.kinder > 0 && (
                    <Regler
                      feld="kinderJahre"
                      label="Kindergeld läuft noch"
                      wert={e.kinderJahre}
                      anzeige={`${e.kinderJahre} ${e.kinderJahre === 1 ? 'Jahr' : 'Jahre'}`}
                      onChange={v => aendere({ kinderJahre: v })}
                      hinweis="Je Kind gibt es bis zu 300 € im Jahr dazu, solange du für das Kind Kindergeld bekommst. Bei verheirateten Eltern geht sie 2027 an die Mutter, außer beide beantragen es anders."
                    />
                  )}
                </div>
              </div>

              <div className="mt-6 grid gap-x-8 gap-y-6 border-t border-[#D9DBD2] pt-6 md:grid-cols-2 lg:grid-cols-1">
                <Regler
                  feld="kosten"
                  label="Laufende Kosten des Depots"
                  wert={e.kosten}
                  anzeige={`${prozent(e.kosten)} pro Jahr`}
                  onChange={v => aendere({ kosten: v })}
                  hinweis={anbieter ? `Übernommen von ${anbieter.name} (${anbieter.produkt}).` : 'Fondskosten plus Depotgebühr. Die Werte eines Anbieters kannst du unten aus der Tabelle übernehmen.'}
                />
                <Regler
                  feld="aktionJahre"
                  label="Aktion: Jahre ohne Kosten am Anfang"
                  wert={e.aktionJahre}
                  anzeige={e.aktionJahre === 0 ? 'keine' : `${e.aktionJahre} ${e.aktionJahre === 1 ? 'Jahr' : 'Jahre'}`}
                  onChange={v => aendere({ aktionJahre: v })}
                  hinweis="Viele Anbieter erlassen die Fondskosten zum Start. Danach gelten die laufenden Kosten, die du eingestellt hast."
                />
              </div>

              {/* Annahmen: zugeklappt stehen die Werte da, aufgeklappt die Regler */}
              <div ref={annahmenRef} className="mt-6 scroll-mt-24 border-t border-[#D9DBD2] pt-6">
                <div className="flex items-center justify-between gap-3">
                  <h3 className={`text-[17px] font-semibold text-[#111210] ${TITEL}`}>Annahmen der Rechnung</h3>
                  <button
                    type="button"
                    onClick={() => setAnnahmenOffen(offen => !offen)}
                    aria-expanded={annahmenOffen}
                    aria-controls="av-annahmen"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#BFC1B7] px-3.5 py-2 text-sm font-medium text-[#111210] transition-colors hover:bg-[#E4E5DE]"
                  >
                    {annahmenOffen ? 'Schließen' : 'Ändern'}
                    <ChevronDownIcon className={`h-4 w-4 transition-transform ${annahmenOffen ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                </div>
                {!annahmenOffen && (
                  <>
                    <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4">
                      {annahmenEingaben.map(annahme => (
                        <div key={annahme.label} className="min-w-0">
                          <dt className="text-[13px] leading-snug text-[#5A5C55]">{annahme.label}</dt>
                          <dd className={`mt-0.5 text-[15px] font-semibold text-[#111210] ${ZAHL}`}>{annahme.wert}</dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-4 text-[13px] leading-relaxed text-[#5A5C55]">{nebenAnnahmen} Garantiert ist davon nichts, du kannst jeden Wert ändern.</p>
                  </>
                )}
                {/* Kein hidden-Attribut: die Klasse grid würde es überstimmen */}
                <div id="av-annahmen" className={annahmenOffen ? 'mt-5 grid gap-x-8 gap-y-6 md:grid-cols-2 lg:grid-cols-1' : 'hidden'}>
                  <Regler feld="rendite" label="Wertentwicklung vor Kosten" wert={e.rendite} anzeige={`${prozent(e.rendite, 1)} pro Jahr`} onChange={v => aendere({ rendite: v })} hinweis="Gilt für beide Wege gleich. Eine Garantie gibt es dafür nicht." />
                  <Regler feld="rentenalter" label="Beginn der Auszahlung" wert={e.rentenalter} anzeige={`mit ${e.rentenalter}`} onChange={v => aendere({ rentenalter: v })} hinweis="Das Gesetz erlaubt die Auszahlung frühestens mit 65 (früher nur mit einer früheren gesetzlichen Altersrente) und spätestens mit 70." />
                  <Regler feld="steuerRente" label="Steuersatz im Ruhestand" wert={e.steuerRente} anzeige={prozent(e.steuerRente, 0)} onChange={v => aendere({ steuerRente: v })} hinweis="Auszahlungen aus dem Altersvorsorgedepot werden mit deinem persönlichen Steuersatz im Ruhestand versteuert." />
                  <Regler feld="kostenEtf" label="Kosten des freien ETF-Sparplans" wert={e.kostenEtf} anzeige={`${prozent(e.kostenEtf)} pro Jahr`} onChange={v => aendere({ kostenEtf: v })} />
                  <div>
                    <label htmlFor="av-zve" className="text-[15px] text-[#3A3C36]">
                      Zu versteuerndes Einkommen (optional)
                    </label>
                    <input
                      id="av-zve"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={AV_GRENZEN.zvE.max}
                      step={AV_GRENZEN.zvE.schritt}
                      value={e.zvE || ''}
                      placeholder={`geschätzt ${Math.round(r.zvE).toLocaleString('de-DE')}`}
                      onChange={ev => aendere({ zvE: ev.target.value === '' ? 0 : Number(ev.target.value) })}
                      className={`mt-2 w-full rounded-lg border border-[#BFC1B7] bg-white px-3 py-2 text-sm text-[#111210] placeholder:text-[#8A8C84] focus:border-[#111210] focus:outline-none ${ZAHL}`}
                    />
                    <p className="mt-1 text-[13px] leading-relaxed text-[#5A5C55]">
                      Steht im Steuerbescheid. Ohne Eintrag schätzt der Rechner es aus dem Brutto (für Angestellte). Selbstständige und Verheiratete mit gemeinsamer Veranlagung tragen hier besser den eigenen Wert ein.
                    </p>
                  </div>
                  <div className="space-y-4">
                    <Schalter
                      id="av-anlegen"
                      label="Steuererstattung jedes Jahr anlegen"
                      hinweis="Was das Finanzamt über die Zulage hinaus erstattet, fließt in einen freien ETF-Sparplan. So zahlen beide Wege gleich viel aus eigener Tasche."
                      an={e.erstattungAnlegen}
                      onChange={an => aendere({ erstattungAnlegen: an })}
                    />
                    <Schalter
                      id="av-pausch"
                      label="Sparerpauschbetrag im Ruhestand frei"
                      hinweis="Beim Entnehmen aus dem freien Depot bleiben 1.000 € Gewinn pro Jahr steuerfrei. Ausschalten, wenn dein Pauschbetrag schon durch andere Erträge verbraucht ist."
                      an={e.pauschbetrag}
                      onChange={an => aendere({ pauschbetrag: an })}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Ergebnis: bleibt ab lg beim Scrollen stehen, solange die Eingaben länger sind */}
            <section ref={ergebnisRef} className={`min-w-0 scroll-mt-24 lg:sticky lg:top-24 lg:col-span-7 lg:self-start ${KARTE_DUNKEL}`} aria-labelledby="av-ergebnis" aria-live="polite">
              <h2 id="av-ergebnis" className="flex items-center gap-2.5 text-[15px] text-[#9A9C94]">
                <QuarterMark filled={4} />
                Dein Ergebnis
              </h2>

              {gleichauf ? (
                <p className={`mt-5 text-4xl font-semibold leading-none tracking-[-0.025em] text-[#ECEDE8] sm:text-5xl ${TITEL}`}>Etwa gleichauf</p>
              ) : (
                <p className={`mt-5 text-[2.75rem] font-medium leading-none tracking-[-0.03em] sm:text-6xl ${ZAHL}`} style={{ color: r.vorteil > 0 ? AV_FARBE : VERLUST }}>
                  {r.vorteil > 0 ? '+' : ''}
                  {euro(r.vorteil)}
                </p>
              )}
              <p className={`mt-4 max-w-xl text-xl font-semibold leading-snug tracking-[-0.01em] text-[#ECEDE8] ${TITEL}`}>
                {gleichauf
                  ? 'Altersvorsorgedepot und freier ETF-Sparplan bringen dir zum Rentenbeginn nach Steuern fast dasselbe.'
                  : `${r.vorteil > 0 ? 'Mehr' : 'Weniger'} als mit einem freien ETF-Sparplan, zum Rentenbeginn und nach Steuern.`}
              </p>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#9A9C94]">
                Bei gleichem Eigenbeitrag von {euro(e.beitrag)} im Monat über {r.jahre} Jahre.
                {anbieter && ` Kosten wie bei ${anbieter.name}${anbieter.rechner?.annahme ? ` (${schuetze(anbieter.rechner.annahme)})` : ''}.`}
              </p>

              {/* Womit gerechnet wurde, direkt unter der großen Zahl */}
              <div className="mt-6 rounded-xl border border-[#2E312B] px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="text-[13px] text-[#9A9C94]">Gerechnet mit diesen Annahmen</h3>
                  <button
                    type="button"
                    onClick={annahmenZeigen}
                    className="text-[13px] font-medium text-[#ECEDE8] underline decoration-[#5A5C55] underline-offset-4 transition-colors hover:decoration-[#ECEDE8]"
                  >
                    Annahmen ändern
                  </button>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
                  {annahmenErgebnis.map(annahme => (
                    <div key={annahme.label} className="flex min-w-0 flex-col-reverse justify-end">
                      <dt className="mt-1 text-xs leading-snug text-[#9A9C94]">{annahme.label}</dt>
                      <dd className={`text-xl text-[#ECEDE8] ${ZAHL}`}>{annahme.wert}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-xs leading-relaxed text-[#9A9C94]">Modellrechnung, keine Zusage. Die Wertentwicklung schwankt und kann auch niedriger ausfallen.</p>
              </div>

              <dl className="mt-7 grid gap-x-6 gap-y-6 border-t border-[#262923] pt-6 sm:grid-cols-3">
                <Kennzahl titel="Förderung im ersten Jahr" wert={euro(erstes.zulagen + erstes.erstattung)}>
                  {euro(erstes.zulagen)} Zulage ins Depot{erstes.bonus > 0 && `, darin ${euro(erstes.bonus)} Einsteigerbonus`}
                  {erstes.kinderzulage > 0 && `, darin ${euro(erstes.kinderzulage)} für ${e.kinder === 1 ? 'dein Kind' : `${e.kinder} Kinder`}`}.{' '}
                  {erstes.erstattung > 0 ? `Dazu rund ${euro(erstes.erstattung)} Steuererstattung über die Steuererklärung.` : 'Keine Steuererstattung, weil die Zulage höher ist als dein Steuervorteil.'}
                </Kennzahl>
                <Kennzahl titel="Förderung bis zur Rente" wert={euro(foerderungGesamt)}>
                  Auf {euro(r.summeEigenbeitrag)} eigene Einzahlungen. Das sind {Math.round(r.foerderquote * 100)} Cent Förderung je eingezahltem Euro.
                </Kennzahl>
                <Kennzahl titel="Kostengrenze" wert={grenze === 0 ? 'keine' : Number.isFinite(grenze) ? prozent(grenze, 1) : `über ${prozent(5, 0)}`}>
                  {grenze === 0
                    ? 'Der freie Sparplan bringt mehr, selbst wenn das Altersvorsorgedepot nichts kostet.'
                    : 'Kostet das Depot im Jahr auf Dauer mehr, frisst der Anbieter die Förderung auf.'}
                </Kennzahl>
              </dl>

              <table className="mt-7 w-full text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="pb-2 pr-2 text-left align-bottom font-normal text-[#9A9C94] sm:pr-3">
                      Zum Rentenbeginn mit {e.rentenalter}
                    </th>
                    <th scope="col" className="whitespace-nowrap pb-2 pl-2 text-right align-bottom font-medium text-[#ECEDE8] sm:pl-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: AV_FARBE }} />
                        <span className="sm:hidden">AV-Depot</span>
                        <span className="hidden sm:inline">Altersvorsorgedepot</span>
                      </span>
                    </th>
                    <th scope="col" className="whitespace-nowrap pb-2 pl-2 text-right align-bottom font-medium text-[#ECEDE8] sm:pl-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ETF_FARBE }} />
                        <span className="sm:hidden">ETF-Sparplan</span>
                        <span className="hidden sm:inline">Freier ETF-Sparplan</span>
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <Zeile label="Eigene Einzahlungen" av={euro(r.summeEigenbeitrag)} etf={euro(r.etf.eingezahlt)} />
                  <Zeile label="Zulagen vom Staat" av={euro(r.summeZulagen)} etf={euro(0)} />
                  <Zeile label="Depotwert vor Steuern" av={euro(r.av.brutto)} etf={euro(r.etf.brutto)} />
                  <Zeile
                    label="Steuer"
                    hinweis={`Altersvorsorgedepot: ${prozent(e.steuerRente, 0)} auf die ganze Auszahlung. Freier Sparplan: Abgeltungsteuer auf den Gewinn.`}
                    av={euro(-r.av.steuer)}
                    etf={euro(-r.etf.steuer)}
                  />
                  {e.erstattungAnlegen ? (
                    r.neben.brutto > 0 && <Zeile label="Angelegte Steuererstattung" hinweis="Im freien Depot, nach Steuern" av={euro(r.neben.netto)} etf="" />
                  ) : (
                    r.summeErstattung > 0 && <Zeile label="Steuererstattung, nicht angelegt" hinweis="Bar erhalten, zählt unten nicht mit" av={euro(r.summeErstattung)} etf="" />
                  )}
                  <Zeile label="Nach Steuern" av={euro(avGesamtNetto)} etf={euro(r.etf.netto)} betont />
                </tbody>
              </table>

              <p className="mt-5 text-sm leading-relaxed text-[#B4B6AE]">
                Aus dem Altersvorsorgedepot wären das rund <span className={`font-semibold text-[#ECEDE8] ${ZAHL}`}>{euro(r.auszahlungMonat)}</span> netto im Monat von {e.rentenalter} bis{' '}
                {AV_REGELN.auszahlplanBis}, gerechnet ohne weitere Wertentwicklung in der Auszahlzeit.
              </p>
            </section>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-12">
            {/* Verlauf. min-w-0: sonst dehnt das Diagramm die Spalte über den Bildschirm hinaus */}
            <div className={`min-w-0 lg:col-span-8 ${KARTE_HELL}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <div>
                  <h3 className={`text-xl font-semibold text-[#111210] ${TITEL}`}>Depotwert vor Steuern</h3>
                  <p className="mt-1 text-[13px] text-[#5A5C55]">Bei {prozent(e.rendite, 1)} Wertentwicklung im Jahr vor Kosten, jedes Jahr gleich.</p>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#4B4D46]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: AV_FARBE_HELL }} /> Altersvorsorgedepot{e.erstattungAnlegen && r.neben.brutto > 0 ? ' mit angelegter Erstattung' : ''}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: ETF_FARBE_HELL }} /> Freier ETF-Sparplan
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0 w-3 border-t border-dashed border-[#8A8C84]" /> Eigene Einzahlungen
                  </span>
                </div>
              </div>
              <div className="mt-5">
                <AvVerlaufChart verlauf={r.verlauf} startAlter={e.alter} />
              </div>
            </div>

            {/* Kosten */}
            <div className={`flex min-w-0 flex-col lg:col-span-4 ${KARTE_HELL}`}>
              <h3 className={`text-xl font-semibold text-[#111210] ${TITEL}`}>Was die Kosten ausmachen</h3>
              <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-[#3A3C36]">
                {e.aktionJahre > 0 && e.kosten > 0 && (
                  <p>
                    Die Aktion ({e.aktionJahre} {e.aktionJahre === 1 ? 'Jahr' : 'Jahre'} ohne Kosten) bringt dir bis zur Rente rund{' '}
                    <span className={`font-semibold text-[#111210] ${ZAHL}`}>{euro(wirkung.aktionWert)}</span>.
                  </p>
                )}
                {e.kosten > 0 && (
                  <p>
                    Die laufenden Kosten von {prozent(e.kosten)} {e.aktionJahre > 0 ? 'danach ' : ''}kosten dich bis zur Rente rund{' '}
                    <span className={`font-semibold text-[#111210] ${ZAHL}`}>{euro(wirkung.kostenLast)}</span> Depotwert.
                    {e.aktionJahre > 0 && ' Schau deshalb auf die Kosten nach der Aktion, nicht auf die Aktion.'}
                  </p>
                )}
                {e.kosten === 0 && e.aktionJahre > 0 && <p>Du rechnest mit {prozent(0)} Kosten nach der Aktion. Trag ein, was der Anbieter danach verlangt, sonst ist das Ergebnis zu gut.</p>}
                {e.kosten === 0 && e.aktionJahre === 0 && (
                  <p>
                    Du rechnest mit {prozent(0)} laufenden Kosten bis zur Rente{anbieter?.rechner?.annahme ? `, ${schuetze(anbieter.rechner.annahme)}` : ''}. Schieb den Kostenregler hoch, um zu sehen, was es
                    ausmacht, wenn der Anbieter später doch etwas verlangt.
                  </p>
                )}
              </div>
              <div className="mt-6 border-t border-[#D9DBD2] pt-5">
                <h4 className="text-[13px] text-[#5A5C55]">Dein Vorteil bei anderen laufenden Kosten</h4>
                <dl className="mt-2 text-sm">
                  {stufen.map(stufe => (
                    <div key={stufe.kosten} className="flex items-baseline justify-between gap-3 py-1.5">
                      <dt className="text-[#3A3C36]">
                        <span className={ZAHL}>{prozent(stufe.kosten)}</span>
                        {stufe.kosten === AV_REGELN.kostendeckelStandard && <span className="text-[#5A5C55]"> (Obergrenze im Standarddepot)</span>}
                      </dt>
                      <dd className={`whitespace-nowrap font-semibold ${ZAHL}`} style={{ color: stufe.vorteil >= 0 ? AV_FARBE_HELL : VERLUST_HELL }}>
                        {stufe.vorteil > 0 ? '+' : ''}
                        {euro(stufe.vorteil)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-[13px] leading-relaxed text-[#5A5C55]">
                  Das Kleingedruckte: Ein Anbieter kann seine Kosten später anheben, im Standarddepot bis höchstens {prozent(AV_REGELN.kostendeckelStandard)} im Jahr. Die letzte Zeile ist also
                  der teuerste Fall im Standarddepot. Für Depots mit anderen Fonds gibt es keine Obergrenze.{' '}
                  <a href="#av-kleingedrucktes" className="underline decoration-[#BFC1B7] underline-offset-2 hover:text-[#111210] hover:decoration-[#111210]">
                    Was dann gilt
                  </a>
                </p>
              </div>
              <div className="mt-auto pt-6">
                <button
                  type="button"
                  onClick={linkKopieren}
                  className="rounded-xl border border-[#BFC1B7] px-4 py-2.5 text-sm font-medium text-[#111210] transition-colors hover:bg-[#E4E5DE]"
                >
                  {kopiert ? 'Link kopiert' : 'Link zu dieser Rechnung kopieren'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <AnbieterTabelle aktiv={anbieter?.id ?? null} onUebernehmen={uebernehmen} />
    </>
  )
}
