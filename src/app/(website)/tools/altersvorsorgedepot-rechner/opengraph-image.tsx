// Vorschaubild des Altersvorsorgedepot-Rechners (1200×630) für geteilte Links:
// helles Papier wie die Seite, Überschrift der Seite, darunter eine dunkle Karte
// mit drei Zahlen. Die Zahlen kommen aus denselben Gesetzeswerten und derselben
// Anbieterliste wie der Rechner, im Bild steht nichts von Hand.
//
// Liegt als Datei im Seitenordner (nicht unter /api/og), weil robots.txt /api/
// sperrt und manche Vorschau-Abrufer sich daran halten.
//
// Schriften: feste Schnitte als TTF neben den Web-Schriften. Die variablen
// woff2-Dateien der Seite kann ImageResponse nicht lesen.
//
// Edge-Runtime (Pflicht für ImageResponse in Next 13).
import { ImageResponse } from 'next/server'
import { AV_FARBE, euro } from '@/components/av-depot/format'
import { AV_ANBIETER } from '@/data/avDepotAnbieter'
import { AV_REGELN, grundzulage } from '@/lib/avDepot'

export const runtime = 'edge'

const W = 1200
const H = 630

const ZULAGE = euro(grundzulage(AV_REGELN.stufe2Bis))
const JE_KIND = euro(AV_REGELN.kinderzulageMax)

export const alt = `Altersvorsorgedepot-Rechner von Finclue: bis ${ZULAGE} Grundzulage und ${JE_KIND} je Kind im Jahr, ${AV_ANBIETER.length} Anbieter im Kostenvergleich`
export const size = { width: W, height: H }
export const contentType = 'image/png'

const TITEL = 'Instrument Sans'
const ZAHL = 'JetBrains Mono'

// Jede Zahl mit zwei festen Zeilen darunter, damit die drei Spalten gleich hoch stehen
const ZAHLEN: { zahl: string; was: string; zusatz: string; gruen: boolean }[] = [
  { zahl: `+${ZULAGE}`, was: 'Grundzulage', zusatz: 'im Jahr, höchstens', gruen: true },
  { zahl: `+${JE_KIND}`, was: 'je Kind', zusatz: 'im Jahr dazu', gruen: true },
  { zahl: String(AV_ANBIETER.length), was: 'Anbieter', zusatz: 'im Kostenvergleich', gruen: false },
]

const schrift = (datei: URL) => fetch(datei).then(antwort => antwort.arrayBuffer())

export default async function Bild() {
  const [halbfett, mittel, zahlen] = await Promise.all([
    schrift(new URL('../../../../components/landing/fonts/InstrumentSans-SemiBold.ttf', import.meta.url)),
    schrift(new URL('../../../../components/landing/fonts/InstrumentSans-Medium.ttf', import.meta.url)),
    schrift(new URL('../../../../components/landing/fonts/JetBrainsMono-Medium.ttf', import.meta.url)),
  ])

  return new ImageResponse(
    (
      <div
        style={{
          width: W,
          height: H,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '50px 64px 54px',
          backgroundColor: '#EDEEE8',
          color: '#111210',
          fontFamily: TITEL,
          fontWeight: 500,
        }}
      >
        {/* Kopfzeile: Zeichen aus dem Logo, rechts die Adresse */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <svg width={26} height={26} viewBox="0 0 12 12">
              <rect x="0" y="0" width="5" height="5" rx="1.2" fill="#111210" />
              <rect x="7" y="0" width="5" height="5" rx="1.2" fill="#111210" />
              <rect x="0" y="7" width="5" height="5" rx="1.2" fill="#111210" />
              <rect x="7" y="7" width="5" height="5" rx="1.2" fill="#C9CBC1" />
            </svg>
            <div style={{ display: 'flex', marginLeft: 14, fontSize: 28, fontWeight: 600 }}>Finclue</div>
            <div style={{ display: 'flex', marginLeft: 14, fontSize: 28, color: '#5A5C55' }}>Rechner</div>
          </div>
          <div style={{ display: 'flex', fontFamily: ZAHL, fontSize: 22, color: '#5A5C55' }}>finclue.de</div>
        </div>

        {/* Überschrift der Seite */}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 86, fontWeight: 600, lineHeight: 1.04, letterSpacing: -2.6 }}>Altersvorsorgedepot.</div>
          <div style={{ display: 'flex', fontSize: 86, fontWeight: 600, lineHeight: 1.04, letterSpacing: -2.6, color: '#8A8C84' }}>
            Lohnt sich das für dich?
          </div>
          <div style={{ display: 'flex', marginTop: 20, fontSize: 28, lineHeight: 1.3, color: '#3A3C36' }}>
            Die Förderung ab 2027, gerechnet gegen den freien ETF-Sparplan.
          </div>
        </div>

        {/* Dunkle Karte mit den drei Zahlen */}
        <div style={{ display: 'flex', borderRadius: 24, backgroundColor: '#161814', padding: '28px 12px' }}>
          {ZAHLEN.map((eintrag, i) => (
            <div
              key={eintrag.was}
              style={{
                display: 'flex',
                flexDirection: 'column',
                flex: 1,
                padding: '0 28px',
                borderLeft: i === 0 ? '0 solid #161814' : '1.5px solid #2E312B',
              }}
            >
              <div style={{ display: 'flex', fontFamily: ZAHL, fontSize: 58, lineHeight: 1.1, letterSpacing: -1.5, color: eintrag.gruen ? AV_FARBE : '#ECEDE8' }}>
                {eintrag.zahl}
              </div>
              <div style={{ display: 'flex', marginTop: 10, fontSize: 24, lineHeight: 1.25, color: '#ECEDE8' }}>{eintrag.was}</div>
              <div style={{ display: 'flex', fontSize: 24, lineHeight: 1.25, color: '#9A9C94' }}>{eintrag.zusatz}</div>
            </div>
          ))}
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        { name: TITEL, data: halbfett, weight: 600, style: 'normal' },
        { name: TITEL, data: mittel, weight: 500, style: 'normal' },
        { name: ZAHL, data: zahlen, weight: 500, style: 'normal' },
      ],
    },
  )
}
