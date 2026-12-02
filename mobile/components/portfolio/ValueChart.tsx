import { useEffect, useState, useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { LineChart } from 'react-native-gifted-charts';
import { theme, type, tabularStyle, cardStyle, perfColor } from '../../lib/theme';
import { supabase } from '../../lib/auth';
import Spinner from '../ui/Spinner';
import { Segmented, Button } from '../ui/Controls';

const BASE_URL = 'https://finclue.de';

export type ValueRange = '1M' | '3M' | '6M' | '1J' | 'Max';
type ChartView = 'value' | 'performance';

const RANGES: ValueRange[] = ['1M', '3M', '6M', '1J', 'Max'];
const RANGE_DAYS: Record<ValueRange, number> = {
  '1M': 30, '3M': 90, '6M': 180, '1J': 365, 'Max': 5475,
};
const VIEWS: { key: ChartView; label: string }[] = [
  { key: 'value', label: 'Wert' },
  { key: 'performance', label: 'Vergleich' },
];

// Das eigene Depot ist die helle Linie, die Indizes treten zurück
const COLOR_PORTFOLIO = theme.text.primary;
const COLOR_SPY       = theme.accent.info;
const COLOR_FTSE      = theme.accent.warning;
const COLOR_MSCI      = theme.text.tertiary;

const Y_LABEL_W = 54;
const CHART_H = 160;
const MAX_POINTS = 50;

interface HistoryPoint { date: string; value: number; invested?: number; }
interface PerfPoint {
  date: string;
  portfolioPerformance: number;
  spyPerformance: number;
  msciWorldPerformance: number;
  ftseAllWorldPerformance: number;
}

interface Props {
  portfolioId: string | null;
  /** Für die Ansicht "Alle Depots": die Depots, deren Buchungen der Verlauf berücksichtigen soll */
  portfolioIds?: string[];
  holdings: Array<{ symbol: string; quantity: number; purchase_price: number }>;
  cashPosition?: number;
  defaultRange?: ValueRange;
}

function fmtDE(v: number, d = 2) {
  return Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}
/** Vorzeichen: "+" und das echte Minuszeichen */
function sign(v: number) {
  return v > 0 ? '+' : v < 0 ? '−' : '';
}
/** Kurzform für die Achse: 12 Tsd., 1,2 Mio. */
function fmtCompact(v: number): string {
  const minus = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (a >= 1e9) return `${minus}${fmtDE(a / 1e9, 1)} Mrd.`;
  if (a >= 1e6) return `${minus}${fmtDE(a / 1e6, 1)} Mio.`;
  if (a >= 1e4) return `${minus}${fmtDE(a / 1e3, 0)} Tsd.`;
  return `${minus}${fmtDE(a, 0)}`;
}
function fmtAxisDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

// Auf N Punkte ausdünnen, der letzte bleibt erhalten
function downsample<T>(arr: T[], target: number): T[] {
  if (arr.length <= target) return arr;
  const step = Math.max(1, Math.floor(arr.length / target));
  const sampled = arr.filter((_, i) => i % step === 0);
  if (sampled[sampled.length - 1] !== arr[arr.length - 1]) sampled.push(arr[arr.length - 1]);
  return sampled;
}

export default function ValueChart({ portfolioId, portfolioIds, holdings, cashPosition = 0, defaultRange = '6M' }: Props) {
  const [range, setRange] = useState<ValueRange>(defaultRange);
  const [view, setView] = useState<ChartView>('value');
  const [data, setData] = useState<HistoryPoint[]>([]);
  const [perfData, setPerfData] = useState<PerfPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [cardW, setCardW] = useState(0);

  const idsKey = portfolioIds?.join(',') ?? '';

  useEffect(() => {
    if (!holdings || holdings.length === 0) { setData([]); setPerfData([]); return; }
    let cancelled = false;

    (async () => {
      try {
        setLoading(true);
        setError(false);
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;

        const res = await fetch(`${BASE_URL}/api/portfolio-history`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            portfolioId,
            // Ohne Depot-Angabe rechnet der Server nur mit den heutigen
            // Positionen statt mit den echten Buchungen.
            ...(!portfolioId && portfolioIds?.length ? { portfolioIds } : {}),
            holdings: holdings.map(h => ({ symbol: h.symbol, quantity: h.quantity, purchase_price: h.purchase_price })),
            cashPosition,
            days: RANGE_DAYS[range],
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        setData(Array.isArray(json.data) ? json.data : []);
        setPerfData(Array.isArray(json.performanceData) ? json.performanceData : []);
      } catch (e) {
        console.error(e);
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [portfolioId, idsKey, range, holdings.length, cashPosition, attempt]);

  // ── Wert: eine Linie ──
  const valueSampled = useMemo(() => downsample(data, MAX_POINTS), [data]);
  const valueChartData = useMemo(() => valueSampled.map(p => ({ value: p.value })), [valueSampled]);

  // Gewinn im Zeitraum: Veränderung von Wert minus Kapital. Die reine
  // Wertdifferenz zählte jede Einzahlung und jeden Nachkauf als Gewinn.
  const firstPoint = data[0];
  const lastPoint = data[data.length - 1];
  const gainOf = (p?: HistoryPoint) => (p ? p.value - (p.invested ?? 0) : 0);
  const change = gainOf(lastPoint) - gainOf(firstPoint);
  // Prozent: zeitgewichtete Rendite des Servers, wie im Vergleich und im Web
  const twr = perfData[perfData.length - 1]?.portfolioPerformance;
  const changePct = typeof twr === 'number'
    ? twr
    : (firstPoint?.value ?? 0) > 0 ? (change / firstPoint.value) * 100 : 0;

  // Achse an den Verlauf anpassen statt bei 0 zu beginnen: sonst klebt die
  // Linie am oberen Rand und Schwankungen sind nicht zu erkennen.
  const valueAxis = useMemo(() => {
    const vals = valueChartData.map(p => p.value);
    if (vals.length < 2) return { offset: 0, max: undefined as number | undefined };
    const vMin = Math.min(...vals);
    const vMax = Math.max(...vals);
    const range = Math.max(vMax - vMin, Math.abs(vMax) * 0.02, 1);
    const step = Math.pow(10, Math.floor(Math.log10(range)));
    const offset = Math.max(0, Math.floor((vMin - range * 0.25) / step) * step);
    const top = Math.ceil((vMax + range * 0.1) / step) * step;
    return { offset, max: top - offset };
  }, [valueChartData]);

  // ── Vergleich: Depot gegen drei Indizes ──
  const perfSampled = useMemo(() => downsample(perfData, MAX_POINTS), [perfData]);
  const perfChartData = useMemo(() => {
    if (!perfSampled.length) return { portfolio: [], spy: [], msci: [], ftse: [], minV: 0, maxV: 0 };
    const portfolio = perfSampled.map(p => ({ value: p.portfolioPerformance }));
    const spy       = perfSampled.map(p => ({ value: p.spyPerformance }));
    const msci      = perfSampled.map(p => ({ value: p.msciWorldPerformance }));
    const ftse      = perfSampled.map(p => ({ value: p.ftseAllWorldPerformance }));
    const allVals = [
      ...portfolio.map(p => p.value),
      ...spy.map(p => p.value),
      ...msci.map(p => p.value),
      ...ftse.map(p => p.value),
    ];
    const minV = Math.min(0, ...allVals);
    const maxV = Math.max(0, ...allVals);
    return { portfolio, spy, msci, ftse, minV, maxV };
  }, [perfSampled]);

  const lastPerf = perfData[perfData.length - 1];

  // Datumsangaben unter dem Diagramm: Anfang, Mitte und Ende der gezeichneten Punkte
  const plotted: { date: string }[] = view === 'value' ? valueSampled : perfSampled;
  const axisDates = plotted.length >= 2
    ? [plotted[0].date, plotted[Math.floor((plotted.length - 1) / 2)].date, plotted[plotted.length - 1].date]
    : [];

  const chartW = Math.max(0, cardW - Y_LABEL_W - 14);
  const axisLabelStyle = { color: theme.text.tertiary, fontSize: 10, fontFamily: theme.family.mono };
  const hasChart = view === 'value' ? valueChartData.length >= 2 : perfChartData.portfolio.length >= 2;

  return (
    <View style={s.card} onLayout={e => setCardW(Math.round(e.nativeEvent.layout.width))}>
      {/* Kopf */}
      <View style={s.header}>
        <Text style={[type.h3, { flexShrink: 1 }]} numberOfLines={1}>
          {view === 'value' ? 'Wertentwicklung' : 'Im Vergleich'}
        </Text>
        <Segmented options={VIEWS} value={view} onChange={setView} />
      </View>

      <View style={s.figures}>
        {loading || error ? (
          <Text style={s.figureMeta}> </Text>
        ) : view === 'value' && data.length > 0 ? (
          <>
            <Text style={[s.figure, { color: perfColor(change) }]}>{sign(change)}{fmtDE(change, 0)} €</Text>
            <Text style={[s.figureSmall, { color: perfColor(change) }]}>{sign(changePct)}{fmtDE(changePct)} %</Text>
            <Text style={s.figureMeta}>Gewinn seit {fmtAxisDate(data[0].date)}</Text>
          </>
        ) : view === 'performance' && lastPerf ? (
          <>
            <Text style={[s.figure, { color: perfColor(lastPerf.portfolioPerformance) }]}>
              {sign(lastPerf.portfolioPerformance)}{fmtDE(lastPerf.portfolioPerformance)} %
            </Text>
            <Text style={s.figureMeta}>dein Depot seit {fmtAxisDate(perfData[0].date)}</Text>
          </>
        ) : (
          <Text style={s.figureMeta}> </Text>
        )}
      </View>

      {/* Diagramm */}
      <View style={s.chartArea}>
        {loading || cardW === 0 ? (
          <View style={s.stateBox}>
            {loading ? <Spinner size="small" /> : null}
          </View>
        ) : error ? (
          <View style={s.stateBox}>
            <Text style={s.stateText}>Der Verlauf konnte nicht geladen werden.</Text>
            <Button label="Erneut versuchen" variant="secondary" small onPress={() => setAttempt(a => a + 1)} style={{ marginTop: 12 }} />
          </View>
        ) : !hasChart ? (
          <View style={s.stateBox}>
            <Text style={s.stateText}>
              {view === 'value' ? 'Für diesen Zeitraum gibt es noch zu wenige Daten.' : 'Für den Vergleich gibt es noch zu wenige Daten.'}
            </Text>
          </View>
        ) : view === 'value' ? (
          <LineChart
            data={valueChartData}
            curved
            color={COLOR_PORTFOLIO}
            thickness={2}
            initialSpacing={0}
            endSpacing={0}
            spacing={chartW / Math.max(1, valueChartData.length - 1)}
            hideDataPoints
            hideRules={false}
            rulesColor={theme.border.default}
            rulesType="solid"
            noOfSections={3}
            yAxisOffset={valueAxis.offset}
            maxValue={valueAxis.max}
            yAxisColor="transparent"
            xAxisColor={theme.border.default}
            yAxisTextStyle={axisLabelStyle}
            yAxisLabelWidth={Y_LABEL_W}
            formatYLabel={(v) => fmtCompact(parseFloat(v))}
            hideYAxisText={false}
            backgroundColor="transparent"
            width={chartW}
            height={CHART_H}
            adjustToWidth
          />
        ) : (
          <LineChart
            data={perfChartData.portfolio}
            data2={perfChartData.spy}
            data3={perfChartData.msci}
            data4={perfChartData.ftse}
            curved
            color1={COLOR_PORTFOLIO}
            color2={COLOR_SPY}
            color3={COLOR_MSCI}
            color4={COLOR_FTSE}
            thickness1={2.5}
            thickness2={1.5}
            thickness3={1.5}
            thickness4={1.5}
            hideDataPoints
            hideDataPoints1
            hideDataPoints2
            hideDataPoints3
            hideDataPoints4
            initialSpacing={0}
            endSpacing={0}
            spacing={chartW / Math.max(1, perfChartData.portfolio.length - 1)}
            hideRules={false}
            rulesColor={theme.border.default}
            rulesType="solid"
            noOfSections={4}
            yAxisColor="transparent"
            xAxisColor={theme.border.default}
            yAxisTextStyle={axisLabelStyle}
            yAxisLabelWidth={Y_LABEL_W}
            yAxisLabelSuffix=" %"
            formatYLabel={(v) => { const n = parseFloat(v); return `${n < 0 ? '−' : ''}${fmtDE(n, 0)}`; }}
            hideYAxisText={false}
            backgroundColor="transparent"
            width={chartW}
            height={CHART_H}
            adjustToWidth
            maxValue={Math.max(5, perfChartData.maxV * 1.1)}
            mostNegativeValue={Math.min(0, perfChartData.minV * 1.1)}
          />
        )}

        {/* Zeitachse */}
        {!loading && !error && hasChart && axisDates.length === 3 && (
          <View style={[s.xAxis, { marginLeft: Y_LABEL_W }]}>
            {axisDates.map((d, i) => <Text key={i} style={s.axisText}>{fmtAxisDate(d)}</Text>)}
          </View>
        )}
      </View>

      {/* Legende (nur im Vergleich) */}
      {view === 'performance' && !loading && !error && lastPerf && (
        <View style={s.legend}>
          <LegendItem color={COLOR_PORTFOLIO} label="Dein Depot" value={lastPerf.portfolioPerformance} />
          <LegendItem color={COLOR_SPY} label="S&P 500" value={lastPerf.spyPerformance} />
          <LegendItem color={COLOR_MSCI} label="MSCI World" value={lastPerf.msciWorldPerformance} />
          <LegendItem color={COLOR_FTSE} label="FTSE All-World" value={lastPerf.ftseAllWorldPerformance} />
        </View>
      )}

      {/* Zeitraum */}
      <View style={s.rangeRow}>
        <Segmented mono stretch options={RANGES.map(r => ({ key: r, label: r }))} value={range} onChange={setRange} />
      </View>
    </View>
  );
}

function LegendItem({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <View style={s.legendItem}>
      <View style={[s.legendMark, { backgroundColor: color }]} />
      <Text style={s.legendLabel} numberOfLines={1}>{label}</Text>
      <Text style={[s.legendValue, { color: perfColor(value, theme.text.secondary) }]}>
        {sign(value)}{fmtDE(value, 1)} %
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { ...cardStyle, overflow: 'hidden' },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12,
    paddingHorizontal: 16, paddingTop: 14,
  },
  figures: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 9, paddingHorizontal: 16, paddingTop: 10, minHeight: 36 },
  figure: { fontSize: 19, fontWeight: theme.weight.medium, letterSpacing: -0.4, ...tabularStyle },
  figureSmall: { fontSize: 12.5, fontWeight: theme.weight.medium, ...tabularStyle },
  figureMeta: { ...type.meta },

  chartArea: { paddingTop: 10, paddingBottom: 10, paddingRight: 8 },
  stateBox: { height: CHART_H + 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  stateText: { color: theme.text.tertiary, fontSize: 13, lineHeight: 19, textAlign: 'center' },

  xAxis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6, paddingRight: 6 },
  axisText: { color: theme.text.tertiary, fontSize: 10, fontFamily: theme.family.mono },

  legend: {
    flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 9,
    paddingHorizontal: 16, paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7, flexBasis: '45%', flexGrow: 1, minWidth: 0 },
  legendMark: { width: 10, height: 3, borderRadius: 1 },
  legendLabel: { ...type.meta, flex: 1, color: theme.text.secondary },
  legendValue: { fontSize: 11, ...tabularStyle },

  rangeRow: {
    paddingHorizontal: 12, paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default,
  },
});
