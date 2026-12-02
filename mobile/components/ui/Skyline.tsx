import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { G, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { theme } from '../../lib/theme';

// Finclue Skyline: ein Depot als Stadt. Ein Stockwerk steht für ein Prozent
// des Depots. Der Grundriss ist das Logo: Die drei größten Positionen stehen
// auf den drei Feldern des mittleren Blocks, das vierte Feld bleibt frei.
//
// Gleiche Idee und gleicher Stadtplan wie src/components/landing/skyline im
// Web (dort WebGL), hier als gezeichnete Isometrie, damit es ohne Grafik-
// Bibliothek auf jedem Gerät läuft.

export interface SkylineTower {
  label: string;
  /** Anteil in Prozent */
  weight: number;
}

interface Props {
  towers: SkylineTower[];
  width: number;
  height: number;
  /** night = helle Türme auf dunklem Grund, paper = Papiermodell bei Tag */
  variant?: 'night' | 'paper';
  /** So viele Türme bekommen ein Schild */
  labels?: number;
  /** Umriss-Turm auf dem freien vierten Feld (Einstieg: "Dein Depot") */
  ghost?: string;
  /** Türme wachsen beim ersten Zeigen */
  animate?: boolean;
  /** Legende "1 Stockwerk = …" unter der Stadt */
  legend?: boolean;
  /**
   * percent: weight ist der Depotanteil in Prozent (Standard).
   * count: weight ist eine Anzahl, z. B. wie viele Investoren eine Aktie halten.
   */
  mode?: 'percent' | 'count';
}

const NB = 3;
const BLOCK = 3.7;
const OFF = 0.73;
const FOOT = 1.26;
const PITCH = 0.3;
const MIN_WEIGHT = 0.5;
const MAX_FLOORS = 34;
const COS = Math.cos(Math.PI / 6);
const SIN = Math.sin(Math.PI / 6);

interface Plot { x: number; z: number; r: number }

const PLAN: { plots: Plot[]; free: Plot; all: Plot[] } = (() => {
  const all: (Plot & { mid: boolean; dx: number; dz: number })[] = [];
  const c = (NB - 1) / 2;
  for (let bz = 0; bz < NB; bz++) {
    for (let bx = 0; bx < NB; bx++) {
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const x = (bx - c) * BLOCK + dx * OFF;
        const z = (bz - c) * BLOCK + dz * OFF;
        all.push({ x, z, r: Math.hypot(x, z), mid: bx === c && bz === c, dx, dz });
      }
    }
  }
  const pick = (dx: number, dz: number) => all.find(p => p.mid && p.dx === dx && p.dz === dz)!;
  const first = [pick(-1, -1), pick(1, -1), pick(-1, 1)];
  // Übrige Plätze von innen nach außen, nur hinter der Mitte, damit das freie
  // vierte Feld vorn offen bleibt.
  const rest = all
    .filter(p => !p.mid && p.x + p.z < 0.5)
    .sort((a, b) => Math.round(a.r * 50) - Math.round(b.r * 50) || a.x + a.z - (b.x + b.z));
  return { plots: [...first, ...rest], free: pick(1, 1), all };
})();

// Boden: 5 × 5 Blöcke wie im Web, bebaut wird nur der innere Teil
const GROUND: Plot[] = (() => {
  const out: Plot[] = [];
  const n = 5;
  const c = (n - 1) / 2;
  for (let bz = 0; bz < n; bz++) {
    for (let bx = 0; bx < n; bx++) {
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const x = (bx - c) * BLOCK + dx * OFF;
        const z = (bz - c) * BLOCK + dz * OFF;
        out.push({ x, z, r: Math.hypot(x, z) });
      }
    }
  }
  return out;
})();

/** Prozent je Stockwerk, damit auch ein Depot mit einer dominanten Position ins Bild passt */
export function floorScaleFor(maxWeight: number): number {
  if (maxWeight <= 0) return 1;
  if (maxWeight < 8) return 0.5;
  for (const s of [1, 2, 3, 5]) {
    if (maxWeight / s <= MAX_FLOORS) return s;
  }
  return 5;
}

export function scaleLegend(scale: number, short = false): string {
  const tail = short ? '' : ' des Depots';
  if (scale === 0.5) return `2 Stockwerke = 1 %${tail}`;
  if (scale === 1) return `1 Stockwerk = 1 %${tail}`;
  return `1 Stockwerk = ${scale} %${tail}`;
}

function project(x: number, y: number, z: number): [number, number] {
  return [(x - z) * COS, (x + z) * SIN - y];
}

