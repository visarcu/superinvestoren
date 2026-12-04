// Käufe und Verkäufe der Superinvestoren für ein Quartal (Server-Komponente).
// Ersetzt die früheren Seiten Aktivität, Momentum und Market Insights. Daten aus
// lib/superinvestorQuarterData, interaktiv ist nur die Investorenliste (ActivityFeed).

import Link from 'next/link'
import Logo from '@/components/Logo'
import type { Bet, MoodPoint, QuarterActivity, QuarterOption, StockRank } from '@/lib/superinvestorQuarterData'
import { formatIsoDate } from '@/lib/displayFormat'
import {
  CONTAINER,
  DISPLAY,
  Eyebrow,
  Face,
  Lead,
  MONO,
  PageTitle,
  SectionLead,
  SectionTitle,
  Stats,
  nf,
  sign,
  stockHref,
  usd,
} from '@/components/superinvestor/parts'
import ActivityFeed from './ActivityFeed'

const quarterHref = (option: QuarterOption, latest: QuarterOption) =>
  option.key === latest.key ? '/superinvestor/activity' : `/superinvestor/activity/${option.key}`

function StockList({ title, sub, unit, items }: { title: string; sub: string; unit: string; items: StockRank[] }) {
  return (
    <div className="min-w-0 border-t border-[#BFC1B7] pt-4">
      <h3 className="text-[15px] font-semibold">{title}</h3>
      <p className="mt-0.5 text-[13px] text-[#5F6159]">{sub}</p>
      <ol className="mt-2 divide-y divide-[#D9DBD2]">
        {items.map(s => {
          const body = (
            <>
              {s.ticker ? (
                <Logo ticker={s.ticker} alt={s.name} className="h-8 w-8 shrink-0 rounded-lg" />
              ) : (
                <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#DCDDD5] text-[10px] font-semibold text-[#3A3C36]" style={MONO}>
                  {s.name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium underline-offset-4 group-hover:underline">{s.name}</span>
                <span className="block truncate text-xs text-[#5F6159]">
                  <span className="text-[#4B4D46]" style={MONO}>
                    {s.ticker ?? 'ohne Kürzel'}
                  </span>
                  {' · '}
                  {s.who.join(', ')}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="text-base font-medium leading-tight" style={MONO}>
                  {s.count}
                </span>
                <span className="text-[11px] text-[#5F6159]">{unit}</span>
              </span>
            </>
          )
          return (
            <li key={s.ticker ?? s.name}>
              {s.ticker ? (
                <Link href={stockHref(s.ticker)} className="group flex items-center gap-3 py-3">
                  {body}
                </Link>
              ) : (
                <div className="flex items-center gap-3 py-3">{body}</div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function betText(b: Bet): string {
  if (b.type === 'neu') return 'kauft neu'
  if (b.type === 'raus') return 'verkauft komplett'
  const pct = Math.abs(b.sharePct ?? 0)
  if (b.type === 'auf') return `stockt um ${nf(pct)} % auf`
  return pct >= 99.5 ? 'verkauft fast alles' : `reduziert um ${nf(pct)} %`
}

function BetList({ title, items, dir }: { title: string; items: Bet[]; dir: 'buy' | 'sell' }) {
  const max = Math.max(...items.map(b => Math.abs(b.weightDelta)), 1)
  return (
    <div className="min-w-0">
      <h3 className="border-t border-[#3A3D36] pt-3.5 text-[15px] font-semibold text-[#ECEDE8]">{title}</h3>
      {items.length === 0 ? (
        <p className="py-4 text-sm text-[#8E9088]">Keine Bewegung über 25 Mio. $ in diesem Quartal.</p>
      ) : (
        <ol className="divide-y divide-[#1F211D]">
          {items.map(b => (
            <li key={`${b.slug}-${b.ticker ?? b.stock}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3.5 py-4">
              <Link href={`/superinvestor/${b.slug}`} aria-label={b.name}>
                <Face name={b.name} image={b.image} large />
              </Link>
              <div className="min-w-0">
                <p className="text-[14.5px] text-[#B4B6AE]">
                  <Link href={`/superinvestor/${b.slug}`} className="font-semibold text-[#ECEDE8] underline-offset-4 hover:underline">
                    {b.name}
                  </Link>{' '}
                  {betText(b)}
                </p>
                <div className="mt-1 flex min-w-0 items-center gap-2 text-[13.5px] text-[#B4B6AE]">
                  {b.ticker && <Logo ticker={b.ticker} alt="" className="h-[18px] w-[18px] shrink-0 rounded" />}
                  {b.ticker ? (
                    <Link href={stockHref(b.ticker)} className="truncate underline-offset-4 hover:underline">
                      {b.stock}
                    </Link>
                  ) : (
                    <span className="truncate">{b.stock}</span>
                  )}
                  {b.ticker && (
                    <span className="shrink-0 text-[#8E9088]" style={MONO}>
                      {b.ticker}
                    </span>
                  )}
                </div>
                <span className="mt-2.5 block h-1 overflow-hidden rounded-sm bg-[#1F211D]">
                  <span
                    className={`block h-full rounded-sm ${dir === 'buy' ? 'bg-[#34D399]' : 'bg-[#F87171]'}`}
                    style={{ width: `${(Math.abs(b.weightDelta) / max) * 100}%` }}
                  />
                </span>
              </div>
              <div className="flex flex-col items-end gap-0.5 text-right">
                <span className="text-xl font-medium leading-tight text-[#ECEDE8]" style={MONO}>
                  {sign(b.weightDelta)}
                  {nf(Math.abs(b.weightDelta), 1)}
                </span>
                <span className="text-[11px] leading-tight text-[#8E9088]">
                  Prozentpunkte
                  <br />
                  des Depots
                </span>
                <span className="text-[11px] text-[#8E9088]" style={MONO}>
                  {usd(b.value)}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function MoodFigure({ mood, selected }: { mood: MoodPoint[]; selected: string }) {
  const point = mood.find(m => m.label === selected)
  return (
    <figure className="m-0 grid gap-5 border-t border-[#3A3D36] pt-5">
      {point && (
        <figcaption>
          <h2 className="text-xl font-semibold tracking-[-0.015em] text-[#ECEDE8]" style={DISPLAY}>
            {point.buyers >= point.sellers ? 'Mehr Käufer als Verkäufer.' : 'Mehr Verkäufer als Käufer.'}
          </h2>
          <p className="mt-2 max-w-lg text-[14.5px] leading-relaxed text-[#B4B6AE]">
            {point.buyers} der {point.total} Investoren haben im {point.label} für mehr Geld gekauft als verkauft, {point.sellers} haben mehr
            verkauft. Jeder Investor zählt einmal, so bestimmt nicht ein Riese wie Berkshire das Bild.
          </p>
        </figcaption>
      )}
      <div role="img" aria-label="Anteil der Investoren mit mehr Käufen als Verkäufen, letzte acht Quartale" className="grid grid-cols-8 items-end gap-1.5">
        {mood.map(m => {
          const share = m.total > 0 ? m.buyers / m.total : 0
          const on = m.label === selected
          return (
            <div key={m.label} className="flex min-w-0 flex-col gap-1.5 text-center">
              <span className={`text-xs ${on ? 'text-[#ECEDE8]' : 'text-[#9A9C94]'}`} style={MONO}>
                {nf(share * 100)} %
              </span>
              <span className="relative h-[150px] overflow-hidden rounded bg-[#1F211D]">
                <span className={`absolute inset-x-0 bottom-0 rounded-t ${on ? 'bg-[#ECEDE8]' : 'bg-[#7C7F76]'}`} style={{ height: `${share * 100}%` }} />
              </span>
              <span className="whitespace-nowrap text-[11px] text-[#8E9088]" style={MONO}>
                {m.label.replace(' 20', ' ')}
              </span>
            </div>
          )
        })}
      </div>
      <p className="text-[12.5px] text-[#8E9088]">Anteil der Investoren, die netto gekauft haben</p>
    </figure>
  )
}

export default function ActivityView({ data, options, mood }: { data: QuarterActivity; options: QuarterOption[]; mood: MoodPoint[] }) {
  const latest = options[0]
  const filed = formatIsoDate(data.latestFilingDate)
  const quarterNumber = Number(data.quarter.label.match(/Q([1-4])/)?.[1]) || undefined
  const isLatest = data.quarter.key === latest.key

  return (
    <div className="bg-[#0D0E0C] text-[#ECEDE8]">
      <section className={`${CONTAINER} grid gap-10 pb-2 pt-10 md:pt-16 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] xl:items-end xl:gap-14`}>
        <div>
          <Eyebrow mark={{ only: quarterNumber }}>
            {isLatest
              ? `${data.reported} von ${data.tracked} Investoren haben für ${data.quarter.label} gemeldet${filed ? ` · zuletzt am ${filed}` : ''}`
              : `${data.reported} Investoren haben für ${data.quarter.label} gemeldet`}
          </Eyebrow>
          <PageTitle first="Käufe und Verkäufe." second={`Was die Superinvestoren im ${data.quarter.label} geändert haben.`} compact />
          <Lead>
            Aus den 13F-Meldungen an die US-Börsenaufsicht. Gezählt wird jede Aktie, die neu ins Depot kam, ganz verkauft wurde oder um
            mindestens 5 % der Stückzahl gewachsen oder geschrumpft ist.
          </Lead>
          <nav aria-label="Quartal" className="mt-7 inline-flex max-w-full gap-0.5 overflow-x-auto rounded-xl border border-[#262923] bg-[#131512] p-[3px]">
            {options.map(o => {
              const on = o.key === data.quarter.key
              return (
                <Link
                  key={o.key}
                  href={quarterHref(o, latest)}
                  aria-current={on ? 'page' : undefined}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-3.5 py-2 text-[13.5px] font-medium transition-colors ${
                    on ? 'bg-[#ECEDE8] text-[#0D0E0C]' : 'text-[#9A9C94] hover:text-[#ECEDE8]'
                  }`}
                >
                  {o.label}
                </Link>
              )
            })}
          </nav>
        </div>
        <MoodFigure mood={mood} selected={data.quarter.label} />
      </section>

      <section className={`${CONTAINER} pb-14 pt-8 md:pb-16`}>
        <Stats
          items={[
            { label: 'Neue Positionen', value: nf(data.counts.neu) },
            { label: 'Aufgestockt', value: nf(data.counts.auf) },
            { label: 'Reduziert', value: nf(data.counts.ab) },
            { label: 'Komplett verkauft', value: nf(data.counts.raus) },
          ]}
        />
      </section>

      <section className="bg-[#EDEEE8] text-[#111210]">
        <div className={`${CONTAINER} py-16 md:py-20`}>
          <SectionTitle light>Die Aktien des Quartals.</SectionTitle>
          <SectionLead light>Wie viele Superinvestoren eine Aktie gekauft, verkauft, neu aufgenommen oder ganz abgegeben haben.</SectionLead>
          <div className="mt-10 grid grid-cols-1 gap-x-8 gap-y-10 md:grid-cols-2 xl:grid-cols-4">
            <StockList title="Am häufigsten gekauft" sub="Neu oder aufgestockt" unit="Käufer" items={data.mostBought} />
            <StockList title="Am häufigsten verkauft" sub="Reduziert oder ganz verkauft" unit="Verkäufer" items={data.mostSold} />
            <StockList title="Neu entdeckt" sub="Vorher in keinem dieser Depots" unit="Depots" items={data.newPicks} />
            <StockList title="Ganz verkauft" sub="Position auf null" unit="Investoren" items={data.exits} />
          </div>
        </div>
      </section>

      <section className={`${CONTAINER} py-16 md:py-20`}>
        <SectionTitle>Die größten Wetten.</SectionTitle>
        <SectionLead>
          Nicht nach Dollar, sondern nach Gewicht im eigenen Depot. Wer 10 % seines Depots in eine Aktie steckt, meint es ernst. Gezählt
          ab 25 Mio. $.
        </SectionLead>
        <div className="mt-10 grid gap-10 lg:grid-cols-2 lg:gap-12">
          <BetList title="Käufe" items={data.betsBuy} dir="buy" />
          <BetList title="Verkäufe" items={data.betsSell} dir="sell" />
        </div>
      </section>

      <section className={`${CONTAINER} pb-20`}>
        <ActivityFeed quarter={data.quarter.label} investors={data.investors} />
        <p className="mt-12 max-w-2xl text-sm text-[#7C7F76]">
          Ein 13F zeigt nur US-Aktien und kommt bis zu 45 Tage nach Quartalsende. Keine Anlageberatung: Nimm die Meldungen als Quelle für
          Ideen und prüfe jede Aktie selbst.
        </p>
      </section>
    </div>
  )
}
