// Altersvorsorgedepot-Rechner: Eingaben, Ergebnis gegen den freien ETF-Sparplan
// und die Anbietertabelle, deren Kosten sich in den Rechner übernehmen lassen.
// Alles rechnet im Browser. Die Eingaben stehen in der URL, damit ein Ergebnis
// teilbar ist.
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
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
import AvVerlaufChart from './AvVerlaufChart'
import AnbieterTabelle from './AnbieterTabelle'
import { AV_FARBE, ETF_FARBE, euro, prozent, schuetze } from './format'

const ZAHL = 'font-[family-name:var(--font-mono)] tabular-nums'
const KARTE = 'rounded-xl border border-theme bg-theme-card p-4 sm:p-6'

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
        <label htmlFor={id} className="text-sm text-theme-secondary">
          {label}
        </label>
        <span className={`shrink-0 whitespace-nowrap text-sm font-semibold text-theme-primary ${ZAHL}`}>{anzeige}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={schritt}
        value={wert}
        onChange={e => onChange(Number(e.target.value))}
        className="mt-2 h-6 w-full cursor-pointer accent-emerald-500"
      />
      {hinweis && <p className="text-xs leading-relaxed text-theme-muted">{schuetze(hinweis)}</p>}
    </div>
  )
}

function Schalter({ id, label, hinweis, an, onChange }: { id: string; label: string; hinweis: string; an: boolean; onChange: (an: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3">
      <input id={id} type="checkbox" checked={an} onChange={e => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-emerald-500" />
      <span>
        <span className="block text-sm text-theme-secondary">{label}</span>
        <span className="block text-xs leading-relaxed text-theme-muted">{schuetze(hinweis)}</span>
      </span>
    </label>
  )
}

function Kachel({ titel, wert, children }: { titel: string; wert: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-theme p-4">
      <div className="text-sm text-theme-muted">{titel}</div>
      <div className={`mt-1 text-2xl font-semibold text-theme-primary ${ZAHL}`}>{wert}</div>
      <div className="mt-1 text-sm leading-relaxed text-theme-secondary">{children}</div>
    </div>
  )
}

function Zeile({ label, av, etf, betont, hinweis }: { label: string; av: string; etf: string; betont?: boolean; hinweis?: string }) {
  return (
    <tr className={betont ? 'border-t border-neutral-600' : 'border-t border-theme'}>
      <th scope="row" className={`py-2.5 pr-2 text-left font-normal sm:pr-3 ${betont ? 'font-semibold text-theme-primary' : 'text-theme-secondary'}`}>
        {label}
        {hinweis && <span className="block text-xs font-normal text-theme-muted">{hinweis}</span>}
      </th>
      <td className={`whitespace-nowrap py-2.5 pl-2 text-right align-top sm:pl-3 ${ZAHL} ${betont ? 'font-semibold text-theme-primary' : 'text-theme-primary'}`}>{av}</td>
      <td className={`whitespace-nowrap py-2.5 pl-2 text-right align-top sm:pl-3 ${ZAHL} ${betont ? 'font-semibold text-theme-primary' : 'text-theme-secondary'}`}>{etf}</td>
    </tr>
  )
}

export default function AvDepotCheck() {
  const [e, setE] = useState<AvEingaben>(AV_STANDARD)
  /** Anbieter, dessen Kosten zuletzt aus der Tabelle übernommen wurden */
  const [anbieter, setAnbieter] = useState<AvAnbieter | null>(null)
  const [kopiert, setKopiert] = useState(false)
  const geaendert = useRef(false)
  const ergebnisRef = useRef<HTMLElement>(null)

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

  const eigenJahr = e.beitrag * 12
  const erstes = r.erstesJahr
  const foerderungGesamt = r.summeZulagen + r.summeErstattung
  const gleichauf = Math.abs(r.vorteil) < 500
  const avGesamtNetto = r.av.netto + r.neben.netto
  const bonusMoeglich = e.alter < AV_REGELN.einsteigerBonusBisAlter
  const vollGefoerdert = eigenJahr >= AV_REGELN.stufe2Bis

  return (
    <div className="space-y-6">
      <section className={KARTE} aria-labelledby="av-eingaben">
        <h2 id="av-eingaben" className="text-lg font-semibold text-theme-primary">
          Deine Angaben
        </h2>
        <p className="mt-1 text-sm text-theme-muted">Vier Angaben reichen. Alles Weitere steht unter „Annahmen“ und lässt sich dort ändern.</p>

        <div className="mt-6 grid gap-x-8 gap-y-6 md:grid-cols-2">
          <Regler feld="alter" label="Dein Alter" wert={e.alter} anzeige={`${e.alter} Jahre`} onChange={v => aendere({ alter: v })} hinweis={bonusMoeglich ? 'Unter 25 gibt es im ersten Jahr einmalig 200 € Einsteigerbonus.' : undefined} />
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
          <div className="space-y-5">
            <Regler feld="kinder" label="Kinder mit Kindergeld" wert={e.kinder} anzeige={String(e.kinder)} onChange={v => aendere({ kinder: v })} />
            {e.kinder > 0 && (
              <Regler
                feld="kinderJahre"
                label="Kindergeld läuft noch"
                wert={e.kinderJahre}
                anzeige={`${e.kinderJahre} ${e.kinderJahre === 1 ? 'Jahr' : 'Jahre'}`}
                onChange={v => aendere({ kinderJahre: v })}
                hinweis="Je Kind gibt es bis zu 300 € im Jahr dazu, solange du für das Kind Kindergeld bekommst."
              />
            )}
          </div>
        </div>

        <div className="mt-6 grid gap-x-8 gap-y-6 border-t border-theme pt-6 md:grid-cols-2">
          <Regler
            feld="kosten"
            label="Laufende Kosten des Altersvorsorgedepots"
            wert={e.kosten}
            anzeige={`${prozent(e.kosten)} pro Jahr`}
            onChange={v => aendere({ kosten: v })}
            hinweis={anbieter ? `Übernommen von ${anbieter.name} (${anbieter.produkt}).` : 'Fondskosten plus Depotgebühr. Du kannst die Werte eines Anbieters unten aus der Tabelle übernehmen.'}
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

        <details className="mt-6 border-t border-theme pt-4">
          <summary className="cursor-pointer text-sm font-medium text-theme-primary">Annahmen ändern</summary>
          <div className="mt-5 grid gap-x-8 gap-y-6 md:grid-cols-2">
            <Regler feld="rentenalter" label="Beginn der Auszahlung" wert={e.rentenalter} anzeige={`mit ${e.rentenalter}`} onChange={v => aendere({ rentenalter: v })} hinweis="Das Gesetz erlaubt die Auszahlung frühestens mit 65 und spätestens mit 70." />
            <Regler feld="rendite" label="Wertentwicklung vor Kosten" wert={e.rendite} anzeige={`${prozent(e.rendite, 1)} pro Jahr`} onChange={v => aendere({ rendite: v })} hinweis="Gilt für beide Wege gleich. Eine Garantie gibt es dafür nicht." />
            <Regler feld="steuerRente" label="Steuersatz auf die Auszahlung im Ruhestand" wert={e.steuerRente} anzeige={prozent(e.steuerRente, 0)} onChange={v => aendere({ steuerRente: v })} hinweis="Auszahlungen aus dem Altersvorsorgedepot werden mit deinem persönlichen Steuersatz im Ruhestand versteuert." />
            <Regler feld="kostenEtf" label="Laufende Kosten des freien ETF-Sparplans" wert={e.kostenEtf} anzeige={`${prozent(e.kostenEtf)} pro Jahr`} onChange={v => aendere({ kostenEtf: v })} />
            <div>
              <label htmlFor="av-zve" className="text-sm text-theme-secondary">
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
                className={`mt-2 w-full rounded-lg border border-theme bg-transparent px-3 py-2 text-sm text-theme-primary placeholder:text-theme-muted focus:border-neutral-500 focus:outline-none ${ZAHL}`}
              />
              <p className="mt-1 text-xs leading-relaxed text-theme-muted">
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
        </details>
      </section>

      <section ref={ergebnisRef} className={`${KARTE} scroll-mt-24`} aria-labelledby="av-ergebnis" aria-live="polite">
        <h2 id="av-ergebnis" className="text-sm text-theme-muted">
          Dein Ergebnis
        </h2>
        <p className="mt-2 max-w-3xl text-xl font-semibold leading-snug text-theme-primary sm:text-2xl">
          {gleichauf ? (
            <>Altersvorsorgedepot und freier ETF-Sparplan liegen bei dir zum Rentenbeginn etwa gleichauf.</>
          ) : (
            <>
              Mit dem Altersvorsorgedepot hast du zum Rentenbeginn rund{' '}
              <span className={ZAHL} style={{ color: r.vorteil > 0 ? AV_FARBE : '#e5484d' }}>
                {euro(Math.abs(r.vorteil))}
              </span>{' '}
              {r.vorteil > 0 ? 'mehr' : 'weniger'} als mit einem freien ETF-Sparplan.
            </>
          )}
        </p>
        <p className="mt-2 text-sm text-theme-secondary">
          Nach Steuern, bei gleichem Eigenbeitrag von {e.beitrag} € im Monat über {r.jahre} Jahre und {prozent(e.rendite, 1)} Wertentwicklung vor Kosten.
          {anbieter && ` Kosten wie bei ${anbieter.name}${anbieter.rechner?.annahme ? ` (${anbieter.rechner.annahme})` : ''}.`}
        </p>

        <div className="mt-6 grid gap-3 md:grid-cols-3">
          <Kachel titel="Förderung im ersten Jahr" wert={euro(erstes.zulagen + erstes.erstattung)}>
            {euro(erstes.zulagen)} Zulage ins Depot{erstes.bonus > 0 && ', darin 200 € Einsteigerbonus'}
            {erstes.kinderzulage > 0 && `, darin ${euro(erstes.kinderzulage)} für ${e.kinder === 1 ? 'dein Kind' : `${e.kinder} Kinder`}`}.{' '}
            {erstes.erstattung > 0
              ? `Dazu rund ${euro(erstes.erstattung)} Steuererstattung.`
              : 'Keine zusätzliche Steuererstattung, weil die Zulage höher ist als dein Steuervorteil.'}
          </Kachel>
          <Kachel titel="Förderung bis zur Rente" wert={euro(foerderungGesamt)}>
            Auf {euro(r.summeEigenbeitrag)} eigene Einzahlungen. Das sind {Math.round(r.foerderquote * 100)} Cent Förderung je eingezahltem Euro.
          </Kachel>
          <Kachel titel="Kostengrenze" wert={grenze === 0 ? 'keine' : Number.isFinite(grenze) ? `${prozent(grenze, 1)} pro Jahr` : 'über 5 % pro Jahr'}>
            {grenze === 0
              ? 'Mit diesen Angaben bringt der freie Sparplan mehr, selbst wenn das Altersvorsorgedepot nichts kostet.'
              : 'Kostet das Altersvorsorgedepot auf Dauer mehr, frisst der Anbieter die Förderung auf und der freie Sparplan bringt mehr.'}
          </Kachel>
        </div>

        <div className="mt-8">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th scope="col" className="pb-2 pr-2 text-left align-bottom font-normal text-theme-muted sm:pr-3">
                  Zum Rentenbeginn mit {e.rentenalter}
                </th>
                <th scope="col" className="whitespace-nowrap pb-2 pl-2 text-right align-bottom font-medium text-theme-primary sm:pl-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: AV_FARBE }} />
                    <span className="sm:hidden">AV-Depot</span>
                    <span className="hidden sm:inline">Altersvorsorgedepot</span>
                  </span>
                </th>
                <th scope="col" className="whitespace-nowrap pb-2 pl-2 text-right align-bottom font-medium text-theme-primary sm:pl-3">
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
        </div>

        <p className="mt-4 text-sm leading-relaxed text-theme-secondary">
          Aus dem Altersvorsorgedepot wären das rund <span className={`font-semibold text-theme-primary ${ZAHL}`}>{euro(r.auszahlungMonat)}</span> netto im Monat von {e.rentenalter} bis{' '}
          {AV_REGELN.auszahlplanBis}, gerechnet ohne weitere Wertentwicklung in der Auszahlzeit.
        </p>

        {(e.kosten > 0 || e.aktionJahre > 0) && (
          <p className="mt-3 rounded-lg bg-theme-secondary/40 px-4 py-3 text-sm leading-relaxed text-theme-secondary">
            {e.aktionJahre > 0 && e.kosten > 0 && (
              <>
                Die Aktion ({e.aktionJahre} {e.aktionJahre === 1 ? 'Jahr' : 'Jahre'} ohne Kosten) bringt dir bis zur Rente rund{' '}
                <span className={`font-semibold text-theme-primary ${ZAHL}`}>{euro(wirkung.aktionWert)}</span>.{' '}
              </>
            )}
            {e.kosten > 0 ? (
              <>
                Die laufenden Kosten von {prozent(e.kosten)} {e.aktionJahre > 0 ? 'danach ' : ''}kosten dich bis zur Rente rund{' '}
                <span className={`font-semibold text-theme-primary ${ZAHL}`}>{euro(wirkung.kostenLast)}</span> Depotwert.
                {e.aktionJahre > 0 && ' Schau deshalb auf die Kosten nach der Aktion, nicht auf die Aktion.'}
              </>
            ) : (
              <>Du rechnest mit {prozent(0)} Kosten nach der Aktion. Trag oben ein, was der Anbieter danach verlangt, sonst ist das Ergebnis zu gut.</>
            )}
          </p>
        )}

        {e.kosten === 0 && e.aktionJahre === 0 && (
          <p className="mt-3 rounded-lg bg-theme-secondary/40 px-4 py-3 text-sm leading-relaxed text-theme-secondary">
            Du rechnest mit {prozent(0)} laufenden Kosten bis zur Rente{anbieter?.rechner?.annahme ? `, ${anbieter.rechner.annahme}` : ''}. Schieb den Kostenregler hoch, um zu sehen, was es
            ausmacht, wenn der Anbieter später doch etwas verlangt.
          </p>
        )}

        <div className="mt-8">
          <h3 className="text-sm font-medium text-theme-primary">Depotwert vor Steuern</h3>
          <div className="mt-3">
            <AvVerlaufChart verlauf={r.verlauf} startAlter={e.alter} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-theme-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: AV_FARBE }} /> Altersvorsorgedepot{e.erstattungAnlegen && r.neben.brutto > 0 ? ' mit angelegter Erstattung' : ''}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: ETF_FARBE }} /> Freier ETF-Sparplan
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3 border-t border-dashed border-neutral-500" /> Eigene Einzahlungen
            </span>
          </div>
        </div>

        <div className="mt-6">
          <button type="button" onClick={linkKopieren} className="py-2 text-sm text-theme-secondary underline-offset-4 hover:text-theme-primary hover:underline">
            {kopiert ? 'Link kopiert' : 'Link zu dieser Rechnung kopieren'}
          </button>
        </div>
      </section>

      <AnbieterTabelle aktiv={anbieter?.id ?? null} onUebernehmen={uebernehmen} />
    </div>
  )
}
