import { useState, useCallback, useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, LayoutChangeEvent } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import StockLogo from '../../components/StockLogo';
import InvestorAvatar from '../../components/InvestorAvatar';
import SideDrawer, { DrawerButton } from '../../components/SideDrawer';
import ErrorState from '../../components/ErrorState';
import Skyline from '../../components/ui/Skyline';
import QuarterMark, { LoadingBlock } from '../../components/ui/QuarterMark';
import { Card, SectionHeader, Segmented } from '../../components/ui/Controls';
import { loadInvestors, investorDisplayName, useInvestorDirectory, InvestorInfo } from '../../lib/investors';
import { theme, tabularStyle, type } from '../../lib/theme';

const BASE_URL = 'https://finclue.de';

function fmtDE(val: number, decimals = 1): string {
  return val.toLocaleString('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function formatValue(val: number) {
  if (!val) return '–';
  if (val >= 1e9) return `${fmtDE(val / 1e9, 1)} Mrd. $`;
  if (val >= 1e6) return `${fmtDE(val / 1e6, 0)} Mio. $`;
  return `${fmtDE(val, 0)} $`;
}

function shortCompany(name?: string) {
  return (name || '').replace(/[,.]?\s*\b(INC|CORP|CORPORATION|CO|LTD|PLC|COM|HOLDINGS?|GROUP|CLASS [A-Z]|CL [A-Z])\b\.?/gi, '').replace(/\s+/g, ' ').trim();
}

const TRADE_LABEL: Record<string, string> = { ADD: 'Aufgestockt', NEW: 'Neu gekauft', REDUCE: 'Reduziert', SOLD: 'Verkauft' };

interface Trade {
  investor: string;
  investorName: string;
  type: 'ADD' | 'NEW' | 'REDUCE' | 'SOLD';
  ticker: string;
  name: string;
  value: number;
  dollarChange: number;
  percentChange: number;
  quarterKey: string;
  dollarChangeFormatted: string;
  valueFormatted: string;
  percentChangeFormatted: string;
}

interface InsightItem { ticker: string; name: string; count?: number; value?: number; investor?: string; }
interface Insights {
  topBuys: InsightItem[];
  topOwned: InsightItem[];
  quartersAnalyzed: string[];
}

type View2 = 'superinvestors' | 'kongress';
type TradeFilter = 'all' | 'buy' | 'sell';
type Ranking = 'buys' | 'owned';

export default function InvestorsScreen() {
  const [showDrawer, setShowDrawer] = useState(false);
  const [search, setSearch] = useState('');
  const [insights, setInsights] = useState<Insights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [ranking, setRanking] = useState<Ranking>('buys');

  const [trades, setTrades] = useState<Trade[]>([]);
  const [tradesLoading, setTradesLoading] = useState(true);
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('all');

  const [investors, setInvestors] = useState<InvestorInfo[]>([]);
  const [investorsLoading, setInvestorsLoading] = useState(true);
  const [investorsError, setInvestorsError] = useState<unknown>(null);
  const [showAllInvestors, setShowAllInvestors] = useState(false);

  const [view, setView] = useState<View2>('superinvestors');
  const [politicianTopBuys, setPoliticianTopBuys] = useState<any[]>([]);
  const [politicianTrades, setPoliticianTrades] = useState<any[]>([]);
  const [politicianLoading, setPoliticianLoading] = useState(true);

  const [stageW, setStageW] = useState(0);
  const investorDir = useInvestorDirectory();

  useFocusEffect(useCallback(() => {
    if (!insights) loadInsights();
    if (trades.length === 0) loadTrades();
    if (investors.length === 0) loadInvestorList();
    if (politicianTopBuys.length === 0) loadPoliticians();
  }, []));

  async function loadPoliticians() {
    try {
      const [topRes, tradesRes] = await Promise.all([
        fetch(`${BASE_URL}/api/politicians/top-buys?limit=10`),
        fetch(`${BASE_URL}/api/politicians?limit=20`),
      ]);
      if (topRes.ok) {
        const d = await topRes.json();
        setPoliticianTopBuys(d.topBuys || []);
      }
      if (tradesRes.ok) {
        const d = await tradesRes.json();
        setPoliticianTrades(d.trades || []);
      }
    } catch { /* silent */ }
    finally { setPoliticianLoading(false); }
  }

  async function loadInvestorList(force = false) {
    try {
      setInvestorsError(null);
      setInvestors(await loadInvestors(force));
    } catch (e) { setInvestorsError(e); }
    finally { setInvestorsLoading(false); }
  }

  async function loadInsights() {
    try {
      const res = await fetch(`${BASE_URL}/api/insights`);
      if (res.ok) setInsights(await res.json());
    } catch { /* silent */ }
    finally { setInsightsLoading(false); }
  }

  async function loadTrades() {
    setTradesLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/guru-trades`);
      if (res.ok) {
        const data = await res.json();
        setTrades(data.trades || []);
      }
    } catch { /* silent */ }
    finally { setTradesLoading(false); }
  }

  const filtered = useMemo(() => investors
    .filter(i => {
      if (!search) return true;
      const q = search.toLowerCase();
      return i.name.toLowerCase().includes(q)
        || (i.subtitle || '').toLowerCase().includes(q)
        || i.slug.toLowerCase().includes(q);
    })
    .sort((a, b) => (b.totalValue || 0) - (a.totalValue || 0)), [investors, search]);
  const shownInvestors = search || showAllInvestors ? filtered : filtered.slice(0, 12);

  const rankingItems: InsightItem[] = insights
    ? (ranking === 'buys' ? insights.topBuys : insights.topOwned).slice(0, 8)
    : [];

  // Stadt der Übereinstimmung: je mehr Investoren eine Aktie halten, desto höher der Turm
  const consensusTowers = useMemo(
    () => (insights?.topOwned || []).slice(0, 19).map(i => ({ label: i.ticker, weight: i.count || 0 })),
    [insights],
  );

  const filteredTrades = trades.filter(t => {
    if (tradeFilter === 'buy') return t.type === 'ADD' || t.type === 'NEW';
    if (tradeFilter === 'sell') return t.type === 'REDUCE' || t.type === 'SOLD';
    return true;
  }).slice(0, 12);

  const onStage = (e: LayoutChangeEvent) => setStageW(Math.round(e.nativeEvent.layout.width));

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={s.topBar}>
          <DrawerButton onPress={() => setShowDrawer(true)} />
        </View>

        <View style={s.hello}>
          <Text style={s.title}>
            Sieh, was die{'\n'}Profis kaufen.
          </Text>
          <Text style={s.subtitle}>
            {investors.length > 0 ? `${investors.length} Investoren` : 'Superinvestoren'} · 13F-Meldungen der SEC
          </Text>
        </View>

        <View style={{ paddingHorizontal: theme.space.lg, marginBottom: 22 }}>
          <Segmented<View2>
            stretch
            options={[{ key: 'superinvestors', label: 'Superinvestoren' }, { key: 'kongress', label: 'US-Kongress' }]}
            value={view}
            onChange={setView}
          />
        </View>

        {/* ── US-Kongress ─────────────────────────────── */}
        {view === 'kongress' && (
          <>
            <View style={s.section}>
              <SectionHeader title="Am häufigsten gekauft" />
              {politicianLoading ? (
                <LoadingBlock compact />
              ) : politicianTopBuys.length === 0 ? (
                <Text style={s.emptyText}>Gerade keine Daten verfügbar.</Text>
              ) : (
                <Card>
                  {politicianTopBuys.map((t: any, i: number) => (
                    <TouchableOpacity key={t.ticker} style={[s.row, i > 0 && s.rowBorder]} onPress={() => router.push(`/stock/${t.ticker}`)} activeOpacity={0.7}>
                      <StockLogo ticker={t.ticker} size={34} borderRadius={9} />
                      <View style={s.rowInfo}>
                        <Text style={s.rowTitle} numberOfLines={1}>{t.companyName || t.ticker}</Text>
                        <Text style={s.rowMeta} numberOfLines={1}>
                          {t.ticker} · {t.politicianCount} Politiker · {t.transactionCount} {t.transactionCount === 1 ? 'Kauf' : 'Käufe'}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.rowValue}>
                          {t.totalValueMax >= 1_000_000
                            ? `${fmtDE(t.totalValueMax / 1_000_000, 1)} Mio. $`
                            : `${fmtDE(t.totalValueMax / 1_000, 0)} Tsd. $`}
                        </Text>
                        <Text style={s.rowHint}>bis zu</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </Card>
              )}
            </View>

            {politicianTrades.length > 0 && (
              <View style={s.section}>
                <SectionHeader title="Letzte Meldungen" />
                <Card>
                  {politicianTrades.slice(0, 15).map((t: any, i: number) => {
                    const isBuy = (t.type || '').toLowerCase() === 'purchase';
                    const color = isBuy ? theme.accent.positive : theme.accent.negative;
                    const date = t.transactionDate ? new Date(t.transactionDate).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
                    return (
                      <TouchableOpacity
                        key={`${t.representative}-${t.ticker}-${i}`}
                        style={[s.row, i > 0 && s.rowBorder]}
                        onPress={() => t.ticker && router.push(`/stock/${t.ticker}`)}
                        activeOpacity={0.7}
                      >
                        <StockLogo ticker={t.ticker || '?'} size={34} borderRadius={9} />
                        <View style={s.rowInfo}>
                          <Text style={s.rowTitle} numberOfLines={1}>{t.representative}</Text>
                          <Text style={s.rowMeta} numberOfLines={1}>
                            <Text style={{ color }}>{isBuy ? 'Kauf' : 'Verkauf'}</Text>{'  '}{t.ticker || '–'}{t.state ? ` · ${t.state}` : ''}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={s.rowValueSmall}>{(t.amount || '').replace(/\$/g, '').replace(' - ', ' bis ')} $</Text>
                          <Text style={s.rowHint}>{date}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </Card>
              </View>
            )}
          </>
        )}

        {/* ── Superinvestoren ─────────────────────────── */}
        {view === 'superinvestors' && (
          <>
            {/* Stadt der Übereinstimmung auf Papier */}
            {consensusTowers.length > 0 && (
              <View style={s.section}>
                <View style={s.paper}>
                  <View style={s.paperHead}>
                    <QuarterMark filled={3} size={14} light />
                    <Text style={s.paperTitle}>Wo sich die Profis einig sind</Text>
                  </View>
                  <Text style={s.paperSub}>Die meistgehaltenen Aktien. Je mehr Investoren, desto höher der Turm.</Text>
                  <View onLayout={onStage} style={{ marginTop: 6 }}>
                    {stageW > 0 ? (
                      <Skyline towers={consensusTowers} width={stageW} height={220} variant="paper" mode="count" labels={3} legend />
                    ) : <View style={{ height: 220 }} />}
                  </View>
                </View>
              </View>
            )}

            {/* Aktivität */}
            <View style={s.section}>
              <SectionHeader title="Aktivität" />
              <Segmented<TradeFilter>
                options={[{ key: 'all', label: 'Alle' }, { key: 'buy', label: 'Käufe' }, { key: 'sell', label: 'Verkäufe' }]}
                value={tradeFilter}
                onChange={setTradeFilter}
                style={{ marginBottom: 10 }}
              />
              {tradesLoading ? (
                <LoadingBlock compact />
              ) : filteredTrades.length === 0 ? (
                <Text style={s.emptyText}>Keine Bewegungen in dieser Auswahl.</Text>
              ) : (
                <Card>
                  {filteredTrades.map((trade, i) => {
                    const buy = trade.type === 'ADD' || trade.type === 'NEW';
                    const color = buy ? theme.accent.positive : theme.accent.negative;
                    const name = investorDisplayName(investorDir, trade.investor, trade.investorName);
                    return (
                      <TouchableOpacity
                        key={`${trade.investor}-${trade.ticker}-${i}`}
                        style={[s.row, i > 0 && s.rowBorder]}
                        onPress={() => router.push(`/stock/${trade.ticker}`)}
                        activeOpacity={0.7}
                      >
                        <InvestorAvatar slug={trade.investor} name={name} size={36} />
                        <View style={s.rowInfo}>
                          <Text style={s.rowTitle} numberOfLines={1}>{name}</Text>
                          <Text style={s.rowMeta} numberOfLines={1}>
                            <Text style={{ color }}>{TRADE_LABEL[trade.type]}</Text>{'  '}{trade.ticker}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 2 }}>
                          <Text style={s.rowValue}>{trade.dollarChangeFormatted}</Text>
                          {trade.type !== 'NEW' && trade.percentChange ? (
                            <Text style={[s.rowPct, { color }]}>{Math.abs(trade.percentChange) > 1000 ? 'vervielfacht' : `${buy ? '+' : '−'}${fmtDE(Math.abs(trade.percentChange), 0)} %`}</Text>
                          ) : null}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </Card>
              )}
            </View>

            {/* Rangliste */}
            <View style={s.section}>
              <SectionHeader title="Rangliste" />
              <Segmented<Ranking>
                options={[{ key: 'buys', label: 'Meistgekauft' }, { key: 'owned', label: 'Meistgehalten' }]}
                value={ranking}
                onChange={setRanking}
                style={{ marginBottom: 10 }}
              />
              {insightsLoading ? (
                <LoadingBlock compact />
              ) : (
                <Card>
                  {rankingItems.map((item, i) => (
                    <TouchableOpacity
                      key={`${item.ticker}-${i}`}
                      style={[s.row, i > 0 && s.rowBorder]}
                      onPress={() => router.push(`/stock/${item.ticker}`)}
                      activeOpacity={0.7}
                    >
                      <Text style={s.rank}>{i + 1}</Text>
                      <StockLogo ticker={item.ticker} size={34} borderRadius={9} />
                      <View style={s.rowInfo}>
                        <Text style={s.rowTitle} numberOfLines={1}>{shortCompany(item.name) || item.ticker}</Text>
                        <Text style={s.rowMeta} numberOfLines={1}>{item.ticker}</Text>
                      </View>
                      {item.count != null ? (
                        <Text style={s.rowValue}>{item.count} <Text style={s.rowUnit}>Investoren</Text></Text>
                      ) : null}
                    </TouchableOpacity>
                  ))}
                </Card>
              )}
            </View>

            {/* Alle Investoren */}
            <View style={s.section}>
              <SectionHeader title="Alle Investoren" meta={investors.length ? String(investors.length) : undefined} />
              <View style={s.searchBox}>
                <Ionicons name="search" size={17} color={theme.text.tertiary} />
                <TextInput
                  style={s.searchInput}
                  placeholder="Investor oder Fonds suchen …"
                  placeholderTextColor={theme.text.muted}
                  value={search}
                  onChangeText={setSearch}
                  keyboardAppearance="dark"
                  autoCorrect={false}
                  selectionColor={theme.text.primary}
                />
                {search.length > 0 && (
                  <TouchableOpacity onPress={() => setSearch('')} hitSlop={10}>
                    <Ionicons name="close-circle" size={17} color={theme.text.tertiary} />
                  </TouchableOpacity>
                )}
              </View>

              {investorsLoading ? (
                <LoadingBlock compact />
              ) : investorsError && investors.length === 0 ? (
                <ErrorState error={investorsError} compact onRetry={() => { setInvestorsLoading(true); loadInvestorList(true); }} />
              ) : filtered.length === 0 ? (
                <Text style={s.emptyText}>Kein Investor gefunden.</Text>
              ) : (
                <Card>
                  {shownInvestors.map((item, i) => (
                    <TouchableOpacity key={item.slug} style={[s.row, i > 0 && s.rowBorder]} onPress={() => router.push(`/investor/${item.slug}`)} activeOpacity={0.7}>
                      <InvestorAvatar slug={item.slug} name={item.name} size={40} />
                      <View style={s.rowInfo}>
                        <Text style={s.rowTitle} numberOfLines={1}>{item.name}</Text>
                        <Text style={s.rowSub} numberOfLines={1}>
                          {item.subtitle || `${item.positionsCount} Positionen`}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.rowValue}>{formatValue(item.totalValue)}</Text>
                        <Text style={s.rowHint}>{item.positionsCount} Pos.</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </Card>
              )}
              {!search && !showAllInvestors && filtered.length > shownInvestors.length ? (
                <TouchableOpacity style={s.moreBtn} onPress={() => setShowAllInvestors(true)} activeOpacity={0.7}>
                  <Text style={s.moreText}>Alle {filtered.length} Investoren zeigen</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </>
        )}

        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm },
  hello: { paddingHorizontal: theme.space.xl, paddingTop: 18, paddingBottom: 20 },
  title: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.text.primary },
  subtitle: { ...type.meta, fontSize: 11.5, marginTop: 10 },

  section: { paddingHorizontal: theme.space.lg, marginBottom: 26 },
  emptyText: { color: theme.text.tertiary, fontSize: theme.font.body, paddingVertical: 18, textAlign: 'center' },

  paper: { backgroundColor: theme.paper.bg, borderRadius: 14, padding: 16 },
  paperHead: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  paperTitle: { fontFamily: theme.family.display, fontSize: 17, letterSpacing: -0.3, color: theme.paper.text },
  paperSub: { color: theme.paper.secondary, fontSize: 13, lineHeight: 18, marginTop: 6 },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  rowInfo: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  rowSub: { color: theme.text.tertiary, fontSize: 12 },
  rowMeta: { ...type.meta, fontSize: 11.5 },
  rowValue: { color: theme.text.primary, fontSize: 13, fontWeight: theme.weight.medium, ...tabularStyle },
  rowValueSmall: { color: theme.text.primary, fontSize: 11.5, ...tabularStyle },
  rowUnit: { color: theme.text.tertiary, fontSize: 11.5, fontFamily: undefined, fontWeight: theme.weight.regular },
  rowPct: { fontSize: 11.5, ...tabularStyle },
  rowHint: { color: theme.text.tertiary, fontSize: 10.5, marginTop: 1 },
  rank: { ...type.meta, width: 16, textAlign: 'center' },

  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: theme.bg.card, borderWidth: 1, borderColor: theme.border.default,
    borderRadius: 12, paddingHorizontal: 14, height: 46, marginBottom: 10,
  },
  searchInput: { flex: 1, color: theme.text.primary, fontSize: 15, height: 46 },

  moreBtn: { alignItems: 'center', justifyContent: 'center', height: 44, marginTop: 10, borderRadius: 12, borderWidth: 1, borderColor: theme.border.default },
  moreText: { color: theme.text.secondary, fontSize: 13.5, fontWeight: theme.weight.medium },
});
