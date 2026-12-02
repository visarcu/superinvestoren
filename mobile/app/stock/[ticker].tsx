import { useEffect, useState, useCallback, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  Dimensions, Linking,
} from 'react-native';
import { useLocalSearchParams, Stack, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LineChart, BarChart } from 'react-native-gifted-charts';
import { WebView } from 'react-native-webview';
import { supabase, checkIsPremium } from '../../lib/auth';
import { useAiAccess } from '../../lib/finclueAi';
import PriceChange from '../../components/PriceChange';
import MetricCard from '../../components/MetricCard';
import StockLogo from '../../components/StockLogo';
import ErrorState from '../../components/ErrorState';
import InvestorAvatar from '../../components/InvestorAvatar';
import { useInvestorDirectory, investorDisplayName } from '../../lib/investors';

import Spinner from '../../components/ui/Spinner';
import { LoadingBlock } from '../../components/ui/QuarterMark';
import { UnderlineTabs, Segmented, Card, SectionHeader, Button, EmptyState, StatRow } from '../../components/ui/Controls';
import { theme, type, tabularStyle, cardStyle, perfColor } from '../../lib/theme';
import { currencySymbol } from '../../lib/format';
const BASE_URL = 'https://finclue.de';
const SCREEN_WIDTH = Dimensions.get('window').width;

const RANGES = [
  { label: '1M', days: 30 },
  { label: '3M', days: 90 },
  { label: '6M', days: 180 },
  { label: '1J', days: 365 },
  { label: '5J', days: 1825 },
  { label: 'Max', days: 36500 },
] as const;
type RangeKey = typeof RANGES[number]['label'];

type MainTab = 'overview' | 'earnings' | 'investors' | 'insider' | 'financials' | 'holdings' | 'valuation' | 'estimates' | 'dividends';
type FinBarTab = 'revenue' | 'netIncome' | 'fcf' | 'ebitda' | 'eps' | 'capex' | 'dividends' | 'shares';
type FinDetailTab = 'income' | 'balance' | 'cashflow';

interface HistoricalPoint { date: string; close: number; }
interface BullBear { id: string; text: string; category: string; }
interface Transcript { symbol: string; quarter: number; year: number; date: string; content: string; }

const ALL_TABS: { key: MainTab; label: string; etfOnly?: boolean; hideForEtf?: boolean }[] = [
  { key: 'overview',   label: 'Übersicht' },
  { key: 'financials', label: 'Finanzen',    hideForEtf: true },
  { key: 'valuation',  label: 'Bewertung',   hideForEtf: true },
  { key: 'estimates',  label: 'Schätzungen', hideForEtf: true },
  { key: 'earnings',   label: 'Quartal',     hideForEtf: true },
  { key: 'dividends',  label: 'Dividende' },
  { key: 'investors',  label: 'Investoren' },
  { key: 'insider',    label: 'Insider',     hideForEtf: true },
  { key: 'holdings',   label: 'Positionen',  etfOnly: true },
];

