import { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput,
  RefreshControl, StyleSheet,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { searchStocks } from '../../lib/api';
import { supabase } from '../../lib/auth';
import StockRow from '../../components/StockRow';
import StockLogo from '../../components/StockLogo';
import InvestorAvatar from '../../components/InvestorAvatar';
import { useInvestorDirectory, investorDisplayName } from '../../lib/investors';
import SideDrawer, { DrawerButton } from '../../components/SideDrawer';
import ErrorState from '../../components/ErrorState';
import QuarterMark, { LoadingBlock } from '../../components/ui/QuarterMark';
import { Card, SectionHeader, IconButton } from '../../components/ui/Controls';
import { theme, tabularStyle, type } from '../../lib/theme';

const BASE = 'https://finclue.de';
const MARKET_SYMBOLS = ['SPY', 'QQQ', 'DIA', 'IWM'];
const POPULAR_SYMBOLS = ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META'];
const MARKET_NAMES: Record<string, string> = {
  SPY: 'S&P 500', QQQ: 'Nasdaq 100', DIA: 'Dow Jones', IWM: 'Russell 2000',
};

interface Sector { sector: string; sectorDE: string; change: number; changeFormatted: string; }
interface GuruTrade {
  investor: string; investorName: string;
  type: 'NEW' | 'ADD' | 'REDUCE' | 'SOLD';
  ticker: string; name: string;
  dollarChangeFormatted: string;
  percentChangeFormatted: string | null;
  quarterKey: string;
}

const TRADE_LABEL: Record<string, string> = { NEW: 'Neu gekauft', ADD: 'Aufgestockt', REDUCE: 'Reduziert', SOLD: 'Verkauft' };
const TRADE_IS_BUY: Record<string, boolean> = { NEW: true, ADD: true, REDUCE: false, SOLD: false };


// Die drei Schritte von finclue.de als Schnellzugriff, dazu die Ziele ohne eigenen Reiter
const SHORTCUTS: { label: string; route: string; mark?: number; icon?: keyof typeof Ionicons.glyphMap }[] = [
  { label: 'Superinvestoren', route: '/(tabs)/investors', mark: 1 },
  { label: 'Aktien finden', route: '/(tabs)/screener', mark: 2 },
  { label: 'Depot', route: '/(tabs)/portfolio', mark: 3 },
  { label: 'Watchlist', route: '/(tabs)/watchlist', icon: 'bookmark-outline' },
  { label: 'Kalender', route: '/(tabs)/calendar', icon: 'calendar-outline' },
];

function fmtNum(v: number, d = 2) {
  return v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtSigned(v: number) {
  return `${v >= 0 ? '+' : '−'}${fmtNum(Math.abs(v))} %`;
}

export default function DashboardScreen() {
  const [quotes, setQuotes] = useState<any[]>([]);
  const [popularQuotes, setPopularQuotes] = useState<any[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [guruTrades, setGuruTrades] = useState<GuruTrade[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [showDrawer, setShowDrawer] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [marketSummary, setMarketSummary] = useState<{ summary: string; isBullish: boolean } | null>(null);
  const [politicianTrades, setPoliticianTrades] = useState<any[]>([]);
  const investorDir = useInvestorDirectory();

  useEffect(() => {
    loadName();
    loadAll();
    loadUnreadCount();
  }, []);

  // Vorname aus dem Profil. Ohne Vornamen bleibt die Begrüßung ohne Namen,
  // statt den Teil der E-Mail vor dem @ zu zeigen.
  async function loadName() {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase.from('profiles').select('first_name').eq('user_id', user.id).maybeSingle();
      const fromProfile = (data?.first_name || '').trim();
      const fromMeta = String(user.user_metadata?.full_name || '').trim().split(' ')[0];
      setFirstName(fromProfile || fromMeta || '');
    } catch { /* Begrüßung bleibt ohne Namen */ }
  }

  async function loadUnreadCount() {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const res = await fetch(`${BASE}/api/notifications?unread=true&limit=50`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) return;
      const json = await res.json();
      setUnreadCount((json.notifications || []).length);
    } catch { /* ignore */ }
  }

  async function loadAll() {
    try {
      setLoadError(null);
      const settled = await Promise.allSettled([
        fetch(`${BASE}/api/quotes?symbols=${MARKET_SYMBOLS.join(',')}`),
        fetch(`${BASE}/api/quotes?symbols=${POPULAR_SYMBOLS.join(',')}`),
        fetch(`${BASE}/api/sector-performance`),
        fetch(`${BASE}/api/guru-trades`),
        fetch(`${BASE}/api/politicians/top-buys?limit=5`),
      ]);
      const [quotesRes, popularRes, sectorRes, guruRes, polRes] = settled;

      // Schlägt wirklich alles fehl, ist das kein "keine Daten", sondern
      // fehlende Verbindung — das muss der Screen auch sagen.
      if (settled.every(r => r.status === 'rejected')) {
        setLoadError((settled[0] as PromiseRejectedResult).reason);
        return;
      }

      let qData: any[] | null = null;
      let sData: { sectors?: Sector[] } | null = null;

      if (quotesRes.status === 'fulfilled' && quotesRes.value.ok) {
        const d = await quotesRes.value.json();
        qData = Array.isArray(d) ? d : [];
        setQuotes(qData);
      }
      if (popularRes.status === 'fulfilled' && popularRes.value.ok) {
        const d = await popularRes.value.json();
        setPopularQuotes(Array.isArray(d) ? d : []);
      }
      if (sectorRes.status === 'fulfilled' && sectorRes.value.ok) {
        sData = await sectorRes.value.json();
        setSectors(sData?.sectors || []);
      }
      if (guruRes.status === 'fulfilled' && guruRes.value.ok) {
        const d = await guruRes.value.json();
        if (d.trades?.length) setGuruTrades(d.trades.slice(0, 5));
      }
      if (polRes.status === 'fulfilled' && polRes.value.ok) {
        const d = await polRes.value.json();
        if (d.topBuys?.length) setPoliticianTrades(d.topBuys.slice(0, 5));
      }
      if (qData && sData?.sectors) loadMarketSummary(qData, sData.sectors);
    } catch (e) { console.error(e); }
    finally { setLoading(false); setRefreshing(false); }
  }

  async function loadMarketSummary(qData: any[], sectorList: Sector[]) {
    try {
      const findQ = (sym: string) => qData.find((q: any) => q.symbol === sym);
      const spy = findQ('SPY');
      const qqq = findQ('QQQ');
      const dia = findQ('DIA');

      const markets = {
        spx: { price: spy?.price || 0, changePct: spy?.changesPercentage || 0, positive: (spy?.changesPercentage || 0) >= 0 },
        ixic: { price: qqq?.price || 0, changePct: qqq?.changesPercentage || 0, positive: (qqq?.changesPercentage || 0) >= 0 },
        dji: { price: dia?.price || 0, changePct: dia?.changesPercentage || 0, positive: (dia?.changesPercentage || 0) >= 0 },
        dax: { price: 0, changePct: 0, positive: true },
      };

      const res = await fetch(`${BASE}/api/market-summary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markets, sectors: sectorList }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.summary) setMarketSummary(data);
    } catch { /* silent */ }
  }

  async function handleSearch(q: string) {
    setSearchQuery(q);
    if (q.length < 2) { setSearchResults([]); return; }
    try {
      const data = await searchStocks(q);
      setSearchResults(Array.isArray(data) ? data.slice(0, 8) : []);
    } catch { setSearchResults([]); }
  }

  const maxSectorAbs = sectors.length > 0 ? Math.max(...sectors.map(s => Math.abs(s.change))) : 1;

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
  const dateLine = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

  // Stand der Kurse: "Live" nur, wenn der letzte Kurs jünger als fünf Minuten ist
  const quoteStamp = (() => {
    const ts = quotes[0]?.timestamp;
    if (!ts) return undefined;
    const d = new Date(ts * 1000);
    const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMin < 5) return 'live';
    const day = d.toLocaleDateString('de-DE', { weekday: 'short' });
    const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return `${day} ${time}`;
  })();

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(); loadUnreadCount(); }} tintColor={theme.text.tertiary} />
        }
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Kopf ────────────────────────────────────── */}
        <View style={s.topBar}>
          <DrawerButton onPress={() => setShowDrawer(true)} />
          <IconButton
            icon={unreadCount > 0 ? 'notifications' : 'notifications-outline'}
            badge={unreadCount}
            label="Benachrichtigungen"
            onPress={() => { setUnreadCount(0); router.push('/notifications-center'); }}
          />
        </View>

        <View style={s.hello}>
          <Text style={s.helloTitle}>
            {greeting}{firstName ? ',' : '.'}
            {firstName ? <Text style={s.helloDim}>{'\n'}{firstName}.</Text> : null}
          </Text>
          <Text style={s.helloDate}>{dateLine}</Text>
        </View>

        {/* ── Suche ───────────────────────────────────── */}
        <View style={s.searchWrap}>
          <View style={s.searchBox}>
            <Ionicons name="search" size={18} color={theme.text.tertiary} style={{ marginRight: 10 }} />
            <TextInput
              style={s.searchInput}
              placeholder="Aktie oder ETF suchen …"
              placeholderTextColor={theme.text.muted}
              value={searchQuery}
              onChangeText={handleSearch}
              keyboardAppearance="dark"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              selectionColor={theme.text.primary}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => { setSearchQuery(''); setSearchResults([]); }} hitSlop={10}>
                <Ionicons name="close-circle" size={18} color={theme.text.tertiary} />
              </TouchableOpacity>
            )}
          </View>
          {searchResults.length > 0 && (
            <View style={s.searchDropdown}>
              {searchResults.map((item, i) => (
                <TouchableOpacity
                  key={item.symbol}
                  style={[s.searchItem, i > 0 && s.rowBorder]}
                  onPress={() => { setSearchQuery(''); setSearchResults([]); router.push(`/stock/${item.symbol}`); }}
                  activeOpacity={0.7}
                >
                  <StockLogo ticker={item.symbol} size={28} borderRadius={7} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.searchName} numberOfLines={1}>{item.name}</Text>
                    <Text style={s.searchSymbol} numberOfLines={1}>{item.symbol}{item.exchangeShortName ? ` · ${item.exchangeShortName}` : ''}</Text>
                  </View>
                  <Ionicons name="arrow-forward" size={14} color={theme.text.muted} />
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        {/* ── Schnellzugriff ──────────────────────────── */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.shortcuts} keyboardShouldPersistTaps="handled">
          {SHORTCUTS.map(sc => (
            <TouchableOpacity key={sc.route} style={s.shortcut} onPress={() => router.push(sc.route as any)} activeOpacity={0.7}>
              {sc.mark ? <QuarterMark filled={sc.mark} size={13} /> : <Ionicons name={sc.icon!} size={14} color={theme.text.secondary} />}
              <Text style={s.shortcutText}>{sc.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {loading ? (
          <LoadingBlock />
        ) : loadError ? (
          <ErrorState error={loadError} onRetry={() => { setLoading(true); loadAll(); }} />
        ) : (
          <>
            {/* ── Märkte ───────────────────────────── */}
            {quotes.length > 0 && (
              <View style={s.section}>
                <SectionHeader
                  title="Märkte"
                  meta={quoteStamp && quoteStamp !== 'live' ? `Stand ${quoteStamp}` : undefined}
                />
                <View style={s.marketGrid}>
                  {quotes.map(q => {
                    const ch = q.changesPercentage ?? 0;
                    const up = ch >= 0;
                    return (
                      <TouchableOpacity key={q.symbol} style={s.marketTile} activeOpacity={0.7} onPress={() => router.push(`/stock/${q.symbol}`)}>
                        <View style={s.marketTop}>
                          <Text style={s.marketName} numberOfLines={1}>{MARKET_NAMES[q.symbol] || q.name}</Text>
                          <View style={s.marketTag}>
                            {quoteStamp === 'live' ? <View style={s.liveDot} /> : null}
                            <Text style={s.marketSymbol}>{q.symbol}</Text>
                          </View>
                        </View>
                        <Text style={s.marketPrice}>{fmtNum(q.price ?? 0)}</Text>
                        <Text style={[s.marketChange, { color: up ? theme.accent.positive : theme.accent.negative }]}>{fmtSigned(ch)}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* ── Marktbericht auf Papier ───────────── */}
            {marketSummary && (
              <View style={s.section}>
                <View style={s.paperCard}>
                  <View style={s.paperHead}>
                    <QuarterMark filled={4} size={14} light />
                    <Text style={s.paperTitle}>Marktbericht</Text>
                    <View style={{ flex: 1 }} />
                    <View style={[s.trendDot, { backgroundColor: marketSummary.isBullish ? theme.paper.positive : theme.paper.negative }]} />
                    <Text style={s.paperTrend}>{marketSummary.isBullish ? 'freundlich' : 'schwächer'}</Text>
                  </View>
                  <Text style={s.paperText}>{marketSummary.summary}</Text>
                </View>
              </View>
            )}

            {/* ── Superinvestoren ──────────────────── */}
            {guruTrades.length > 0 && (
              <View style={s.section}>
                <SectionHeader title="Was die Profis tun" action="Alle" onAction={() => router.push('/(tabs)/investors')} />
                <Card>
                  {guruTrades.map((trade, i) => {
                    const buy = TRADE_IS_BUY[trade.type];
                    const color = buy ? theme.accent.positive : theme.accent.negative;
                    const name = investorDisplayName(investorDir, trade.investor, trade.investorName);
                    return (
                      <TouchableOpacity
                        key={`${trade.investor}-${trade.ticker}`}
                        style={[s.guruRow, i > 0 && s.rowBorder]}
                        onPress={() => router.push(`/stock/${trade.ticker}`)}
                        activeOpacity={0.7}
                      >
                        <InvestorAvatar slug={trade.investor} name={name} size={36} />
                        <View style={s.guruInfo}>
                          <Text style={s.guruInvestorName} numberOfLines={1}>{name}</Text>
                          <Text style={s.guruMeta} numberOfLines={1}>
                            <Text style={{ color }}>{TRADE_LABEL[trade.type]}</Text>
                            {'  '}{trade.ticker}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 2 }}>
                          <Text style={s.guruValue}>{trade.dollarChangeFormatted}</Text>
                          {trade.percentChangeFormatted && trade.type !== 'NEW' ? (
                            <Text style={[s.guruPct, { color }]}>{trade.percentChangeFormatted.replace(/\D/g, '').length > 3 ? 'vervielfacht' : `${buy ? '+' : '−'}${trade.percentChangeFormatted.replace('%', ' %')}`}</Text>
                          ) : null}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </Card>
              </View>
            )}

            {/* ── Sektoren ─────────────────────────── */}
            {sectors.length > 0 && (
              <View style={s.section}>
                <SectionHeader title="Sektoren heute" />
                <Card style={{ paddingVertical: 4 }}>
                  {sectors.map(sec => {
                    const isPos = sec.change >= 0;
                    const barWidth = maxSectorAbs > 0 ? (Math.abs(sec.change) / maxSectorAbs) * 100 : 0;
                    return (
                      <View key={sec.sector} style={s.sectorRow}>
                        <Text style={s.sectorName} numberOfLines={1}>{sec.sectorDE}</Text>
                        <View style={s.sectorBarWrap}>
                          <View style={[s.sectorBar, { width: `${Math.max(2, barWidth)}%` as any, backgroundColor: isPos ? theme.accent.positive : theme.accent.negative }]} />
                        </View>
                        <Text style={[s.sectorChange, { color: isPos ? theme.accent.positive : theme.accent.negative }]}>
                          {fmtSigned(sec.change)}
                        </Text>
                      </View>
                    );
                  })}
                </Card>
              </View>
            )}

            {/* ── Beliebte Aktien ───────────────────── */}
            {popularQuotes.length > 0 && (
              <View style={s.section}>
                <SectionHeader title="Beliebte Aktien" action="Screener" onAction={() => router.push('/(tabs)/screener')} />
                <Card>
                  {popularQuotes.map((q, i) => (
                    <View key={q.symbol} style={i > 0 ? s.rowBorder : undefined}>
                      <StockRow quote={q} onPress={() => router.push(`/stock/${q.symbol}`)} />
                    </View>
                  ))}
                </Card>
              </View>
            )}

            {/* ── Kongress ─────────────────────────── */}
            {politicianTrades.length > 0 && (
              <View style={s.section}>
                <SectionHeader title="Käufe im US-Kongress" />
                <Card>
                  {politicianTrades.map((trade: any, i: number) => (
                    <TouchableOpacity
                      key={trade.ticker}
                      style={[s.polRow, i > 0 && s.rowBorder]}
                      onPress={() => router.push(`/stock/${trade.ticker}`)}
                      activeOpacity={0.7}
                    >
                      <StockLogo ticker={trade.ticker} size={34} borderRadius={9} />
                      <View style={s.polInfo}>
                        <Text style={s.polName} numberOfLines={1}>{trade.companyName || trade.ticker}</Text>
                        <Text style={s.polSub} numberOfLines={1}>
                          {trade.ticker} · {trade.politicianCount} Politiker · {trade.transactionCount} {trade.transactionCount === 1 ? 'Kauf' : 'Käufe'}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.polValue}>
                          {trade.totalValueMax >= 1_000_000
                            ? `${fmtNum(trade.totalValueMax / 1_000_000, 1)} Mio. $`
                            : `${fmtNum(trade.totalValueMax / 1_000, 0)} Tsd. $`}
                        </Text>
                        <Text style={s.polValueLabel}>bis zu</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </Card>
              </View>
            )}
          </>
        )}

        <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm },
  hello: { paddingHorizontal: theme.space.xl, paddingTop: 18, paddingBottom: 18 },
  helloTitle: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.text.primary },
  helloDim: { color: theme.text.tertiary },
  helloDate: { ...type.meta, fontSize: 11.5, marginTop: 10 },

  searchWrap: { paddingHorizontal: theme.space.lg, zIndex: 2 },
  searchBox: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: theme.bg.card,
    borderWidth: 1, borderColor: theme.border.default,
    borderRadius: 12, paddingHorizontal: 14, height: 48,
  },
  searchInput: { flex: 1, color: theme.text.primary, fontSize: 16, height: 48 },
  searchDropdown: {
    backgroundColor: theme.bg.card,
    borderWidth: 1, borderColor: theme.border.default,
    borderRadius: 12, marginTop: 6, overflow: 'hidden',
  },
  searchItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  searchName: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  searchSymbol: { ...type.meta, marginTop: 2 },

  shortcuts: { paddingHorizontal: theme.space.lg, gap: 8, paddingTop: 12, paddingBottom: 22 },
  shortcut: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34, paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: theme.border.default },
  shortcutText: { color: theme.text.secondary, fontSize: 13, fontWeight: theme.weight.medium },

  section: { paddingHorizontal: theme.space.lg, marginBottom: 26 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },

  marketGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  marketTile: {
    flexBasis: '47%', flexGrow: 1,
    backgroundColor: theme.bg.card, borderWidth: 1, borderColor: theme.border.default,
    borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
  },
  marketTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  marketName: { color: theme.text.secondary, fontSize: 12.5, fontWeight: theme.weight.medium },
  marketTag: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  marketSymbol: { ...type.meta, fontSize: 10, color: theme.text.muted },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.accent.positive },
  marketPrice: { color: theme.text.primary, fontSize: 19, fontFamily: theme.family.display, fontVariant: ['tabular-nums'], letterSpacing: -0.5, marginTop: 8 },
  marketChange: { fontSize: 12, marginTop: 3, fontWeight: theme.weight.medium, ...tabularStyle },

  paperCard: { backgroundColor: theme.paper.bg, borderRadius: 14, padding: 16 },
  paperHead: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 },
  paperTitle: { fontFamily: theme.family.display, fontSize: 15, letterSpacing: -0.2, color: theme.paper.text },
  trendDot: { width: 6, height: 6, borderRadius: 3 },
  paperTrend: { fontFamily: theme.family.mono, fontSize: 10.5, color: theme.paper.secondary, marginLeft: -3 },
  paperText: { color: theme.paper.text, fontSize: 14.5, lineHeight: 21.5 },

  guruRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  guruInfo: { flex: 1, gap: 3, minWidth: 0 },
  guruInvestorName: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  guruMeta: { ...type.meta, fontSize: 11.5 },
  guruValue: { color: theme.text.primary, fontSize: 13, fontWeight: theme.weight.medium, ...tabularStyle },
  guruPct: { fontSize: 11.5, ...tabularStyle },

  sectorRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, gap: 10 },
  sectorName: { color: theme.text.secondary, fontSize: 13, width: 118 },
  sectorBarWrap: { flex: 1, height: 4, backgroundColor: theme.bg.cardHover, borderRadius: 2, overflow: 'hidden' },
  sectorBar: { height: 4, borderRadius: 2 },
  sectorChange: { fontSize: 12, width: 64, textAlign: 'right', fontWeight: theme.weight.medium, ...tabularStyle },

  polRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  polInfo: { flex: 1, minWidth: 0, gap: 2 },
  polName: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  polSub: { ...type.meta },
  polValue: { color: theme.text.primary, fontSize: 13, fontWeight: theme.weight.medium, ...tabularStyle },
  polValueLabel: { color: theme.text.tertiary, fontSize: 10.5, marginTop: 1 },
});
