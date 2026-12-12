import { useEffect, useState, useCallback } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  RefreshControl, Image,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/auth';
import SideDrawer, { DrawerButton } from '../../components/SideDrawer';
import StockLogo from '../../components/StockLogo';
import ErrorState from '../../components/ErrorState';
import { LoadingBlock } from '../../components/ui/QuarterMark';
import { UnderlineTabs, Segmented, IconButton, EmptyState } from '../../components/ui/Controls';
import { theme, type, cardStyle } from '../../lib/theme';

const BASE_URL = 'https://finclue.de';

type SubTab = 'news' | 'ratings';

// ── Einstufungen der Analysten ────────────────────────────

interface Grading {
  symbol: string;
  publishedDate: string;
  newsURL: string;
  newsTitle: string;
  newsPublisher: string;
  newGrade: string;
  previousGrade: string;
  gradingCompany: string;
  action: string;
  priceWhenPosted: number;
}

type RatingKind = 'upgrade' | 'downgrade' | 'initiated' | 'other';
type FilterAction = 'all' | 'upgrade' | 'downgrade' | 'initiated';

const FILTERS: { key: FilterAction; label: string }[] = [
  { key: 'all', label: 'Alle' },
  { key: 'upgrade', label: 'Hochgestuft' },
  { key: 'downgrade', label: 'Herabgestuft' },
  { key: 'initiated', label: 'Neu' },
];

const SUB_TABS: { key: SubTab; label: string }[] = [
  { key: 'news', label: 'Meldungen' },
  { key: 'ratings', label: 'Einstufungen' },
];

// ── Meldungen ─────────────────────────────────────────────

interface NewsArticle {
  title: string;
  url: string;
  publishedDate: string;
  image: string;
  site: string;
  text: string;
  symbol?: string;
}

// Ohne eigene Aktien in Watchlist oder Depot: Meldungen zu den größten US-Werten
const FALLBACK_TICKERS = ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META', 'TSLA'];

type FeedRow =
  | { kind: 'news'; article: NewsArticle }
  | { kind: 'rating'; grading: Grading };

// ── Helfer ────────────────────────────────────────────────

/** Eine Regel für Filter, Beschriftung und Farbe, damit alle drei dasselbe meinen */
function ratingKind(action: string): RatingKind {
  const a = (action || '').toLowerCase();
  if (a.includes('upgrade')) return 'upgrade';
  if (a.includes('downgrade')) return 'downgrade';
  if (a.includes('initiat')) return 'initiated';
  return 'other';
}

function ratingLabel(action: string): string {
  const kind = ratingKind(action);
  if (kind === 'upgrade') return 'Hochgestuft';
  if (kind === 'downgrade') return 'Herabgestuft';
  if (kind === 'initiated') return 'Ersteinstufung';
  const a = (action || '').toLowerCase();
  if (a === 'hold' || a.includes('reiterat') || a.includes('maintain')) return 'Bestätigt';
  return 'Einstufung';
}

