// Grafiken der Finclue AI auf dem hellen Antwortblatt. Alle Werte kommen
// unverändert vom Server, hier wird nur gezeichnet (Vorbild: Blocks.tsx im Web).
import { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Linking, TouchableOpacity } from 'react-native';
import Svg, { Line as SvgLine, Path, Rect, Text as SvgText } from 'react-native-svg';
import { theme } from '../../lib/theme';
import type { AiBlock } from '../../lib/finclueAi';

const P = theme.paper;
// Erste Reihe in Tinte, die weiteren wie im Web (--fai-s2 bis --fai-s4, helles Blatt)
const SERIES = [P.text, '#8A8D84', '#12795A', '#A8740F'];
const GRID = '#D9DBD2';

function fmt(value: number, digits: number, unit: string): string {
  const n = value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return unit ? `${n} ${unit}` : n;
}

function niceTicks(min: number, max: number, count = 3): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-6; t += step) ticks.push(Math.abs(t) < step * 1e-6 ? 0 : t);
  return ticks;
}

function axisLabel(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mrd.`;
  if (abs >= 1e6) return `${(v / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio.`;
  return v.toLocaleString('de-DE', { maximumFractionDigits: abs < 1 && abs > 0 ? 2 : abs < 10 ? 1 : 0 });
}

function dateLabel(iso: string): string {
  const [y, m, d] = iso.split('-');
  return d ? `${d}.${m}.${y.slice(2)}` : iso;
}

function useWidth(): [number, (e: any) => void] {
  const [width, setWidth] = useState(0);
  return [width, e => setWidth(Math.round(e.nativeEvent.layout.width))];
}

const AXIS_FONT = { fontSize: 9.5, fill: P.muted, fontFamily: theme.family.mono } as const;

// ── Linie ────────────────────────────────────────────────────────────────

function LineBlock({ block }: { block: Extract<AiBlock, { type: 'linie' }> }) {
  const [width, onLayout] = useWidth();
  const digits = block.nachkommastellen ?? 1;
  const series = block.serien.filter(s => s.punkte.length > 1).slice(0, SERIES.length);
  if (series.length === 0) return null;

  const base = series.reduce((a, b) => (b.punkte.length > a.punkte.length ? b : a));
  const xs = base.punkte.map(p => p[0]);
  const index = new Map(xs.map((x, i) => [x, i]));
  const all = series.flatMap(s => s.punkte.map(p => p[1])).concat(block.referenz ? [block.referenz.wert] : []);
  let min = Math.min(...all);
  let max = Math.max(...all);
  if (!block.ohneNull && min > 0) min = 0;
  const pad = (max - min) * 0.06 || 1;
  max += pad;
  if (min !== 0) min -= pad;

  const H = 170;
  const left = 38;
  const right = 8;
  const top = 8;
  const bottom = 20;
  const w = Math.max(width, 200);
  const x = (i: number) => left + (i / Math.max(1, xs.length - 1)) * (w - left - right);
  const y = (v: number) => H - bottom - ((v - min) / (max - min)) * (H - top - bottom);
  const ticks = niceTicks(min, max);
  const xLabel = (i: number) => (block.uhrzeit ? xs[i] : dateLabel(xs[i]));

  return (
    <View onLayout={onLayout}>
      {width > 0 && (
        <Svg width={w} height={H}>
          {ticks.map(t => (
            <SvgLine key={`g${t}`} x1={left} x2={w - right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
          ))}
          {ticks.map(t => (
            <SvgText key={`t${t}`} x={left - 6} y={y(t) + 3} textAnchor="end" {...AXIS_FONT}>{axisLabel(t)}</SvgText>
          ))}
          {block.referenz ? (
            <SvgLine x1={left} x2={w - right} y1={y(block.referenz.wert)} y2={y(block.referenz.wert)} stroke={P.muted} strokeWidth={1} strokeDasharray="4 3" />
          ) : null}
          {series.map((s, k) => {
            const d = s.punkte
              .map(p => [index.get(p[0]), p[1]] as const)
              .filter((p): p is readonly [number, number] => p[0] !== undefined)
              .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`)
              .join(' ');
            return <Path key={s.name} d={d} fill="none" stroke={SERIES[k]} strokeWidth={k === 0 ? 1.8 : 1.4} strokeLinejoin="round" />;
          })}
          <SvgText x={left} y={H - 5} textAnchor="start" {...AXIS_FONT}>{xLabel(0)}</SvgText>
          <SvgText x={w - right} y={H - 5} textAnchor="end" {...AXIS_FONT}>{xLabel(xs.length - 1)}</SvgText>
        </Svg>
      )}
      <View style={b.legend}>
        {series.map((s, k) => (
          <View key={s.name} style={b.legendItem}>
            <View style={[b.legendLine, { backgroundColor: SERIES[k] }]} />
            <Text style={b.legendText} numberOfLines={1}>
              {series.length > 1 ? `${s.name} ` : 'Aktuell '}
              <Text style={b.legendValue}>{fmt(s.punkte[s.punkte.length - 1][1], digits, block.einheit)}</Text>
            </Text>
          </View>
        ))}
        {block.referenz ? (
          <View style={b.legendItem}>
            <View style={[b.legendLine, { backgroundColor: P.muted, opacity: 0.6 }]} />
            <Text style={b.legendText} numberOfLines={1}>
              {block.referenz.label} <Text style={b.legendValue}>{fmt(block.referenz.wert, digits, block.einheit)}</Text>
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

// ── Säulen ───────────────────────────────────────────────────────────────

function ColumnsBlock({ block }: { block: Extract<AiBlock, { type: 'saeulen' }> }) {
  const [width, onLayout] = useWidth();
  const series = block.serien.slice(0, SERIES.length);
  const n = block.kategorien.length;
  const values = series.flatMap(s => s.werte.filter((v): v is number => v != null));
  if (n === 0 || values.length === 0) return null;

  let min = Math.min(0, ...values);
  let max = Math.max(0, ...values);
  const pad = (max - min) * 0.06 || 1;
  max += max > 0 ? pad : 0;
  min -= min < 0 ? pad : 0;

  const H = 170;
  const left = 38;
  const right = 6;
  const top = 8;
  const bottom = 20;
  const w = Math.max(width, 200);
  const slot = (w - left - right) / n;
  const group = Math.min(slot * 0.72, 34 * series.length);
  const bar = group / series.length;
  const y = (v: number) => H - bottom - ((v - min) / (max - min)) * (H - top - bottom);
  const ticks = niceTicks(min, max);
  // So viele Beschriftungen, wie nebeneinander passen
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - left - right) / 46))));

  return (
    <View onLayout={onLayout}>
      {width > 0 && (
        <Svg width={w} height={H}>
          {ticks.map(t => (
            <SvgLine key={`g${t}`} x1={left} x2={w - right} y1={y(t)} y2={y(t)} stroke={t === 0 ? P.muted : GRID} strokeWidth={1} />
          ))}
          {ticks.map(t => (
            <SvgText key={`t${t}`} x={left - 6} y={y(t) + 3} textAnchor="end" {...AXIS_FONT}>{axisLabel(t)}</SvgText>
          ))}
          {block.kategorien.map((cat, i) => {
            const x0 = left + i * slot + (slot - group) / 2;
            return series.map((s, k) => {
              const v = s.werte[i];
              if (v == null) return null;
              const yTop = Math.min(y(v), y(0));
              const h = Math.max(1, Math.abs(y(v) - y(0)));
              return <Rect key={`${cat}-${s.name}`} x={x0 + k * bar} y={yTop} width={Math.max(1, bar - 1.5)} height={h} rx={1.5} fill={SERIES[k]} />;
            });
          })}
          {block.kategorien.map((cat, i) =>
            i % every === 0 ? (
              <SvgText key={`c${i}`} x={left + i * slot + slot / 2} y={H - 5} textAnchor="middle" {...AXIS_FONT}>
                {cat.length > 7 ? `${cat.slice(0, 6)}.` : cat}
              </SvgText>
            ) : null,
          )}
        </Svg>
      )}
      {series.length > 1 && (
        <View style={b.legend}>
          {series.map((s, k) => (
            <View key={s.name} style={b.legendItem}>
              <View style={[b.legendSquare, { backgroundColor: SERIES[k] }]} />
              <Text style={b.legendText} numberOfLines={1}>{s.name}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

// ── Balken ───────────────────────────────────────────────────────────────

function BarsBlock({ block }: { block: Extract<AiBlock, { type: 'balken' }> }) {
  const digits = block.nachkommastellen ?? 1;
  const signed = block.werte.some(v => v.wert < 0);
  const peak = Math.max(...block.werte.map(v => Math.abs(v.wert)), 1e-9);
  return (
    <View style={{ gap: 9 }}>
      {block.werte.map(v => (
        <View key={v.name}>
          <View style={b.barHead}>
            <Text style={[b.barName, v.hervor && b.barNameStrong]} numberOfLines={1}>{v.name}</Text>
            <Text style={[b.barValue, v.hervor && b.barNameStrong]}>
              {signed && v.wert > 0 ? '+' : v.wert < 0 ? '−' : ''}{fmt(Math.abs(v.wert), digits, block.einheit)}
            </Text>
          </View>
          <View style={b.barTrack}>
            <View style={[b.barFill, { width: `${Math.max(1.5, (Math.abs(v.wert) / peak) * 100)}%`, backgroundColor: v.hervor ? P.text : '#8A8D84' }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

// ── Tabelle ──────────────────────────────────────────────────────────────

const isNumeric = (cell: string) => /^[\s+\-−]?[\d.,]+\s*(%|€|\$|x|Mio\.|Mrd\.|Bio\.|Stück)?\s*$/.test(cell);

export function AiTable({ columns, rows }: { columns: string[]; rows: string[][] }) {
  const widths = columns.map((col, i) => {
    const longest = Math.max(col.length, ...rows.map(r => (r[i] ?? '').length));
    return Math.min(190, Math.max(58, longest * 7 + 18));
  });
  const right = columns.map((_, i) => i > 0 && rows.length > 0 && rows.every(r => !r[i] || isNumeric(r[i])));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View>
        <View style={[b.tableRow, b.tableHead]}>
          {columns.map((col, i) => (
            <Text key={i} style={[b.th, { width: widths[i] }, right[i] && { textAlign: 'right' }]} numberOfLines={2}>{col}</Text>
          ))}
        </View>
        {rows.map((row, r) => (
          <View key={r} style={[b.tableRow, r > 0 && b.tableBorder]}>
            {columns.map((_, i) => (
              <Text key={i} style={[i === 0 ? b.tdFirst : b.td, { width: widths[i] }, right[i] && { textAlign: 'right' }]}>{row[i] ?? ''}</Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

// ── Zeitleiste ───────────────────────────────────────────────────────────

function TimelineBlock({ block }: { block: Extract<AiBlock, { type: 'zeitleiste' }> }) {
  return (
    <View style={{ gap: 10 }}>
      {block.eintraege.map((e, i) => {
        const link = e.url && /^https?:\/\//.test(e.url) ? e.url : null;
        return (
          <View key={i} style={b.timeRow}>
            <Text style={b.time}>{e.zeit}</Text>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={b.timeText}>{e.text}</Text>
              {e.quelle ? (
                link ? (
                  <TouchableOpacity onPress={() => Linking.openURL(link)} hitSlop={6} accessibilityRole="link">
                    <Text style={[b.timeSource, b.link]} numberOfLines={1}>{e.quelle}</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={b.timeSource} numberOfLines={1}>{e.quelle}</Text>
                )
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export default function AiBlockView({ block }: { block: AiBlock }) {
  const unit = (block.type === 'saeulen' || block.type === 'linie') && block.einheit ? ` (${block.einheit})` : '';
  return (
    <View style={b.card}>
      {block.titel ? <Text style={b.title}>{block.titel}{unit}</Text> : null}
      {block.type === 'linie' ? <LineBlock block={block} />
        : block.type === 'saeulen' ? <ColumnsBlock block={block} />
        : block.type === 'balken' ? <BarsBlock block={block} />
        : block.type === 'tabelle' ? <AiTable columns={block.spalten} rows={block.zeilen} />
        : <TimelineBlock block={block} />}
    </View>
  );
}

const b = StyleSheet.create({
  card: { backgroundColor: P.card, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: P.border, padding: 12 },
  title: { color: P.text, fontSize: 13, fontWeight: '600', marginBottom: 10 },

  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  legendLine: { width: 12, height: 2, borderRadius: 1 },
  legendSquare: { width: 8, height: 8, borderRadius: 2 },
  legendText: { color: P.secondary, fontSize: 11.5, flexShrink: 1 },
  legendValue: { color: P.text, fontFamily: theme.family.mono, fontSize: 11 },

  barHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginBottom: 4 },
  barName: { flex: 1, color: P.secondary, fontSize: 13 },
  barNameStrong: { color: P.text, fontWeight: '600' },
  barValue: { color: P.secondary, fontSize: 12, fontFamily: theme.family.mono },
  barTrack: { height: 5, borderRadius: 2.5, backgroundColor: '#E4E6DE', overflow: 'hidden' },
  barFill: { height: 5, borderRadius: 2.5 },

  tableRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 7 },
  tableHead: { paddingTop: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: P.border },
  tableBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E4E6DE' },
  th: { color: P.muted, fontSize: 11, paddingRight: 12 },
  td: { color: P.text, fontSize: 12, fontFamily: theme.family.mono, paddingRight: 12 },
  tdFirst: { color: P.text, fontSize: 13, paddingRight: 12 },

  timeRow: { flexDirection: 'row', gap: 12 },
  time: { width: 62, color: P.muted, fontSize: 11, fontFamily: theme.family.mono, paddingTop: 2 },
  timeText: { color: P.text, fontSize: 13.5, lineHeight: 19 },
  timeSource: { color: P.muted, fontSize: 11.5, marginTop: 2 },
  link: { textDecorationLine: 'underline' },
});
