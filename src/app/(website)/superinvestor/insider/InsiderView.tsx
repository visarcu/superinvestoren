// Insider-Käufe (Server-Komponente): echte Käufe und Verkäufe an der Börse aus Form 4,
// bereinigt in lib/insiderFeed. Interaktiv ist nur die Umschaltung der Tabelle.

import Link from 'next/link'
import Logo from '@/components/Logo'
import type { InsiderData } from '@/lib/insiderFeed'
import { formatIsoDate } from '@/lib/displayFormat'
import { CONTAINER, DISPLAY, Eyebrow, Lead, MONO, PageTitle, SectionLead, SectionTitle, Stats, dayMonth, nf, stockHref, usd } from '@/components/superinvestor/parts'
import { LatestTables, TxTable } from './InsiderTables'

function DayChart({ data }: { data: InsiderData }) {
  const max = Math.max(1, ...data.perDay.map(d => Math.max(d.buys, d.sells)))
  const ratio = data.buys > 0 ? data.sells / data.buys : 0
  const today = data.perDay.at(-1)?.day === data.asOf
  return (
    <figure className="m-0 grid gap-5 border-t border-[#3A3D36] pt-5">
      <figcaption>
        <h2 className="text-xl font-semibold tracking-[-0.015em] text-[#ECEDE8]" style={DISPLAY}>
          {data.buys > 0 ? `Auf einen Kauf kommen ${nf(ratio, 1)} Verkäufe.` : 'Insider-Meldungen je Tag.'}
        </h2>
        <p className="mt-2 max-w-lg text-[14.5px] leading-relaxed text-[#B4B6AE]">
          Eingereichte Meldungen je Werktag seit {formatIsoDate(data.compareSince)}.{today ? ' Der heutige Tag ist noch nicht vorbei.' : ''}
        </p>
      </figcaption>
      <div role="img" aria-label="Insider-Käufe und -Verkäufe je Meldetag" className="grid auto-cols-fr grid-flow-col items-end gap-2.5">
        {data.perDay.map(d => (
          <div key={d.day} className="flex min-w-0 flex-col gap-1.5 text-center">
            <span className="flex h-[170px] items-end gap-[3px]">
              {(
                [
                  [d.buys, 'bg-[#ECEDE8]'],
                  [d.sells, 'bg-[#4B4E46]'],
                ] as const
              ).map(([n, color], i) => (
                <span key={i} className="flex h-full min-w-0 flex-1 flex-col justify-end">
                  <span className="mb-1 text-[11px] text-[#9A9C94]" style={MONO}>
                    {n}
                  </span>
                  <span className={`block min-h-[2px] rounded-t-[3px] ${color}`} style={{ height: `${(n / max) * 100}%` }} />
                </span>
              ))}
            </span>
            <span className="whitespace-nowrap text-[11px] text-[#8E9088]" style={MONO}>
              {dayMonth(d.day)}
            </span>
          </div>
        ))}
      </div>
      <p className="flex items-center gap-1.5 text-[12.5px] text-[#8E9088]">
        <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#ECEDE8]" /> Käufe
        <span className="ml-2 inline-block h-2.5 w-2.5 rounded-sm bg-[#4B4E46]" /> Verkäufe
      </p>
    </figure>
  )
}

