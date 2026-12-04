import { useState, useCallback, useEffect, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, RefreshControl, StyleSheet, Modal, Pressable, ActionSheetIOS, Alert, Platform } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/auth';
import StockLogo from '../../components/StockLogo';
import { theme, tabularStyle, perfColor, type } from '../../lib/theme';
import SideDrawer, { DrawerButton } from '../../components/SideDrawer';
import { getBrokerConfig, getBrokerColor, getBrokerDisplayName, BrokerType } from '../../lib/brokerConfig';
import ValueChart from '../../components/portfolio/ValueChart';
import AllocationCity from '../../components/portfolio/AllocationCity';
import TransactionsView from '../../components/portfolio/TransactionsView';
import AIAnalysisView from '../../components/portfolio/AIAnalysisView';
import DepotOnboarding from '../../components/portfolio/DepotOnboarding';
import { Segmented, UnderlineTabs, IconButton, Button, EmptyState } from '../../components/ui/Controls';
import { LoadingBlock } from '../../components/ui/QuarterMark';
import Spinner from '../../components/ui/Spinner';
import { countedDepots, isSampleDepot } from '../../lib/depots';
import { useInvestorDirectory, investorDisplayName } from '../../lib/investors';
import InvestorAvatar from '../../components/InvestorAvatar';
import { detectTickerCurrency } from '../../lib/currency';
// Currency conversion now happens server-side in /api/portfolio/summary

const BASE_URL = 'https://finclue.de';

type Tab = 'overview' | 'positionen' | 'analyse' | 'dividenden' | 'transaktionen' | 'ki';

interface StockProfile {
  symbol: string;
  sector: string;
  industry: string;
  country: string;
  currency: string;
}

// FMP-Sektoren auf Deutsch
const SECTOR_DE: Record<string, string> = {
  'Technology': 'Technologie',
  'Healthcare': 'Gesundheit',
  'Financial Services': 'Finanzen',
  'Consumer Cyclical': 'Zyklischer Konsum',
  'Consumer Defensive': 'Basiskonsum',
  'Industrials': 'Industrie',
  'Communication Services': 'Kommunikation',
  'Energy': 'Energie',
  'Basic Materials': 'Materialien',
  'Real Estate': 'Immobilien',
  'Utilities': 'Versorger',
  'Unknown': 'ETFs und ohne Sektor',
};
function translateSector(s: string): string { return SECTOR_DE[s] || s; }

