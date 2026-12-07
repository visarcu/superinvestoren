// Schlanke Anbietertabelle zum Altersvorsorgedepot: nur Standardvarianten, nur
// Angaben von den Seiten der Anbieter selbst, je Zeile mit Quelle und Datum.
// Keine Rangfolge. Der Knopf setzt die Kosten eines Anbieters in den Rechner.
// Heller Abschnitt wie auf /depot, die Tabelle liegt als helle Karte darauf.
'use client'

import React from 'react'
import { CheckIcon } from '@heroicons/react/24/outline'
import { AV_ANBIETER, AV_ANBIETER_STAND, type AvAnbieter } from '@/data/avDepotAnbieter'
import AbschnittKopf from './AbschnittKopf'
import { TITEL, datumKurz, datumLang, prozent, schuetze } from './format'

const SPALTEN = 'md:grid md:grid-cols-[1.1fr_1.2fr_1.5fr_12.5rem] md:gap-x-6'
const ETIKETT = 'text-xs text-[#5A5C55] md:hidden'

function ansatz(a: AvAnbieter): string {
  if (!a.rechner) return ''
  const { kosten, aktionJahre } = a.rechner
  const jahre = aktionJahre === 0 ? '' : `${aktionJahre} ${aktionJahre === 1 ? 'Jahr' : 'Jahre'} ohne Kosten, danach `
  return `${jahre}${prozent(kosten)} pro Jahr`
}

export default function AnbieterTabelle({ aktiv, onUebernehmen }: { aktiv: string | null; onUebernehmen: (anbieter: AvAnbieter) => void }) {
  return (
    <section id="anbieter" className="scroll-mt-16 border-t border-[#D9DBD2] bg-[#EDEEE8] text-[#111210]" aria-labelledby="av-anbieter">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-24 lg:px-8">
        <AbschnittKopf
          marke={2}
          etikett="Anbieter"
          titel="Die Zulage ist überall gleich. Die Kosten nicht."
          titelId="av-anbieter"
          text={
            <>
              Die Standarddepots großer Anbieter mit dem, was sie selbst veröffentlicht haben. Alphabetisch und ohne Wertung, Finclue bekommt von keinem Anbieter Geld. Stand:{' '}
              {datumLang(AV_ANBIETER_STAND)}.
            </>
          }
          hell
        />

        <div className="mt-10 rounded-2xl border border-[#D9DBD2] bg-[#F6F7F2] px-5 sm:px-8">
          <div className={`hidden border-b border-[#D9DBD2] py-4 text-xs text-[#5A5C55] ${SPALTEN}`}>
            <span>Anbieter</span>
            <span>Laufende Kosten</span>
            <span>Aktion zum Start und danach</span>
            <span className="text-right">Im Rechner</span>
          </div>

          <ul>
            {AV_ANBIETER.map(a => {
              const gewaehlt = aktiv === a.id
              return (
                <li key={a.id} className={`space-y-3 border-t border-[#D9DBD2] py-6 first:border-t-0 md:space-y-0 ${SPALTEN}`}>
                  <div>
                    <div className={`text-lg font-semibold text-[#111210] ${TITEL}`}>{a.name}</div>
                    <div className="text-sm text-[#3A3C36]">{a.produkt}</div>
                    {a.start && <div className="mt-1 text-xs text-[#5A5C55]">{a.start}</div>}
                  </div>

                  <div>
                    <div className={ETIKETT}>Laufende Kosten</div>
                    <div className="text-[15px] leading-relaxed text-[#111210]">{schuetze(a.fondskosten)}</div>
                    <div className="mt-1 text-[13px] leading-relaxed text-[#5A5C55]">{schuetze(a.gebuehren)}</div>
                  </div>

                  <div>
                    <div className={ETIKETT}>Aktion zum Start und danach</div>
                    <div className="text-[15px] leading-relaxed text-[#111210]">{a.aktion ? schuetze(a.aktion) : 'Keine Aktion'}</div>
                    {a.danach && <div className="mt-1 text-[13px] leading-relaxed text-[#5A5C55]">{schuetze(a.danach)}</div>}
                  </div>

                  <div className="md:text-right">
                    {a.rechner ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onUebernehmen(a)}
                          aria-pressed={gewaehlt}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-medium transition-colors ${
                            gewaehlt ? 'border-[#111210] bg-[#111210] text-[#EDEEE8]' : 'border-[#BFC1B7] text-[#111210] hover:bg-[#E4E5DE]'
                          }`}
                        >
                          {gewaehlt && <CheckIcon className="h-4 w-4" aria-hidden="true" />}
                          {gewaehlt ? 'Im Rechner angesetzt' : 'Im Rechner ansetzen'}
                        </button>
                        <div className="mt-2 text-[13px] leading-relaxed text-[#4B4D46]">
                          {ansatz(a)}
                          {a.rechner.annahme && <span className="block text-[#5A5C55]">{schuetze(a.rechner.annahme)}</span>}
                        </div>
                      </>
                    ) : (
                      <div className="text-[13px] leading-relaxed text-[#5A5C55]">Noch keine Zahl veröffentlicht, die sich ansetzen lässt.</div>
                    )}
                    <div className="mt-2 text-xs text-[#5A5C55]">
                      {a.quellen.map(q => (
                        <span key={q.url} className="block">
                          <a href={q.url} target="_blank" rel="noopener noreferrer" className="underline decoration-[#BFC1B7] underline-offset-2 hover:text-[#111210] hover:decoration-[#111210]">
                            {q.titel}
                          </a>
                          {q.datum && `, ${datumKurz(q.datum)}`}
                        </span>
                      ))}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>

        <p className="mt-6 max-w-3xl text-xs leading-relaxed text-[#5A5C55]">
          Angesetzt werden nur die Fondskosten des Standarddepots. Geld-Brief-Spannen beim Kauf, Wechselkosten und Prämien für Neukunden sind nicht eingerechnet. Kaum ein
          Anbieter hat bisher die gesetzlichen Effektivkosten veröffentlicht. Konditionen können sich bis zum Start am 1. Januar 2027 ändern, maßgeblich ist die Seite des
          Anbieters. Etwas stimmt nicht mehr? Schreib an{' '}
          <a href="mailto:team@finclue.de" className="underline underline-offset-2 hover:text-[#111210]">
            team@finclue.de
          </a>
          .
        </p>
      </div>
    </section>
  )
}
