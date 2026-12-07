// Schlanke Anbietertabelle zum Altersvorsorgedepot: nur Standardvarianten, nur
// Angaben von den Seiten der Anbieter selbst, je Zeile mit Quelle und Datum.
// Keine Rangfolge. Der Knopf setzt die Kosten eines Anbieters in den Rechner.
'use client'

import React from 'react'
import { AV_ANBIETER, AV_ANBIETER_STAND, type AvAnbieter } from '@/data/avDepotAnbieter'
import { datumKurz, datumLang, prozent, schuetze } from './format'

const SPALTEN = 'md:grid md:grid-cols-[1.1fr_1.2fr_1.5fr_11.5rem] md:gap-x-5'
const ETIKETT = 'text-xs text-theme-muted md:hidden'

function ansatz(a: AvAnbieter): string {
  if (!a.rechner) return ''
  const { kosten, aktionJahre } = a.rechner
  const jahre = aktionJahre === 0 ? '' : `${aktionJahre} ${aktionJahre === 1 ? 'Jahr' : 'Jahre'} ohne Kosten, danach `
  return `${jahre}${prozent(kosten)} pro Jahr`
}

export default function AnbieterTabelle({ aktiv, onUebernehmen }: { aktiv: string | null; onUebernehmen: (anbieter: AvAnbieter) => void }) {
  return (
    <section className="rounded-xl border border-theme bg-theme-card p-4 sm:p-6" aria-labelledby="av-anbieter">
      <h2 id="av-anbieter" className="text-lg font-semibold text-theme-primary">
        Was die Anbieter verlangen
      </h2>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-theme-muted">
        Die Zulage ist überall gleich, die Kosten nicht. Hier stehen die Standarddepots großer Anbieter mit dem, was sie selbst veröffentlicht haben. Die Reihenfolge ist
        alphabetisch und keine Wertung. Finclue bekommt von keinem Anbieter Geld. Stand: {datumLang(AV_ANBIETER_STAND)}.
      </p>

      <div className={`mt-6 hidden border-b border-theme pb-2 text-xs text-theme-muted ${SPALTEN}`}>
        <span>Anbieter</span>
        <span>Laufende Kosten</span>
        <span>Aktion zum Start und danach</span>
        <span className="text-right">Im Rechner</span>
      </div>

      <ul>
        {AV_ANBIETER.map(a => {
          const gewaehlt = aktiv === a.id
          return (
            <li key={a.id} className={`space-y-3 border-t border-theme py-4 first:border-t-0 md:space-y-0 ${SPALTEN}`}>
              <div>
                <div className="font-semibold text-theme-primary">{a.name}</div>
                <div className="text-sm text-theme-secondary">{a.produkt}</div>
                {a.start && <div className="mt-1 text-xs text-theme-muted">{a.start}</div>}
              </div>

              <div>
                <div className={ETIKETT}>Laufende Kosten</div>
                <div className="text-sm text-theme-primary">{schuetze(a.fondskosten)}</div>
                <div className="mt-1 text-xs leading-relaxed text-theme-muted">{schuetze(a.gebuehren)}</div>
              </div>

              <div>
                <div className={ETIKETT}>Aktion zum Start und danach</div>
                <div className="text-sm text-theme-primary">{a.aktion ? schuetze(a.aktion) : 'Keine Aktion'}</div>
                {a.danach && <div className="mt-1 text-xs leading-relaxed text-theme-muted">{schuetze(a.danach)}</div>}
              </div>

              <div className="md:text-right">
                {a.rechner ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onUebernehmen(a)}
                      aria-pressed={gewaehlt}
                      className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                        gewaehlt ? 'border-emerald-500 bg-emerald-500/10 text-theme-primary' : 'border-neutral-600 text-theme-primary hover:border-neutral-400 hover:bg-white/[0.04]'
                      }`}
                    >
                      {gewaehlt ? 'Im Rechner angesetzt' : 'Im Rechner ansetzen'}
                    </button>
                    <div className="mt-1.5 text-xs leading-relaxed text-theme-muted">
                      {ansatz(a)}
                      {a.rechner.annahme && <span className="block">{schuetze(a.rechner.annahme)}</span>}
                    </div>
                  </>
                ) : (
                  <div className="text-xs leading-relaxed text-theme-muted">Noch keine Zahl veröffentlicht, die sich ansetzen lässt.</div>
                )}
                <div className="mt-2 text-xs text-theme-muted">
                  {a.quellen.map(q => (
                    <span key={q.url} className="block">
                      <a href={q.url} target="_blank" rel="noopener noreferrer" className="underline decoration-neutral-600 underline-offset-2 hover:text-theme-primary hover:decoration-neutral-400">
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

      <p className="mt-4 text-xs leading-relaxed text-theme-muted">
        Angesetzt werden nur die Fondskosten des Standarddepots. Geld-Brief-Spannen beim Kauf, Wechselkosten und Prämien für Neukunden sind nicht eingerechnet. Kaum ein
        Anbieter hat bisher die gesetzlichen Effektivkosten veröffentlicht. Konditionen können sich bis zum Start am 1. Januar 2027 ändern, maßgeblich ist die Seite des
        Anbieters. Etwas stimmt nicht mehr? Schreib an{' '}
        <a href="mailto:team@finclue.de" className="underline underline-offset-2 hover:text-theme-primary">
          team@finclue.de
        </a>
        .
      </p>
    </section>
  )
}