/** Die Quelle liefert "2026-11-30 14:05:00"; mit Leerzeichen liest das nicht jede Laufzeit */
function toTime(dateStr: string): number {
  if (!dateStr) return NaN;
  return new Date(dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T')).getTime();
}

function timeAgo(dateStr: string): string {
  // Analysten-Bewertungen tragen nur den Tag ("2026-12-04"): Stunden wären erfunden
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) {
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const day = Date.parse(`${dateStr}T00:00:00Z`);
    const days = Math.round((today - day) / 86400000);
    if (days <= 0) return 'heute';
    if (days === 1) return 'gestern';
    if (days < 7) return `vor ${days} Tagen`;
    return new Date(day).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }
  const t = toTime(dateStr);
  if (!isFinite(t)) return '';
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  const h = Math.floor(m / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'gestern';
  if (d < 7) return `vor ${d} Tagen`;
  return new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
}

export default function NewsScreen() {
  const [showDrawer, setShowDrawer] = useState(false);
  const [subTab, setSubTab] = useState<SubTab>('news');

  // ── Einstufungen ──
  const [gradings, setGradings] = useState<Grading[]>([]);
  const [ratingsLoading, setRatingsLoading] = useState(true);
  const [ratingsRefreshing, setRatingsRefreshing] = useState(false);
  const [ratingsError, setRatingsError] = useState<unknown>(null);
  const [filter, setFilter] = useState<FilterAction>('all');

  // ── Meldungen ──
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsRefreshing, setNewsRefreshing] = useState(false);
  const [newsError, setNewsError] = useState<unknown>(null);
  // Ob die Meldungen zu eigenen Aktien gehören oder zur Ausweichliste
  const [ownTickers, setOwnTickers] = useState(true);

  // ── Laden ───────────────────────────────────────────────

  const loadRatings = useCallback(async () => {
    try {
      setRatingsError(null);
      const res = await fetch(`${BASE_URL}/api/analyst-gradings/recent?limit=100`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (Array.isArray(data)) setGradings(data);
    } catch (e) {
      setRatingsError(e);
    } finally {
      setRatingsLoading(false);
      setRatingsRefreshing(false);
    }
  }, []);

  const loadNews = useCallback(async () => {
    try {
      setNewsError(null);
      // Aktien aus Watchlist und Depot, damit die Meldungen zum Nutzer passen
      const { data: { session } } = await supabase.auth.getSession();
      let tickers: string[] = [];

      if (session) {
        const [wlRes, pfRes] = await Promise.all([
          supabase.from('watchlists').select('ticker').eq('user_id', session.user.id),
          supabase.from('portfolios').select('id').eq('user_id', session.user.id),
        ]);

        const wlTickers = (wlRes.data || []).map((w: any) => w.ticker);

        let pfTickers: string[] = [];
        if (pfRes.data && pfRes.data.length > 0) {
          const portfolioIds = pfRes.data.map((p: any) => p.id);
          const { data: holdings } = await supabase
            .from('portfolio_holdings')
            .select('symbol')
            .in('portfolio_id', portfolioIds);
          pfTickers = (holdings || []).map((h: any) => h.symbol);
        }

        tickers = [...new Set([...wlTickers, ...pfTickers])];
      }

      const tickersToFetch = tickers.length > 0 ? tickers.slice(0, 5) : FALLBACK_TICKERS.slice(0, 5);
      const allArticles: NewsArticle[] = [];

      // Einzelne Ausfälle dürfen die Liste nicht leeren. Fällt aber jede
      // Abfrage aus, ist das ein Ladefehler und kein "keine Meldungen".
      let failed = 0;
      let lastError: unknown = null;
      const results = await Promise.all(
        tickersToFetch.map(async t => {
          try {
            const r = await fetch(`${BASE_URL}/api/stock-news/${encodeURIComponent(t)}?limit=5`);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return await r.json();
          } catch (e) {
            failed++;
            lastError = e;
            return { articles: [] };
          }
        }),
      );
      if (failed === tickersToFetch.length) throw lastError ?? new Error('HTTP 503');

      for (const res of results) {
        const items = Array.isArray(res) ? res : (res.articles || []);
        allArticles.push(...items);
      }

      // Doppelte Adressen entfernen, neueste zuerst
      const seen = new Set<string>();
      const unique = allArticles.filter(a => {
        if (!a?.url || seen.has(a.url)) return false;
        seen.add(a.url);
        return true;
      });
      unique.sort((a, b) => (toTime(b.publishedDate) || 0) - (toTime(a.publishedDate) || 0));
      setArticles(unique.slice(0, 30));
      setOwnTickers(tickers.length > 0);
    } catch (e) {
      setNewsError(e);
    } finally {
      setNewsLoading(false);
      setNewsRefreshing(false);
    }
  }, []);

  useEffect(() => { loadRatings(); }, [loadRatings]);
  useEffect(() => { loadNews(); }, [loadNews]);

  // ── Abgeleitet ──────────────────────────────────────────

  const filtered = filter === 'all' ? gradings : gradings.filter(g => ratingKind(g.action) === filter);
  const upgrades = gradings.filter(g => ratingKind(g.action) === 'upgrade').length;
  const downgrades = gradings.filter(g => ratingKind(g.action) === 'downgrade').length;

  const isNews = subTab === 'news';
  const loading = isNews ? newsLoading : ratingsLoading;
  const error = isNews
    ? (articles.length === 0 ? newsError : null)
    : (gradings.length === 0 ? ratingsError : null);

  const rows: FeedRow[] = loading || error
    ? []
    : isNews
      ? articles.map(article => ({ kind: 'news' as const, article }))
      : filtered.map(grading => ({ kind: 'rating' as const, grading }));

  const metaLine = isNews
    ? (newsLoading
        ? 'Meldungen werden geladen'
        : `${articles.length} ${articles.length === 1 ? 'Meldung' : 'Meldungen'} · ${ownTickers ? 'Watchlist und Depot' : 'große US-Aktien'}`)
    : (ratingsLoading
        ? 'Einstufungen werden geladen'
        : `${gradings.length} ${gradings.length === 1 ? 'Einstufung' : 'Einstufungen'} · neueste zuerst`);

  function retry() {
    if (isNews) { setNewsLoading(true); loadNews(); }
    else { setRatingsLoading(true); loadRatings(); }
  }

  function refresh() {
    if (isNews) { setNewsRefreshing(true); loadNews(); }
    else { setRatingsRefreshing(true); loadRatings(); }
  }

  // ── Zeilen ──────────────────────────────────────────────

  function renderRow({ item, index }: { item: FeedRow; index: number }) {
    const frame = [
      s.item,
      index === 0 ? s.itemFirst : s.itemDivider,
      index === rows.length - 1 && s.itemLast,
    ];

    if (item.kind === 'news') {
      const a = item.article;
      const meta = [a.site, timeAgo(a.publishedDate)].filter(Boolean).join(' · ');
      return (
        <TouchableOpacity
          style={[frame, s.newsRow]}
          onPress={() => router.push(
            `/news-article?url=${encodeURIComponent(a.url)}&title=${encodeURIComponent(a.title)}`,
          )}
          activeOpacity={0.6}
        >
          <View style={s.newsContent}>
            <View style={s.newsMetaRow}>
              {a.symbol ? (
                <TouchableOpacity
                  onPress={() => router.push(`/stock/${a.symbol}`)}
                  hitSlop={8}
                  activeOpacity={0.6}
                  style={s.tickerTag}
                  accessibilityRole="button"
                  accessibilityLabel={`Aktie ${a.symbol} öffnen`}
                >
                  <Text style={s.tickerTagText}>{a.symbol}</Text>
                </TouchableOpacity>
              ) : null}
              <Text style={s.newsMeta} numberOfLines={1}>{meta}</Text>
            </View>
            <Text style={s.newsTitle} numberOfLines={3}>{a.title}</Text>
          </View>
          {a.image ? <Image source={{ uri: a.image }} style={s.newsImage} /> : null}
        </TouchableOpacity>
      );
    }

    const g = item.grading;
    const kind = ratingKind(g.action);
    const up = kind === 'upgrade';
    const down = kind === 'downgrade';
    const hasGradeChange = !!g.previousGrade && !!g.newGrade && g.previousGrade !== g.newGrade;
    return (
      <TouchableOpacity
        style={[frame, s.ratingRow]}
        onPress={() => router.push(`/stock/${g.symbol}?tab=estimates`)}
        activeOpacity={0.6}
      >
        <StockLogo ticker={g.symbol} size={34} borderRadius={9} />
        <View style={s.ratingInfo}>
          <View style={s.ratingTop}>
            <Text style={s.ratingSymbol}>{g.symbol}</Text>
            <View style={[s.tag, up && s.tagUp, down && s.tagDown]}>
              <Text style={[s.tagText, up && { color: theme.accent.positive }, down && { color: theme.accent.negative }]}>
                {ratingLabel(g.action)}
              </Text>
            </View>
          </View>
          <Text style={s.ratingCompany} numberOfLines={1}>{g.gradingCompany}</Text>
          {hasGradeChange ? (
            <View style={s.gradeRow}>
              <Text style={s.gradePrev} numberOfLines={1}>{g.previousGrade}</Text>
              <Ionicons name="arrow-forward" size={11} color={theme.text.tertiary} />
              <Text style={s.gradeNew} numberOfLines={1}>{g.newGrade}</Text>
            </View>
          ) : g.newGrade ? (
            <Text style={s.gradeSame} numberOfLines={1}>{g.newGrade}</Text>
          ) : null}
        </View>
        <Text style={s.ratingTime}>{timeAgo(g.publishedDate)}</Text>
      </TouchableOpacity>
    );
  }

  // ── Kopf der Liste ──────────────────────────────────────

  const header = (
    <>
      <View style={s.topBar}>
        <DrawerButton onPress={() => setShowDrawer(true)} />
        <IconButton
          icon="notifications-outline"
          label="Benachrichtigungen"
          onPress={() => router.push('/notifications-center')}
        />
      </View>

      <View style={s.hello}>
        <Text style={s.title}>
          Nachrichten
          <Text style={s.titleDim}>{'\n'}{ownTickers ? 'zu deinen Aktien.' : 'vom Markt.'}</Text>
        </Text>
        <Text style={s.meta}>{metaLine}</Text>
      </View>

      <UnderlineTabs options={SUB_TABS} value={subTab} onChange={setSubTab} style={s.tabs} />

      {!isNews && !loading && !error ? (
        <View style={s.ratingsHead}>
          <View style={s.stats}>
            <View style={s.stat}>
              <Text style={s.statLabel}>Hochgestuft</Text>
              <Text style={[s.statValue, upgrades > 0 && { color: theme.accent.positive }]}>{upgrades}</Text>
            </View>
            <View style={[s.stat, s.statBorder]}>
              <Text style={s.statLabel}>Herabgestuft</Text>
              <Text style={[s.statValue, downgrades > 0 && { color: theme.accent.negative }]}>{downgrades}</Text>
            </View>
            <View style={[s.stat, s.statBorder]}>
              <Text style={s.statLabel}>Gesamt</Text>
              <Text style={s.statValue}>{gradings.length}</Text>
            </View>
          </View>
          <Segmented<FilterAction> scroll options={FILTERS} value={filter} onChange={setFilter} />
        </View>
      ) : null}
    </>
  );

  const empty = loading ? (
    <LoadingBlock />
  ) : error ? (
    <ErrorState error={error} onRetry={retry} />
  ) : isNews ? (
    <EmptyState
      title="Keine Meldungen"
      text={ownTickers
        ? 'Zu deinen Aktien gibt es gerade keine Nachrichten. Mit mehr Aktien in Watchlist oder Depot füllt sich diese Liste.'
        : 'Gerade liegen keine neuen Meldungen vor.'}
    />
  ) : (
    <EmptyState
      title="Keine Einstufungen"
      text={filter === 'all'
        ? 'Gerade liegen keine neuen Einstufungen vor.'
        : 'In dieser Auswahl gibt es gerade keine Einstufungen.'}
      action={filter === 'all' ? undefined : 'Alle zeigen'}
      onAction={filter === 'all' ? undefined : () => setFilter('all')}
      mark={2}
    />
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <FlatList
        data={rows}
        keyExtractor={(row, i) => row.kind === 'news'
          ? `n-${row.article.url}-${i}`
          : `r-${row.grading.symbol}-${row.grading.publishedDate}-${i}`}
        renderItem={renderRow}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isNews ? newsRefreshing : ratingsRefreshing}
            onRefresh={refresh}
            tintColor={theme.text.tertiary}
          />
        }
        contentContainerStyle={s.listContent}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  listContent: { paddingBottom: 32 },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm },
  hello: { paddingHorizontal: theme.space.xl, paddingTop: 18, paddingBottom: 14 },
  title: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.text.primary },
  titleDim: { color: theme.text.tertiary },
  meta: { ...type.meta, fontSize: 11.5, marginTop: 10 },
  tabs: { marginBottom: 16 },

  // Einstufungen: Zähler und Filter
  ratingsHead: { paddingHorizontal: theme.space.lg, gap: 12, marginBottom: 14 },
  stats: { ...cardStyle, flexDirection: 'row' },
  stat: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, gap: 6 },
  statBorder: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: theme.border.default },
  statLabel: { ...type.eyebrow },
  statValue: { ...type.num, fontSize: 20, color: theme.text.primary },

  // Zeilen einer Liste als eine durchgehende Karte
  item: {
    marginHorizontal: theme.space.lg,
    backgroundColor: theme.bg.card,
    borderLeftWidth: 1, borderRightWidth: 1, borderColor: theme.border.default,
  },
  itemFirst: { borderTopWidth: 1, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  itemLast: { borderBottomWidth: 1, borderBottomLeftRadius: 12, borderBottomRightRadius: 12 },
  itemDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },

  newsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  newsContent: { flex: 1, minWidth: 0, gap: 7 },
  newsMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tickerTag: { paddingHorizontal: 6, height: 19, borderRadius: 5, borderWidth: 1, borderColor: theme.border.strong, alignItems: 'center', justifyContent: 'center' },
  tickerTagText: { fontFamily: theme.family.monoMedium, fontSize: 10.5, letterSpacing: -0.2, color: theme.text.secondary },
  newsMeta: { ...type.meta, flexShrink: 1 },
  newsTitle: { color: theme.text.primary, fontSize: 14.5, lineHeight: 20, fontWeight: theme.weight.medium, letterSpacing: theme.tracking.normal },
  newsImage: { width: 64, height: 64, borderRadius: 8, backgroundColor: theme.bg.cardHover, flexShrink: 0 },

  ratingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  ratingInfo: { flex: 1, minWidth: 0, gap: 3 },
  ratingTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ratingSymbol: { ...type.num, fontSize: 13.5, color: theme.text.primary },
  tag: { paddingHorizontal: 7, height: 19, borderRadius: 5, backgroundColor: theme.bg.cardElevated, alignItems: 'center', justifyContent: 'center' },
  tagUp: { backgroundColor: theme.accent.positiveSoft },
  tagDown: { backgroundColor: theme.accent.negativeSoft },
  tagText: { color: theme.text.secondary, fontSize: 11, fontWeight: theme.weight.medium },
  ratingCompany: { color: theme.text.secondary, fontSize: 13 },
  gradeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1 },
  gradePrev: { color: theme.text.tertiary, fontSize: 12, textDecorationLine: 'line-through', flexShrink: 1 },
  gradeNew: { color: theme.text.primary, fontSize: 12, fontWeight: theme.weight.medium, flexShrink: 1 },
  gradeSame: { color: theme.text.tertiary, fontSize: 12, marginTop: 1 },
  ratingTime: { ...type.meta, marginTop: 2 },
});
