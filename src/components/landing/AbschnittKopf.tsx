// Kopf eines Abschnitts wie auf /depot: das Quadrat-Motiv aus dem Logo, ein
// kurzes Etikett, die Überschrift in Instrument Sans. `hell` für Abschnitte auf
// hellem Grund. Ohne eigenen Zustand, läuft im Server-HTML wie im Client.
// Genutzt von den öffentlichen Tool-Seiten (Altersvorsorgedepot-Rechner, Aktien-Simulator).
// Die Schrift kommt über die CSS-Variable aus landingFontVars, die die Seite setzt.

import QuarterMark from './QuarterMark'

const TITEL = 'font-[family-name:var(--font-display)]'

export default function AbschnittKopf({
  marke,
  etikett,
  titel,
  titelId,
  text,
  hell = false,
}: {
  marke: number
  etikett: string
  titel: string
  titelId: string
  text?: React.ReactNode
  hell?: boolean
}) {
  return (
    <div className="max-w-2xl">
      <div className={`flex items-center gap-3 text-[15px] ${hell ? 'text-[#4B4D46]' : 'text-[#9A9C94]'}`}>
        <QuarterMark filled={marke} size={22} light={hell} />
        {etikett}
      </div>
      <h2 id={titelId} className={`mt-4 text-3xl font-semibold leading-[1.05] tracking-[-0.025em] md:text-[2.75rem] ${TITEL} ${hell ? 'text-[#111210]' : 'text-[#ECEDE8]'}`}>
        {titel}
      </h2>
      {text && <p className={`mt-4 text-lg leading-relaxed ${hell ? 'text-[#4B4D46]' : 'text-[#B4B6AE]'}`}>{text}</p>}
    </div>
  )
}
