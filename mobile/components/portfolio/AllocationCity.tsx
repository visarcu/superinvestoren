import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, LayoutChangeEvent } from 'react-native';
import { router } from 'expo-router';
import Skyline from '../ui/Skyline';
import { theme, tabularStyle, type, cardStyle } from '../../lib/theme';

interface Holding {
  symbol: string;
  displayName?: string;
  name?: string;
  currentValue: number;
}

interface Props {
  holdings: Holding[];
  totalValue: number;
}

function fmtDE(v: number, d = 1) {
  return v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}

const LIST_MAX = 8;

/**
 * Allokation als Stadt statt als Ring: das eigene Depot als Skyline, darunter
 * die Positionen mit Balken. Entspricht der Allokations-Karte im Depot auf
 * finclue.de (PortfolioAllocation).
 */
export default function AllocationCity({ holdings, totalValue }: Props) {
  const [width, setWidth] = useState(0);
  const [showAll, setShowAll] = useState(false);

  const sorted = useMemo(
    () => [...holdings].filter(h => h.currentValue > 0).sort((a, b) => b.currentValue - a.currentValue),
    [holdings],
  );
  const total = useMemo(() => sorted.reduce((s, h) => s + h.currentValue, 0), [sorted]);
  const towers = useMemo(
    () => sorted.map(h => ({ label: h.symbol.replace(/\.[A-Z]{1,3}$/, ''), weight: total > 0 ? (h.currentValue / total) * 100 : 0 })),
    [sorted, total],
  );

  if (sorted.length === 0) return null;

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const list = showAll ? sorted : sorted.slice(0, LIST_MAX);
  const maxPct = total > 0 ? (sorted[0].currentValue / total) * 100 : 0;

  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={type.h3}>Allokation</Text>
        <Text style={s.count}>{sorted.length} {sorted.length === 1 ? 'Position' : 'Positionen'}</Text>
      </View>

      <View style={s.stage} onLayout={onLayout}>
        {width > 0 ? <Skyline towers={towers} width={width} height={210} variant="night" labels={3} legend /> : <View style={{ height: 210 }} />}
      </View>

      <View style={s.list}>
        {list.map((h, i) => {
          const pct = total > 0 ? (h.currentValue / total) * 100 : 0;
          return (
            <TouchableOpacity key={h.symbol} style={[s.row, i > 0 && s.rowBorder]} activeOpacity={0.6} onPress={() => router.push(`/stock/${h.symbol}`)}>
              <View style={s.rowTop}>
                <Text style={s.name} numberOfLines={1}>
                  {h.displayName || h.name || h.symbol}
                  {/* Kürzel dazu: zwei Gattungen derselben Firma (GOOGL, GOOG) sähen sonst gleich aus */}
                  {(h.displayName || h.name) && (h.displayName || h.name) !== h.symbol ? <Text style={s.ticker}>{`  ${h.symbol}`}</Text> : null}
                </Text>
                <Text style={s.pct}>{fmtDE(pct)} %</Text>
              </View>
              <View style={s.track}>
                <View style={[s.fill, { width: `${maxPct > 0 ? Math.max(1.5, (pct / maxPct) * 100) : 0}%` as any, opacity: i < 3 ? 1 : 0.5 }]} />
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      {sorted.length > LIST_MAX ? (
        <TouchableOpacity style={s.more} onPress={() => setShowAll(v => !v)} activeOpacity={0.7}>
          <Text style={s.moreText}>{showAll ? 'Weniger zeigen' : `Alle ${sorted.length} Positionen zeigen`}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { ...cardStyle, padding: 16 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  count: { ...type.meta },
  stage: { marginTop: 6, marginHorizontal: -6 },
  list: { marginTop: 14 },
  row: { paddingVertical: 9 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { color: theme.text.primary, fontSize: 13.5, fontWeight: theme.weight.medium, flex: 1 },
  ticker: { color: theme.text.tertiary, fontSize: 11, fontFamily: theme.family.mono, fontWeight: '400' },
  pct: { color: theme.text.secondary, fontSize: 12.5, ...tabularStyle },
  track: { height: 3, borderRadius: 2, backgroundColor: theme.bg.cardHover, marginTop: 7, overflow: 'hidden' },
  fill: { height: 3, borderRadius: 2, backgroundColor: theme.text.primary },
  more: { alignItems: 'center', paddingTop: 12, marginTop: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  moreText: { color: theme.text.secondary, fontSize: 13, fontWeight: theme.weight.medium },
});
