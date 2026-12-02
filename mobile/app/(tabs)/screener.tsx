// mobile/app/(tabs)/screener.tsx: Aktien nach Kennzahlen filtern
import { useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { fetchJson } from '../../lib/net';
import StockLogo from '../../components/StockLogo';
import PriceChange from '../../components/PriceChange';
import SideDrawer, { DrawerButton } from '../../components/SideDrawer';
import ErrorState from '../../components/ErrorState';
import Field, { fieldStyles } from '../../components/ui/Field';
import { LoadingBlock } from '../../components/ui/QuarterMark';
import { Card, SectionHeader, Segmented, Chip, Button, IconButton, EmptyState } from '../../components/ui/Controls';
import { theme, type, cardStyle, tabularStyle } from '../../lib/theme';

const BASE_URL = 'https://finclue.de';

function fmtDE(v: number, d = 1) {
  return v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtBig(v: number) {
  if (!v) return '–';
  if (v >= 1e12) return `${fmtDE(v / 1e12, 1)} Bio. $`;
  if (v >= 1e9) return `${fmtDE(v / 1e9, 1)} Mrd. $`;
  if (v >= 1e6) return `${fmtDE(v / 1e6, 0)} Mio. $`;
  return `${fmtDE(v, 0)} $`;
}

/** Eingaben mit Komma wie mit Punkt lesen; leer, null oder unlesbar ergibt keinen Filter */
function toNumber(v: string): number | null {
  const n = parseFloat(v.trim().replace(',', '.'));
  return isFinite(n) && n > 0 ? n : null;
}

const SECTORS = [
  'Technology', 'Healthcare', 'Financial Services', 'Consumer Cyclical',
  'Industrials', 'Communication Services', 'Energy', 'Consumer Defensive',
  'Utilities', 'Real Estate', 'Basic Materials',
];

const SECTOR_DE: Record<string, string> = {
  'Technology': 'Technologie',
  'Healthcare': 'Gesundheit',
  'Financial Services': 'Finanzen',
  'Consumer Cyclical': 'Konsum (zyklisch)',
  'Industrials': 'Industrie',
  'Communication Services': 'Kommunikation',
  'Energy': 'Energie',
  'Consumer Defensive': 'Konsum (defensiv)',
  'Utilities': 'Versorger',
  'Real Estate': 'Immobilien',
  'Basic Materials': 'Rohstoffe',
};

type SortKey = 'marketCap' | 'changesPercentage' | 'pe' | 'dividendYield';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'marketCap', label: 'Börsenwert' },
  { key: 'changesPercentage', label: 'Heute' },
  { key: 'pe', label: 'KGV' },
  { key: 'dividendYield', label: 'Dividende' },
];

type ScreenerParams = Record<string, string | undefined>;

// Vorlagen. Der Text sagt, was die Vorlage wirklich filtert.
interface Preset {
  key: string;
  label: string;
  desc: string;
  params: { sector?: string; marketCapMoreThan?: string; dividendMoreThan?: string; limit: string };
  sort?: SortKey;
}

const PRESETS: Preset[] = [
  { key: 'tech', label: 'Große Tech-Werte', desc: 'Technologie ab 10 Mrd. $', params: { sector: 'Technology', marketCapMoreThan: '10000000000', limit: '30' } },
  { key: 'dividend', label: 'Dividenden', desc: 'Rendite ab 3 %', params: { dividendMoreThan: '3', limit: '30' }, sort: 'dividendYield' },
  { key: 'movers', label: 'Tagesgewinner', desc: '50 größte Werte, stärkste zuerst', params: { marketCapMoreThan: '1000000000', limit: '50' }, sort: 'changesPercentage' },
  { key: 'financials', label: 'Finanzen', desc: 'Sektor Finanzen', params: { sector: 'Financial Services', limit: '30' } },
  { key: 'health', label: 'Gesundheit', desc: 'Sektor Gesundheit', params: { sector: 'Healthcare', limit: '30' } },
  { key: 'energy', label: 'Energie', desc: 'Sektor Energie', params: { sector: 'Energy', limit: '30' } },
];