function fmtDE(v: number, d = 2) {
  return Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtCurrency(v: number) { return `${fmtDE(v)} €`; }
/** Stückzahl deutsch geschrieben, Bruchstücke auf höchstens drei Stellen */
function fmtQty(v: number) {
  return v.toLocaleString('de-DE', { maximumFractionDigits: Math.abs(v) >= 100 ? 2 : 3 });
}
function fmtPct(v: number, sign = true) {
  return `${sign && v >= 0 ? '+' : sign && v < 0 ? '−' : ''}${fmtDE(Math.abs(v))} %`;
}
function fmtBig(v: number) {
  if (v >= 1e9) return `${fmtDE(v / 1e9, 1)} Mrd. €`;
  if (v >= 1e6) return `${fmtDE(v / 1e6, 1)} Mio. €`;
  return `${fmtDE(v, 0)} €`;
}

interface Holding {
  symbol: string; name: string; quantity: number; purchase_price: number;
  current_price: number; currentPrice: number; currentValue: number;
  cost: number; gain: number; gainPct: number; displayName: string;
  weight?: number;
}

interface DivInfo {
  symbol: string; yield: number; perShareTTM: number;
  annualIncome: number; quarterlyAmount: number;
  // Zahltag ist massgeblich; das Ex-Datum liegt davor und taugt nicht, um
  // "anstehend" zu bestimmen. payDate kann fehlen, dann bleibt nur exDate.
  payDate: string | null; exDate: string | null;
}

/** Massgebliches Datum einer Dividende — wie im Web (DividendsTab). */
function dividendDate(d: DivInfo): string | null {
  return d.payDate || d.exDate;
}

export default function PortfolioScreen() {
  const [showDrawer, setShowDrawer] = useState(false);
  const investorDir = useInvestorDirectory();
  const [showAllSi, setShowAllSi] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [portfolioList, setPortfolioList] = useState<{
    id: string; name: string;
    broker_type?: BrokerType; broker_name?: string | null; broker_color?: string | null;
  }[]>([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string | null>(null); // null = all
  const [showPortfolioModal, setShowPortfolioModal] = useState(false);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [portfolioName, setPortfolioName] = useState('');
  const [totalValue, setTotalValue] = useState(0);
  const [totalCost, setTotalCost] = useState(0);
  // Gewinn der Wertpapiere, wie der Server ihn rechnet. Depotwert minus Einstand
  // wäre falsch: im Depotwert steckt das Bargeld, es zählte als Gewinn.
  const [serverGain, setServerGain] = useState<{ value: number; pct: number }>({ value: 0, pct: 0 });
  const [cashPosition, setCashPosition] = useState(0);
  // Depot ohne Positionen, aber mit Buchungen (alles verkauft): nicht "leer" nennen
  const [hasBookings, setHasBookings] = useState(false);
  // Positionen, die mangels Kurs oder Wechselkurs zum Einstand zählen
  const [unpriced, setUnpriced] = useState<string[]>([]);
  const [divUnconverted, setDivUnconverted] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [siCounts, setSiCounts] = useState<Record<string, { count: number; investors: { name: string; slug: string }[] }>>({});
  const [divData, setDivData] = useState<DivInfo[]>([]);
  const [divLoading, setDivLoading] = useState(false);
  const [profiles, setProfiles] = useState<Record<string, StockProfile>>({});
  const [profilesLoading, setProfilesLoading] = useState(false);

  // Period selector for summary card
  type Period = 'gesamt' | '1W' | '1M' | '3M' | 'YTD' | '1J';
  const [period, setPeriod] = useState<Period>('gesamt');
  const [periodGain, setPeriodGain] = useState<{ value: number; pct: number } | null>(null);
  const [periodLoading, setPeriodLoading] = useState(false);

  // Depots, die in "Alle Depots" zählen (ohne Beispieldepot, sobald es ein eigenes gibt)
  const countedIds = countedDepots(portfolioList).map(p => p.id);

  // Auswahl als Ref: loadPortfolio läuft bei jedem Fokus aus einer alten Hülle
  // und sah sonst immer die Anfangsauswahl. Nach der Rückkehr vom Kauf-Formular
  // sprang die Ansicht dadurch auf "Alle Depots" zurück.
  const selectedRef = useRef<string | null>(null);
  const initialised = useRef(false);
  // Depot aus der Adresse (nach dem Anlegen eines Depots), nur einmal anwenden
  const { depot: depotParam } = useLocalSearchParams<{ depot?: string }>();
  const depotParamRef = useRef<string | undefined>(undefined);
  depotParamRef.current = typeof depotParam === 'string' ? depotParam : undefined;
  const appliedParam = useRef<string | undefined>(undefined);

  // Bei jeder Rückkehr auf die Seite auch die Buchungsliste neu laden: Nach einem
  // Kauf stand dort sonst weiter der alte Stand.
  const [txRefresh, setTxRefresh] = useState(0);
  useFocusEffect(useCallback(() => { loadPortfolio(); setTxRefresh(n => n + 1); }, []));

  async function switchPortfolio(id: string | null, name: string) {
    selectedRef.current = id;
    setSelectedPortfolioId(id);
    setPortfolioName(name);
    // Die Zeitraum-Zahl gehörte zum alten Depot
    setPeriod('gesamt');
    setPeriodGain(null);
    setShowPortfolioModal(false);
    setHoldings([]);
    setDivData([]);
    setLoading(true);
    if (id === null) {
      // Load all portfolios combined
      await loadAllHoldings();
    } else {
      await loadHoldings(id);
    }
  }

  async function loadPortfolio() {
    try {
      setError(null);
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) { router.replace('/(auth)/login'); return; }
      const userId = sessionData.session.user.id;

      const { data: portfolios } = await supabase
        .from('portfolios')
        .select('id, name, broker_type, broker_name, broker_color')
        .eq('user_id', userId)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: true });

      // Kein Depot vorhanden → Onboarding (es wird bewusst keins automatisch angelegt)
      if (!portfolios?.length) {
        setPortfolioList([]);
        setHoldings([]);
        setLoading(false); setRefreshing(false);
        return;
      }
      setPortfolioList(portfolios);

      // Welches Depot? Ein Depot aus der Adresse geht vor, danach die bisherige
      // Auswahl. Beim ersten Laden: das einzige eigene Depot, sonst alle.
      let target: string | null = selectedRef.current;
      const wanted = depotParamRef.current;
      if (wanted && wanted !== appliedParam.current && portfolios.some((p: any) => p.id === wanted)) {
        target = wanted;
        appliedParam.current = wanted;
      } else if (!initialised.current) {
        const counted = countedDepots(portfolios);
        target = counted.length === 1 ? counted[0].id : null;
      } else if (target && !portfolios.some((p: any) => p.id === target)) {
        target = null; // das gewählte Depot gibt es nicht mehr
      }
      initialised.current = true;
      const chosen = portfolios.find((p: any) => p.id === target);
      selectedRef.current = target;
      setSelectedPortfolioId(target);
      setPortfolioName(chosen ? chosen.name : 'Alle Depots');
      await loadFromServer(target);
    } catch (e: any) {
      setError(e.message || 'Fehler');
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }

  // Single function: uses server-side /api/portfolio/summary for identical results as web
  async function loadHoldings(portfolioId: string) {
    await loadFromServer(portfolioId);
  }

  async function loadAllHoldings(portfolioIds?: string[]) {
    await loadFromServer(null); // null = all portfolios
  }

  async function loadFromServer(portfolioId: string | null) {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const url = portfolioId
        ? `${BASE_URL}/api/portfolio/summary?portfolioId=${portfolioId}`
        : `${BASE_URL}/api/portfolio/summary`;

      const [summaryRes, siRes] = await Promise.all([
        // Ohne Zwischenspeicher: Die Route erlaubt 60 Sekunden, nach einem Kauf oder
        // einer gelöschten Buchung stünde sonst noch der alte Depotwert da.
        fetch(url, { cache: 'no-store', headers: { Authorization: `Bearer ${session.access_token}` } }),
        // SI overlap needs the tickers — we'll fetch after we have holdings
        null,
      ]);

      if (!summaryRes.ok) throw new Error('Portfolio-Daten konnten nicht geladen werden');
      const data = await summaryRes.json();

      if (!data.holdings?.length) {
        // Nach einem Vollverkauf stehen noch Buchungen (und oft Bargeld) im Depot
        let booked = false;
        if (portfolioId) {
          const { data: tx } = await supabase
            .from('portfolio_transactions')
            .select('id')
            .eq('portfolio_id', portfolioId)
            .limit(1);
          booked = (tx?.length ?? 0) > 0;
        }
        setHasBookings(booked);
        setHoldings([]); setTotalValue(data.totalValue || 0); setTotalCost(0);
        setServerGain({ value: 0, pct: 0 }); setCashPosition(Number(data.cashPosition) || 0);
        setUnpriced([]); setDivData([]); setDivUnconverted([]);
        setLoading(false); setRefreshing(false); return;
      }

      // Fetch SI overlap
      const tickers = data.holdings.map((h: any) => h.symbol);
      // Die Route verlangt seit Herbst 2026 eine Anmeldung. Ohne Token kam 401
      // zurück und die Superinvestoren-Hinweise blieben leer.
      const overlapRes = await fetch(`${BASE_URL}/api/portfolio/super-investor-overlap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ tickers }),
      });
      if (overlapRes.ok) setSiCounts(await overlapRes.json());

      // Map server holdings to local Holding type
      const enriched: Holding[] = data.holdings.map((h: any) => ({
        symbol: h.symbol,
        name: h.name || h.symbol,
        quantity: h.quantity,
        purchase_price: h.purchasePrice,
        current_price: h.currentPrice,
        currentPrice: h.currentPrice,
        currentValue: h.value,
        cost: h.cost,
        gain: h.gainLoss,
        gainPct: h.gainLossPercent,
        displayName: h.name || h.symbol,
        weight: h.weight,
      }));

      setHoldings(enriched);
      setTotalValue(data.totalValue);
      setTotalCost(data.totalCost);
      setServerGain({ value: Number(data.totalGainLoss) || 0, pct: Number(data.totalGainLossPercent) || 0 });
      setCashPosition(Number(data.cashPosition) || 0);
      setUnpriced([...new Set<string>([...(data.missingQuotes || []), ...(data.missingFx || [])])]);
      loadDividends(enriched, {
        usd: typeof data.usdToEurRate === 'number' ? data.usdToEurRate : null,
        gbp: typeof data.gbpToEurRate === 'number' ? data.gbpToEurRate : null,
      });
    } catch (e: any) {
      setError(e.message || 'Fehler');
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }

  /**
   * Dividenden kommen in der Währung der Notierung. Die Summen stehen in Euro,
   * deshalb mit den Kursen des Servers umrechnen. Ohne Wechselkurs bleibt die
   * Position draußen und wird genannt, statt Dollar als Euro zu zählen.
   */
  async function loadDividends(holdings: Holding[], rates: { usd: number | null; gbp: number | null }) {
    const toEur = (symbol: string): number | null => {
      const cur = detectTickerCurrency(symbol);
      if (cur === 'EUR') return 1;
      if (cur === 'USD') return rates.usd;
      if (cur === 'GBP') return rates.gbp != null ? rates.gbp / 100 : null; // Londoner Werte in Pence
      return null;
    };
    setDivLoading(true);
    try {
      const results = await Promise.allSettled(
        holdings.map(h => fetch(`${BASE_URL}/api/dividends/${h.symbol}`).then(r => r.ok ? r.json() : null))
      );
      const divs: DivInfo[] = [];
      const skipped: string[] = [];
      results.forEach((r, i) => {
        if (r.status !== 'fulfilled' || !r.value) return;
        const d = r.value;
        const ci = d.currentInfo || {};
        const h = holdings[i];
        const nativeTTM = ci.dividendPerShareTTM || 0;
        if (nativeTTM <= 0) return;
        const fx = toEur(h.symbol);
        if (fx == null || !(fx > 0)) { skipped.push(h.symbol); return; }
        const perShareTTM = nativeTTM * fx;
        const annualIncome = perShareTTM * h.quantity;
        const nextEntry = d.quarterlyHistory?.[0];
        divs.push({
          symbol: h.symbol,
          yield: (ci.currentYield || 0) * 100,
          perShareTTM,
          annualIncome,
          payDate: nextEntry?.paymentDate || null,
          exDate: nextEntry?.exDividendDate || nextEntry?.date || null,
          quarterlyAmount: (nextEntry?.amount || 0) * fx * h.quantity,
        });
      });
      setDivData(divs.sort((a, b) => b.annualIncome - a.annualIncome));
      setDivUnconverted(skipped);
    } catch { /* silent */ }
    finally { setDivLoading(false); }
  }

  async function loadProfiles(symbols: string[]) {
    if (!symbols.length) return;
    setProfilesLoading(true);
    try {
      // Auch diese Route verlangt eine Anmeldung, sonst bleibt die Sektor-Struktur leer
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const res = await fetch(`${BASE_URL}/api/portfolio/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ symbols }),
      });
      if (!res.ok) return;
      const data: StockProfile[] = await res.json();
      const map: Record<string, StockProfile> = {};
      data.forEach(p => { map[p.symbol] = p; });
      setProfiles(map);
    } catch { /* silent */ }
    finally { setProfilesLoading(false); }
  }

  // Lade Profile (Sektor) wenn Analyse-Tab geöffnet wird und Daten fehlen
  useEffect(() => {
    if (activeTab === 'analyse' && holdings.length > 0 && Object.keys(profiles).length === 0 && !profilesLoading) {
      loadProfiles(holdings.map(h => h.symbol));
    }
  }, [activeTab, holdings.length]);

  async function loadPeriodPerformance(p: Period) {
    if (p === 'gesamt') { setPeriodGain(null); return; }
    setPeriodLoading(true);
    try {
      const daysMap: Record<string, number> = { '1W': 7, '1M': 30, '3M': 90, 'YTD': Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 1).getTime()) / 86400000), '1J': 365 };
      const days = daysMap[p] || 30;
      // Die Route ist authentifiziert — ohne Token kam hier immer ein 401
      // zurueck und der Zeitraum-Umschalter fiel still auf den Gesamtwert.
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setPeriodGain(null); return; }
      const res = await fetch(`${BASE_URL}/api/portfolio-history`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          // "Alle Depots": die Depots nennen, sonst rechnet der Server nur mit
          // den heutigen Positionen statt mit den Buchungen
          ...(selectedPortfolioId ? { portfolioId: selectedPortfolioId } : { portfolioIds: countedIds }),
          holdings: holdings.map(h => ({ symbol: h.symbol, quantity: h.quantity, purchase_price: h.purchase_price })),
          cashPosition,
          days,
        }),
      });
      if (!res.ok) { setPeriodGain(null); return; }
      const { data, performanceData } = await res.json();
      if (!Array.isArray(data) || data.length < 2) { setPeriodGain(null); return; }
      // Gewinn im Zeitraum: Veränderung von Wert minus Kapital. Die reine
      // Wertdifferenz zählte jede Einzahlung und jeden Nachkauf als Gewinn.
      const first = data[0];
      const last = data[data.length - 1];
      const diff = (last.value - (last.invested ?? 0)) - (first.value - (first.invested ?? 0));
      // Prozent: zeitgewichtete Rendite des Servers, wie im Web
      const lastPerf = Array.isArray(performanceData) && performanceData.length > 0
        ? performanceData[performanceData.length - 1]?.portfolioPerformance
        : null;
      const pct = typeof lastPerf === 'number'
        ? lastPerf
        : first.value > 0 ? (diff / first.value) * 100 : 0;
      setPeriodGain({ value: diff, pct });
    } catch { setPeriodGain(null); }
    finally { setPeriodLoading(false); }
  }

  const totalGain = serverGain.value;
  const totalGainPct = serverGain.pct;
  const displayGain = period === 'gesamt' ? totalGain : (periodGain?.value ?? totalGain);
  const displayGainPct = period === 'gesamt' ? totalGainPct : (periodGain?.pct ?? totalGainPct);
  const totalAnnualDiv = divData.reduce((s, d) => s + d.annualIncome, 0);
  // Anteile und Dividendenrendite beziehen sich auf die Wertpapiere. Im Depotwert
  // steckt das Bargeld: Ein Bargeld-Minus blähte alle Anteile auf über 100 % auf.
  const stockValue = holdings.reduce((sum, h) => sum + (h.currentValue || 0), 0);
  const portfolioYield = stockValue > 0 ? (totalAnnualDiv / stockValue) * 100 : 0;

  // Superinvestoren overlap
  const siOverview: Record<string, { name: string; slug: string; tickers: string[] }> = {};
  Object.entries(siCounts).forEach(([ticker, data]) => {
    data.investors?.forEach((inv) => {
      if (!siOverview[inv.slug]) siOverview[inv.slug] = { name: inv.name, slug: inv.slug, tickers: [] };
      siOverview[inv.slug].tickers.push(ticker);
    });
  });
  const siList = Object.values(siOverview).sort((a, b) => b.tickers.length - a.tickers.length);

  // Buchung eintragen: das gewählte Depot mitgeben, bei "Alle Depots" fragt das Formular.
  // Aus einer Position heraus kommen Art (Kauf oder Verkauf) und Kürzel mit.
  function openAddTransaction(preset?: { mode: 'buy' | 'sell'; symbol: string }) {
    const params: Record<string, string> = {};
    if (selectedPortfolioId) params.portfolioId = selectedPortfolioId;
    if (preset) { params.mode = preset.mode; params.symbol = preset.symbol; }
    router.push(Object.keys(params).length ? { pathname: '/add-transaction', params } : '/add-transaction');
  }

  // Langes Drücken auf eine Position: Nachkaufen, Verkaufen oder die Aktie ansehen
  function openPositionActions(symbol: string, name: string) {
    const actions = [
      { label: 'Nachkaufen', run: () => openAddTransaction({ mode: 'buy', symbol }) },
      { label: 'Verkaufen', run: () => openAddTransaction({ mode: 'sell', symbol }) },
      { label: 'Aktie ansehen', run: () => router.push(`/stock/${symbol}`) },
    ];
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: name, options: [...actions.map(a => a.label), 'Abbrechen'], cancelButtonIndex: actions.length },
        index => { if (index < actions.length) actions[index].run(); },
      );
    } else {
      Alert.alert(name, undefined, [
        ...actions.map(a => ({ text: a.label, onPress: a.run })),
        { text: 'Abbrechen', style: 'cancel' as const },
      ]);
    }
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'Überblick' },
    { key: 'positionen', label: 'Positionen' },
    { key: 'analyse', label: 'Analyse' },
    { key: 'dividenden', label: 'Dividenden' },
    { key: 'transaktionen', label: 'Transaktionen' },
    { key: 'ki', label: 'KI-Analyse' },
  ];

  // Noch kein Depot angelegt → Onboarding statt leerem Portfolio
  if (!loading && !error && portfolioList.length === 0) {
    return (
      <SafeAreaView style={s.container} edges={['top']}>
        <DepotOnboarding />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <ScrollView
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadPortfolio(); }} tintColor={theme.text.tertiary} />}
      >
        {/* Header */}
        <View style={s.header}>
          <DrawerButton onPress={() => setShowDrawer(true)} />
          <IconButton icon="add" label="Transaktion hinzufügen" onPress={() => openAddTransaction()} />
        </View>

        {/* Portfolio Modal */}
        <Modal visible={showPortfolioModal} transparent animationType="slide" onRequestClose={() => setShowPortfolioModal(false)}>
          <Pressable style={s.modalOverlay} onPress={() => setShowPortfolioModal(false)}>
            <Pressable style={s.modalSheet} onPress={e => e.stopPropagation()}>
              <View style={s.modalHandle} />
              <Text style={s.modalTitle}>Depot auswählen</Text>

              {/* All portfolios option */}
              <TouchableOpacity style={s.modalOption} onPress={() => switchPortfolio(null, 'Alle Depots')}>
                <View style={s.modalOptionLeft}>
                  <Ionicons name="layers-outline" size={20} color={theme.text.primary} />
                  <View>
                    <Text style={s.modalOptionName}>Alle Depots</Text>
                    <Text style={s.modalOptionSub}>{countedIds.length === 1 ? '1 Depot' : `${countedIds.length} Depots zusammengefasst`}</Text>
                  </View>
                </View>
                {selectedPortfolioId === null && <Ionicons name="checkmark" size={18} color={theme.text.primary} />}
              </TouchableOpacity>

              <View style={s.modalDivider} />

              {/* Individual portfolios */}
              {portfolioList.map(p => {
                const cfg = getBrokerConfig(p.broker_type);
                const color = getBrokerColor(p.broker_type, p.broker_color);
                const brokerLabel = getBrokerDisplayName(p.broker_type, p.broker_name);
                return (
                  <TouchableOpacity key={p.id} style={s.modalOption} onPress={() => switchPortfolio(p.id, p.name)}>
                    <View style={s.modalOptionLeft}>
                      <View style={[s.modalBrokerDot, { backgroundColor: color }]}>
                        <Ionicons name={cfg.ionIcon as any} size={14} color={theme.text.primary} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.modalOptionName} numberOfLines={1}>{p.name}</Text>
                        {isSampleDepot(p) ? (
                          <Text style={s.modalOptionSub} numberOfLines={1}>Beispieldepot</Text>
                        ) : p.broker_type && (
                          <Text style={s.modalOptionSub} numberOfLines={1}>{brokerLabel}</Text>
                        )}
                      </View>
                    </View>
                    {selectedPortfolioId === p.id && <Ionicons name="checkmark" size={18} color={theme.text.primary} />}
                  </TouchableOpacity>
                );
              })}

              <View style={s.modalDivider} />

              {/* Management Actions */}
              <TouchableOpacity
                style={s.modalOption}
                onPress={() => { setShowPortfolioModal(false); router.push('/depots/neu'); }}
              >
                <View style={s.modalOptionLeft}>
                  <View style={[s.modalBrokerDot, { backgroundColor: theme.bg.card, borderWidth: 1, borderColor: theme.border.default }]}>
                    <Ionicons name="add" size={16} color={theme.text.secondary} />
                  </View>
                  <Text style={s.modalOptionName}>Neues Depot anlegen</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={s.modalOption}
                onPress={() => { setShowPortfolioModal(false); router.push('/depots'); }}
              >
                <View style={s.modalOptionLeft}>
                  <View style={[s.modalBrokerDot, { backgroundColor: theme.bg.card, borderWidth: 1, borderColor: theme.border.default }]}>
                    <Ionicons name="settings-outline" size={14} color={theme.text.secondary} />
                  </View>
                  <Text style={s.modalOptionName}>Depots verwalten</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={theme.text.tertiary} />
              </TouchableOpacity>

              <TouchableOpacity style={s.modalCancel} onPress={() => setShowPortfolioModal(false)}>
                <Text style={s.modalCancelText}>Abbrechen</Text>
              </TouchableOpacity>
            </Pressable>
          </Pressable>
        </Modal>

        {/* Depotwert */}
        <View style={s.hero}>
          <TouchableOpacity style={s.portfolioSelector} onPress={() => setShowPortfolioModal(true)} activeOpacity={0.7} hitSlop={8}>
            <Text style={s.title} numberOfLines={1}>{portfolioName || 'Depot'}</Text>
            <Ionicons name="chevron-down" size={15} color={theme.text.tertiary} />
          </TouchableOpacity>
          <Text style={s.summaryValue} numberOfLines={1} adjustsFontSizeToFit>{fmtCurrency(totalValue)}</Text>
          <View style={s.gainRow}>
            {periodLoading ? (
              <Text style={s.gainMeta}>Lädt …</Text>
            ) : (
              <>
                <Text style={[s.gainAbsolute, { color: perfColor(displayGain, theme.text.secondary) }]}>
                  {displayGain >= 0 ? '+' : '−'}{fmtCurrency(displayGain)}
                </Text>
                <Text style={[s.gainAbsolute, { color: perfColor(displayGainPct, theme.text.secondary) }]}>
                  {displayGainPct >= 0 ? '+' : '−'}{fmtDE(displayGainPct)} %
                </Text>
                <Text style={s.gainMeta}>{period === 'gesamt' ? 'seit Kauf' : period}</Text>
              </>
            )}
          </View>
          <Segmented
            mono
            stretch
            style={{ marginTop: 16 }}
            options={(['gesamt', '1W', '1M', '3M', 'YTD', '1J'] as Period[]).map(p => ({ key: p, label: p === 'gesamt' ? 'Gesamt' : p }))}
            value={period}
            onChange={(p) => { setPeriod(p); loadPeriodPerformance(p); }}
          />
          {totalAnnualDiv > 0 && (
            <Text style={s.divSummaryText}>
              Dividenden rund {fmtBig(totalAnnualDiv)} im Jahr ({fmtDE(portfolioYield)} %)
            </Text>
          )}
        </View>

        {unpriced.length > 0 && !loading && (
          <Text style={s.notice}>
            Kein aktueller Kurs für {unpriced.slice(0, 4).join(', ')}{unpriced.length > 4 ? ` und ${unpriced.length - 4} weitere` : ''}. Diese Positionen zählen vorerst zum Einstand.
          </Text>
        )}

        <UnderlineTabs options={tabs} value={activeTab} onChange={setActiveTab} style={{ marginBottom: theme.space.xl }} />

        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <EmptyState title="Depot konnte nicht geladen werden" text={error} action="Erneut versuchen" onAction={() => { setLoading(true); loadPortfolio(); }} />
        ) : holdings.length === 0 && activeTab !== 'transaktionen' ? (
          selectedPortfolioId !== null && (hasBookings || Math.abs(cashPosition) >= 0.005) ? (
            <View style={{ paddingHorizontal: theme.space.lg }}>
              <EmptyState
                mark={0}
                title="Keine offenen Positionen"
                text={cashPosition >= 0.005
                  ? `Im Depot liegen ${fmtCurrency(cashPosition)} Bargeld. Deine bisherigen Buchungen stehen unter Transaktionen.`
                  : cashPosition <= -0.005
                    ? `Im Depot steht ein Bargeld-Minus von ${fmtCurrency(Math.abs(cashPosition))}. Deine bisherigen Buchungen stehen unter Transaktionen.`
                    : 'Deine bisherigen Buchungen stehen unter Transaktionen.'}
              />
              <Button label="Transaktion hinzufügen" icon="add" onPress={() => openAddTransaction()} />
              <Button label="Zu den Transaktionen" variant="secondary" onPress={() => setActiveTab('transaktionen')} style={{ marginTop: 10 }} />
            </View>
          ) : (
            <View style={{ paddingHorizontal: theme.space.lg }}>
              <EmptyState
                mark={0}
                title={selectedPortfolioId === null ? 'Noch keine Positionen' : `„${portfolioName}“ ist noch leer`}
                text="Trage deinen ersten Kauf ein. Danach siehst du hier Wert, Rendite und deine Stadt."
              />
              <Button label="Transaktion hinzufügen" icon="add" onPress={() => openAddTransaction()} />
              <Button label="Weiteres Depot anlegen" variant="secondary" onPress={() => router.push('/depots/neu')} style={{ marginTop: 10 }} />
            </View>
          )

        ) : activeTab === 'overview' ? (
          /* ── ÜBERBLICK TAB ── */
          <View style={s.list}>
            {/* KPI Grid */}
            <Text style={s.sectionLabel}>Kennzahlen</Text>
            <View style={s.statsGrid}>
              <View style={s.statCard}>
                <Text style={s.statLabel}>Einstandswert</Text>
                <Text style={s.statValue}>{fmtBig(totalCost)}</Text>
              </View>
              <View style={s.statCard}>
                <Text style={s.statLabel}>Aktueller Wert</Text>
                <Text style={s.statValue}>{fmtBig(totalValue)}</Text>
              </View>
              <View style={s.statCard}>
                <Text style={s.statLabel}>Gewinn</Text>
                <Text style={[s.statValue, { color: perfColor(totalGain) }]}>
                  {totalGain >= 0 ? '+' : '−'}{fmtBig(Math.abs(totalGain))}
                </Text>
              </View>
              <View style={s.statCard}>
                <Text style={s.statLabel}>Rendite gesamt</Text>
                <Text style={[s.statValue, { color: perfColor(totalGainPct) }]}>
                  {fmtPct(totalGainPct)}
                </Text>
              </View>
            </View>
            {Math.abs(cashPosition) >= 0.005 && (
              <Text style={[s.notice, { paddingHorizontal: 0, marginTop: 10, marginBottom: 0 }]}>
                {cashPosition > 0
                  ? `Im aktuellen Wert stecken ${fmtCurrency(cashPosition)} Bargeld. Gewinn und Rendite beziehen sich auf die Wertpapiere.`
                  : `Im aktuellen Wert ist ein Bargeld-Minus von ${fmtCurrency(cashPosition)} verrechnet. Gewinn und Rendite beziehen sich auf die Wertpapiere.`}
              </Text>
            )}

            {/* Value Chart */}
            <View style={{ marginTop: 20 }}>
              <ValueChart
                portfolioId={selectedPortfolioId}
                portfolioIds={selectedPortfolioId ? undefined : countedIds}
                cashPosition={cashPosition}
                holdings={holdings.map(h => ({ symbol: h.symbol, quantity: h.quantity, purchase_price: h.purchase_price }))}
              />
            </View>

            {/* Allocation Donut */}
            <View style={{ marginTop: 20 }}>
              <AllocationCity holdings={holdings} totalValue={totalValue} />
            </View>

            {/* Top 5 Positions Preview */}
            <Text style={[s.sectionLabel, { marginTop: 24 }]}>Größte Positionen</Text>
            <View style={s.card}>
              {[...holdings]
                .sort((a, b) => b.currentValue - a.currentValue)
                .slice(0, 5)
                .map((h, idx, arr) => (
                  <TouchableOpacity
                    key={h.symbol}
                    style={[s.row, idx === arr.length - 1 && { borderBottomWidth: 0 }]}
                    onPress={() => router.push(`/stock/${h.symbol}`)}
                    onLongPress={() => openPositionActions(h.symbol, h.displayName || h.name || h.symbol)}
                    activeOpacity={0.6}
                  >
                    <StockLogo ticker={h.symbol} size={32} borderRadius={8} />
                    <View style={s.rowMid}>
                      <Text style={s.symbol} numberOfLines={1}>{h.displayName || h.name || h.symbol}</Text>
                      <Text style={s.shares} numberOfLines={1}>{h.symbol} · {fmtDE(h.weight ?? 0, 1)} % vom Depot</Text>
                    </View>
                    <View style={s.rowRight}>
                      <Text style={s.value}>{fmtCurrency(h.currentValue)}</Text>
                      <Text style={[s.gain, { color: perfColor(h.gain) }]}>{fmtPct(h.gainPct)}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
            </View>
            {holdings.length > 5 && (
              <TouchableOpacity style={s.transactionBtn} onPress={() => setActiveTab('positionen')}>
                <Text style={s.transactionBtnText}>Alle {holdings.length} Positionen anzeigen</Text>
                <Ionicons name="arrow-forward" size={16} color={theme.text.primary} />
              </TouchableOpacity>
            )}
          </View>

        ) : activeTab === 'positionen' ? (
          /* ── POSITIONEN TAB ── */
          <View style={s.list}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={s.sectionLabel}>Positionen</Text>
              {Object.values(siCounts).some(v => v.count > 0) && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 10 }}>
                  <Ionicons name="star" size={10} color={theme.text.secondary} />
                  <Text style={{ color: theme.text.tertiary, fontSize: theme.font.captionSm }}>= Superinvestor hält Aktie</Text>
                </View>
              )}
            </View>
            <View style={s.card}>
              {holdings.map((h, idx) => {
                const siCount = siCounts[h.symbol]?.count ?? 0;
                const isLast = idx === holdings.length - 1;
                return (
                  <TouchableOpacity
                    key={h.symbol}
                    style={[s.row, isLast && { borderBottomWidth: 0 }]}
                    onPress={() => router.push(`/stock/${h.symbol}`)}
                    onLongPress={() => openPositionActions(h.symbol, h.displayName || h.name || h.symbol)}
                    accessibilityHint="Lange drücken zum Nachkaufen oder Verkaufen"
                    activeOpacity={0.6}
                  >
                    <StockLogo ticker={h.symbol} size={36} borderRadius={10} />
                    <View style={s.rowMid}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={s.symbol} numberOfLines={1}>{h.displayName || h.name || h.symbol}</Text>
                        {siCount > 0 && (
                          <View style={s.siBadge}>
                            <Ionicons name="star" size={9} color={theme.text.secondary} />
                            <Text style={s.siBadgeText}>{siCount}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={s.shares} numberOfLines={1}>{h.symbol} · {fmtQty(h.quantity)} Stück</Text>
                    </View>
                    <View style={s.rowRight}>
                      <Text style={s.value}>{fmtCurrency(h.currentValue)}</Text>
                      <Text style={[s.gain, { color: perfColor(h.gain) }]}>{fmtPct(h.gainPct)}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={s.longPressHint}>Position lange drücken, um nachzukaufen oder zu verkaufen.</Text>
            <TouchableOpacity style={s.transactionBtn} onPress={() => openAddTransaction()}>
              <Ionicons name="add" size={16} color={theme.text.primary} />
              <Text style={s.transactionBtnText}>Transaktion hinzufügen</Text>
            </TouchableOpacity>
          </View>

        ) : activeTab === 'analyse' ? (
          /* ── ANALYSE TAB ── */
          (() => {
            // Konzentration & HHI
            const sortedByWeight = [...holdings].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
            const top1 = sortedByWeight.slice(0, 1).reduce((s, h) => s + (h.weight ?? 0), 0);
            const top3 = sortedByWeight.slice(0, 3).reduce((s, h) => s + (h.weight ?? 0), 0);
            const top5 = sortedByWeight.slice(0, 5).reduce((s, h) => s + (h.weight ?? 0), 0);
            const top10 = sortedByWeight.slice(0, 10).reduce((s, h) => s + (h.weight ?? 0), 0);
            const hhi = holdings.reduce((sum, h) => sum + Math.pow(h.weight ?? 0, 2), 0);
            const divScore = Math.max(0, Math.min(100, 100 - (hhi - 1000) / 50));
            // Neutral: Grün und Rot stehen nur für Gewinn und Verlust
            const scoreColor = theme.text.primary;

            // Sektor-Aggregation
            const sectorMap: Record<string, number> = {};
            holdings.forEach(h => {
              const p = profiles[h.symbol];
              const sector = p?.sector || 'Unknown';
              sectorMap[sector] = (sectorMap[sector] || 0) + h.currentValue;
            });
            const sectorList = Object.entries(sectorMap)
              .map(([sector, value]) => ({ sector: translateSector(sector), unknown: sector === 'Unknown', value, pct: stockValue > 0 ? (value / stockValue) * 100 : 0 }))
              // Ohne Zuordnung ans Ende, sonst steht bei ETF-Depots "ohne Sektor" ganz oben
              .sort((a, b) => Number(a.unknown) - Number(b.unknown) || b.value - a.value);

            // Top/Worst Performer
            const sortedByPct = [...holdings].sort((a, b) => b.gainPct - a.gainPct);
            const topPerf = sortedByPct.slice(0, 5);
            const worstPerf = [...sortedByPct].reverse().slice(0, 5);

            return (
              <View style={s.list}>
                {/* Konzentration */}
                <Text style={s.sectionLabel}>Konzentration</Text>
                <View style={[s.card, { padding: theme.space.lg }]}>
                  <View style={s.scoreRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.scoreLabel}>Diversifikations-Score</Text>
                      <Text style={[s.scoreValue, { color: scoreColor }]}>{Math.round(divScore)}<Text style={{ color: theme.text.tertiary, fontSize: 14 }}> / 100</Text></Text>
                    </View>
                    <View style={s.scoreBarTrack}>
                      <View style={[s.scoreBarFill, { width: `${divScore}%` as any, backgroundColor: scoreColor }]} />
                    </View>
                  </View>
                  <View style={s.divider} />
                  <View style={s.concGrid}>
                    {[
                      { label: 'Top 1', value: top1 },
                      { label: 'Top 3', value: top3 },
                      { label: 'Top 5', value: top5 },
                      { label: 'Top 10', value: top10 },
                    ].map(c => (
                      <View key={c.label} style={s.concCell}>
                        <Text style={s.concLabel}>{c.label}</Text>
                        <Text style={s.concValue}>{fmtDE(c.value, 1)} %</Text>
                      </View>
                    ))}
                  </View>
                </View>

                {/* Sektor-Struktur */}
                <Text style={[s.sectionLabel, { marginTop: 24 }]}>Sektoren</Text>
                {profilesLoading ? (
                  <View style={[s.card, { padding: 24, alignItems: 'center' }]}>
                    <Spinner size="small" />
                  </View>
                ) : sectorList.length === 0 ? (
                  <View style={[s.card, { padding: 24, alignItems: 'center' }]}>
                    <Text style={{ color: theme.text.tertiary, fontSize: theme.font.body }}>Keine Sektor-Daten verfügbar</Text>
                  </View>
                ) : (
                  <View style={[s.card, { padding: theme.space.lg }]}>
                    {sectorList.map((sect, i) => (
                      <View key={sect.sector} style={[s.sectorRow, i > 0 && { marginTop: 12 }]}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                          <Text style={s.sectorLabel} numberOfLines={1}>{sect.sector}</Text>
                          <Text style={s.sectorPct}>{fmtDE(sect.pct, 1)} %</Text>
                        </View>
                        <View style={s.sectorBar}>
                          <View style={[s.sectorBarFill, { width: `${Math.min(sect.pct, 100)}%` as any }]} />
                        </View>
                      </View>
                    ))}
                  </View>
                )}

                {/* Top Performer */}
                <Text style={[s.sectionLabel, { marginTop: 24 }]}>Beste Positionen</Text>
                <View style={s.card}>
                  {topPerf.map((h, i) => (
                    <TouchableOpacity key={h.symbol} style={[s.plRow, i > 0 && s.allocBorder]}
                      onPress={() => router.push(`/stock/${h.symbol}`)}>
                      <StockLogo ticker={h.symbol} size={28} borderRadius={6} />
                      <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                        <Text style={s.plTickerName} numberOfLines={1}>{h.displayName || h.name || h.symbol}</Text>
                      </View>
                      <Text style={s.plAbs}>
                        {h.gain >= 0 ? '+' : '−'}{fmtCurrency(h.gain)}
                      </Text>
                      <Text style={[s.plPct, { color: perfColor(h.gainPct) }]}>
                        {fmtPct(h.gainPct)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Worst Performer */}
                <Text style={[s.sectionLabel, { marginTop: 24 }]}>Schwächste Positionen</Text>
                <View style={s.card}>
                  {worstPerf.map((h, i) => (
                    <TouchableOpacity key={h.symbol} style={[s.plRow, i > 0 && s.allocBorder]}
                      onPress={() => router.push(`/stock/${h.symbol}`)}>
                      <StockLogo ticker={h.symbol} size={28} borderRadius={6} />
                      <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                        <Text style={s.plTickerName} numberOfLines={1}>{h.displayName || h.name || h.symbol}</Text>
                      </View>
                      <Text style={s.plAbs}>
                        {h.gain >= 0 ? '+' : '−'}{fmtCurrency(h.gain)}
                      </Text>
                      <Text style={[s.plPct, { color: perfColor(h.gainPct) }]}>
                        {fmtPct(h.gainPct)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Superinvestor Overlap */}
                <Text style={[s.sectionLabel, { marginTop: 24 }]}>Superinvestoren mit deinen Aktien</Text>
                {siList.length === 0 ? (
                  <View style={[s.card, { padding: 24, alignItems: 'center' }]}>
                    <Ionicons name="people-outline" size={28} color={theme.text.tertiary} />
                    <Text style={{ color: theme.text.tertiary, fontSize: theme.font.body, marginTop: 8 }}>
                      Keine Überschneidungen
                    </Text>
                  </View>
                ) : (
                  <View style={s.card}>
                    {(showAllSi ? siList : siList.slice(0, 6)).map((inv, i, arr) => {
                      const shownName = investorDisplayName(investorDir, inv.slug, inv.name);
                      return (
                        <TouchableOpacity
                          key={inv.slug}
                          style={[s.siRow, i === arr.length - 1 && siList.length <= 6 && { borderBottomWidth: 0 }]}
                          onPress={() => router.push(`/investor/${inv.slug}`)}
                          activeOpacity={0.7}
                        >
                          <InvestorAvatar slug={inv.slug} name={shownName} size={38} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={s.siName} numberOfLines={1}>{shownName}</Text>
                            <Text style={s.siTickers} numberOfLines={1}>{inv.tickers.join(' · ')}</Text>
                          </View>
                          <Text style={s.siCountText}>{inv.tickers.length} {inv.tickers.length === 1 ? 'Aktie' : 'Aktien'}</Text>
                        </TouchableOpacity>
                      );
                    })}
                    {siList.length > 6 && (
                      <TouchableOpacity style={s.siMore} onPress={() => setShowAllSi(v => !v)} activeOpacity={0.7}>
                        <Text style={s.siMoreText}>{showAllSi ? 'Weniger zeigen' : `Alle ${siList.length} zeigen`}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })()

        ) : activeTab === 'dividenden' ? (
          /* ── DIVIDENDEN TAB ── */
          <View style={s.list}>
            {divLoading ? (
              <Spinner style={{ marginVertical: 24 }} />
            ) : divData.length === 0 ? (
              <View style={s.emptyState}>
                <Ionicons name="cash-outline" size={36} color={theme.text.tertiary} />
                <Text style={s.emptyTitle}>Keine Dividenden</Text>
                <Text style={s.emptyText}>Deine Aktien zahlen aktuell keine Dividenden</Text>
              </View>
            ) : (
              <>
                {/* Anstehende Dividenden */}
                {(() => {
                  const today = new Date().toISOString().split('T')[0];
                  const upcoming = divData
                    .filter(d => { const dt = dividendDate(d); return dt && dt >= today; })
                    .sort((a, b) => new Date(dividendDate(a)!).getTime() - new Date(dividendDate(b)!).getTime())
                    .slice(0, 5);
                  if (upcoming.length === 0) return null;
                  return (
                    <>
                      <Text style={s.sectionLabel}>Anstehende Dividenden</Text>
                      <View style={[s.card, { marginBottom: 16 }]}>
                        {upcoming.map((d, i) => {
                          const shown = new Date(dividendDate(d)!).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
                          const dateLabel = d.payDate ? 'Zahltag' : 'Ex-Datum';
                          return (
                            <TouchableOpacity
                              key={d.symbol}
                              style={[s.upcomingDivRow, i > 0 && s.allocBorder]}
                              onPress={() => router.push(`/stock/${d.symbol}`)}
                              activeOpacity={0.7}
                            >
                              <StockLogo ticker={d.symbol} size={32} borderRadius={7} />
                              <View style={{ flex: 1, marginLeft: 10 }}>
                                <Text style={s.divTicker}>{d.symbol}</Text>
                                <Text style={s.divNext}>{dateLabel}: {shown}</Text>
                              </View>
                              <View style={{ alignItems: 'flex-end' }}>
                                <Text style={s.divIncome}>{fmtCurrency(d.quarterlyAmount)}</Text>
                                <Text style={s.divIncomeLabel}>nächste Zahlung</Text>
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </>
                  );
                })()}

                {/* Annual Summary */}
                <View style={s.divSummaryCard}>
                  <View style={s.divSummaryItem}>
                    <Text style={s.divSummaryLabel}>Im Jahr</Text>
                    <Text style={s.divSummaryBig}>{fmtBig(totalAnnualDiv)}</Text>
                  </View>
                  <View style={s.divDivider} />
                  <View style={s.divSummaryItem}>
                    <Text style={s.divSummaryLabel}>Dividendenrendite</Text>
                    <Text style={s.divSummaryBig}>{fmtDE(portfolioYield)} %</Text>
                  </View>
                  <View style={s.divDivider} />
                  <View style={s.divSummaryItem}>
                    <Text style={s.divSummaryLabel}>Im Monat (Ø)</Text>
                    <Text style={s.divSummaryBig}>{fmtBig(totalAnnualDiv / 12)}</Text>
                  </View>
                </View>

                {divUnconverted.length > 0 && (
                  <Text style={[s.notice, { paddingHorizontal: 0, marginTop: 12, marginBottom: 0 }]}>
                    Ohne Wechselkurs nicht eingerechnet: {divUnconverted.join(', ')}.
                  </Text>
                )}

                {/* Per-Stock Dividends */}
                <Text style={[s.sectionLabel, { marginTop: 24 }]}>Dividenden je Aktie</Text>
                <View style={s.card}>
                  {divData.map((d, i) => (
                    <TouchableOpacity key={d.symbol} style={[s.divRow, i > 0 && s.allocBorder]}
                      onPress={() => router.push(`/stock/${d.symbol}`)}>
                      <StockLogo ticker={d.symbol} size={36} borderRadius={8} />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={s.divTicker}>{d.symbol}</Text>
                        <Text style={s.divSub}>{fmtDE(d.yield, 2)} % Rendite · {fmtCurrency(d.perShareTTM)}/Aktie</Text>
                        {dividendDate(d) && (
                          <Text style={s.divNext}>
                            {d.payDate ? 'Nächste Zahlung' : 'Ex-Datum'}:{' '}
                            {new Date(dividendDate(d)!).toLocaleDateString('de-DE')}
                          </Text>
                        )}
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.divIncome}>{fmtBig(d.annualIncome)}</Text>
                        <Text style={s.divIncomeLabel}>p.a.</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
          </View>

        ) : activeTab === 'transaktionen' ? (
          /* ── TRANSAKTIONEN TAB ── */
          <View style={s.list}>
            <TransactionsView portfolioId={selectedPortfolioId} refreshKey={txRefresh} onChanged={() => loadPortfolio()} />
          </View>

        ) : (
          /* ── KI-ANALYSE TAB ── */
          <View style={s.list}>
            <AIAnalysisView
              holdings={holdings.map(h => ({
                symbol: h.symbol,
                name: h.name,
                quantity: h.quantity,
                value: h.currentValue,
                gain_loss_percent: h.gainPct,
              }))}
            />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  longPressHint: { color: theme.text.tertiary, fontSize: 12.5, lineHeight: 17, marginTop: 10, textAlign: 'center' },
  container: { flex: 1, backgroundColor: theme.bg.base },
  notice: {
    color: theme.text.tertiary, fontSize: 12.5, lineHeight: 18,
    paddingHorizontal: theme.space.lg, marginBottom: theme.space.md,
  },

  // Kopf
  header: {
    paddingHorizontal: theme.space.lg,
    paddingTop: theme.space.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  hero: { paddingHorizontal: theme.space.xl, paddingTop: 18, paddingBottom: 20 },
  portfolioSelector: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  title: { color: theme.text.secondary, fontSize: 15, fontFamily: theme.family.displayMedium, letterSpacing: -0.2, maxWidth: 260 },

  // Bottom-Sheet Modal
  modalOverlay: { flex: 1, backgroundColor: theme.bg.overlay, justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: theme.bg.cardElevated,
    borderTopLeftRadius: theme.radius.xl, borderTopRightRadius: theme.radius.xl,
    paddingBottom: 34, paddingTop: theme.space.md,
  },
  modalHandle: {
    width: 36, height: 4, borderRadius: 2, backgroundColor: theme.border.strong,
    alignSelf: 'center', marginBottom: theme.space.lg,
  },
  modalTitle: {
    color: theme.text.tertiary, fontSize: theme.font.caption,
    paddingHorizontal: theme.space.xl, marginBottom: theme.space.sm },
  modalOption: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: theme.space.xl, paddingVertical: theme.space.md + 2,
  },
  modalOptionLeft: { flexDirection: 'row', alignItems: 'center', gap: theme.space.md, flex: 1, minWidth: 0 },
  modalOptionName: { color: theme.text.primary, fontSize: 15, fontWeight: theme.weight.medium },
  modalOptionSub: { color: theme.text.tertiary, fontSize: theme.font.bodySm, marginTop: 1 },
  modalBrokerDot: {
    width: 28, height: 28, borderRadius: 7,
    alignItems: 'center', justifyContent: 'center',
  },
  modalDivider: { height: 1, backgroundColor: theme.border.default, marginVertical: theme.space.xs, marginHorizontal: theme.space.xl },
  modalCancel: {
    marginHorizontal: theme.space.lg, marginTop: theme.space.sm,
    paddingVertical: theme.space.md + 2, borderRadius: theme.radius.md,
    backgroundColor: theme.bg.card,
    borderWidth: 1, borderColor: theme.border.default,
    alignItems: 'center',
  },
  modalCancelText: { color: theme.text.secondary, fontSize: theme.font.title3, fontWeight: theme.weight.semibold },

  summaryValue: {
    color: theme.text.primary, marginTop: 6,
    fontSize: 40, lineHeight: 46, letterSpacing: -1.6,
    fontFamily: theme.family.display, fontVariant: ['tabular-nums'],
  },
  gainRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  gainAbsolute: { fontSize: 13.5, fontWeight: theme.weight.medium, ...tabularStyle },
  gainMeta: { ...type.meta, fontSize: 11.5 },
  divSummaryText: { ...type.meta, fontSize: 11.5, marginTop: 12 },

  // Content
  list: { paddingHorizontal: theme.space.lg, paddingBottom: 40 },
  sectionLabel: {
    color: theme.text.primary, fontSize: 15,
    marginBottom: theme.space.md - 2, marginTop: theme.space.xs, fontFamily: theme.family.display, letterSpacing: -0.2 },
  card: { backgroundColor: theme.bg.card, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: theme.border.default },

  // Position rows — Listen-Style mit Border-Separators
  row: {
    backgroundColor: theme.bg.card,
    paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md + 2,
    flexDirection: 'row', alignItems: 'center', gap: theme.space.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border.default,
  },
  rowMid: { flex: 1, minWidth: 0 },
  symbol: { color: theme.text.primary, fontSize: theme.font.title3, fontWeight: theme.weight.medium, letterSpacing: theme.tracking.normal, flexShrink: 1 },
  shares: { color: theme.text.tertiary, fontSize: theme.font.caption, marginTop: 2, ...tabularStyle },
  rowRight: { alignItems: 'flex-end' },
  value: { color: theme.text.primary, fontSize: theme.font.title3, fontWeight: theme.weight.semibold, ...tabularStyle },
  gain: { fontSize: theme.font.bodySm, marginTop: 2, fontWeight: theme.weight.medium, ...tabularStyle },
  siBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: theme.bg.cardElevated,
    borderRadius: theme.radius.full, paddingHorizontal: 6, paddingVertical: 2,
  },
  siBadgeText: { color: theme.text.tertiary, fontSize: theme.font.captionSm, fontWeight: theme.weight.semibold },
  transactionBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: theme.space.sm, marginTop: theme.space.lg, padding: theme.space.lg,
    backgroundColor: theme.bg.card, borderRadius: theme.radius.lg,
    borderWidth: 1, borderColor: theme.border.default,
  },
  transactionBtnText: { color: theme.text.primary, fontSize: theme.font.title3, fontWeight: theme.weight.semibold },

  // Performance
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm },
  statCard: {
    flex: 1, minWidth: '45%',
    backgroundColor: theme.bg.card,
    borderRadius: theme.radius.lg, padding: theme.space.lg,
    borderWidth: 1, borderColor: theme.border.default,
  },
  statLabel: {
    color: theme.text.tertiary, fontSize: theme.font.caption,
    marginBottom: theme.space.sm },
  statValue: { color: theme.text.primary, fontSize: theme.font.title1, fontWeight: theme.weight.semibold, letterSpacing: theme.tracking.normal, ...tabularStyle },
  allocRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md + 1 },
  allocBorder: { borderTopWidth: 1, borderTopColor: theme.border.default },
  allocTicker: { color: theme.text.primary, fontSize: theme.font.body, fontWeight: theme.weight.semibold, fontFamily: theme.family.mono },
  allocPct: { color: theme.text.tertiary, fontSize: theme.font.bodySm, fontWeight: theme.weight.semibold, ...tabularStyle },
  allocBar: { height: 3, backgroundColor: theme.border.default, borderRadius: 2, overflow: 'hidden', marginTop: 6 },
  allocBarFill: { height: 3, backgroundColor: theme.text.secondary, borderRadius: 2 },
  plRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md + 1, gap: theme.space.sm },
  plTicker: { color: theme.text.primary, fontSize: theme.font.body, fontWeight: theme.weight.semibold, width: 60, fontFamily: theme.family.mono },
  plAbs: { color: theme.text.tertiary, fontSize: theme.font.bodySm, marginRight: theme.space.sm, ...tabularStyle },
  plPct: { fontSize: theme.font.body, fontWeight: theme.weight.semibold, width: 72, textAlign: 'right', ...tabularStyle },

  // Dividenden
  divSummaryCard: {
    backgroundColor: theme.bg.card,
    borderRadius: theme.radius.lg, padding: theme.space.lg + 2,
    flexDirection: 'row', alignItems: 'center', marginBottom: theme.space.sm,
    borderWidth: 1, borderColor: theme.border.default,
  },
  divSummaryItem: { flex: 1, alignItems: 'center' },
  divSummaryLabel: {
    color: theme.text.tertiary, fontSize: theme.font.caption,
    marginBottom: theme.space.xs + 2 },
  divSummaryBig: { color: theme.text.primary, fontSize: theme.font.title3, fontWeight: theme.weight.semibold, letterSpacing: theme.tracking.normal, ...tabularStyle },
  divDivider: { width: 1, height: 28, backgroundColor: theme.border.default },
  upcomingDivRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md + 1 },
  upcomingDivAccent: { width: 2, height: 24, backgroundColor: theme.text.primary, borderRadius: 1, marginRight: theme.space.md },
  divRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md + 1 },
  divTicker: { color: theme.text.primary, fontSize: theme.font.title3, fontFamily: theme.family.monoMedium },
  divSub: { color: theme.text.tertiary, fontSize: theme.font.caption, marginTop: 2 },
  divNext: { color: theme.text.secondary, fontSize: theme.font.captionSm, marginTop: 3, ...tabularStyle },
  divIncome: { color: theme.text.primary, fontSize: theme.font.title3, fontWeight: theme.weight.semibold, letterSpacing: theme.tracking.normal, ...tabularStyle },
  divIncomeLabel: { color: theme.text.tertiary, fontSize: theme.font.captionSm, marginTop: 2 },

  // Superinvestoren
  siRow: {
    backgroundColor: theme.bg.card,
    paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md + 2,
    flexDirection: 'row', alignItems: 'center', gap: theme.space.md,
    borderBottomWidth: 1, borderBottomColor: theme.border.default,
  },
  siAvatar: {
    width: 36, height: 36, borderRadius: theme.radius.full,
    backgroundColor: theme.bg.cardElevated,
    borderWidth: 1, borderColor: theme.border.default,
    alignItems: 'center', justifyContent: 'center',
  },
  siAvatarText: { color: theme.text.secondary, fontSize: theme.font.title3, fontWeight: theme.weight.semibold },
  siName: { color: theme.text.primary, fontSize: 14.5, fontWeight: theme.weight.medium },
  siMore: { alignItems: 'center', paddingVertical: 13 },
  siMoreText: { color: theme.text.secondary, fontSize: 13.5, fontWeight: theme.weight.medium },
  siTickers: { color: theme.text.tertiary, fontSize: theme.font.bodySm, marginTop: 2, fontFamily: theme.family.mono },
  siCountBadge: {
    backgroundColor: theme.bg.cardElevated,
    borderRadius: theme.radius.sm, paddingHorizontal: theme.space.sm + 2, paddingVertical: theme.space.xs + 1,
  },
  siCountText: { color: theme.text.secondary, fontSize: theme.font.bodySm, ...tabularStyle },

  emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 56, gap: theme.space.sm + 2 },
  emptyIcon: {
    width: 48, height: 48, borderRadius: theme.radius.lg,
    backgroundColor: theme.bg.card,
    borderWidth: 1, borderColor: theme.border.default,
    alignItems: 'center', justifyContent: 'center', marginBottom: theme.space.xs,
  },
  emptyTitle: { color: theme.text.primary, fontSize: theme.font.title2, fontWeight: theme.weight.semibold, letterSpacing: theme.tracking.normal, fontFamily: theme.family.display },
  emptyText: { color: theme.text.tertiary, fontSize: theme.font.title3, textAlign: 'center', paddingHorizontal: 32, lineHeight: 20 },
  linkBtn: {
    backgroundColor: theme.text.primary,
    borderRadius: theme.radius.md, paddingHorizontal: theme.space.xxl, paddingVertical: theme.space.md + 1,
    marginTop: theme.space.md - 2, flexDirection: 'row', alignItems: 'center',
  },
  linkBtnText: { color: theme.text.inverse, fontWeight: theme.weight.semibold, fontSize: theme.font.title3 },

  // Analyse: Konzentration
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space.md },
  scoreLabel: {
    color: theme.text.tertiary, fontSize: theme.font.caption,
    marginBottom: 4 },
  scoreValue: { fontSize: 28, fontWeight: theme.weight.bold, letterSpacing: theme.tracking.tight, ...tabularStyle, fontFamily: theme.family.display },
  scoreBarTrack: {
    flex: 1, height: 6, borderRadius: 3,
    backgroundColor: theme.bg.cardHover,
    overflow: 'hidden',
  },
  scoreBarFill: { height: 6, borderRadius: 3 },
  divider: { height: 1, backgroundColor: theme.border.default, marginVertical: theme.space.md },
  concGrid: { flexDirection: 'row', gap: theme.space.md },
  concCell: { flex: 1 },
  concLabel: {
    color: theme.text.tertiary, fontSize: theme.font.caption,
    marginBottom: 4 },
  concValue: { color: theme.text.primary, fontSize: theme.font.title2, fontWeight: theme.weight.semibold, ...tabularStyle },

  // Analyse: Sektor
  sectorRow: {},
  sectorLabel: { color: theme.text.primary, fontSize: theme.font.body, fontWeight: theme.weight.medium, flex: 1, marginRight: 8 },
  sectorPct: { color: theme.text.tertiary, fontSize: theme.font.bodySm, fontWeight: theme.weight.semibold, ...tabularStyle },
  sectorBar: { height: 6, backgroundColor: theme.bg.cardHover, borderRadius: 3, overflow: 'hidden' },
  sectorBarFill: { height: 6, backgroundColor: theme.text.primary, borderRadius: 3 },

  // Analyse: Performer Rows
  plTickerName: { color: theme.text.primary, fontSize: theme.font.body, fontWeight: theme.weight.semibold },

});
