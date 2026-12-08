// Vorschaubild des Aktien-Simulators (1200×630) für geteilte Links:
// helles Papier wie die Seite, links die Überschrift der Seite, rechts eine
// dunkle Karte mit dem Raster aller 1.000 Aktien aus dem Video in den Farben
// ihrer Kategorie. Raster und Zahlen kommen aus derselben Video-Datei wie die
// Seite, im Bild steht nichts von Hand.
//
// Liegt als Datei im Seitenordner (nicht unter /api/og), weil robots.txt /api/
// sperrt und manche Vorschau-Abrufer sich daran halten.
//
// Schriften und Video-Datei kommen als Dateien mit (new URL … import.meta.url),
// damit die große JSON nicht im Code der Funktion landet.
//
// Edge-Runtime (Pflicht für ImageResponse in Next 13).
import { ImageResponse } from 'next/server'
import { KATEGORIE_FARBE, type Kategorie } from '@/components/aktien-simulator/farben'
import { marktKennzahlen } from '@/lib/aktienSimulator'

export const runtime = 'edge'

const W = 1200
const H = 630

export const alt =
  'Aktien-Simulator von Finclue: 1.000 Aktien, alle gleich gut. Wie viele brauchst du? Raster aller 1.000 Aktien aus dem Video, die meisten im Minus.'
export const size = { width: W, height: H }
export const contentType = 'image/png'

const TITEL = 'Instrument Sans'
const ZAHL = 'JetBrains Mono'

// Raster wie auf der Seite: 40 Spalten, 25 Zeilen, Aktie Nr. 1 oben links
const SPALTEN = 40
const ZELLE = 10

// Kurze Namen für die Legende, die langen aus der Datei passen nicht ins Bild
const LEGENDE: Record<Kategorie, string> = {
  rot: 'im Minus',
  grau: 'unter dem Zins',
  gruen: 'über dem Zins',
  gold: 'Gewinner',
}
// Zwei Spalten: links die kurzen Namen, rechts die langen
const LEGENDE_REIHENFOLGE: Kategorie[] = ['rot', 'grau', 'gold', 'gruen']

interface VideoDaten {
  parameter: { aktien: number; jahre: number }
  aktien: { zahl: number; endwert_eur: number; kategorie: Kategorie }[]
}

const NBSP = ' '
const ganzzahl = (wert: number) => wert.toLocaleString('de-DE')

const datei = (pfad: URL) => fetch(pfad)

export default async function Bild() {
  const [halbfett, mittel, zahlen, daten] = await Promise.all([
    datei(new URL('../../../../components/landing/fonts/InstrumentSans-SemiBold.ttf', import.meta.url)).then(a => a.arrayBuffer()),
    datei(new URL('../../../../components/landing/fonts/InstrumentSans-Medium.ttf', import.meta.url)).then(a => a.arrayBuffer()),
    datei(new URL('../../../../components/landing/fonts/JetBrainsMono-Medium.ttf', import.meta.url)).then(a => a.arrayBuffer()),
    datei(new URL('../../../../../public/data/skew/zahlen_ergebnis.json', import.meta.url)).then(a => a.json() as Promise<VideoDaten>),
  ])

  const aktien = [...daten.aktien].sort((a, b) => a.zahl - b.zahl)
  const zeilen = Math.ceil(aktien.length / SPALTEN)
  const kennzahlen = marktKennzahlen(Float64Array.from(aktien.map(a => a.endwert_eur)), daten.parameter.jahre)
  const anzahl = { rot: 0, grau: 0, gruen: 0, gold: 0 } as Record<Kategorie, number>
  for (const aktie of aktien) anzahl[aktie.kategorie]++
  const minusProzent = `${Math.round(kennzahlen.anteilMinus * 100)}${NBSP}%`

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
            <div style={{ display: 'flex', marginLeft: 14, fontSize: 28, color: '#5A5C55' }}>Aktien-Simulator</div>
          </div>
          <div style={{ display: 'flex', fontFamily: ZAHL, fontSize: 22, color: '#5A5C55' }}>finclue.de</div>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          {/* Links: Überschrift der Seite und die eine Zahl, auf die es ankommt */}
          <div style={{ display: 'flex', flexDirection: 'column', width: 580, paddingBottom: 6 }}>
            <div style={{ display: 'flex', fontSize: 54, fontWeight: 600, lineHeight: 1.06, letterSpacing: -1.6 }}>
              {ganzzahl(daten.parameter.aktien)} Aktien,
            </div>
            <div style={{ display: 'flex', fontSize: 54, fontWeight: 600, lineHeight: 1.06, letterSpacing: -1.6 }}>alle gleich gut.</div>
            <div style={{ display: 'flex', fontSize: 54, fontWeight: 600, lineHeight: 1.06, letterSpacing: -1.6, color: '#8A8C84' }}>
              Wie viele brauchst du?
            </div>
            <div style={{ display: 'flex', marginTop: 26, fontSize: 26, lineHeight: 1.35, color: '#3A3C36' }}>
              {`Gleiche Chancen, trotzdem landen ${minusProzent} nach ${daten.parameter.jahre} Jahren im Minus.`}
            </div>
          </div>

          {/* Rechts: dunkle Karte mit allen 1.000 Aktien und der Legende */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              width: 460,
              borderRadius: 24,
              backgroundColor: '#161814',
              padding: '26px 26px 22px',
            }}
          >
            <svg width={408} height={(408 / (SPALTEN * ZELLE)) * zeilen * ZELLE} viewBox={`0 0 ${SPALTEN * ZELLE} ${zeilen * ZELLE}`}>
              {aktien.map((aktie, i) => (
                <rect
                  key={aktie.zahl}
                  x={(i % SPALTEN) * ZELLE + 0.8}
                  y={Math.floor(i / SPALTEN) * ZELLE + 0.8}
                  width={8.4}
                  height={8.4}
                  rx={1.6}
                  fill={KATEGORIE_FARBE[aktie.kategorie]}
                  fillOpacity={0.9}
                />
              ))}
            </svg>
            <div style={{ display: 'flex', flexWrap: 'wrap', marginTop: 16 }}>
              {LEGENDE_REIHENFOLGE.map((k, i) => (
                <div key={k} style={{ display: 'flex', alignItems: 'center', width: i % 2 ? '56%' : '44%', marginTop: 8, whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', width: 14, height: 14, borderRadius: 3, backgroundColor: KATEGORIE_FARBE[k] }} />
                  <div style={{ display: 'flex', marginLeft: 10, fontFamily: ZAHL, fontSize: 19, color: '#ECEDE8' }}>{ganzzahl(anzahl[k])}</div>
                  <div style={{ display: 'flex', marginLeft: 8, fontSize: 19, color: '#9A9C94' }}>{LEGENDE[k]}</div>
                </div>
              ))}
            </div>
          </div>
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