export default function ScreenerScreen() {
  const [showDrawer, setShowDrawer] = useState(false);
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('marketCap');
  const [sortAsc, setSortAsc] = useState(false);
  const [showFilters, setShowFilters] = useState(true);
  const [activePreset, setActivePreset] = useState<string | null>(null);

  // Filter
  const [sector, setSector] = useState('');
  const [minMarketCap, setMinMarketCap] = useState('');
  const [maxPE, setMaxPE] = useState('');
  const [minDiv, setMinDiv] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');

  // Letzte Suche, damit "Erneut versuchen" genau sie wiederholt
  const lastRun = useRef<{ params: ScreenerParams; peMax: number | null } | null>(null);

  async function execute(params: ScreenerParams, peMax: number | null) {
    lastRun.current = { params, peMax };
    setLoading(true);
    setLoadError(null);
    setHasSearched(true);
    setShowFilters(false);
    try {
      // liveQuotes: erst damit liefert der Server Tagesveränderung und KGV.
      // Ohne den Schalter stehen beide Felder fest auf 0 bzw. leer.
      // Nur US-Börsen: alle Filter und Beträge stehen in Dollar, Zweitnotierungen
      // wie MU.TO kämen sonst mit Kursen in fremder Währung in die Liste.
      const qs = [
        ...Object.entries(params),
        ['liveQuotes', 'true'] as [string, string],
        ['exchange', 'NASDAQ,NYSE,AMEX'] as [string, string],
      ]
        .filter((e): e is [string, string] => e[1] != null)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&');
      const data = await fetchJson(`${BASE_URL}/api/screener?${qs}`, {}, 25000);
      let rows: any[] = Array.isArray(data) ? data : [];
      // Die Datenquelle des Servers kennt keinen KGV-Filter, deshalb hier
      // nach dem geladenen KGV filtern.
      if (peMax != null) {
        rows = rows.filter(r => typeof r.pe === 'number' && r.pe > 0 && r.pe <= peMax).slice(0, 50);
      }
      setResults(rows);
    } catch (e) {
      setResults([]);
      setLoadError(e);
    } finally {
      setLoading(false);
    }
  }

  function runScreener() {
    const cap = toNumber(minMarketCap);
    const div = toNumber(minDiv);
    const priceFrom = toNumber(minPrice);
    const priceTo = toNumber(maxPrice);
    const peMax = toNumber(maxPE);
    setActivePreset(null);
    execute({
      ...(sector ? { sector } : {}),
      ...(cap != null ? { marketCapMoreThan: String(cap * 1e9) } : {}),
      ...(div != null ? { dividendMoreThan: String(div) } : {}),
      ...(priceFrom != null ? { priceMoreThan: String(priceFrom) } : {}),
      ...(priceTo != null ? { priceLowerThan: String(priceTo) } : {}),
      // Mit KGV-Grenze breiter laden: der Server ergänzt das KGV nur für die
      // 100 größten Treffer.
      limit: peMax != null ? '100' : '50',
    }, peMax);
  }

  function applyPreset(preset: Preset) {
    setSector(preset.params.sector || '');
    setMinMarketCap(preset.params.marketCapMoreThan ? String(Number(preset.params.marketCapMoreThan) / 1e9) : '');
    setMaxPE('');
    setMinDiv(preset.params.dividendMoreThan || '');
    setMinPrice('');
    setMaxPrice('');
    setSortKey(preset.sort || 'marketCap');
    setSortAsc(false);
    setActivePreset(preset.key);
    execute(preset.params, null);
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc(a => !a);
    else { setSortKey(key); setSortAsc(false); }
  }

  function resetFilters() {
    setSector(''); setMinMarketCap(''); setMaxPE('');
    setMinDiv(''); setMinPrice(''); setMaxPrice('');
    setResults([]); setHasSearched(false); setShowFilters(true);
    setLoadError(null); setActivePreset(null);
    lastRun.current = null;
  }

  // Fehlende Werte stehen in jeder Richtung am Ende
  const sorted = [...results].sort((a, b) => {
    const av = a[sortKey], bv = b[sortKey];
    const aMissing = av == null || (sortKey === 'pe' && av <= 0);
    const bMissing = bv == null || (sortKey === 'pe' && bv <= 0);
    if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1;
    return sortAsc ? av - bv : bv - av;
  });

  // Der Server holt die Tageskurse mit kurzer Frist nach. Klappt das nicht,
  // stehen alle Veränderungen auf 0: dann lieber einen Strich als "+0,00 %".
  const hasLive = results.some(r => r.pe != null || (r.changesPercentage ?? 0) !== 0);

  /** Zweite Zeile: die Kennzahl, nach der gerade sortiert wird */
  function metric(stock: any): string {
    if (sortKey === 'pe') return stock.pe > 0 ? `KGV ${fmtDE(stock.pe, 1)}` : 'KGV –';
    if (sortKey === 'dividendYield') {
      return stock.dividendYield > 0 ? `Rendite ${fmtDE(stock.dividendYield * 100, 1)} %` : 'Rendite –';
    }
    return fmtBig(stock.marketCap);
  }

  const sortLabel = SORTS.find(o => o.key === sortKey)?.label ?? '';
  const metaLine = loading
    ? 'Suche läuft'
    : loadError
      ? 'Suche fehlgeschlagen'
      : hasSearched
        ? `${sorted.length} Treffer · ${sortLabel} ${sortAsc ? 'aufsteigend' : 'absteigend'}`
        : 'Vorlage wählen oder Filter setzen';

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={s.topBar}>
          <DrawerButton onPress={() => setShowDrawer(true)} />
          <IconButton
            icon={showFilters ? 'options' : 'options-outline'}
            label={showFilters ? 'Filter ausblenden' : 'Filter einblenden'}
            onPress={() => setShowFilters(f => !f)}
          />
        </View>

        <View style={s.hello}>
          <Text style={s.title}>Screener</Text>
          <Text style={s.meta}>{metaLine}</Text>
        </View>

        {/* ── Vorlagen ────────────────────────────────── */}
        <View style={s.sectionHead}>
          <SectionHeader title="Vorlagen" />
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.presets}
          keyboardShouldPersistTaps="handled"
        >
          {PRESETS.map(p => {
            const active = activePreset === p.key;
            return (
              <TouchableOpacity
                key={p.key}
                style={[s.preset, active && s.presetActive]}
                onPress={() => applyPreset(p)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={s.presetLabel} numberOfLines={1}>{p.label}</Text>
                <Text style={s.presetDesc} numberOfLines={1}>{p.desc}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* ── Filter ──────────────────────────────────── */}
        {showFilters && (
          <View style={s.section}>
            <SectionHeader title="Filter" />
            <Card padded>
              <Text style={fieldStyles.label}>Sektor</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={s.sectorScroll}
                contentContainerStyle={s.sectorRow}
                keyboardShouldPersistTaps="handled"
              >
                <Chip label="Alle" active={sector === ''} onPress={() => setSector('')} />
                {SECTORS.map(sec => (
                  <Chip
                    key={sec}
                    label={SECTOR_DE[sec] || sec}
                    active={sector === sec}
                    onPress={() => setSector(sector === sec ? '' : sec)}
                  />
                ))}
              </ScrollView>

              <View style={s.fields}>
                <Field
                  label="Börsenwert ab (Mrd. $)"
                  placeholder="z. B. 10"
                  value={minMarketCap}
                  onChangeText={setMinMarketCap}
                  keyboardType="decimal-pad"
                  mono
                />
                <View style={s.fieldRow}>
                  <Field
                    containerStyle={s.fieldHalf}
                    label="KGV bis"
                    placeholder="z. B. 25"
                    value={maxPE}
                    onChangeText={setMaxPE}
                    keyboardType="decimal-pad"
                    mono
                  />
                  <Field
                    containerStyle={s.fieldHalf}
                    label="Dividende ab (%)"
                    placeholder="z. B. 2"
                    value={minDiv}
                    onChangeText={setMinDiv}
                    keyboardType="decimal-pad"
                    mono
                  />
                </View>
                <View style={s.fieldRow}>
                  <Field
                    containerStyle={s.fieldHalf}
                    label="Kurs ab ($)"
                    placeholder="Min."
                    value={minPrice}
                    onChangeText={setMinPrice}
                    keyboardType="decimal-pad"
                    mono
                  />
                  <Field
                    containerStyle={s.fieldHalf}
                    label="Kurs bis ($)"
                    placeholder="Max."
                    value={maxPrice}
                    onChangeText={setMaxPrice}
                    keyboardType="decimal-pad"
                    mono
                  />
                </View>
              </View>

              <View style={s.filterBtns}>
                <Button label="Zurücksetzen" variant="secondary" onPress={resetFilters} style={{ flex: 1 }} />
                <Button label="Suchen" icon="search" onPress={runScreener} style={{ flex: 1.4 }} />
              </View>
            </Card>
          </View>
        )}

        {/* ── Ergebnisse ──────────────────────────────── */}
        {loading ? (
          <LoadingBlock label="Suche läuft" />
        ) : loadError ? (
          <ErrorState
            error={loadError}
            onRetry={() => { if (lastRun.current) execute(lastRun.current.params, lastRun.current.peMax); }}
          />
        ) : hasSearched && sorted.length === 0 ? (
          <EmptyState
            title="Keine Treffer"
            text="Zu diesen Filtern passt keine Aktie. Lockere eine Grenze und suche erneut."
            action={showFilters ? undefined : 'Filter ändern'}
            onAction={showFilters ? undefined : () => setShowFilters(true)}
            mark={2}
          />
        ) : sorted.length > 0 ? (
          <View style={s.section}>
            <SectionHeader title="Ergebnisse" meta={`${sorted.length} Treffer`} />
            <View style={s.sortBar}>
              <Segmented<SortKey>
                scroll
                options={SORTS}
                value={sortKey}
                onChange={toggleSort}
                style={{ flexShrink: 1 }}
              />
              <TouchableOpacity
                style={s.sortDir}
                onPress={() => setSortAsc(a => !a)}
                activeOpacity={0.7}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={sortAsc ? 'Aufsteigend sortiert, umkehren' : 'Absteigend sortiert, umkehren'}
              >
                <Ionicons name={sortAsc ? 'arrow-up' : 'arrow-down'} size={15} color={theme.text.primary} />
              </TouchableOpacity>
            </View>

            <Card>
              {sorted.map((stock, i) => (
                <TouchableOpacity
                  key={`${stock.symbol}-${i}`}
                  style={[s.row, i > 0 && s.rowBorder]}
                  onPress={() => router.push(`/stock/${stock.symbol}`)}
                  activeOpacity={0.7}
                >
                  <StockLogo ticker={stock.symbol} size={34} borderRadius={9} />
                  <View style={s.rowInfo}>
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {(stock.companyName || '').replace(/[,.]?\s*\b(Inc\.?|Corp\.?|Corporation|Ltd\.?|plc)$/i, '').trim() || stock.symbol}
                    </Text>
                    <Text style={s.rowMeta} numberOfLines={1}>{stock.symbol} · {metric(stock)}</Text>
                  </View>
                  <View style={s.rowRight}>
                    <Text style={s.rowPrice}>{stock.price != null ? `${fmtDE(stock.price, 2)} $` : '–'}</Text>
                    {hasLive
                      ? <PriceChange value={stock.changesPercentage ?? 0} small />
                      : <Text style={s.rowDash}>–</Text>}
                  </View>
                </TouchableOpacity>
              ))}
            </Card>
          </View>
        ) : (
          <EmptyState
            title="Noch keine Suche"
            text="Wähle oben eine Vorlage oder setze eigene Filter und tippe auf Suchen."
          />
        )}

        <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm },
  hello: { paddingHorizontal: theme.space.xl, paddingTop: 18, paddingBottom: 20 },
  title: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.text.primary },
  meta: { ...type.meta, fontSize: 11.5, marginTop: 10 },

  section: { paddingHorizontal: theme.space.lg, marginBottom: 26 },
  sectionHead: { paddingHorizontal: theme.space.lg },

  presets: { paddingHorizontal: theme.space.lg, gap: 8, paddingBottom: 26 },
  preset: { ...cardStyle, paddingHorizontal: 14, paddingVertical: 11, minWidth: 132, gap: 3 },
  presetActive: { backgroundColor: theme.bg.cardElevated, borderColor: theme.border.strong },
  presetLabel: { ...type.h3, fontSize: 14 },
  presetDesc: { color: theme.text.tertiary, fontSize: 11.5 },

  sectorScroll: { marginHorizontal: -theme.space.lg, marginBottom: 16 },
  sectorRow: { paddingHorizontal: theme.space.lg, gap: 6 },
  fields: { gap: 14 },
  fieldRow: { flexDirection: 'row', gap: 10 },
  fieldHalf: { flex: 1, minWidth: 0 },
  filterBtns: { flexDirection: 'row', gap: 10, marginTop: 18 },

  sortBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  sortDir: { width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: theme.border.default, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  rowInfo: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  rowMeta: { ...type.meta, fontSize: 11.5 },
  rowRight: { alignItems: 'flex-end', gap: 2 },
  rowPrice: { color: theme.text.primary, fontSize: 13, fontWeight: theme.weight.medium, ...tabularStyle },
  rowDash: { color: theme.text.muted, fontSize: theme.font.bodySm, ...tabularStyle },
});
