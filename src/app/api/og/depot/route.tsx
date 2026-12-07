// Vorschaubild eines geteilten Depots (1200×630): das Depot als Stadt, gezeichnet als
// einfaches Papiermodell (die echte Szene auf der Seite ist WebGL und lässt sich hier
// nicht rendern). Die drei größten Positionen stehen auf den Feldern des Logos, das
// vierte Feld bleibt frei.
//
// Öffentlich und ohne Datenbank: Die Seite /depot/<token> gibt die größten Positionen
// in der Adresse mit (?p=NVDA:23.4,MSFT:12.1&n=14). Im Bild steht nur, was daraus
// lesbar ist, also Kürzel und Prozentwerte, kein freier Text.
//
// Edge-Runtime (Pflicht für ImageResponse in Next 13).
import { ImageResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { decodeOgTowers } from '@/lib/depotShare'

export const runtime = 'edge'

const W = 1200
const H = 630

// — Isometrie: Rasterzelle als Raute, 2:1 —
const CELL_W = 124
const CELL_H = 62
const ORIGIN_X = 872
const ORIGIN_Y = 322
const INSET = 0.15
const MAX_TOWER_PX = 268
const FLOOR_PX = 11

/** Rasterpunkt → Bildpunkt (Boden) */
const iso = (gx: number, gz: number) => ({
  x: ORIGIN_X + ((gx - gz) * CELL_W) / 2,
  y: ORIGIN_Y + ((gx + gz) * CELL_H) / 2,
})

// Die drei Felder des Logos zuerst, das vierte (vorn) bleibt frei. Danach die Plätze
// dahinter und daneben, damit vorn nichts die Stadt verdeckt.
const LOGO_PLOTS: [number, number][] = [[1, 1], [2, 1], [1, 2]]
const FREE_PLOT: [number, number] = [2, 2]
const OTHER_PLOTS: [number, number][] = [[1, 0], [0, 1], [2, 0], [0, 2], [0, 0], [3, 1], [1, 3], [3, 0], [0, 3]]
const PLOTS = [...LOGO_PLOTS, ...OTHER_PLOTS]

const pts = (points: { x: number; y: number }[]) => points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
const up = (p: { x: number; y: number }, h: number) => ({ x: p.x, y: p.y - h })
const de = (value: number) => value.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function corners(gx: number, gz: number) {
  return {
    back: iso(gx + INSET, gz + INSET),
    right: iso(gx + 1 - INSET, gz + INSET),
    front: iso(gx + 1 - INSET, gz + 1 - INSET),
    left: iso(gx + INSET, gz + 1 - INSET),
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const towers = decodeOgTowers(searchParams.get('p')).slice(0, PLOTS.length)
  const countParam = Number(searchParams.get('n'))
  const count = Number.isInteger(countParam) && countParam > 0 && countParam <= 5000 ? Math.max(countParam, towers.length) : towers.length

  const maxPercent = towers[0]?.percent ?? 1
  const placed = towers
    .map((tower, rank) => {
      const [gx, gz] = PLOTS[rank]
      const height = Math.max(FLOOR_PX, (tower.percent / maxPercent) * MAX_TOWER_PX)
      return { ...tower, rank, gx, gz, height, c: corners(gx, gz) }
    })
    // Von hinten nach vorn zeichnen
    .sort((a, b) => a.gx + a.gz - (b.gx + b.gz) || a.gx - b.gx)

  const ground = [iso(-0.25, -0.25), iso(4.25, -0.25), iso(4.25, 4.25), iso(-0.25, 4.25)]
  const free = corners(FREE_PLOT[0], FREE_PLOT[1])
  const ghostHeight = 84
  // Das Schild "+ Dein Depot" steht vor dem freien Feld auf dem Boden: Dort ist nichts gebaut,
  // es kann den Schildern an den Dächern also nie in die Quere kommen.
  const signX = free.front.x
  const signY = free.front.y + 30

  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: 'flex', position: 'relative', backgroundColor: '#EDEEE8', fontFamily: 'sans-serif' }}>
        {/* Stadt */}
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', left: 0, top: 0 }}>
          <polygon points={pts(ground)} fill="#E3E5DC" />
          {/* Bauplätze */}
          {PLOTS.map(([gx, gz]) => {
            const c = corners(gx, gz)
            return <polygon key={`plot-${gx}-${gz}`} points={pts([c.back, c.right, c.front, c.left])} fill="#DBDDD3" />
          })}
          {/* Freies viertes Feld mit Turm aus Umrissen */}
          <polygon points={pts([free.back, free.right, free.front, free.left])} fill="none" stroke="#111210" strokeWidth={2} strokeDasharray="7 6" />

          {placed.map(t => {
            const dark = t.rank < 3
            const top = dark ? '#4B4D46' : '#FAFBF7'
            const left = dark ? '#2A2C27' : '#D2D4CA'
            const right = dark ? '#111210' : '#BDC0B4'
            const line = dark ? '#3F413A' : '#A9ACA0'
            const floors = Math.floor(t.height / FLOOR_PX)
            return (
              <g key={t.symbol}>
                <polygon points={pts([t.c.left, t.c.front, up(t.c.front, t.height), up(t.c.left, t.height)])} fill={left} />
                <polygon points={pts([t.c.front, t.c.right, up(t.c.right, t.height), up(t.c.front, t.height)])} fill={right} />
                {/* Stockwerke */}
                {Array.from({ length: Math.max(0, floors - 1) }, (_, i) => {
                  const h = (i + 1) * FLOOR_PX
                  return (
                    <polyline
                      key={i}
                      points={pts([up(t.c.left, h), up(t.c.front, h), up(t.c.right, h)])}
                      fill="none"
                      stroke={line}
                      strokeWidth={1}
                    />
                  )
                })}
                <polygon points={pts([up(t.c.back, t.height), up(t.c.right, t.height), up(t.c.front, t.height), up(t.c.left, t.height)])} fill={top} />
              </g>
            )
          })}

          {/* Umriss-Turm auf dem freien Feld */}
          <polyline
            points={pts([up(free.left, ghostHeight), free.left, free.front, free.right, up(free.right, ghostHeight)])}
            fill="none"
            stroke="#111210"
            strokeWidth={2}
            strokeDasharray="7 6"
          />
          <polygon
            points={pts([up(free.back, ghostHeight), up(free.right, ghostHeight), up(free.front, ghostHeight), up(free.left, ghostHeight)])}
            fill="none"
            stroke="#111210"
            strokeWidth={2}
            strokeDasharray="7 6"
          />
          <line x1={free.front.x} y1={free.front.y} x2={free.front.x} y2={free.front.y - ghostHeight} stroke="#111210" strokeWidth={2} strokeDasharray="7 6" />
          <line x1={signX} y1={free.front.y + 6} x2={signX} y2={signY} stroke="#111210" strokeWidth={2} />
        </svg>

        {/* Schild auf dem freien Feld */}
        <div
          style={{
            position: 'absolute',
            left: signX - 84,
            top: signY,
            width: 168,
            height: 42,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 10,
            backgroundColor: '#111210',
            color: '#EDEEE8',
            fontSize: 21,
            fontWeight: 600,
          }}
        >
          + Dein Depot
        </div>

        {/* Schilder der drei größten Positionen */}
        {placed
          .filter(t => t.rank < 3)
          .map(t => {
            const roof = up(iso(t.gx + 0.5, t.gz + 0.5), t.height)
            // Die beiden seitlichen Türme stehen dicht beieinander: Ihre Schilder rücken nach außen,
            // die Linie bleibt über dem Dach.
            const shift = t.rank === 1 ? 34 : t.rank === 2 ? -34 : 0
            return (
              <div
                key={`label-${t.symbol}`}
                style={{
                  position: 'absolute',
                  left: roof.x - 90 + shift,
                  top: roof.y - 62,
                  width: 180,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '6px 11px',
                    borderRadius: 8,
                    border: '1.5px solid #BFC1B7',
                    backgroundColor: '#F5F6F1',
                    fontSize: 19,
                    color: '#111210',
                  }}
                >
                  <div style={{ display: 'flex', fontWeight: 700 }}>{t.symbol}</div>
                  <div style={{ display: 'flex', marginLeft: 8, color: '#4B4D46' }}>{de(t.percent)} %</div>
                </div>
                <div style={{ display: 'flex', width: 1.5, height: 22, marginLeft: -shift, backgroundColor: '#9FA296' }} />
              </div>
            )
          })}

        {/* Text links */}
        <div style={{ position: 'absolute', left: 64, top: 56, width: 500, height: H - 112, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 26, color: '#4B4D46' }}>
            <svg width={22} height={22} viewBox="0 0 12 12">
              <rect x="0" y="0" width="5" height="5" rx="1.2" fill="#111210" />
              <rect x="7" y="0" width="5" height="5" rx="1.2" fill="#111210" />
              <rect x="0" y="7" width="5" height="5" rx="1.2" fill="#111210" />
              <rect x="7" y="7" width="5" height="5" rx="1.2" fill="#C9CBC1" />
            </svg>
            <div style={{ display: 'flex', marginLeft: 12 }}>Finclue Depot</div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 84, fontWeight: 700, lineHeight: 1.02, letterSpacing: -3, color: '#111210' }}>Ein Depot</div>
            <div style={{ display: 'flex', fontSize: 84, fontWeight: 700, lineHeight: 1.02, letterSpacing: -3, color: '#8A8C84' }}>als Stadt.</div>
            <div style={{ display: 'flex', marginTop: 26, fontSize: 28, lineHeight: 1.35, color: '#3A3C36' }}>
              {count > 0 ? `${count === 1 ? 'Eine Position' : `${count} Positionen`}. Jede ist ein Turm.` : 'Jede Position ist ein Turm.'}
            </div>
          </div>

          <div style={{ display: 'flex', fontSize: 22, color: '#4B4D46' }}>finclue.de/depot</div>
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      // Das Bild hängt nur von der Adresse ab. Ein Tag, damit eine neue Gestaltung ankommt.
      headers: { 'Cache-Control': 'public, max-age=86400, s-maxage=86400' },
    },
  )
}