export default function InsiderView({ data }: { data: InsiderData }) {
  const ratio = data.buys > 0 ? data.sells / data.buys : 0
  const empty = data.buys + data.sells === 0

  return (
    <div className="bg-[#0D0E0C] text-[#ECEDE8]">
      <section className={`${CONTAINER} grid gap-10 pb-2 pt-10 md:pt-16 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] xl:items-end xl:gap-14`}>
        <div>
          <Eyebrow mark={{ filled: 4 }}>Form 4 · jeden Werktag neu · Stand {formatIsoDate(data.asOf)}</Eyebrow>
          <PageTitle first="Insider-Käufe." second="Wenn Vorstände ihr eigenes Geld einsetzen." compact />
          <Lead>
            Manager, Board-Mitglieder und Großaktionäre von US-Firmen müssen jeden Kauf und Verkauf eigener Aktien binnen zwei Werktagen
            melden. Verkaufen kann man aus vielen Gründen, etwa für Steuern oder ein Haus. Gekauft wird meist nur, wenn man an die Firma glaubt.
          </Lead>
        </div>
        {!empty && <DayChart data={data} />}
      </section>

      {empty ? (
        <section className={`${CONTAINER} py-16`}>
          <p className="max-w-xl border-t border-[#3A3D36] pt-5 text-[15px] text-[#B4B6AE]">
            Die Insider-Meldungen sind gerade nicht abrufbar. Die Seite versucht es in einer halben Stunde erneut.
          </p>
        </section>
      ) : (
        <>
          <section className={`${CONTAINER} pb-14 pt-8 md:pb-16`}>
            <Stats
              items={[
                { label: `Käufe seit ${dayMonth(data.compareSince)}`, value: nf(data.buys), note: usd(data.buysValue) },
                { label: `Verkäufe seit ${dayMonth(data.compareSince)}`, value: nf(data.sells), note: usd(data.sellsValue) },
                { label: 'Verhältnis', value: `1 : ${nf(ratio, 1)}`, note: 'Käufe zu Verkäufen' },
                { label: `Häufungen seit ${dayMonth(data.buySince)}`, value: nf(data.clusterCount), note: 'Firmen mit 3+ Käufern' },
              ]}
            />
          </section>

          {data.clusters.length > 0 && (
            <section className="bg-[#EDEEE8] text-[#111210]">
              <div className={`${CONTAINER} py-16 md:py-20`}>
                <SectionTitle light>Mehrere Insider kaufen.</SectionTitle>
                <SectionLead light>
                  Firmen, bei denen seit {formatIsoDate(data.buySince)} mindestens drei verschiedene Insider an der Börse gekauft haben. Reine
                  Finanzinvestoren mit über 10 % zählen nicht mit.
                </SectionLead>
                <ol className="mt-10 grid gap-7 sm:grid-cols-2 xl:grid-cols-4">
                  {data.clusters.map(c => (
                    <li key={c.symbol}>
                      <Link href={stockHref(c.symbol)} className="group flex h-full flex-col gap-2 border-t border-[#BFC1B7] pt-4">
                        <span className="flex min-w-0 items-center gap-3">
                          <Logo ticker={c.symbol} alt="" className="h-8 w-8 shrink-0 rounded-lg" />
                          <span className="min-w-0">
                            <span className="block truncate text-[15px] font-semibold underline-offset-4 group-hover:underline">{c.company}</span>
                            <span className="block text-xs text-[#4B4D46]" style={MONO}>
                              {c.symbol}
                            </span>
                          </span>
                        </span>
                        <span className="mt-1 text-[19px] font-semibold tracking-[-0.01em]" style={DISPLAY}>
                          {c.people} Insider kaufen
                        </span>
                        <span className="text-[13px] text-[#4B4D46]">{c.roles}</span>
                        <span className="mt-auto text-xs text-[#5F6159]" style={MONO}>
                          {usd(c.value)} · {dayMonth(c.from)} bis {dayMonth(c.to)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
            </section>
          )}

          <section className={`${CONTAINER} py-16 md:py-20`}>
            <SectionTitle>Die größten Käufe.</SectionTitle>
            <SectionLead>
              Käufe an der Börse seit {formatIsoDate(data.buySince)}, nach Wert. Mehrere Teilkäufe derselben Person am selben Tag sind
              zusammengefasst.
            </SectionLead>
            <div className="mt-8">
              <TxTable rows={data.biggest} kind="buy" />
            </div>
          </section>

          <section className={`${CONTAINER} pb-20`}>
            <SectionTitle>Alle Meldungen.</SectionTitle>
            <SectionLead>Die neuesten Käufe und Verkäufe an der Börse, je 25.</SectionLead>
            <div className="mt-8">
              <LatestTables buys={data.latestBuys} sells={data.latestSells} />
            </div>
            <p className="mt-12 max-w-2xl text-sm text-[#7C7F76]">
              Quelle: Form-4-Meldungen an die US-Börsenaufsicht über Financial Modeling Prep. {nf(data.dropped)} Meldungen mit offensichtlichen
              Fehlern (Datum, Kurs, Berichtigungen) sind aussortiert.{data.ok ? '' : ' Ein Teil der Meldungen war beim letzten Abruf nicht erreichbar.'} Keine
              Anlageberatung.
            </p>
          </section>
        </>
      )}
    </div>
  )
}