const PALETTE = {
  night: {
    tile: '#11130F', tileLine: '#1F221C',
    left: '#D4D6CE', right: '#A7AAA0', top: '#F1F2ED', line: 'rgba(13,14,12,0.28)',
    dimLeft: '#3F423A', dimRight: '#2F322C', dimTop: '#55584F', dimLine: 'rgba(13,14,12,0.45)',
    ghost: '#85887F',
    chipBg: '#1F211D', chipLine: '#3A3D36', chipText: '#ECEDE8', chipSub: '#B4B6AE',
    stem: '#3A3D36',
  },
  paper: {
    tile: '#E6E7E1', tileLine: '#D9DBD2',
    left: '#FBFBF8', right: '#DCDDD6', top: '#111210', line: 'rgba(17,18,16,0.16)',
    dimLeft: '#F2F3EE', dimRight: '#D3D5CD', dimTop: '#FAFAF7', dimLine: 'rgba(17,18,16,0.13)',
    ghost: '#111210',
    chipBg: '#FAFAF7', chipLine: '#C9CBC3', chipText: '#111210', chipSub: '#4B4D46',
    stem: '#C9CBC3',
  },
};

const pts = (list: [number, number][]) => list.map(p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ');

/** Anzahl je Stockwerk im Zählmodus */
export function countScaleFor(max: number): number {
  for (const s of [1, 2, 3, 5, 10, 20]) {
    if (max / s <= 30) return s;
  }
  return 20;
}

export function countLegend(scale: number, noun = 'Investoren'): string {
  return scale === 1 ? `1 Stockwerk = 1 ${noun.replace(/en$/, '')}` : `1 Stockwerk = ${scale} ${noun}`;
}

export default function Skyline({ towers, width, height, variant = 'night', labels = 3, ghost, animate = true, legend = false, mode = 'percent' }: Props) {
  const pal = PALETTE[variant];

  const city = useMemo(() => {
    const list = towers
      .filter(t => (mode === 'count' ? t.weight > 0 : t.weight >= MIN_WEIGHT))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, PLAN.plots.length);
    const scale = mode === 'count' ? countScaleFor(list[0]?.weight ?? 0) : floorScaleFor(list[0]?.weight ?? 0);
    return {
      scale,
      items: list.map((t, i) => ({
        ...t,
        plot: PLAN.plots[i],
        rank: i,
        floors: Math.max(1, Math.round(t.weight / scale)),
      })),
    };
  }, [towers, mode]);

  // Wachstum: ein Wert von 0 bis 1, die Türme starten leicht versetzt
  const [t, setT] = useState(animate ? 0 : 1);
  const raf = useRef<number | null>(null);
  const key = city.items.map(i => `${i.label}:${i.floors}`).join('|');
  useEffect(() => {
    if (!animate) { setT(1); return; }
    const start = Date.now();
    const DURATION = 1300;
    const tick = () => {
      const p = Math.min(1, (Date.now() - start) / DURATION);
      setT(p);
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    setT(0);
    raf.current = requestAnimationFrame(tick);
    return () => { if (raf.current !== null) cancelAnimationFrame(raf.current); };
  }, [key, animate]);

  const ghostFloors = ghost ? Math.max(6, Math.round((city.items[0]?.floors ?? 12) * 0.55)) : 0;
  const LABEL_ROOM = labels > 0 ? 30 : 6;

  // Maßstab: Die bebauten Plätze samt mittlerem Block in voller Höhe müssen in
  // den Kasten passen. Der Boden läuft darüber hinaus und wird vom Rand beschnitten.
  const fit = useMemo(() => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const add = (x: number, y: number, z: number) => {
      const [sx, sy] = project(x, y, z);
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
      minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
    };
    const h = FOOT / 2 + 0.12;
    const box = (p: Plot, top: number) => {
      add(p.x - h, 0, p.z - h); add(p.x + h, 0, p.z - h);
      add(p.x + h, 0, p.z + h); add(p.x - h, 0, p.z + h);
      if (top > 0) { add(p.x - h, top, p.z - h); add(p.x + h, top, p.z - h); add(p.x - h, top, p.z + h); }
    };
    for (const p of PLAN.plots.slice(0, 3)) box(p, 0);
    box(PLAN.free, ghost ? ghostFloors * PITCH : 0);
    for (const it of city.items) box(it.plot, it.floors * PITCH);
    // Etwas Boden vor der Stadt, damit sie nicht am unteren Rand klebt
    add(PLAN.free.x + BLOCK * 0.55, 0, PLAN.free.z + BLOCK * 0.55);
    const w = maxX - minX;
    const hgt = maxY - minY;
    // Obergrenze für den Maßstab: Eine Stadt aus wenigen flachen Türmen soll nicht
    // bildfüllend aufgeblasen werden, sondern in normaler Größe auf dem Boden stehen.
    const s = Math.min((width - 24) / w, (height - LABEL_ROOM - 8) / hgt, width / 15);
    const ox = width / 2 - ((minX + maxX) / 2) * s;
    const oy = height - 6 - maxY * s;
    return { s, ox, oy };
  }, [city, width, height, ghost, ghostFloors, LABEL_ROOM]);

  const P = (x: number, y: number, z: number): [number, number] => {
    const [sx, sy] = project(x, y, z);
    return [sx * fit.s + fit.ox, sy * fit.s + fit.oy];
  };

  const ease = (v: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, v)), 3);

  // Hintere Türme zuerst zeichnen
  const order = [...city.items].sort((a, b) => a.plot.x + a.plot.z - (b.plot.x + b.plot.z));
  const n = Math.max(1, city.items.length);

  const tiles = GROUND.map((p, i) => {
    const h = FOOT / 2 + 0.1;
    // Nach außen blasser, damit der Boden ohne Kante ausläuft
    const fade = Math.max(0, 1 - p.r / (BLOCK * 2.6));
    if (fade <= 0.02) return null;
    return (
      <Polygon
        key={`t${i}`}
        points={pts([P(p.x - h, 0, p.z - h), P(p.x + h, 0, p.z - h), P(p.x + h, 0, p.z + h), P(p.x - h, 0, p.z + h)])}
        fill={pal.tile}
        stroke={pal.tileLine}
        strokeWidth={0.8}
        opacity={Math.min(1, fade * 1.5)}
      />
    );
  });

  interface Lab { rank: number; text: string; pct: string; cx: number; topY: number; w: number; x: number; y: number }
  const labs: Lab[] = [];
  const LAB_H = 18;
  const LAB_FS = 10;
  const LAB_CW = LAB_FS * 0.6;

  const towerNodes = order.map(it => {
    // Start gestaffelt nach Rang: die größten zuerst
    const local = ease((t * (1 + n * 0.06) - it.rank * 0.06) / 0.7);
    const H = it.floors * PITCH * local;
    if (H <= 0.001) return null;
    const { x, z } = it.plot;
    const h = FOOT / 2;
    const strong = it.rank < 3;
    const B0 = P(x + h, 0, z - h), C0 = P(x + h, 0, z + h), D0 = P(x - h, 0, z + h);
    const A1 = P(x - h, H, z - h), B1 = P(x + h, H, z - h), C1 = P(x + h, H, z + h), D1 = P(x - h, H, z + h);

    let lines = '';
    const shown = Math.floor(H / PITCH + 0.0001);
    for (let f = 1; f <= shown; f++) {
      const y = f * PITCH;
      if (y >= H - 0.02) break;
      const d = P(x - h, y, z + h), c = P(x + h, y, z + h), b = P(x + h, y, z - h);
      lines += `M${d[0].toFixed(2)} ${d[1].toFixed(2)}L${c[0].toFixed(2)} ${c[1].toFixed(2)}L${b[0].toFixed(2)} ${b[1].toFixed(2)}`;
    }

    if (it.rank < labels && local > 0.98) {
      const text = it.label;
      const pct = mode === 'count'
        ? String(Math.round(it.weight))
        : `${it.weight.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
      const w = (text.length + 1 + pct.length) * LAB_CW + 12;
      const cx = (A1[0] + C1[0]) / 2;
      const topY = Math.min(A1[1], B1[1], C1[1], D1[1]);
      labs.push({
        rank: it.rank, text, pct, cx, topY, w,
        x: Math.max(2, Math.min(width - w - 2, cx - w / 2)),
        y: Math.max(2, topY - 26),
      });
    }

    return (
      <G key={`b${it.rank}`}>
        <Polygon points={pts([D0, C0, C1, D1])} fill={strong ? pal.left : pal.dimLeft} />
        <Polygon points={pts([B0, C0, C1, B1])} fill={strong ? pal.right : pal.dimRight} />
        {lines ? <Path d={lines} stroke={strong ? pal.line : pal.dimLine} strokeWidth={0.7} fill="none" /> : null}
        <Polygon points={pts([A1, B1, C1, D1])} fill={strong ? pal.top : pal.dimTop} />
      </G>
    );
  });

  // Schilder dürfen sich nicht überdecken: Das größere bleibt, das kleinere
  // weicht erst zur Seite, sonst nach oben aus.
  const placed: Lab[] = [];
  const hits = (l: Lab, o: Lab) => l.x < o.x + o.w + 4 && l.x + l.w + 4 > o.x && l.y < o.y + LAB_H + 3 && l.y + LAB_H + 3 > o.y;
  for (const l of [...labs].sort((p1, p2) => p1.rank - p2.rank)) {
    for (let guard = 0; guard < 6; guard++) {
      const o = placed.find(q => hits(l, q));
      if (!o) break;
      const right = o.x + o.w + 5;
      const left = o.x - l.w - 5;
      const preferRight = l.cx >= o.x + o.w / 2;
      const fitsRight = right + l.w <= width - 2;
      const fitsLeft = left >= 2;
      if (preferRight && fitsRight) l.x = right;
      else if (!preferRight && fitsLeft) l.x = left;
      else if (fitsRight) l.x = right;
      else if (fitsLeft) l.x = left;
      else l.y = Math.max(2, o.y - LAB_H - 4);
    }
    placed.push(l);
  }
  const labelNodes = placed.map(l => {
    const sx = Math.max(l.x + 7, Math.min(l.x + l.w - 7, l.cx));
    return (
      <G key={`l${l.rank}`}>
        <Path d={`M${sx.toFixed(1)} ${(l.y + LAB_H).toFixed(1)}L${l.cx.toFixed(1)} ${(l.topY + 1).toFixed(1)}`} stroke={pal.stem} strokeWidth={1} />
        <Rect x={l.x} y={l.y} width={l.w} height={LAB_H} rx={5} fill={pal.chipBg} stroke={pal.chipLine} strokeWidth={0.8} />
        <SvgText x={l.x + 6} y={l.y + 12.5} fontSize={LAB_FS} fontFamily={theme.family.monoSemibold} fill={pal.chipText}>
          {l.text}
        </SvgText>
        <SvgText x={l.x + 6 + (l.text.length + 1) * LAB_CW} y={l.y + 12.5} fontSize={LAB_FS} fontFamily={theme.family.mono} fill={pal.chipSub}>
          {l.pct}
        </SvgText>
      </G>
    );
  });

  let ghostNode: React.ReactNode = null;
  if (ghost) {
    const { x, z } = PLAN.free;
    const h = FOOT / 2;
    const H = ghostFloors * PITCH * ease((t - 0.35) / 0.65);
    if (H > 0.01) {
      const A1 = P(x - h, H, z - h), B1 = P(x + h, H, z - h), C1 = P(x + h, H, z + h), D1 = P(x - h, H, z + h);
      const B0 = P(x + h, 0, z - h), C0 = P(x + h, 0, z + h), D0 = P(x - h, 0, z + h);
      let d = `M${D0[0]} ${D0[1]}L${C0[0]} ${C0[1]}L${B0[0]} ${B0[1]}`;
      d += `M${D0[0]} ${D0[1]}L${D1[0]} ${D1[1]}M${C0[0]} ${C0[1]}L${C1[0]} ${C1[1]}M${B0[0]} ${B0[1]}L${B1[0]} ${B1[1]}`;
      d += `M${A1[0]} ${A1[1]}L${B1[0]} ${B1[1]}L${C1[0]} ${C1[1]}L${D1[0]} ${D1[1]}Z`;
      for (let f = 1; f * PITCH < H - 0.02; f++) {
        const y = f * PITCH;
        const dd = P(x - h, y, z + h), cc = P(x + h, y, z + h), bb = P(x + h, y, z - h);
        d += `M${dd[0].toFixed(2)} ${dd[1].toFixed(2)}L${cc[0].toFixed(2)} ${cc[1].toFixed(2)}L${bb[0].toFixed(2)} ${bb[1].toFixed(2)}`;
      }
      // Schild am Fuß des Turms: oben stehen schon die Schilder der großen Positionen
      const fs = 10.5;
      const cwid = ghost.length * fs * 0.56 + 18;
      const cx = C0[0];
      const chipY = Math.min(height - 22, C0[1] + 7);
      const left = Math.max(2, Math.min(width - cwid - 2, cx - cwid / 2));
      ghostNode = (
        <G>
          <Path d={d} stroke={pal.ghost} strokeWidth={0.9} fill="none" />
          {t > 0.98 ? (
            <G>
              <Rect x={left} y={chipY} width={cwid} height={20} rx={6} fill={variant === 'paper' ? '#111210' : '#ECEDE8'} />
              <SvgText x={left + cwid / 2} y={chipY + 13.8} textAnchor="middle" fontSize={fs} fontFamily={theme.family.display} fill={variant === 'paper' ? '#ECEDE8' : '#0D0E0C'}>
                {ghost}
              </SvgText>
            </G>
          ) : null}
        </G>
      );
    }
  }

  return (
    <View>
      <Svg width={width} height={height}>
        {tiles}
        {towerNodes}
        {ghostNode}
        {labelNodes}
      </Svg>
      {legend ? (
        <View style={s.legend}>
          <View style={[s.legendMark, { backgroundColor: variant === 'paper' ? theme.paper.text : theme.text.secondary }]} />
          <Text style={[s.legendText, { color: variant === 'paper' ? theme.paper.muted : theme.text.tertiary }]}>{mode === 'count' ? countLegend(city.scale) : scaleLegend(city.scale)}</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  legend: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-end', marginTop: 4 },
  legendMark: { width: 10, height: 3, borderRadius: 1 },
  legendText: { fontFamily: theme.family.mono, fontSize: 10, letterSpacing: -0.2 },
});