export default function StockScreen() {
  const { ticker, tab: initialTab } = useLocalSearchParams<{ ticker: string; tab?: string }>();

  // ─── Core ───────────────────────────────────────────────
  const [quote, setQuote] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [inWatchlist, setInWatchlist] = useState(false);
  const [watchlistLoading, setWatchlistLoading] = useState(false);

  // ─── Tab ────────────────────────────────────────────────
  const validTabs: MainTab[] = ['overview','earnings','investors','insider','financials','holdings','valuation','estimates','dividends'];
  const startTab: MainTab = (initialTab && validTabs.includes(initialTab as MainTab)) ? initialTab as MainTab : 'overview';
  const [activeTab, setActiveTab] = useState<MainTab>(startTab);
  const loadedTabs = useRef<Set<MainTab>>(new Set(['overview']));

  // ─── Chart ──────────────────────────────────────────────
  const [historical, setHistorical] = useState<HistoricalPoint[]>([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [range, setRange] = useState<RangeKey>('1J');

  // ─── Financials (bar charts + bewertung) ─────────────────
  const [incomeData, setIncomeData] = useState<any[]>([]);
  const [cashFlowData, setCashFlowData] = useState<any[]>([]);
  const [balanceData, setBalanceData] = useState<any[]>([]);
  const [keyMetrics, setKeyMetrics] = useState<any>(null);
  const [finLoading, setFinLoading] = useState(true);
  const [finBarTab, setFinBarTab] = useState<FinBarTab>('revenue');
  const [finDetailTab, setFinDetailTab] = useState<FinDetailTab>('income');

  // ─── Chart mode ──────────────────────────────────────────
  const [chartMode, setChartMode] = useState<'simple' | 'tradingview'>('simple');

  // ─── Beschreibung ───────────────────────────────────────
  const [descExpanded, setDescExpanded] = useState(false);

  // ─── Similar stocks ─────────────────────────────────────
  const [similarStocks, setSimilarStocks] = useState<any[]>([]);

  // ─── News ────────────────────────────────────────────────
  const [newsArticles, setNewsArticles] = useState<any[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);

  // ─── AI Bulls/Bears ──────────────────────────────────────
  const [isPremium, setIsPremium] = useState(false);
  const aiAccess = useAiAccess();
  const [bulls, setBulls] = useState<BullBear[]>([]);
  const [bears, setBears] = useState<BullBear[]>([]);
  const [aiLoading, setAiLoading] = useState(false);

  // ─── Earnings tab ────────────────────────────────────────
  const [transcripts, setTranscripts] = useState<Transcript[]>([]);
  const [selectedTIdx, setSelectedTIdx] = useState(0);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [showFullTranscript, setShowFullTranscript] = useState(false);
  const [earningsSubTab, setEarningsSubTab] = useState<'transcript' | 'surprises'>('transcript');
  const [earningSurprises, setEarningSurprises] = useState<any[]>([]);
  const [surprisesLoading, setSurprisesLoading] = useState(false);

  // ─── Investors tab ───────────────────────────────────────
  const [siPositions, setSiPositions] = useState<any[]>([]);
  const [siSummary, setSiSummary] = useState<any>(null);
  const [siLoading, setSiLoading] = useState(false);
  const investorDir = useInvestorDirectory();

  // ─── Insider tab ─────────────────────────────────────────
  const [insiderData, setInsiderData] = useState<any[]>([]);
  const [insiderLoading, setInsiderLoading] = useState(false);

  // ─── Valuation tab ───────────────────────────────────────
  const [valuationData, setValuationData] = useState<any[]>([]);
  const [valuationLoading, setValuationLoading] = useState(false);

  // ─── Estimates tab ───────────────────────────────────────
  const [estimatesData, setEstimatesData] = useState<any[]>([]);
  const [estimatesLoading, setEstimatesLoading] = useState(false);
  const [priceTargets, setPriceTargets] = useState<any[]>([]);
  const [ratings, setRatings] = useState<any | null>(null);

  // ─── Dividends tab ───────────────────────────────────────
  const [dividendData, setDividendData] = useState<any>(null);
  const [dividendLoading, setDividendLoading] = useState(false);

  // ─── ETF Holdings tab ────────────────────────────────────
  const [etfHoldings, setEtfHoldings] = useState<any[]>([]);
  const [etfHoldingsLoading, setEtfHoldingsLoading] = useState(false);

  // ─── Load on mount ───────────────────────────────────────
  useEffect(() => {
    loadData();
    checkWatchlistState();
    loadHistorical();
    loadFinancials();
    loadPremiumAndAI();
    loadNews();
    preloadEstimates();
  }, [ticker]);

  // ─── Lazy load on tab switch ─────────────────────────────
  useEffect(() => {
    if (loadedTabs.current.has(activeTab)) return;
    loadedTabs.current.add(activeTab);
    const loaders: Record<string, () => void> = {
      earnings: loadEarnings,
      investors: loadInvestors,
      insider: loadInsider,
      holdings: loadEtfHoldings,
      valuation: loadValuation,
      estimates: loadEstimates,
      dividends: loadDividends,
    };
    loaders[activeTab]?.();
  }, [activeTab]);

  // ─── Data loaders ────────────────────────────────────────
  async function loadData() {
    try {
      setLoadError(null);
      const [qRes, pRes] = await Promise.all([
        fetch(`${BASE_URL}/api/quotes?symbols=${ticker}`),
        fetch(`${BASE_URL}/api/company-profile/${ticker}`),
      ]);
      if (!qRes.ok) throw new Error(`HTTP ${qRes.status}`);
      { const d = await qRes.json(); setQuote(Array.isArray(d) ? d[0] : d); }
      if (pRes.ok) {
        const d = await pRes.json();
        const p = Array.isArray(d) ? d[0] : d;
        setProfile(p);
        if (p?.sector) loadSimilarStocks(p.sector);
      }
    } catch (e) { setLoadError(e); }
    finally { setLoading(false); }
  }

  async function loadSimilarStocks(sector: string) {
    try {
      const res = await fetch(`${BASE_URL}/api/screener?sector=${encodeURIComponent(sector)}&limit=12`);
      if (!res.ok) return;
      const d = await res.json();
      const stocks = (d.data || d || []).filter((s: any) => s.symbol !== ticker).slice(0, 8);
      if (stocks.length === 0) return;

      // Fetch live quotes for real changesPercentage
      const symbols = stocks.map((s: any) => s.symbol || s.ticker).join(',');
      const qRes = await fetch(`${BASE_URL}/api/quotes?symbols=${symbols}`);
      if (qRes.ok) {
        const quotes: any[] = await qRes.json();
        const quoteMap = new Map(quotes.map((q: any) => [q.symbol, q]));
        const enriched = stocks.map((s: any) => {
          const sym = s.symbol || s.ticker;
          const q = quoteMap.get(sym);
          return q ? { ...s, changesPercentage: q.changesPercentage, price: q.price } : s;
        });
        setSimilarStocks(enriched);
      } else {
        setSimilarStocks(stocks);
      }
    } catch (e) { console.error(e); }
  }

  async function loadHistorical() {
    setChartLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/historical/${ticker}`);
      if (res.ok) {
        const d = await res.json();
        setHistorical((d.historical || []).reverse());
      }
    } catch (e) { console.error(e); }
    finally { setChartLoading(false); }
  }

  async function loadFinancials() {
    setFinLoading(true);
    try {
      const [fdRes, kmRes] = await Promise.all([
        fetch(`${BASE_URL}/api/financial-data/${ticker}?years=10&period=annual`),
        fetch(`${BASE_URL}/api/key-metrics/${ticker}?period=annual&limit=1`),
      ]);
      if (fdRes.ok) {
        const fd = await fdRes.json();
        setIncomeData([...(fd.incomeStatements || [])].reverse().slice(-10));
        setCashFlowData([...(fd.cashFlows || [])].reverse().slice(-10));
        setBalanceData([...(fd.balanceSheets || [])].reverse().slice(-10));
      }
      if (kmRes.ok) {
        const km = await kmRes.json();
        setKeyMetrics(Array.isArray(km) ? km[0] : km);
      }
    } catch (e) { console.error(e); }
    finally { setFinLoading(false); }
  }

  async function loadPremiumAndAI() {
    const premium = await checkIsPremium();
    setIsPremium(premium);
    if (!premium) return;
    setAiLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/bulls-bears/${ticker}`);
      if (res.ok) { const d = await res.json(); setBulls(d.bulls || []); setBears(d.bears || []); }
    } catch (e) { console.error(e); }
    finally { setAiLoading(false); }
  }

  async function loadNews() {
    setNewsLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/stock-news/${ticker}?limit=8`);
      if (res.ok) {
        const d = await res.json();
        setNewsArticles(d.articles || []);
      }
    } catch (e) { console.error(e); }
    finally { setNewsLoading(false); }
  }

  async function loadEarnings() {
    setTranscriptLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/earnings-transcripts?ticker=${ticker}&limit=8`);
      if (res.ok) {
        const d = await res.json();
        if (Array.isArray(d) && d.length > 0) {
          setTranscripts(d);
        }
      }
    } catch (e) { console.error(e); }
    finally { setTranscriptLoading(false); }
  }

  async function loadAiSummary(t: Transcript) {
    setAiSummary(null);
    setSummaryLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${BASE_URL}/api/earnings-summary`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({ ticker: t.symbol, year: t.year, quarter: t.quarter, content: t.content }),
      });
      if (res.ok) { const d = await res.json(); setAiSummary(d.summary || null); }
    } catch (e) { console.error(e); }
    finally { setSummaryLoading(false); }
  }

  async function loadEarningSurprises() {
    if (earningSurprises.length > 0) return;
    setSurprisesLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/earnings-surprises/${ticker}`);
      if (res.ok) {
        const d = await res.json();
        if (Array.isArray(d)) setEarningSurprises(d.slice(0, 16));
      }
    } catch (e) { console.error(e); }
    finally { setSurprisesLoading(false); }
  }

  async function loadInvestors() {
    setSiLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/stocks/${ticker}/super-investors`);
      if (res.ok) {
        const d = await res.json();
        setSiPositions(d.positions || []);
        setSiSummary(d.summary || null);
      }
    } catch (e) { console.error(e); }
    finally { setSiLoading(false); }
  }

  async function loadInsider() {
    setInsiderLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/insider-trading?symbol=${ticker}&limit=25`);
      if (res.ok) {
        const d = await res.json();
        setInsiderData(d.data || []);
      }
    } catch (e) { console.error(e); }
    finally { setInsiderLoading(false); }
  }

  // Die Übersicht zeigt das erwartete KGV, deshalb die Schätzungen schon beim Öffnen holen
  async function preloadEstimates() {
    try {
      const res = await fetch(`${BASE_URL}/api/analyst-estimates/${ticker}`);
      if (!res.ok) return;
      const d = await res.json();
      if (Array.isArray(d)) setEstimatesData(prev => (prev.length ? prev : d.slice(0, 6)));
    } catch { /* ohne Schätzungen bleibt die Kachel leer */ }
  }

  async function loadValuation() {
    setValuationLoading(true);
    try {
      const [kmRes, estRes] = await Promise.all([
        fetch(`${BASE_URL}/api/key-metrics/${ticker}?period=annual&limit=5`),
        fetch(`${BASE_URL}/api/analyst-estimates/${ticker}`),
      ]);
      if (kmRes.ok) {
        const d = await kmRes.json();
        setValuationData(Array.isArray(d) ? [...d].reverse() : []);
      }
      // Also pre-load estimates for forward PE calculation (shared with estimates tab)
      if (estRes.ok && estimatesData.length === 0) {
        const d = await estRes.json();
        setEstimatesData(Array.isArray(d) ? d.slice(0, 6) : []);
      }
    } catch(e) { console.error(e); }
    finally { setValuationLoading(false); }
  }

  async function loadEstimates() {
    setEstimatesLoading(true);
    try {
      const [estRes, ptRes, ratRes] = await Promise.all([
        fetch(`${BASE_URL}/api/analyst-estimates/${ticker}`),
        fetch(`${BASE_URL}/api/price-targets/${ticker}`),
        fetch(`${BASE_URL}/api/recommendations/${ticker}`),
      ]);
      if (estRes.ok) {
        const d = await estRes.json();
        setEstimatesData(Array.isArray(d) ? d.slice(0, 6) : []);
      }
      if (ptRes.ok) {
        const d = await ptRes.json();
        setPriceTargets(Array.isArray(d.targets) ? d.targets.slice(0, 15) : []);
      }
      if (ratRes.ok) {
        // Die Route liefert eine Liste mit einem Eintrag je Monat, neuester zuerst
        const d = await ratRes.json();
        setRatings(Array.isArray(d) ? d[0] ?? null : d);
      }
    } catch(e) { console.error(e); }
    finally { setEstimatesLoading(false); }
  }

  async function loadDividends() {
    setDividendLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/dividends/${ticker}`);
      if (res.ok) {
        const d = await res.json();
        setDividendData(d);
      }
    } catch(e) { console.error(e); }
    finally { setDividendLoading(false); }
  }

  async function loadEtfHoldings() {
    setEtfHoldingsLoading(true);
    try {
      // Get latest available date first
      const datesRes = await fetch(`${BASE_URL}/api/etf-holdings-dates/${ticker}`);
      if (!datesRes.ok) return;
      const datesData = await datesRes.json();
      if (!Array.isArray(datesData) || datesData.length === 0) return;
      const latestDate = datesData[0].date;

      const res = await fetch(`${BASE_URL}/api/etf-holdings/${ticker}?date=${latestDate}`);
      if (res.ok) {
        const d = await res.json();
        setEtfHoldings(Array.isArray(d) ? d.slice(0, 25) : []);
      }
    } catch (e) { console.error(e); }
    finally { setEtfHoldingsLoading(false); }
  }

  async function checkWatchlistState() {
    try {
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) return;
      const { data } = await supabase
        .from('watchlists').select('id')
        .eq('user_id', session.session.user.id).eq('ticker', ticker).single();
      setInWatchlist(!!data);
    } catch { /* not in watchlist */ }
  }

  async function toggleWatchlist() {
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return;
    setWatchlistLoading(true);
    try {
      if (inWatchlist) {
        await supabase.from('watchlists').delete()
          .eq('user_id', session.session.user.id).eq('ticker', ticker);
        setInWatchlist(false);
      } else {
        await supabase.from('watchlists').insert({ user_id: session.session.user.id, ticker });
        setInWatchlist(true);
      }
    } catch (e) { console.error(e); }
    finally { setWatchlistLoading(false); }
  }

  // ─── Chart computation ───────────────────────────────────
  const chartResult = useCallback(() => {
    const sel = RANGES.find(r => r.label === range)!;
    const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - sel.days);
    const filtered = historical.filter(p => new Date(p.date) >= cutoff);
    if (filtered.length < 2) return null;
    const maxPoints = 200;
    const step = Math.ceil(filtered.length / maxPoints);
    const sampled = filtered.filter((_, i) => i % step === 0 || i === filtered.length - 1);
    const values = sampled.map(p => p.close);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const pad = (maxVal - minVal) * 0.06;
    const firstClose = sampled[0].close;
    const lastClose = sampled[sampled.length - 1].close;
    const periodChange = lastClose - firstClose;
    const periodChangePct = firstClose > 0 ? (periodChange / firstClose) * 100 : 0;
    const xLabelCount = 4;
    const xLabels: string[] = sampled.map(() => '');
    const interval = Math.floor((sampled.length - 1) / (xLabelCount - 1));
    for (let i = 0; i < xLabelCount; i++) {
      const idx = Math.min(i * interval, sampled.length - 1);
      xLabels[idx] = formatDateLabel(sampled[idx].date, range);
    }
    return {
      points: sampled.map(p => ({ value: p.close })),
      xLabels, minVal: minVal - pad, maxVal: maxVal + pad,
      periodChange, periodChangePct,
      yMin: formatPrice(minVal), yMax: formatPrice(maxVal),
    };
  }, [historical, range]);

  const chart = chartResult();
  const chartPoints = chart?.points ?? [];
  const isPositive = (chart?.periodChange ?? 0) >= 0;
  const chartColor = isPositive ? theme.accent.positive : theme.accent.negative;

  if (loading) {
    return (
      <SafeAreaView style={s.container}>
        <Spinner color={theme.text.primary} size="large" style={{ marginTop: 32 }} />
      </SafeAreaView>
    );
  }

  // Ohne Quote ist die Seite wertlos: der Kurs fiele auf 0,00 $ zurück und
  // sähe aus wie ein echter Kurs. Lieber ehrlich abbrechen.
  if (!quote && loadError) {
    return (
      <SafeAreaView style={s.container}>
        <Stack.Screen
          options={{
            title: ticker || '',
            headerBackTitle: 'Zurück',
            headerStyle: { backgroundColor: theme.bg.base },
            headerTintColor: theme.text.primary,
          }}
        />
        <ErrorState
          error={loadError}
          onRetry={() => { setLoadError(null); setLoading(true); loadData(); }}
        />
      </SafeAreaView>
    );
  }

  const price = quote?.price ?? 0;
  // Währung der Notierung (USD, EUR, GBX …). Kurse, Kursziele und Marktwert
  // stehen in ihr, Abschlüsse und Werte je Aktie in der Berichtswährung, die
  // der Server bereits auf die Notierung umrechnet. Früher stand überall "$".
  const cur = currencySymbol(quote?.currency ?? profile?.currency);
  const finCur = currencySymbol(incomeData[incomeData.length - 1]?.reportedCurrency ?? quote?.currency ?? profile?.currency);
  const change = quote?.changesPercentage ?? 0;

  // ─── Latest financials for extra metrics ─────────────────
  const latestIncome = incomeData[incomeData.length - 1];
  const latestCF = cashFlowData[cashFlowData.length - 1];

  // Schätzungen kommen absteigend (fernstes Geschäftsjahr zuerst). Für das
  // erwartete KGV zählt das nächste Geschäftsjahr, das noch nicht zu Ende ist.
  const todayIso = new Date().toISOString().slice(0, 10);
  const nextEstimate = [...estimatesData]
    .filter((e: any) => typeof e?.date === 'string' && e.date > todayIso)
    .sort((a: any, b: any) => a.date.localeCompare(b.date))[0];

  const isEtf = !!profile?.isEtf;
  const MAIN_TABS = ALL_TABS.filter(t => {
    if (isEtf && t.hideForEtf) return false;
    if (!isEtf && t.etfOnly) return false;
    return true;
  });

  return (
    <>
      <Stack.Screen
        options={{
          title: ticker || '',
          headerTitleStyle: { fontFamily: theme.family.monoMedium, fontSize: 14, color: theme.text.secondary },
          headerRight: () => (
            // Quadratische, zentrierte Flaeche statt einseitigem marginRight:
            // iOS zeichnet die runde Button-Chrome um den Inhalt, ein
            // asymmetrischer Rand versetzt den Kreis gegen das Glyph.
            <TouchableOpacity
              onPress={toggleWatchlist}
              disabled={watchlistLoading}
              hitSlop={8}
              style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name={inWatchlist ? 'bookmark' : 'bookmark-outline'} size={22}
                color={inWatchlist ? theme.text.primary : theme.text.secondary} />
            </TouchableOpacity>
          ),
        }}
      />

      <ScrollView style={s.scroll} showsVerticalScrollIndicator={false}>

        {/* ── Kopf: Name, Kurs, Veränderung ────────────── */}
        <View style={s.priceHeader}>
          <View style={s.identRow}>
            <StockLogo ticker={ticker!} size={44} borderRadius={11} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.companyName} numberOfLines={2}>{profile?.companyName || ticker}</Text>
              <Text style={s.identMeta} numberOfLines={1}>
                {[ticker, profile?.exchangeShortName || profile?.exchange, isEtf ? 'ETF' : translateSectorName(profile?.sector)].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </View>
          <Text style={s.price} numberOfLines={1} adjustsFontSizeToFit>{fmtDE(price)} {cur}</Text>
          <View style={s.changeRow}>
            <PriceChange value={quote?.change ?? 0} isAbsolute currency={quote?.currency ?? profile?.currency} />
            <PriceChange value={change} />
            <Text style={s.changeMeta}>heute</Text>
          </View>
        </View>

        {/* ── Reiter ───────────────────────────────────── */}
        <UnderlineTabs options={MAIN_TABS.map(t => ({ key: t.key, label: t.label }))} value={activeTab} onChange={setActiveTab} />

        {/* ════════════════════════════════════════════════
            TAB: ÜBERSICHT
        ════════════════════════════════════════════════ */}
        {activeTab === 'overview' && (
          <>
            {/* Chart */}
            <View style={s.chartCard}>
              <View style={s.chartModeToggle}>
                <Segmented
                  options={[{ key: 'simple', label: 'Kurs' }, { key: 'tradingview', label: 'TradingView' }]}
                  value={chartMode}
                  onChange={setChartMode}
                />
              </View>

              {chartMode === 'tradingview' ? (
                <View style={s.tvContainer}>
                  <WebView
                    source={{ html: `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0"><style>*{margin:0;padding:0;box-sizing:border-box;}body{background:${theme.bg.base};overflow:hidden;}</style></head><body><div id="tv" style="width:100%;height:100vh;"></div><script src="https://s3.tradingview.com/tv.js"></script><script>new TradingView.widget({autosize:true,symbol:"${ticker}",interval:"D",timezone:"Europe/Berlin",theme:"dark",style:"1",locale:"de",toolbar_bg:"${theme.bg.card}",enable_publishing:false,hide_side_toolbar:true,allow_symbol_change:false,save_image:false,container_id:"tv"});</script></body></html>` }}
                    style={s.tvWebView}
                    javaScriptEnabled
                    domStorageEnabled
                    startInLoadingState
                    renderLoading={() => (
                      <View style={s.tvLoading}>
                        <Spinner color={theme.text.primary} size="small" />
                        <Text style={{ color: theme.text.muted, fontSize: 12, marginTop: 8 }}>TradingView lädt...</Text>
                      </View>
                    )}
                  />
                </View>
              ) : chartLoading ? (
                <View style={s.chartLoading}><Spinner color={theme.text.primary} size="small" /></View>
              ) : chart && chartPoints.length > 1 ? (
                <>
                  <View style={s.chartPerfRow}>
                    <Text style={[s.chartPerfChange, { color: chartColor }]}>
                      {isPositive ? '+' : '−'}{fmtDE(Math.abs(chart.periodChange))} {cur}{'  '}{isPositive ? '+' : '−'}{fmtDE(Math.abs(chart.periodChangePct))} %
                    </Text>
                    <Text style={s.chartPerfLabel}>{RANGE_LABELS[range]}</Text>
                  </View>
                  <View style={s.chartArea}>
                    {/* gifted-charts kennt kein minValue: yAxisOffset zieht den Sockel
                        von jedem Wert ab, maxValue muss dann relativ dazu sein. */}
                    <LineChart
                      data={chartPoints}
                      width={SCREEN_WIDTH - 32 - 8 - 54}
                      height={160}
                      hideDataPoints color={theme.text.primary} thickness={1.5}
                      startFillColor={theme.text.primary} endFillColor="transparent"
                      startOpacity={0.10} endOpacity={0}
                      areaChart curved initialSpacing={0} endSpacing={0}
                      yAxisOffset={chart.minVal} maxValue={chart.maxVal - chart.minVal}
                      noOfSections={3}
                      yAxisColor="transparent" xAxisColor={theme.border.default}
                      rulesColor={theme.border.default} rulesType="solid"
                      hideYAxisText yAxisLabelWidth={0} xAxisLabelTextStyle={{ color: 'transparent', fontSize: 0 }}
                      backgroundColor="transparent" adjustToWidth
                    />
                    <View style={s.yAxis}>
                      <Text style={s.yLabel}>{chart.yMax}</Text>
                      <Text style={s.yLabel}>{formatPrice((chart.maxVal + chart.minVal) / 2)}</Text>
                      <Text style={s.yLabel}>{chart.yMin}</Text>
                    </View>
                  </View>
                  <View style={s.xAxis}>
                    {chart.xLabels.map((label, i) =>
                      label ? (
                        <Text key={i} style={[s.xLabel, { left: `${(i / (chart.xLabels.length - 1)) * 88}%` as any }]}>
                          {label}
                        </Text>
                      ) : null
                    )}
                  </View>
                  <View style={s.rangePicker}>
                    <Segmented mono stretch options={RANGES.map(r => ({ key: r.label, label: r.label }))} value={range} onChange={setRange} />
                  </View>
                </>
              ) : (
                <View style={s.chartLoading}><Text style={s.noData}>Keine Chartdaten verfügbar</Text></View>
              )}
            </View>

            {/* Kennzahlen — nur für Aktien */}
            {!isEtf && (
            <View style={s.section}>
              <Text style={s.sectionTitle}>Kennzahlen</Text>
              <View style={s.metricsGrid}>
                <MetricCard label="Marktkapitalisierung" value={formatMarketCap(quote?.marketCap, cur)} />
                <MetricCard label="KGV (TTM)" value={quote?.pe ? fmtDE(quote.pe, 1) : '–'} />
                <MetricCard label="KGV erwartet" value={
                  nextEstimate?.estimatedEpsAvg > 0 && quote?.price
                    ? fmtDE(quote.price / nextEstimate.estimatedEpsAvg, 1)
                    : '–'
                } />
                <MetricCard label="52-Wochen-Hoch" value={quote?.yearHigh ? `${fmtDE(quote.yearHigh)} ${cur}` : '–'} />
                <MetricCard label="52-Wochen-Tief" value={quote?.yearLow ? `${fmtDE(quote.yearLow)} ${cur}` : '–'} />
                <MetricCard label="Volumen (Tag)" value={formatVolume(quote?.volume)} />
                <MetricCard label="Ø Volumen" value={formatVolume(quote?.avgVolume)} />
                <MetricCard
                  label="Gewinnmarge"
                  value={latestIncome?.netIncomeRatio ? `${fmtDE(latestIncome.netIncomeRatio * 100, 1)} %` : '–'}
                />
              </View>
            </View>
            )}

            {/* Finanzkennzahlen (Bar chart) — nur für Aktien */}
            {!isEtf && <View style={s.section}>
              <Text style={s.sectionTitle}>Entwicklung über die Jahre</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={s.finTabs}>
                  {([
                    { key: 'revenue',   label: 'Umsatz' },
                    { key: 'ebitda',    label: 'EBITDA' },
                    { key: 'netIncome', label: 'Gewinn' },
                    { key: 'eps',       label: 'EPS' },
                    { key: 'fcf',       label: 'Freier Cashflow' },
                    { key: 'capex',     label: 'Investitionen' },
                    { key: 'dividends', label: 'Dividenden' },
                    { key: 'shares',    label: 'Aktien im Umlauf' },
                  ] as { key: FinBarTab; label: string }[]).map(t => (
                    <TouchableOpacity key={t.key} onPress={() => setFinBarTab(t.key)}
                      style={[s.finTab, finBarTab === t.key && s.finTabActive]}>
                      <Text style={[s.finTabText, finBarTab === t.key && s.finTabTextActive]}>{t.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
              {finLoading ? (
                <View style={s.finLoading}><Spinner color={theme.text.primary} size="small" /></View>
              ) : (() => {
                // Determine data source and field
                const isCashflowTab = finBarTab === 'fcf' || finBarTab === 'capex' || finBarTab === 'dividends';
                const rows = isCashflowTab ? cashFlowData : incomeData;
                const fieldMap: Record<FinBarTab, string> = {
                  revenue: 'revenue',
                  netIncome: 'netIncome',
                  fcf: 'freeCashFlow',
                  ebitda: 'ebitda',
                  eps: 'eps',
                  capex: 'capitalExpenditure',
                  dividends: 'dividendsPaid',
                  shares: 'weightedAverageShsOut',
                };
                const field = fieldMap[finBarTab];
                const isEps = finBarTab === 'eps';
                const isShares = finBarTab === 'shares';
                // EPS and shares use different scale
                const scale = isEps || isShares ? 1 : 1e9;
                const useAbsValue = finBarTab === 'capex' || finBarTab === 'dividends';

                if (!rows.length) return <View style={s.finLoading}><Text style={s.noData}>Keine Daten</Text></View>;

                const barData = rows.map(row => {
                  const rawVal = row[field] ?? 0;
                  const val = useAbsValue ? Math.abs(rawVal) / scale : rawVal / scale;
                  const isNeg = !useAbsValue && val < 0;
                  const displayVal = Math.abs(val);
                  return {
                    value: displayVal || 0.001,
                    label: row.calendarYear || row.date?.slice(0, 4) || '',
                    frontColor: isNeg ? theme.accent.negative : theme.text.primary,
                    topLabelComponent: () => (
                      <Text style={s.barTopLabel}>
                        {isNeg ? '−' : ''}
                        {isEps ? `${fmtDE(displayVal)} ${finCur}` : isShares ? formatCount(displayVal * 1e9) : (displayVal >= 100 ? fmtDE(displayVal, 0) : fmtDE(displayVal, 1))}
                      </Text>
                    ),
                  };
                });

                const latestRow = rows[rows.length - 1];
                const prevRow = rows[rows.length - 2];
                const latestRaw = latestRow?.[field] ?? 0;
                const prevRaw = prevRow?.[field] ?? 0;
                const latestVal = useAbsValue ? Math.abs(latestRaw) / scale : latestRaw / scale;
                const prevVal = useAbsValue ? Math.abs(prevRaw) / scale : prevRaw / scale;
                const yoyPct = prevVal !== 0 ? ((latestVal - prevVal) / Math.abs(prevVal)) * 100 : null;

                const latestDisplay = isEps
                  ? `${fmtDE(latestVal)} ${finCur}`
                  : isShares
                    ? formatCount(latestVal * 1e9)
                    : `${latestVal < 0 ? '−' : ''}${formatBigNumber(Math.abs(latestVal * 1e9), finCur)}`;

                return (
                  <>
                    {(() => {
                      // Alle Jahre müssen ohne Wischen ins Bild passen
                      const chartW = SCREEN_WIDTH - 32 - 28;
                      const slot = (chartW - 12) / Math.max(1, barData.length);
                      const barW = Math.max(8, Math.min(30, slot * 0.64));
                      return (
                        <BarChart
                          data={barData}
                          barWidth={barW}
                          spacing={Math.max(2, slot - barW)}
                          hideRules disableScroll
                          xAxisColor={theme.border.default} yAxisColor="transparent" hideYAxisText
                          noOfSections={4} barBorderTopLeftRadius={3} barBorderTopRightRadius={3}
                          xAxisLabelTextStyle={{ color: theme.text.tertiary, fontSize: 9, fontFamily: theme.family.mono }}
                          backgroundColor="transparent" width={chartW} height={150} initialSpacing={6} endSpacing={0}
                          maxValue={Math.max(...barData.map(d => d.value)) * 1.15}
                        />
                      );
                    })()}
                    <View style={s.finSummaryRow}>
                      <Text style={s.finSummaryLabel}>
                        {latestRow?.calendarYear || latestRow?.date?.slice(0, 4)}: {' '}
                        <Text style={s.finSummaryValue}>{latestDisplay}</Text>
                      </Text>
                      {yoyPct !== null && (
                        <Text style={[s.finSummaryPct, { color: yoyPct >= 0 ? theme.accent.positive : theme.accent.negative }]}>
                          {yoyPct >= 0 ? '+' : '−'}{fmtDE(Math.abs(yoyPct), 1)} % zum Vorjahr
                        </Text>
                      )}
                    </View>
                  </>
                );
              })()}
            </View>}

            {/* Bewertung — nur für Aktien */}
            {!isEtf && keyMetrics && (
              <View style={s.section}>
                {/* Werte zum Ende des Geschäftsjahres, deshalb weicht das KGV vom aktuellen oben ab */}
                <Text style={s.sectionTitle}>Bewertung zum Geschäftsjahr{keyMetrics.calendarYear ? ` ${keyMetrics.calendarYear}` : ''}</Text>
                <View style={s.metricsGrid}>
                  <MetricCard label="KGV" value={keyMetrics.peRatio ? fmtDE(keyMetrics.peRatio, 1) : '–'} />
                  <MetricCard label="KUV" value={keyMetrics.priceToSalesRatio ? fmtDE(keyMetrics.priceToSalesRatio, 1) : '–'} />
                  <MetricCard label="KBV" value={keyMetrics.pbRatio ? fmtDE(keyMetrics.pbRatio, 1) : '–'} />
                  <MetricCard label="EV/EBITDA" value={keyMetrics.enterpriseValueOverEBITDA ? fmtDE(keyMetrics.enterpriseValueOverEBITDA, 1) : '–'} />
                  <MetricCard label="FCF-Rendite" value={keyMetrics.freeCashFlowYield ? `${fmtDE(keyMetrics.freeCashFlowYield * 100, 1)} %` : '–'} />
                  <MetricCard label="Div.-Rendite" value={keyMetrics.dividendYield ? `${fmtDE(keyMetrics.dividendYield * 100, 2)} %` : '–'} />
                </View>
              </View>
            )}

            {/* AI Bulls & Bears — nicht für ETFs */}
            {!isEtf && <View style={s.section}>
              <View style={s.aiHeader}>
                <Text style={[s.sectionTitle, { marginBottom: 0 }]}>60-Sekunden-Check</Text>
                {!isPremium && (
                  <View style={s.premiumBadge}>
                    <Ionicons name="lock-closed" size={10} color={theme.text.secondary} />
                    <Text style={s.premiumBadgeText}>Premium</Text>
                  </View>
                )}
              </View>
              {isPremium ? (
                aiLoading ? (
                  <View style={s.aiLoadingWrap}>
                    <Spinner color={theme.text.primary} size="small" />
                    <Text style={s.aiLoadingText}>Analyse wird geladen…</Text>
                  </View>
                ) : (
                  <View style={s.aiBullsBears}>
                    <View style={[s.aiCol, s.bullsCol]}>
                      <View style={s.aiColHeader}>
                        <View style={s.bullDot} />
                        <Text style={s.bullLabel}>Dafür spricht</Text>
                      </View>
                      {bulls.map(b => (
                        <View key={b.id} style={s.argRow}>
                          <View style={s.bullDot} />
                          <Text style={s.argText}>{b.text}</Text>
                        </View>
                      ))}
                    </View>
                    <View style={[s.aiCol, s.bearsCol]}>
                      <View style={s.aiColHeader}>
                        <View style={s.bearDot} />
                        <Text style={s.bearLabel}>Dagegen spricht</Text>
                      </View>
                      {bears.map(b => (
                        <View key={b.id} style={s.argRow}>
                          <View style={s.bearDot} />
                          <Text style={s.argText}>{b.text}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                )
              ) : (
                <View style={s.lockedCard}>
                  <Text style={s.lockedTitle}>Nur mit Premium</Text>
                  <Text style={s.lockedDesc}>Die wichtigsten Argumente für und gegen die Aktie, aus den Zahlen von Finclue erstellt.</Text>
                  <View style={s.blurPreview} pointerEvents="none">
                    <View style={s.previewRow}><View style={[s.previewLine, { width: '90%' }]} /></View>
                    <View style={s.previewRow}><View style={[s.previewLine, { width: '75%' }]} /></View>
                    <View style={s.previewRow}><View style={[s.previewLine, { width: '85%' }]} /></View>
                  </View>
                </View>
              )}
            </View>}

            {/* ETF-Details */}
            {isEtf && profile?.expenseRatio != null && (
              <View style={s.section}>
                <SectionHeader title="ETF-Details" />
                <InfoRows rows={[
                  { label: 'Laufende Kosten (TER)', value: `${fmtDE(profile.expenseRatio * 100, 2)} %` },
                  profile?.aum ? { label: 'Fondsvolumen', value: formatMarketCap(profile.aum, cur) } : null,
                  profile?.etfProvider ? { label: 'Anbieter', value: String(profile.etfProvider), plain: true } : null,
                ]} />
              </View>
            )}

            {/* Beschreibung */}
            {profile?.description ? (
              <View style={s.section}>
                <SectionHeader title={isEtf ? 'Über den ETF' : 'Über das Unternehmen'} />
                <Card padded>
                  <Text style={s.bodyText} numberOfLines={descExpanded ? undefined : 6}>{profile.description}</Text>
                  {profile.description.length > 300 ? (
                    <TouchableOpacity onPress={() => setDescExpanded(v => !v)} hitSlop={10} activeOpacity={0.7} style={s.moreLink}>
                      <Text style={s.moreLinkText}>{descExpanded ? 'Weniger anzeigen' : 'Mehr anzeigen'}</Text>
                    </TouchableOpacity>
                  ) : null}
                </Card>
              </View>
            ) : null}

            {/* Finclue AI: nur für Konten mit Zugang */}
            {aiAccess === true && (
              <View style={s.section}>
                <Button
                  variant="secondary"
                  label={`Finclue AI zu ${ticker} fragen`}
                  onPress={() => router.push({ pathname: '/(tabs)/ai', params: { ticker: ticker! } })}
                />
              </View>
            )}

            {/* Kursalarm — deaktiviert bis Post-Launch */}

            {/* Nachrichten */}
            <View style={s.section}>
              <SectionHeader title="Nachrichten" />
              {newsLoading ? (
                <LoadingBlock compact />
              ) : newsArticles.length === 0 ? (
                <Text style={s.emptyLine}>Keine aktuellen Nachrichten zu {ticker}.</Text>
              ) : (
                <Card>
                  {newsArticles.map((article: any, i: number) => (
                    <TouchableOpacity
                      key={i}
                      style={[s.row, i > 0 && s.rowBorder]}
                      onPress={() => { if (article.url) Linking.openURL(article.url); }}
                      activeOpacity={0.7}
                      accessibilityRole="link"
                    >
                      <View style={[s.rowInfo, { gap: 5 }]}>
                        <Text style={s.newsTitle} numberOfLines={2}>{article.title}</Text>
                        <Text style={s.rowMeta} numberOfLines={1}>
                          {[article.site, newsAge(article.publishedDate)].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      <Ionicons name="open-outline" size={14} color={theme.text.muted} />
                    </TouchableOpacity>
                  ))}
                </Card>
              )}
            </View>

            {/* Ähnliche Aktien */}
            {similarStocks.length > 0 && (
              <View style={s.section}>
                <SectionHeader title="Ähnliche Aktien" meta={translateSectorName(profile?.sector) || undefined} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.similarScroll} contentContainerStyle={s.similarRow}>
                  {similarStocks.map(stock => {
                    const sym = stock.symbol || stock.ticker;
                    const chg = stock.changesPercentage ?? stock.changePercentage ?? 0;
                    return (
                      <TouchableOpacity key={sym} style={s.similarCard} activeOpacity={0.7}
                        onPress={() => router.push(`/stock/${sym}`)}>
                        <StockLogo ticker={sym} size={34} borderRadius={9} />
                        <Text style={s.similarTicker} numberOfLines={1}>{sym}</Text>
                        <Text style={[s.similarChange, { color: chg >= 0 ? theme.accent.positive : theme.accent.negative }]}>
                          {fmtSigned(chg, 1)} %
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}
          </>
        )}

        {/* ════════════════════════════════════════════════
            TAB: QUARTALSZAHLEN
        ════════════════════════════════════════════════ */}
        {activeTab === 'earnings' && (
          <View style={s.tabContent}>
            <Segmented
              stretch
              options={[{ key: 'transcript', label: 'Transkript' }, { key: 'surprises', label: 'Überraschungen' }]}
              value={earningsSubTab}
              onChange={(key) => {
                setEarningsSubTab(key);
                if (key === 'surprises') loadEarningSurprises();
              }}
            />

            {/* ── Transkript ── */}
            {earningsSubTab === 'transcript' && (
              transcriptLoading ? (
                <LoadingBlock />
              ) : transcripts.length === 0 ? (
                <EmptyState mark={0} title="Kein Transkript verfügbar" text={`Für ${ticker} liegt keine Telefonkonferenz zu den Quartalszahlen vor.`} />
              ) : (() => {
                const t = transcripts[selectedTIdx] ?? transcripts[0];
                return (
                  <>
                    <View>
                      <Segmented
                        mono
                        scroll
                        options={transcripts.map((tr, i) => ({ key: String(i), label: `Q${tr.quarter} ${tr.year}` }))}
                        value={String(selectedTIdx)}
                        onChange={(key) => {
                          setSelectedTIdx(Number(key));
                          setShowFullTranscript(false);
                          setAiSummary(null);
                        }}
                      />
                      <Text style={[s.metaLine, { marginTop: 10 }]}>Telefonkonferenz vom {fmtDate(t.date, 'long')}</Text>
                    </View>

                    {/* Zusammenfassung von Finclue AI */}
                    <View>
                      <View style={s.aiHeader}>
                        <Text style={[s.sectionTitle, { marginBottom: 0 }]}>Zusammenfassung</Text>
                        {!isPremium && (
                          <View style={s.premiumBadge}>
                            <Ionicons name="lock-closed" size={10} color={theme.text.secondary} />
                            <Text style={s.premiumBadgeText}>Premium</Text>
                          </View>
                        )}
                      </View>
                      {isPremium ? (
                        <Card padded>
                          {summaryLoading ? (
                            <LoadingBlock compact label="Zusammenfassung wird erstellt …" />
                          ) : aiSummary ? (
                            summaryBlocks(aiSummary).map((b, i) =>
                              b.kind === 'heading' ? (
                                <Text key={i} style={[s.sumHeading, i === 0 && { marginTop: 0 }]}>{b.text}</Text>
                              ) : b.kind === 'bullet' ? (
                                <View key={i} style={s.sumBulletRow}>
                                  <View style={s.sumDot} />
                                  <Text style={s.sumBulletText}>{b.text}</Text>
                                </View>
                              ) : (
                                <Text key={i} style={s.sumText}>{b.text}</Text>
                              )
                            )
                          ) : (
                            <>
                              <Text style={s.bodyText}>
                                Finclue AI fasst die wichtigsten Aussagen und Zahlen dieser Telefonkonferenz für dich zusammen.
                              </Text>
                              <Button
                                small
                                label="Zusammenfassung erstellen"
                                onPress={() => loadAiSummary(t)}
                                style={{ alignSelf: 'flex-start', marginTop: 14 }}
                              />
                            </>
                          )}
                        </Card>
                      ) : (
                        <View style={s.lockedCard}>
                          <Text style={s.lockedTitle}>Nur mit Premium</Text>
                          <Text style={s.lockedDesc}>Die wichtigsten Aussagen und Zahlen der Telefonkonferenz, von Finclue AI zusammengefasst.</Text>
                          <View style={s.blurPreview} pointerEvents="none">
                            <View style={s.previewRow}><View style={[s.previewLine, { width: '95%' }]} /></View>
                            <View style={s.previewRow}><View style={[s.previewLine, { width: '80%' }]} /></View>
                            <View style={s.previewRow}><View style={[s.previewLine, { width: '88%' }]} /></View>
                          </View>
                        </View>
                      )}
                    </View>

                    {/* Wortlaut */}
                    <View>
                      <SectionHeader title="Transkript der Telefonkonferenz" />
                      <Card padded>
                        <Text style={s.bodyText} numberOfLines={showFullTranscript ? undefined : 12}>
                          {t.content}
                        </Text>
                        <Button
                          small
                          variant="secondary"
                          label={showFullTranscript ? 'Weniger anzeigen' : 'Ganzes Transkript anzeigen'}
                          onPress={() => setShowFullTranscript(v => !v)}
                          style={{ marginTop: 14 }}
                        />
                      </Card>
                    </View>
                  </>
                );
              })()
            )}

            {/* ── Überraschungen ── */}
            {earningsSubTab === 'surprises' && (
              surprisesLoading ? (
                <LoadingBlock />
              ) : earningSurprises.length === 0 ? (
                <EmptyState mark={0} title="Keine Überraschungen verfügbar" text={`Für ${ticker} gibt es keinen Vergleich zwischen erwartetem und gemeldetem Gewinn.`} />
              ) : (
                <View>
                  <SectionHeader title="Gewinn je Aktie" meta="erwartet und gemeldet" />
                  <Card>
                    <View style={s.tHead}>
                      <Text style={[s.tHeadText, { flex: 1.2 }]} numberOfLines={1}>Datum</Text>
                      <Text style={[s.tHeadText, s.tRight, { flex: 1 }]} numberOfLines={1}>Erwartet</Text>
                      <Text style={[s.tHeadText, s.tRight, { flex: 1 }]} numberOfLines={1}>Gemeldet</Text>
                      <Text style={[s.tHeadText, s.tRight, { flex: 1.1 }]} numberOfLines={1}>Abweichung</Text>
                    </View>
                    {earningSurprises.map((item, i) => {
                      const est = item.estimatedEarning != null ? Number(item.estimatedEarning) : null;
                      const act = item.actualEarningResult != null ? Number(item.actualEarningResult) : null;
                      const pct = est != null && act != null && est !== 0 ? ((act - est) / Math.abs(est)) * 100 : null;
                      const pctColor = pct == null ? theme.text.muted : pct >= 0 ? theme.accent.positive : theme.accent.negative;
                      return (
                        <View key={i} style={s.tRow}>
                          <Text style={[s.tCell, s.tCellDim, { flex: 1.2 }]} numberOfLines={1}>{fmtDate(item.date)}</Text>
                          <Text style={[s.tCell, s.tCellDim, s.tRight, { flex: 1 }]} numberOfLines={1}>
                            {est != null ? `${fmtNeg(est)} ${finCur}` : '–'}
                          </Text>
                          <Text style={[s.tCell, s.tRight, { flex: 1 }]} numberOfLines={1}>
                            {act != null ? `${fmtNeg(act)} ${finCur}` : '–'}
                          </Text>
                          <Text style={[s.tCell, s.tRight, { flex: 1.1, color: pctColor }]} numberOfLines={1}>
                            {pct != null ? `${fmtSigned(pct, 1)} %` : '–'}
                          </Text>
                        </View>
                      );
                    })}
                  </Card>
                </View>
              )
            )}
          </View>
        )}

        {/* ════════════════════════════════════════════════
            TAB: SUPERINVESTOREN
        ════════════════════════════════════════════════ */}
        {activeTab === 'investors' && (
          <View style={s.tabContent}>
            {siLoading ? (
              <LoadingBlock />
            ) : siPositions.length === 0 ? (
              <EmptyState mark={0} title="Keine Superinvestoren" text={`Keiner der beobachteten Investoren meldet derzeit eine Position in ${ticker}.`} />
            ) : (
              <>
                {siSummary && (
                  <View style={s.stats}>
                    <View style={s.statsRow}>
                      <View style={s.stat}>
                        <Text style={s.statLabel}>Investoren</Text>
                        <Text style={s.statValue}>{siSummary.totalInvestors}</Text>
                      </View>
                      <View style={s.statDivider} />
                      <View style={s.stat}>
                        <Text style={s.statLabel}>Gesamtwert</Text>
                        <Text style={s.statValue} numberOfLines={1}>
                          {typeof siSummary.totalValue === 'number' ? formatMarketCap(siSummary.totalValue) : siSummary.formattedTotalValue}
                        </Text>
                      </View>
                    </View>
                    <View style={[s.statsRow, s.rowBorder]}>
                      <View style={s.stat}>
                        <Text style={s.statLabel}>Aufgestockt</Text>
                        <Text style={[s.statValueMono, siSummary.increasingTrends > 0 && { color: theme.accent.positive }]}>{siSummary.increasingTrends ?? 0}</Text>
                      </View>
                      <View style={s.statDivider} />
                      <View style={s.stat}>
                        <Text style={s.statLabel}>Reduziert</Text>
                        <Text style={[s.statValueMono, siSummary.decreasingTrends > 0 && { color: theme.accent.negative }]}>{siSummary.decreasingTrends ?? 0}</Text>
                      </View>
                      {siSummary.newPositions != null && (
                        <>
                          <View style={s.statDivider} />
                          <View style={s.stat}>
                            <Text style={s.statLabel}>Neu gekauft</Text>
                            <Text style={[s.statValueMono, siSummary.newPositions > 0 && { color: theme.accent.positive }]}>{siSummary.newPositions}</Text>
                          </View>
                        </>
                      )}
                    </View>
                  </View>
                )}

                <View>
                  <SectionHeader title="Wer die Aktie hält" meta="nach Positionsgröße" />
                  <Card>
                    {siPositions.map((pos: any, i: number) => {
                      const p = pos.position || {};
                      const isNew = !!p.isNewPosition;
                      const change = typeof p.changeSharePercentage === 'number' ? p.changeSharePercentage : 0;
                      const trendColor = isNew || p.trend === 'increasing'
                        ? theme.accent.positive
                        : p.trend === 'decreasing' ? theme.accent.negative : theme.text.tertiary;
                      const slug = pos.investor?.slug || pos.investor?.name?.toLowerCase() || '';
                      const name = investorDisplayName(investorDir, slug, pos.investor?.name);
                      const share = typeof p.portfolioPercentage === 'number'
                        ? `${fmtDE(p.portfolioPercentage, 2)} % des Depots`
                        : p.formattedPortfolioPercentage ? `${String(p.formattedPortfolioPercentage).replace('%', ' %')} des Depots` : '';
                      return (
                        <TouchableOpacity key={slug || i} style={[s.row, i > 0 && s.rowBorder]} activeOpacity={0.7}
                          onPress={() => { if (slug) router.push(`/investor/${slug}`); }}>
                          <InvestorAvatar slug={slug} name={name} size={36} />
                          <View style={s.rowInfo}>
                            <Text style={s.rowTitle} numberOfLines={1}>{name}</Text>
                            {share ? <Text style={s.rowMeta} numberOfLines={1}>{share}</Text> : null}
                          </View>
                          <View style={s.rowRight}>
                            <Text style={s.rowValue}>
                              {typeof p.value === 'number' ? formatMarketCap(p.value) : p.formattedValue || '–'}
                            </Text>
                            {isNew ? (
                              <Text style={[s.rowSub, { color: trendColor }]}>Neu</Text>
                            ) : change !== 0 ? (
                              <Text style={[s.rowSub, { color: trendColor }]}>{fmtSigned(change, 1)} %</Text>
                            ) : null}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </Card>
                </View>
              </>
            )}
          </View>
        )}

        {/* ════════════════════════════════════════════════
            TAB: INSIDER
        ════════════════════════════════════════════════ */}
        {activeTab === 'insider' && (
          <View style={s.tabContent}>
            {insiderLoading ? (
              <LoadingBlock />
            ) : insiderData.length === 0 ? (
              <EmptyState mark={0} title="Keine Insider-Geschäfte" text={`Für ${ticker} liegen keine aktuellen Meldungen von Führungskräften vor.`} />
            ) : (
              <View>
                <SectionHeader title="Letzte Meldungen" meta={String(insiderData.length)} />
                <Card>
                  {insiderData.map((tx: any, i: number) => {
                    const kind = insiderKind(tx);
                    const kindColor = kind.tone === 'buy' ? theme.accent.positive : kind.tone === 'sell' ? theme.accent.negative : theme.text.secondary;
                    const shares = Number(tx.securitiesTransacted) || 0;
                    const val = tx.price && shares ? tx.price * shares : null;
                    const role = ownerLabel(tx.typeOfOwner);
                    return (
                      <View key={i} style={[s.row, { alignItems: 'flex-start' }, i > 0 && s.rowBorder]}>
                        <View style={s.rowInfo}>
                          <Text style={s.rowTitle} numberOfLines={1}>{tidyName(tx.reportingName)}</Text>
                          {role ? <Text style={s.rowText} numberOfLines={1}>{role}</Text> : null}
                          <Text style={[s.rowMeta, { marginTop: 2 }]} numberOfLines={1}>
                            <Text style={{ color: kindColor }}>{kind.label}</Text>
                            {shares ? `  ${shares.toLocaleString('de-DE')} Stück` : ''}
                          </Text>
                        </View>
                        <View style={s.rowRight}>
                          <Text style={s.rowValue}>{val ? formatMarketCap(val, cur) : '–'}</Text>
                          <Text style={s.rowSub}>{fmtDate(tx.transactionDate)}</Text>
                        </View>
                      </View>
                    );
                  })}
                </Card>
              </View>
            )}
          </View>
        )}

        {/* ════════════════════════════════════════════════
            TAB: FINANZEN (Detail)
        ════════════════════════════════════════════════ */}
        {activeTab === 'financials' && (
          <View style={s.tabContent}>
            <Segmented
              stretch
              options={[{ key: 'income', label: 'GuV' }, { key: 'balance', label: 'Bilanz' }, { key: 'cashflow', label: 'Cashflow' }]}
              value={finDetailTab}
              onChange={setFinDetailTab}
            />

            {finLoading ? (
              <LoadingBlock />
            ) : (() => {
              const rawRows = finDetailTab === 'balance' ? balanceData : finDetailTab === 'cashflow' ? cashFlowData : incomeData;
              // Neuestes Geschäftsjahr zuerst, direkt neben den Bezeichnungen
              const rows = [...rawRows].reverse();
              if (!rows.length) {
                return <EmptyState mark={0} title="Keine Finanzdaten" text={`Für ${ticker} liegen keine Jahresabschlüsse vor.`} />;
              }
              const fields = FIN_FIELDS[finDetailTab];
              // Eine Einheit für die ganze Tabelle: sie steht im Tabellenkopf, nicht in jeder Zelle
              const scale = moneyScale(rows.flatMap(r => fields.filter(f => !f.kind).map(f => Number(r[f.key]) || 0)), finCur);
              return (
                <View>
                  <SectionHeader title={FIN_TITLES[finDetailTab]} meta="je Geschäftsjahr" />
                  <DataTable
                    corner={`in ${scale.unit}`}
                    columns={rows.map(r => String(r.calendarYear || r.date?.slice(0, 4) || ''))}
                    rows={fields.map(f => ({ label: f.label, cells: rows.map(r => finCell(r[f.key], f, scale.div, finCur)) }))}
                  />
                </View>
              );
            })()}
          </View>
        )}

        {/* ════════════════════════════════════════════════
            TAB: BEWERTUNG
        ════════════════════════════════════════════════ */}
        {activeTab === 'valuation' && (
          <View style={s.tabContent}>
            {valuationLoading ? (
              <LoadingBlock />
            ) : valuationData.length === 0 ? (
              <EmptyState mark={0} title="Keine Bewertungsdaten" text={`Für ${ticker} liegen keine Bewertungskennzahlen vor.`} />
            ) : (() => {
              const valuationRows = [...valuationData].reverse();
              return (
                <View>
                  <SectionHeader title="Bewertung im Verlauf" meta="zum Geschäftsjahresende" />
                  <DataTable
                    corner="Geschäftsjahr"
                    columns={valuationRows.map(r => String(r.calendarYear || r.date?.slice(0, 4) || ''))}
                    rows={VALUATION_FIELDS.map(f => ({
                      label: f.label,
                      cells: valuationRows.map(r => {
                        const val = r[f.key];
                        if (val === null || val === undefined || isNaN(val)) return { text: '–', color: theme.text.muted };
                        return { text: f.percent ? `${fmtNeg(val * 100, 1)} %` : fmtNeg(val, 1) };
                      }),
                    }))}
                  />
                </View>
              );
            })()}

            {/* ── Erwartetes KGV ───────────────────────── */}
            {!valuationLoading && estimatesData.length > 0 && (() => {
              const currentYear = new Date().getFullYear();
              const currentPE = quote?.pe && quote.pe > 0 ? quote.pe : null;
              const currentEPS = quote?.eps && quote.eps > 0 ? quote.eps : null;
              const currentPrice2 = quote?.price ?? 0;

              const futureRows = estimatesData
                .filter((e: any) => parseInt(e.date?.slice(0, 4), 10) > currentYear)
                .sort((a: any, b: any) => a.date.localeCompare(b.date))
                .slice(0, 4)
                .map((e: any) => ({
                  year: e.date?.slice(0, 4),
                  eps: e.estimatedEpsAvg,
                  pe: e.estimatedEpsAvg > 0 && currentPrice2 > 0 ? currentPrice2 / e.estimatedEpsAvg : null,
                  analysts: e.numberAnalystsEstimatedEps,
                }));

              if (futureRows.length === 0) return null;

              // Zahl der Analysten aus dem nächsten gezeigten Jahr, nicht aus dem fernsten
              const analystCount = futureRows[0].analysts;

              return (
                <View>
                  <SectionHeader title="Erwartetes KGV" meta={analystCount ? `${analystCount} Analysten` : undefined} />
                  <Card>
                    <View style={s.tHead}>
                      <Text style={[s.tHeadText, { flex: 1.3 }]} numberOfLines={1}>Zeitraum</Text>
                      <Text style={[s.tHeadText, s.tRight, { flex: 1.1 }]} numberOfLines={1}>Gewinn je Aktie</Text>
                      <Text style={[s.tHeadText, s.tRight, { flex: 0.8 }]} numberOfLines={1}>KGV</Text>
                    </View>
                    <View style={s.tRow}>
                      <Text style={[s.tLabel, { flex: 1.3 }]} numberOfLines={1}>Letzte 12 Monate</Text>
                      <Text style={[s.tCell, s.tCellDim, s.tRight, { flex: 1.1 }]} numberOfLines={1}>
                        {currentEPS ? `${fmtDE(currentEPS)} ${finCur}` : '–'}
                      </Text>
                      <Text style={[s.tCell, s.tRight, { flex: 0.8 }, !currentPE && { color: theme.text.muted }]} numberOfLines={1}>
                        {currentPE ? fmtDE(currentPE, 1) : '–'}
                      </Text>
                    </View>
                    {futureRows.map((row, i) => (
                      <View key={i} style={s.tRow}>
                        <Text style={[s.tCell, s.tCellDim, { flex: 1.3 }]} numberOfLines={1}>GJ {row.year}</Text>
                        <Text style={[s.tCell, s.tCellDim, s.tRight, { flex: 1.1 }]} numberOfLines={1}>
                          {row.eps != null ? `${fmtNeg(row.eps)} ${finCur}` : '–'}
                        </Text>
                        <Text style={[s.tCell, s.tRight, { flex: 0.8 }, row.pe == null && { color: theme.text.muted }]} numberOfLines={1}>
                          {row.pe != null ? fmtDE(row.pe, 1) : '–'}
                        </Text>
                      </View>
                    ))}
                  </Card>
                  <Text style={s.footnote}>
                    Aktueller Kurs geteilt durch den Gewinn je Aktie, den Analysten im Schnitt erwarten.
                  </Text>
                </View>
              );
            })()}
          </View>
        )}

        {/* ════════════════════════════════════════════════
            TAB: HOLDINGS (ETF)
        ════════════════════════════════════════════════ */}
        {activeTab === 'holdings' && (
          <View style={s.tabContent}>
            {etfHoldingsLoading ? (
              <LoadingBlock />
            ) : etfHoldings.length === 0 ? (
              <EmptyState mark={0} title="Keine Positionen verfügbar" text="Für diesen ETF liegt keine aktuelle Aufstellung vor." />
            ) : (
              <View>
                <SectionHeader
                  title="Größte Positionen"
                  meta={etfHoldings[0]?.date ? `Stand ${fmtDate(etfHoldings[0].date, 'full')}` : String(etfHoldings.length)}
                />
                <Card>
                  {etfHoldings.map((h: any, i: number) => (
                    <TouchableOpacity
                      key={i}
                      style={[s.row, i > 0 && s.rowBorder]}
                      onPress={() => { if (h.symbol) router.push(`/stock/${h.symbol}`); }}
                      activeOpacity={h.symbol ? 0.7 : 1}
                    >
                      <Text style={s.rank}>{i + 1}</Text>
                      {h.symbol ? <StockLogo ticker={h.symbol} size={32} borderRadius={8} /> : <View style={s.logoGap} />}
                      <View style={s.rowInfo}>
                        <Text style={s.rowTitle} numberOfLines={1}>{tidyName(h.name) || h.symbol || '–'}</Text>
                        {h.symbol ? <Text style={s.rowMeta} numberOfLines={1}>{h.symbol}</Text> : null}
                      </View>
                      <View style={s.rowRight}>
                        <Text style={s.rowValue}>{h.pctVal != null ? `${fmtDE(h.pctVal, 2)} %` : '–'}</Text>
                        {h.valUsd > 0 ? <Text style={s.rowSub}>{formatMarketCap(h.valUsd)}</Text> : null}
                      </View>
                    </TouchableOpacity>
                  ))}
                </Card>
              </View>
            )}
          </View>
        )}

        {/* ════════════════════════════════════════════════
            TAB: SCHÄTZUNGEN
        ════════════════════════════════════════════════ */}
        {activeTab === 'estimates' && (
          <View style={s.tabContent}>
            {estimatesLoading ? (
              <LoadingBlock />
            ) : (() => {
              // Empfehlungen
              const buy = (ratings?.analystRatingsbuy || 0) + (ratings?.analystRatingsStrongBuy || 0);
              const hold = ratings?.analystRatingsHold || 0;
              const sell = (ratings?.analystRatingsSell || 0) + (ratings?.analystRatingsStrongSell || 0);
              const total = buy + hold + sell;
              const buyPct = total > 0 ? (buy / total) * 100 : 0;
              const consensus = buyPct >= 60 ? 'Kaufen' : buyPct >= 40 ? 'Halten' : 'Verkaufen';
              const segments = [
                { label: 'Kaufen', count: buy, color: theme.text.primary },
                { label: 'Halten', count: hold, color: theme.text.secondary },
                { label: 'Verkaufen', count: sell, color: theme.text.muted },
              ];

              // Kursziele
              const currentPrice = quote?.price;
              const targets: number[] = priceTargets.map(t => t.priceTarget).filter(Boolean);
              const avgTarget = targets.length > 0 ? targets.reduce((a, b) => a + b, 0) / targets.length : null;
              const highTarget = targets.length > 0 ? Math.max(...targets) : null;
              const lowTarget = targets.length > 0 ? Math.min(...targets) : null;
              const upside = avgTarget && currentPrice ? ((avgTarget - currentPrice) / currentPrice) * 100 : null;

              // Schätzungen: nächstes Geschäftsjahr zuerst
              const estRows = [...estimatesData].sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)));
              const revScale = moneyScale(estRows.flatMap((e: any) => [e.estimatedRevenueAvg, e.estimatedRevenueLow, e.estimatedRevenueHigh].map(v => Number(v) || 0)), finCur);

              const nothing = total === 0 && priceTargets.length === 0 && estRows.length === 0;

              return (
                <>
                  {nothing && (
                    <EmptyState mark={0} title="Keine Schätzungen verfügbar" text={`Für ${ticker} liegen keine Empfehlungen, Kursziele oder Schätzungen von Analysten vor.`} />
                  )}

                  {/* ── Empfehlungen der Analysten ── */}
                  {total > 0 && (
                    <View>
                      <SectionHeader title="Empfehlungen der Analysten" />
                      <Card padded>
                        <View style={s.consHead}>
                          <Text style={type.h2}>{consensus}</Text>
                          <Text style={s.metaLine}>{total} Empfehlungen</Text>
                        </View>
                        <View style={s.consBar}>
                          {segments.filter(seg => seg.count > 0).map(seg => {
                            const pct = (seg.count / total) * 100;
                            return (
                              <View key={seg.label} style={[s.consSeg, { flex: seg.count, backgroundColor: seg.color }]}>
                                {pct >= 14 ? <Text style={s.consSegText} numberOfLines={1}>{fmtDE(pct, 0)} %</Text> : null}
                              </View>
                            );
                          })}
                        </View>
                        <View style={s.legend}>
                          {segments.map(seg => (
                            <View key={seg.label} style={s.legendItem}>
                              <View style={[s.legendBox, { backgroundColor: seg.color }]} />
                              <Text style={s.legendText}>{seg.label} <Text style={s.legendNum}>{seg.count}</Text></Text>
                            </View>
                          ))}
                        </View>
                      </Card>
                    </View>
                  )}

                  {/* ── Kursziele ── */}
                  {priceTargets.length > 0 && (
                    <View>
                      <SectionHeader title="Kursziele" meta={targets.length > 0 ? `aus ${targets.length} Einschätzungen` : undefined} />
                      <View style={s.stats}>
                        <View style={s.ptTop}>
                          <View>
                            <Text style={s.statLabel}>Mittleres Kursziel</Text>
                            <Text style={s.ptValue} numberOfLines={1}>{avgTarget != null ? `${fmtDE(avgTarget, 2)} ${cur}` : '–'}</Text>
                          </View>
                          {upside != null && (
                            <View style={{ alignItems: 'flex-end' }}>
                              <Text style={s.statLabel}>Abstand zum Kurs</Text>
                              <Text style={[s.ptUpside, { color: upside >= 0 ? theme.accent.positive : theme.accent.negative }]}>
                                {fmtSigned(upside, 1)} %
                              </Text>
                            </View>
                          )}
                        </View>
                        <View style={[s.statsRow, s.rowBorder]}>
                          <View style={s.stat}>
                            <Text style={s.statLabel}>Höchstes</Text>
                            <Text style={s.statValueMono} numberOfLines={1}>{highTarget != null ? `${fmtDE(highTarget, 2)} ${cur}` : '–'}</Text>
                          </View>
                          <View style={s.statDivider} />
                          <View style={s.stat}>
                            <Text style={s.statLabel}>Niedrigstes</Text>
                            <Text style={s.statValueMono} numberOfLines={1}>{lowTarget != null ? `${fmtDE(lowTarget, 2)} ${cur}` : '–'}</Text>
                          </View>
                          <View style={s.statDivider} />
                          <View style={s.stat}>
                            <Text style={s.statLabel}>Kurs</Text>
                            <Text style={s.statValueMono} numberOfLines={1}>{currentPrice != null ? `${fmtDE(currentPrice, 2)} ${cur}` : '–'}</Text>
                          </View>
                        </View>
                      </View>
                    </View>
                  )}

                  {/* ── Schätzungen zu Umsatz und Gewinn ── */}
                  {estRows.length > 0 && (
                    <View>
                      <SectionHeader title="Schätzungen" meta={`Umsatz in ${revScale.unit}`} />
                      <Card>
                        <View style={s.tHead}>
                          <Text style={[s.tHeadText, { flex: 1 }]} numberOfLines={1}>Geschäftsjahr</Text>
                          <Text style={[s.tHeadText, s.tRight, { flex: 1.2 }]} numberOfLines={1}>Umsatz</Text>
                          <Text style={[s.tHeadText, s.tRight, { flex: 1.2 }]} numberOfLines={1}>Gewinn je Aktie</Text>
                        </View>
                        {estRows.map((est: any, i: number) => {
                          const year = est.date?.slice(0, 4);
                          const analysts = est.numberAnalystsEstimatedEps || est.numberAnalystEstimatedRevenue;
                          const epsAvg = est.estimatedEpsAvg;
                          const epsLow = est.estimatedEpsLow;
                          const epsHigh = est.estimatedEpsHigh;
                          const revAvg = est.estimatedRevenueAvg;
                          const revLow = est.estimatedRevenueLow;
                          const revHigh = est.estimatedRevenueHigh;
                          return (
                            <View key={est.date || i} style={s.tRow}>
                              <View style={{ flex: 1 }}>
                                <Text style={s.tCell} numberOfLines={1}>{year ? `GJ ${year}` : '–'}</Text>
                                {analysts ? <Text style={s.tSub} numberOfLines={1}>{analysts} Analysten</Text> : null}
                              </View>
                              <View style={{ flex: 1.2, alignItems: 'flex-end' }}>
                                <Text style={s.tCell} numberOfLines={1}>{revAvg != null ? fmtScaled(revAvg, revScale.div) : '–'}</Text>
                                {revLow != null && revHigh != null && (
                                  <Text style={s.tSub} numberOfLines={1}>{fmtScaled(revLow, revScale.div)} bis {fmtScaled(revHigh, revScale.div)}</Text>
                                )}
                              </View>
                              <View style={{ flex: 1.2, alignItems: 'flex-end' }}>
                                <Text style={s.tCell} numberOfLines={1}>{epsAvg != null ? `${fmtNeg(epsAvg)} ${finCur}` : '–'}</Text>
                                {epsLow != null && epsHigh != null && (
                                  <Text style={s.tSub} numberOfLines={1}>{fmtNeg(epsLow)} bis {fmtNeg(epsHigh)}</Text>
                                )}
                              </View>
                            </View>
                          );
                        })}
                      </Card>
                    </View>
                  )}

                  {/* ── Zum Vergleich: zuletzt gemeldete Werte ── */}
                  {(quote?.eps || latestIncome?.revenue) && (
                    <View>
                      <SectionHeader title="Zuletzt gemeldet" />
                      <InfoRows rows={[
                        quote?.eps ? { label: 'Gewinn je Aktie (12 Monate)', value: `${fmtNeg(quote.eps)} ${finCur}` } : null,
                        latestIncome?.revenue ? { label: 'Umsatz (letztes Geschäftsjahr)', value: fmtMoney(latestIncome.revenue, finCur) } : null,
                        latestIncome?.netIncome ? { label: 'Gewinn (letztes Geschäftsjahr)', value: fmtMoney(latestIncome.netIncome, finCur) } : null,
                      ]} />
                    </View>
                  )}

                  {/* ── Einzelne Einschätzungen ── */}
                  {priceTargets.length > 0 && (
                    <View>
                      <SectionHeader title="Einschätzungen der Analysten" />
                      <Card>
                        {priceTargets.slice(0, 10).map((pt: any, i: number) => {
                          const upPct = currentPrice && pt.priceTarget ? ((pt.priceTarget - currentPrice) / currentPrice) * 100 : null;
                          return (
                            <View key={i} style={[s.row, i > 0 && s.rowBorder]}>
                              <View style={s.rowInfo}>
                                <Text style={s.rowTitle} numberOfLines={1}>{pt.analystCompany || '–'}</Text>
                                <Text style={s.rowMeta} numberOfLines={1}>{fmtDate(pt.publishedDate)}</Text>
                              </View>
                              <View style={s.rowRight}>
                                <Text style={s.rowValue}>{pt.priceTarget != null ? `${fmtDE(pt.priceTarget, 2)} ${cur}` : '–'}</Text>
                                {upPct != null && (
                                  <Text style={[s.rowSub, { color: upPct >= 0 ? theme.accent.positive : theme.accent.negative }]}>
                                    {fmtSigned(upPct, 1)} %
                                  </Text>
                                )}
                              </View>
                            </View>
                          );
                        })}
                      </Card>
                    </View>
                  )}
                </>
              );
            })()}
          </View>
        )}

        {/* ════════════════════════════════════════════════
            TAB: DIVIDENDE
        ════════════════════════════════════════════════ */}
        {activeTab === 'dividends' && (
          <View style={s.tabContent}>
            {dividendLoading ? (
              <LoadingBlock />
            ) : !dividendData ? (
              <EmptyState mark={0} title="Keine Dividendendaten" text="Die Dividendendaten konnten gerade nicht geladen werden." />
            ) : (() => {
              const ci = dividendData.currentInfo;
              const yearly = Object.entries((dividendData.historical || {}) as Record<string, number>)
                .filter(([, v]) => v > 0)
                .sort(([a], [b]) => a.localeCompare(b))
                .slice(-10);
              const quarterly: any[] = Array.isArray(dividendData.quarterlyHistory) ? dividendData.quarterlyHistory : [];
              const growthRate = ci?.dividendGrowthRate;
              const quality = typeof ci?.dividendQuality === 'string' && ci.dividendQuality !== 'Unzureichende Daten' ? ci.dividendQuality : '';

              // Keine Ausschüttung erfasst: unterscheiden zwischen "zahlt nichts" und "nicht geladen"
              if (yearly.length === 0 && quarterly.length === 0 && !(ci?.dividendPerShareTTM > 0)) {
                return dividendData.status?.historyLoaded === false ? (
                  <EmptyState mark={0} title="Keine Dividendendaten" text="Die Dividendenhistorie konnte gerade nicht geladen werden." />
                ) : (
                  <EmptyState mark={0} title="Keine Dividende" text={`Für ${ticker} sind keine Ausschüttungen erfasst.`} />
                );
              }

              return (
                <>
                  {/* Überblick */}
                  <View>
                    <SectionHeader title="Dividende im Überblick" />
                    <InfoRows rows={[
                      { label: 'Dividendenrendite', value: ci?.currentYield ? `${fmtDE(ci.currentYield * 100, 2)} %` : '–' },
                      { label: 'Dividende je Aktie (12 Monate)', value: ci?.dividendPerShareTTM ? `${fmtDE(ci.dividendPerShareTTM)} ${currencySymbol(dividendData?.currency ?? quote?.currency)}` : '–' },
                      { label: 'Ausschüttungsquote', value: ci?.payoutRatio ? `${fmtDE(ci.payoutRatio * 100, 1)} %` : '–' },
                      {
                        label: 'Wachstum pro Jahr (Ø)',
                        value: growthRate != null ? `${fmtSigned(growthRate, 1)} %` : '–',
                        color: growthRate ? perfColor(growthRate) : undefined,
                      },
                      quality ? { label: 'Qualität', value: quality, plain: true } : null,
                    ]} />
                  </View>

                  {/* Jahresdividende */}
                  {yearly.length > 0 && (() => {
                    const maxVal = Math.max(...yearly.map(([, v]) => v));
                    const barData = yearly.map(([year, val]) => ({
                      value: val,
                      label: year,
                      frontColor: theme.text.primary,
                      topLabelComponent: () => (
                        <Text style={s.barTopLabel}>{fmtDE(val, val >= 100 ? 0 : 2)}</Text>
                      ),
                    }));
                    // Gleiche Maße wie "Entwicklung über die Jahre": alle Jahre ohne Wischen im Bild
                    const chartW = SCREEN_WIDTH - 32 - 28;
                    const slot = (chartW - 12) / Math.max(1, barData.length);
                    const barW = Math.max(8, Math.min(30, slot * 0.64));
                    const [lastYear, lastVal] = yearly[yearly.length - 1];
                    const prev = yearly[yearly.length - 2];
                    const yoyPct = prev && Number(lastYear) - Number(prev[0]) === 1 ? ((lastVal - prev[1]) / prev[1]) * 100 : null;
                    return (
                      <View>
                        <SectionHeader title="Jahresdividende je Aktie" meta={`in ${cur}`} />
                        <BarChart
                          data={barData}
                          barWidth={barW}
                          spacing={Math.max(2, slot - barW)}
                          hideRules disableScroll
                          xAxisColor={theme.border.default} yAxisColor="transparent" hideYAxisText
                          noOfSections={4} barBorderTopLeftRadius={3} barBorderTopRightRadius={3}
                          xAxisLabelTextStyle={{ color: theme.text.tertiary, fontSize: 9, fontFamily: theme.family.mono }}
                          backgroundColor="transparent" width={chartW} height={150} initialSpacing={6} endSpacing={0}
                          maxValue={maxVal * 1.15}
                        />
                        <View style={s.finSummaryRow}>
                          <Text style={s.finSummaryLabel}>
                            {lastYear}: {' '}
                            <Text style={s.finSummaryValue}>{fmtDE(lastVal, 2)} {currencySymbol(dividendData?.currency ?? quote?.currency)}</Text>
                          </Text>
                          {yoyPct !== null && (
                            <Text style={[s.finSummaryPct, { color: yoyPct >= 0 ? theme.accent.positive : theme.accent.negative }]}>
                              {fmtSigned(yoyPct, 1)} % zum Vorjahr
                            </Text>
                          )}
                        </View>
                      </View>
                    );
                  })()}

                  {/* Einzelne Ausschüttungen */}
                  {quarterly.length > 0 && (
                    <View>
                      <SectionHeader title="Letzte Ausschüttungen" meta="nach Ex-Tag" />
                      <Card>
                        {quarterly.slice(0, 12).map((d: any, i: number) => (
                          <View key={i} style={[s.row, i > 0 && s.rowBorder]}>
                            <Text style={[s.rowMeta, { flex: 1, fontSize: 12.5, color: theme.text.secondary }]} numberOfLines={1}>{fmtDate(d.date, 'full')}</Text>
                            <Text style={s.rowValue}>
                              {Number(d.amount || d.dividend || d.adjDividend || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} {cur}
                            </Text>
                          </View>
                        ))}
                      </Card>
                    </View>
                  )}
                </>
              );
            })()}
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </>
  );
}

// ─── Constants & Helpers ─────────────────────────────────────
const RANGE_LABELS: Record<RangeKey, string> = {
  '1M': 'im letzten Monat',
  '3M': 'in den letzten 3 Monaten',
  '6M': 'in den letzten 6 Monaten',
  '1J': 'im letzten Jahr',
  '5J': 'in den letzten 5 Jahren',
  'Max': 'seit Beginn',
};

function formatPrice(val: number): string {
  if (val >= 1000) return val.toLocaleString('de-DE', { maximumFractionDigits: 0 });
  if (val >= 100) return fmtDE(val, 1);
  return fmtDE(val, 2);
}

const MONTHS_DE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

function formatDateLabel(dateStr: string, range: RangeKey): string {
  const d = new Date(dateStr);
  const mon = MONTHS_DE[d.getMonth()];
  if (range === '1M') return `${d.getDate()}. ${mon}`;
  if (range === '5J') return `${mon} ${d.getFullYear()}`;
  return `${mon} ${String(d.getFullYear()).slice(2)}`;
}

function fmtDE(val: number, decimals = 2): string {
  return val.toLocaleString('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function formatBigNumber(val?: number, cur = '$'): string {
  if (!val && val !== 0) return '–';
  if (Math.abs(val) >= 1e12) return `${fmtDE(val / 1e12, 2)} Bio. ${cur}`;
  if (Math.abs(val) >= 1e9) return `${fmtDE(val / 1e9, 1)} Mrd. ${cur}`;
  if (Math.abs(val) >= 1e6) return `${fmtDE(val / 1e6, 0)} Mio. ${cur}`;
  return `${fmtDE(val, 0)} ${cur}`;
}

function formatMarketCap(val?: number, cur = '$'): string {
  if (!val) return '–';
  if (val >= 1e12) return `${fmtDE(val / 1e12, 1)} Bio. ${cur}`;
  if (val >= 1e9) return `${fmtDE(val / 1e9, 1)} Mrd. ${cur}`;
  if (val >= 1e6) return `${fmtDE(val / 1e6, 0)} Mio. ${cur}`;
  return `${fmtDE(val, 0)} ${cur}`;
}

/** Stückzahlen (Aktien im Umlauf) ohne Währung */
function formatCount(val?: number): string {
  if (!val && val !== 0) return '–';
  if (Math.abs(val) >= 1e9) return `${fmtDE(val / 1e9, 2)} Mrd.`;
  if (Math.abs(val) >= 1e6) return `${fmtDE(val / 1e6, 0)} Mio.`;
  return fmtDE(val, 0);
}

function formatVolume(val?: number): string {
  if (!val) return '–';
  if (val >= 1e6) return `${fmtDE(val / 1e6, 1)} Mio.`;
  if (val >= 1e3) return `${fmtDE(val / 1e3, 0)} Tsd.`;
  return fmtDE(val, 0);
}

const SECTOR_NAMES: Record<string, string> = {
  'Technology': 'Technologie', 'Healthcare': 'Gesundheit', 'Financial Services': 'Finanzen',
  'Consumer Cyclical': 'Zyklischer Konsum', 'Consumer Defensive': 'Basiskonsum', 'Industrials': 'Industrie',
  'Communication Services': 'Kommunikation', 'Energy': 'Energie', 'Basic Materials': 'Grundstoffe',
  'Real Estate': 'Immobilien', 'Utilities': 'Versorger',
};
function translateSectorName(sector?: string | null): string | null {
  if (!sector) return null;
  return SECTOR_NAMES[sector] || sector;
}

// ─── Darstellung in den Reitern ──────────────────────────────

/** Zahl mit Vorzeichen: "+" oder echtes Minuszeichen */
function fmtSigned(val: number, decimals = 2): string {
  return `${val >= 0 ? '+' : '−'}${fmtDE(Math.abs(val), decimals)}`;
}

/** Zahl mit echtem Minuszeichen, ohne Plus */
function fmtNeg(val: number, decimals = 2): string {
  return `${val < 0 ? '−' : ''}${fmtDE(Math.abs(val), decimals)}`;
}

/** Betrag mit Einheit ("416,2 Mrd. $"), negativ mit echtem Minuszeichen */
function fmtMoney(val: number, cur = '$'): string {
  return `${val < 0 ? '−' : ''}${formatBigNumber(Math.abs(val), cur)}`;
}

function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  // FMP schreibt "2026-10-30 17:00:00": mit T dazwischen versteht es jede Engine
  const d = new Date(typeof value === 'string' && value[10] === ' ' ? value.replace(' ', 'T') : value);
  return isNaN(d.getTime()) ? null : d;
}

/** short: 30.10.26 · full: 30.10.2026 · long: 30. Oktober 2026 */
function fmtDate(value?: string | null, style: 'short' | 'full' | 'long' = 'short'): string {
  const d = parseDate(value);
  if (!d) return '–';
  if (style === 'long') return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: style === 'full' ? 'numeric' : '2-digit' });
}

function newsAge(value?: string | null): string {
  const d = parseDate(value);
  if (!d) return '';
  const hours = Math.floor((Date.now() - d.getTime()) / 3600000);
  if (hours < 1) return 'gerade eben';
  if (hours < 24) return `vor ${hours} Std.`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'vor 1 Tag';
  if (days < 31) return `vor ${days} Tagen`;
  return fmtDate(value);
}

/** Namen in reiner Großschreibung (SEC-Meldungen, ETF-Bestände) normal schreiben */
function tidyName(name?: string | null): string {
  const n = (name || '').trim();
  if (!n || n !== n.toUpperCase()) return n;
  return n.toLowerCase().replace(/(^|[\s\-&/.(])([a-zäöü])/g, (_, a, b) => a + b.toUpperCase());
}

/**
 * Eine Einheit für eine ganze Tabelle, damit in den Zellen nur die Zahl steht
 * ("478,8" statt "478,8 Mrd. $") und nichts umbricht.
 */
function moneyScale(values: number[], cur = '$'): { div: number; unit: string } {
  const max = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  if (max >= 1e10) return { div: 1e9, unit: `Mrd. ${cur}` };
  if (max >= 1e7) return { div: 1e6, unit: `Mio. ${cur}` };
  return { div: 1e3, unit: `Tsd. ${cur}` };
}

function fmtScaled(val: number, div: number): string {
  const v = val / div;
  const abs = Math.abs(v);
  return fmtNeg(v, abs >= 1000 ? 0 : abs >= 10 ? 1 : 2);
}

type FinField = { label: string; key: string; kind?: 'perShare' | 'percent'; /** negativ = Verlust, wird rot */ loss?: boolean };

const FIN_TITLES: Record<FinDetailTab, string> = {
  income: 'Gewinn- und Verlustrechnung',
  balance: 'Bilanz',
  cashflow: 'Kapitalflussrechnung',
};

const FIN_FIELDS: Record<FinDetailTab, FinField[]> = {
  income: [
    { label: 'Umsatz', key: 'revenue' },
    { label: 'Bruttogewinn', key: 'grossProfit', loss: true },
    { label: 'EBITDA', key: 'ebitda', loss: true },
    { label: 'Betriebsgewinn', key: 'operatingIncome', loss: true },
    { label: 'Nettogewinn', key: 'netIncome', loss: true },
    { label: 'Gewinn je Aktie', key: 'eps', kind: 'perShare', loss: true },
    { label: 'Bruttomarge', key: 'grossProfitRatio', kind: 'percent', loss: true },
    { label: 'Nettomarge', key: 'netIncomeRatio', kind: 'percent', loss: true },
  ],
  balance: [
    { label: 'Bilanzsumme', key: 'totalAssets' },
    { label: 'Umlaufvermögen', key: 'totalCurrentAssets' },
    { label: 'Schulden gesamt', key: 'totalLiabilities' },
    { label: 'Kurzfristige Schulden', key: 'totalCurrentLiabilities' },
    { label: 'Eigenkapital', key: 'totalStockholdersEquity' },
    { label: 'Barmittel', key: 'cashAndCashEquivalents' },
    { label: 'Nettoverschuldung', key: 'netDebt' },
  ],
  cashflow: [
    { label: 'Operativer Cashflow', key: 'operatingCashFlow', loss: true },
    { label: 'Investitionen', key: 'capitalExpenditure' },
    { label: 'Freier Cashflow', key: 'freeCashFlow', loss: true },
    // Feldnamen wie in der Quelle, samt deren Schreibweise "Activites"
    { label: 'Investitions-Cashflow', key: 'netCashUsedForInvestingActivites' },
    { label: 'Finanzierungs-Cashflow', key: 'netCashUsedProvidedByFinancingActivities' },
    { label: 'Dividenden', key: 'dividendsPaid' },
    { label: 'Aktienrückkäufe', key: 'commonStockRepurchased' },
  ],
};

const VALUATION_FIELDS: { label: string; key: string; percent?: boolean }[] = [
  { label: 'KGV', key: 'peRatio' },
  { label: 'KUV', key: 'priceToSalesRatio' },
  { label: 'KBV', key: 'pbRatio' },
  { label: 'EV/EBITDA', key: 'enterpriseValueOverEBITDA' },
  { label: 'EV/Umsatz', key: 'evToSales' },
  { label: 'FCF-Rendite', key: 'freeCashFlowYield', percent: true },
  { label: 'Dividendenrendite', key: 'dividendYield', percent: true },
  { label: 'Eigenkapitalrendite', key: 'roe', percent: true },
  { label: 'Kapitalrendite (ROIC)', key: 'roic', percent: true },
];

type TableCell = { text: string; color?: string };

function finCell(raw: unknown, field: FinField, div: number, cur = '$'): TableCell {
  const val = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
  if (isNaN(val)) return { text: '–', color: theme.text.muted };
  const text = field.kind === 'percent'
    ? `${fmtNeg(val * 100, 1)} %`
    : field.kind === 'perShare' ? `${fmtNeg(val)} ${cur}` : fmtScaled(val, div);
  return { text, color: field.loss && val < 0 ? theme.accent.negative : undefined };
}

/**
 * Zahlentabelle über mehrere Jahre: die Bezeichnungen stehen fest, die Jahre
 * lassen sich seitlich wischen. Zeilen haben feste Höhe, damit beide Hälften
 * auf einer Linie bleiben.
 */
function DataTable({ corner, columns, rows }: { corner: string; columns: string[]; rows: { label: string; cells: TableCell[] }[] }) {
  return (
    <Card>
      <View style={s.tbl}>
        <View style={s.tblLabels}>
          <View style={[s.tblHead, s.tblLabelCell]}>
            <Text style={s.tblCorner} numberOfLines={1}>{corner}</Text>
          </View>
          {rows.map(r => (
            <View key={r.label} style={[s.tblRow, s.tblLabelCell]}>
              <Text style={s.tblLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{r.label}</Text>
            </View>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ flexGrow: 1 }}>
            <View style={[s.tblHead, s.tblCells]}>
              {columns.map((c, i) => (
                <Text key={i} style={[s.tblCell, s.tblYear]} numberOfLines={1}>{c}</Text>
              ))}
            </View>
            {rows.map(r => (
              <View key={r.label} style={[s.tblRow, s.tblCells]}>
                {r.cells.map((c, i) => (
                  <Text key={i} style={[s.tblCell, s.tblValue, c.color ? { color: c.color } : null]} numberOfLines={1}>{c.text}</Text>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
    </Card>
  );
}

type InfoRow = { label: string; value: string; /** Text statt Zahl: Systemschrift */ plain?: boolean; color?: string };

/** Karte mit Zeilen "Bezeichnung links, Wert rechts" */
function InfoRows({ rows }: { rows: (InfoRow | null)[] }) {
  const list = rows.filter((r): r is InfoRow => !!r);
  return (
    <Card style={{ paddingHorizontal: 14 }}>
      {list.map((r, i) => r.plain ? (
        <View key={r.label} style={[s.plainRow, i < list.length - 1 && s.rowBorderBottom]}>
          <Text style={s.plainLabel} numberOfLines={1}>{r.label}</Text>
          <Text style={s.plainValue} numberOfLines={1}>{r.value}</Text>
        </View>
      ) : (
        <StatRow key={r.label} label={r.label} value={r.value} valueColor={r.color} last={i === list.length - 1} />
      ))}
    </Card>
  );
}

/**
 * Art einer Insider-Meldung, gelesen aus transactionType ("P-Purchase",
 * "S-Sale", "A-Award" …). Nur echte Käufe und Verkäufe am Markt bekommen Grün
 * und Rot; Zuteilungen, Optionsausübungen und Ähnliches bleiben neutral.
 */
function insiderKind(tx: any): { label: string; tone: 'buy' | 'sell' | 'neutral' } {
  const type = String(tx?.transactionType || '').toUpperCase();
  if (type.startsWith('P-') || type.includes('PURCHASE') || type.includes('BUY')) return { label: 'Kauf', tone: 'buy' };
  if (type.startsWith('S-') || type.includes('SALE') || type.includes('SELL')) return { label: 'Verkauf', tone: 'sell' };
  if (type.startsWith('A-')) return { label: 'Zuteilung', tone: 'neutral' };
  if (type.startsWith('M-') || type.startsWith('X-')) return { label: 'Optionsausübung', tone: 'neutral' };
  if (type.startsWith('F-')) return { label: 'Einbehalt für Steuern', tone: 'neutral' };
  if (type.startsWith('G-')) return { label: 'Schenkung', tone: 'neutral' };
  if (type.startsWith('C-')) return { label: 'Umwandlung', tone: 'neutral' };
  if (type.startsWith('D-')) return { label: 'Rückgabe', tone: 'neutral' };
  if (type.startsWith('E-') || type.startsWith('H-')) return { label: 'Verfall', tone: 'neutral' };
  // Die Quelle schreibt das Feld "acquistionOrDisposition" (mit Tippfehler)
  const code = tx?.acquistionOrDisposition ?? tx?.acquiredDisposedCode;
  if (code === 'A') return { label: 'Zugang', tone: 'neutral' };
  if (code === 'D') return { label: 'Abgang', tone: 'neutral' };
  return { label: 'Sonstiges', tone: 'neutral' };
}

/** Rolle des Meldenden: "officer: Chief Executive Officer" → "Chief Executive Officer" */
function ownerLabel(raw?: string | null): string {
  const v = (raw || '').replace(/\s+/g, ' ').trim();
  if (/^director$/i.test(v)) return 'Verwaltungsrat';
  if (/^10 percent owner$/i.test(v)) return 'Großaktionär';
  return v.replace(/^(director,\s*)?officer:\s*/i, '');
}

type SummaryBlock = { kind: 'heading' | 'bullet' | 'text'; text: string };

const SUMMARY_HEADINGS: Record<string, string> = {
  'KENNZAHLEN': 'Kennzahlen',
  'POSITIVE ENTWICKLUNGEN': 'Positive Entwicklungen',
  'HERAUSFORDERUNGEN': 'Herausforderungen',
  'GUIDANCE & AUSBLICK': 'Prognose und Ausblick',
  'FAZIT': 'Fazit',
};

/**
 * Die Zusammenfassung kommt als Text mit Emoji-Überschriften in Großbuchstaben
 * und Zeilen mit "•". Hier wird sie in Überschriften, Punkte und Absätze
 * zerlegt, damit sie in der Schrift der App steht.
 */
function summaryBlocks(summary: string): SummaryBlock[] {
  const out: SummaryBlock[] = [];
  for (const raw of summary.split('\n')) {
    const line = raw.replace(/\*\*/g, '').trim();
    if (!line) continue;
    const bullet = /^[•\-*]\s+(.*)$/.exec(line);
    if (bullet) { out.push({ kind: 'bullet', text: bullet[1] }); continue; }
    // Führendes Emoji oder "#" abziehen
    const stripped = line.replace(/^[^A-Za-zÄÖÜäöüß0-9$€(„"+−-]+/, '');
    if (!stripped) continue;
    const title = stripped.replace(/:$/, '');
    const isCaps = title.length >= 4 && title.length <= 40 && title === title.toUpperCase() && /[A-ZÄÖÜ]/.test(title) && !/\d/.test(title);
    if (isCaps) {
      out.push({
        kind: 'heading',
        text: SUMMARY_HEADINGS[title] || title.toLowerCase().replace(/(^|[\s&\-/])([a-zäöü])/g, (_, a, b) => a + b.toUpperCase()),
      });
    } else if (/^#{1,4}\s/.test(line)) {
      out.push({ kind: 'heading', text: title });
    } else {
      out.push({ kind: 'text', text: stripped });
    }
  }
  return out;
}

// ─── Styles ──────────────────────────────────────────────────
const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  scroll: { flex: 1, backgroundColor: theme.bg.base },

  // Kopf
  priceHeader: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 18 },
  identRow: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  companyName: { fontFamily: theme.family.display, fontSize: 21, lineHeight: 24, letterSpacing: -0.5, color: theme.text.primary },
  identMeta: { ...type.meta, fontSize: 11.5, marginTop: 4 },
  price: { color: theme.text.primary, fontSize: 40, lineHeight: 46, letterSpacing: -1.6, fontFamily: theme.family.display, fontVariant: ['tabular-nums'], marginTop: 16 },
  changeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 2 },
  changeMeta: { ...type.meta, fontSize: 11.5 },
  watchlistBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    marginTop: 16, height: 36,
    borderWidth: 1, borderColor: theme.border.strong,
    borderRadius: 10, paddingHorizontal: 14, alignSelf: 'flex-start',
  },
  watchlistBtnActive: { backgroundColor: theme.text.primary, borderColor: theme.text.primary },
  watchlistBtnText: { color: theme.text.primary, fontFamily: theme.family.display, fontSize: 13.5 },
  watchlistBtnTextActive: { color: theme.text.inverse },

  // Chart
  // Chart mode toggle
  chartModeToggle: { paddingHorizontal: 14, paddingTop: 14 },
  chartModeBtn: { flex: 1, paddingVertical: 7, alignItems: 'center', borderRadius: 8 },
  chartModeBtnActive: { backgroundColor: theme.bg.cardElevated },
  chartModeBtnText: { color: theme.text.muted, fontSize: 13, fontWeight: '500' },
  chartModeBtnTextActive: { color: theme.text.primary, fontWeight: '600' },
  tvContainer: { height: 380, marginHorizontal: 0, borderRadius: 0, overflow: 'hidden' },
  tvWebView: { flex: 1, backgroundColor: theme.bg.base },
  tvLoading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg.base },

  chartCard: {
    backgroundColor: theme.bg.card, marginHorizontal: 16, marginTop: 16,
    borderRadius: 12, borderWidth: 1, borderColor: theme.border.default, overflow: 'hidden',
  },
  chartLoading: { height: 200, alignItems: 'center', justifyContent: 'center' },
  noData: { color: theme.text.muted, fontSize: 13 },
  chartPerfRow: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, gap: 2 },
  chartPerfChange: { fontSize: 14, fontFamily: theme.family.monoMedium, letterSpacing: -0.3 },
  chartPerfLabel: { color: theme.text.muted, fontSize: 12 },
  chartArea: { paddingLeft: 8, position: 'relative' },
  // Über dem Chart am rechten Rand: als eigene Spalte schob der Chart-Baustein sie aus der Karte
  yAxis: { position: 'absolute', right: 0, top: 0, height: 170, width: 50, justifyContent: 'space-between', alignItems: 'flex-end', paddingRight: 10, paddingTop: 2, paddingBottom: 12 },
  yLabel: { color: theme.text.muted, fontSize: 10, fontFamily: theme.family.mono },
  xAxis: { height: 22, position: 'relative', marginLeft: 16, marginRight: 54, marginBottom: 2 },
  xLabel: { position: 'absolute', color: theme.text.muted, fontSize: 10, top: 2, fontFamily: theme.family.mono },
  rangePicker: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 14 },
  rangeBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 8 },
  rangeBtnActive: { backgroundColor: theme.bg.cardElevated },
  rangeBtnText: { color: theme.text.tertiary, fontSize: 13, fontWeight: '600' },
  rangeBtnTextActive: { color: theme.text.primary },

  // Sections
  section: { padding: 16 },
  sectionTitle: { ...type.h3, marginBottom: 10 },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

  // Finanzen bar chart
  finTabs: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  finTab: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: theme.border.default },
  finTabActive: { backgroundColor: theme.bg.cardElevated, borderColor: theme.border.strong },
  finTabText: { color: theme.text.tertiary, fontSize: 12, fontWeight: '600' },
  finTabTextActive: { color: theme.text.primary },
  finLoading: { height: 100, alignItems: 'center', justifyContent: 'center' },
  barTopLabel: { color: theme.text.secondary, fontSize: 9, textAlign: 'center', marginBottom: 2 },
  finSummaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, paddingHorizontal: 4 },
  finSummaryLabel: { color: theme.text.secondary, fontSize: 13 },
  finSummaryValue: { color: theme.text.primary, fontWeight: '700' },
  finSummaryPct: { fontSize: 13, fontWeight: '600', fontFamily: theme.family.mono },

  // AI section
  aiHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  aiTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  premiumBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: theme.accent.warningSoft, borderRadius: 6,
    paddingHorizontal: 8, paddingVertical: 3,
    borderWidth: 1, borderColor: theme.accent.warningSoft,
  },
  premiumBadgeText: { color: theme.text.primary, fontSize: 10, fontWeight: '700' },
  aiLoadingWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 24, justifyContent: 'center' },
  aiLoadingText: { color: theme.text.tertiary, fontSize: 13 },
  aiBullsBears: { gap: 12 },
  aiCol: { borderRadius: 14, padding: 16, borderWidth: 1 },
  bullsCol: { backgroundColor: theme.accent.positiveSoft, borderColor: theme.accent.positiveSoft },
  bearsCol: { backgroundColor: theme.accent.negativeSoft, borderColor: theme.accent.negativeSoft },
  aiColHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  bullEmoji: { fontSize: 18 },
  bearEmoji: { fontSize: 18 },
  bullLabel: { color: theme.accent.positive, fontSize: 13, fontWeight: '700' },
  bearLabel: { color: theme.accent.negative, fontSize: 13, fontWeight: '700' },
  argRow: { flexDirection: 'row', gap: 10, marginBottom: 10, alignItems: 'flex-start' },
  bullDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.accent.positive, marginTop: 6, flexShrink: 0 },
  bearDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.accent.negative, marginTop: 6, flexShrink: 0 },
  argText: { color: theme.text.secondary, fontSize: 13, lineHeight: 20, flex: 1 },
  lockedCard: {
    backgroundColor: theme.bg.card, borderRadius: 16,
    borderWidth: 1, borderColor: theme.border.default, padding: 24, alignItems: 'center',
  },
  lockedIconWrap: {
    width: 52, height: 52, borderRadius: 16,
    backgroundColor: theme.accent.warningSoft, borderWidth: 1, borderColor: theme.accent.warningSoft,
    alignItems: 'center', justifyContent: 'center', marginBottom: 14,
  },
  lockedTitle: { color: theme.text.primary, fontSize: 16, fontWeight: '700', marginBottom: 8, fontFamily: theme.family.display },
  lockedDesc: { color: theme.text.tertiary, fontSize: 13, lineHeight: 20, textAlign: 'center', marginBottom: 20 },
  blurPreview: { width: '100%', marginBottom: 20, gap: 8, opacity: 0.15 },
  previewRow: { backgroundColor: theme.bg.cardElevated, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 12 },
  previewLine: { height: 10, backgroundColor: theme.bg.cardElevated, borderRadius: 5 },

  // Kursalarm Button
  alertBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: theme.accent.negativeSoft, borderRadius: 12,
    padding: 14, marginHorizontal: 16, marginBottom: 8,
    borderWidth: 1, borderColor: theme.accent.negativeSoft,
  },
  alertBtnText: { flex: 1, color: theme.accent.negative, fontSize: 14, fontWeight: '600' },

  // ── Reiter: gemeinsame Bausteine ─────────────────────────
  tabContent: { paddingHorizontal: 16, paddingTop: 18, gap: 24 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  rowBorderBottom: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border.default },
  metaLine: { ...type.meta, fontSize: 11.5 },
  bodyText: { color: theme.text.secondary, fontSize: 14, lineHeight: 21.5 },
  emptyLine: { color: theme.text.tertiary, fontSize: theme.font.body, paddingVertical: 14 },
  footnote: { color: theme.text.tertiary, fontSize: 11.5, lineHeight: 16.5, marginTop: 8, paddingHorizontal: 2 },
  moreLink: { alignSelf: 'flex-start', marginTop: 10 },
  moreLinkText: { color: theme.text.primary, fontSize: 13, fontWeight: theme.weight.medium },

  // Listenzeilen in Karten (Nachrichten, Investoren, Insider, Positionen, Analysten)
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  rowInfo: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  rowText: { color: theme.text.tertiary, fontSize: 12 },
  rowMeta: { ...type.meta, fontSize: 11.5 },
  rowRight: { alignItems: 'flex-end', gap: 2 },
  rowValue: { color: theme.text.primary, fontSize: 13, fontWeight: theme.weight.medium, ...tabularStyle },
  rowSub: { color: theme.text.tertiary, fontSize: 11.5, ...tabularStyle },
  rank: { ...type.meta, width: 18, textAlign: 'center' },
  logoGap: { width: 32, height: 32, borderRadius: 8, backgroundColor: theme.bg.cardElevated },
  newsTitle: { color: theme.text.primary, fontSize: 14, lineHeight: 19.5, fontWeight: theme.weight.medium },

  // Zeile "Bezeichnung links, Text rechts" (Gegenstück zu StatRow für Werte ohne Zahl)
  plainRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 11, gap: 12 },
  plainLabel: { color: theme.text.secondary, fontSize: theme.font.body, flexShrink: 1 },
  plainValue: { color: theme.text.primary, fontSize: theme.font.body, fontWeight: theme.weight.medium, flexShrink: 1, textAlign: 'right' },

  // Ähnliche Aktien: die Reihe läuft bis an den Bildschirmrand
  similarScroll: { marginHorizontal: -16 },
  similarRow: { paddingHorizontal: 16, gap: 8 },
  similarCard: { ...cardStyle, width: 92, paddingVertical: 12, alignItems: 'center', gap: 7 },
  similarTicker: { color: theme.text.primary, fontSize: 12.5, fontFamily: theme.family.monoMedium, letterSpacing: -0.2 },
  similarChange: { fontSize: 11.5, ...tabularStyle },

  // Eckdaten-Karten (Investoren, Kursziele)
  stats: { ...cardStyle, overflow: 'hidden' },
  statsRow: { flexDirection: 'row', paddingVertical: 13 },
  stat: { flex: 1, paddingHorizontal: 14 },
  statDivider: { width: StyleSheet.hairlineWidth, backgroundColor: theme.border.strong },
  statLabel: { color: theme.text.tertiary, fontSize: 11.5, marginBottom: 5 },
  statValue: { color: theme.text.primary, fontSize: 16, fontFamily: theme.family.display, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
  statValueMono: { color: theme.text.primary, fontSize: 14, fontFamily: theme.family.monoMedium, fontVariant: ['tabular-nums'], letterSpacing: -0.4 },
  ptTop: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 14 },
  ptValue: { color: theme.text.primary, fontSize: 28, lineHeight: 32, fontFamily: theme.family.display, fontVariant: ['tabular-nums'], letterSpacing: -0.9 },
  ptUpside: { fontSize: 16, lineHeight: 22, fontFamily: theme.family.monoMedium, fontVariant: ['tabular-nums'], letterSpacing: -0.4 },

  // Einfache Tabellen (Überraschungen, Schätzungen, erwartetes KGV)
  tHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 34 },
  tHeadText: { color: theme.text.tertiary, fontSize: 11, fontWeight: theme.weight.medium },
  tRow: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 9, minHeight: 40,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default,
  },
  tCell: { color: theme.text.primary, fontSize: 12.5, letterSpacing: -0.2, ...tabularStyle },
  tCellDim: { color: theme.text.secondary },
  tLabel: { color: theme.text.secondary, fontSize: 12.5 },
  tSub: { ...type.meta, fontSize: 10.5, marginTop: 2 },
  tRight: { textAlign: 'right' },

  // Jahrestabellen mit festen Bezeichnungen (Finanzen, Bewertung)
  tbl: { flexDirection: 'row' },
  tblLabels: { width: 150, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: theme.border.default },
  tblHead: { height: 34, flexDirection: 'row', alignItems: 'center' },
  tblRow: {
    height: 38, flexDirection: 'row', alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default,
  },
  tblLabelCell: { paddingLeft: 14, paddingRight: 8 },
  tblCorner: { ...type.meta, fontSize: 10.5 },
  tblLabel: { flex: 1, color: theme.text.secondary, fontSize: 12.5 },
  tblCells: { paddingLeft: 2, paddingRight: 12 },
  tblCell: { width: 66, textAlign: 'right' },
  tblYear: { ...type.meta, fontSize: 11 },
  tblValue: { color: theme.text.primary, fontSize: 12, letterSpacing: -0.2, ...tabularStyle },

  // Zusammenfassung der Telefonkonferenz
  sumHeading: { fontFamily: theme.family.display, fontSize: 13.5, letterSpacing: -0.2, color: theme.text.primary, marginTop: 14, marginBottom: 7 },
  sumText: { color: theme.text.secondary, fontSize: 13.5, lineHeight: 20.5, marginBottom: 6 },
  sumBulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginBottom: 6 },
  sumBulletText: { flex: 1, color: theme.text.secondary, fontSize: 13.5, lineHeight: 20.5 },
  sumDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: theme.text.muted, marginTop: 8.5 },

  // Empfehlungen der Analysten
  consHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 12 },
  consBar: { flexDirection: 'row', gap: 2, height: 26 },
  consSeg: { borderRadius: 4, justifyContent: 'center', minWidth: 4, overflow: 'hidden' },
  consSegText: { color: theme.bg.card, fontSize: 11.5, fontFamily: theme.family.monoSemibold, paddingHorizontal: 7 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendBox: { width: 8, height: 8, borderRadius: 2 },
  legendText: { color: theme.text.secondary, fontSize: 12 },
  legendNum: { color: theme.text.primary, ...tabularStyle },
});
