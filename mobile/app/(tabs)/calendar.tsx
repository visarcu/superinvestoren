import { useState, useEffect, useMemo, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../lib/auth';
import { fetchJson } from '../../lib/net';
import StockLogo from '../../components/StockLogo';
import SideDrawer, { DrawerButton } from '../../components/SideDrawer';
import ErrorState from '../../components/ErrorState';
import { LoadingBlock } from '../../components/ui/QuarterMark';
import { Card, SectionHeader, Segmented, UnderlineTabs, IconButton, EmptyState } from '../../components/ui/Controls';
import { theme, type, tabularStyle } from '../../lib/theme';
import { countedDepots } from '../../lib/depots';

const BASE_URL = 'https://finclue.de';

const FREQ_DE: Record<string, string> = {
  Monthly: 'monatlich', Quarterly: 'vierteljährlich',
  'Semi-Annual': 'halbjährlich', Annual: 'jährlich',
};
const MONTHS_DE = ['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
const DAYS_DE = ['Mo','Di','Mi','Do','Fr','Sa','So'];

type MainTab = 'dividends' | 'earnings';
type SourceFilter = 'portfolio' | 'watchlist' | 'both';

const MAIN_TABS: { key: MainTab; label: string }[] = [
  { key: 'dividends', label: 'Dividenden' },
  { key: 'earnings', label: 'Quartalszahlen' },
];
const SOURCES: { key: SourceFilter; label: string }[] = [
  { key: 'portfolio', label: 'Depot' },
  { key: 'watchlist', label: 'Watchlist' },
  { key: 'both', label: 'Beide' },
];

interface DividendEvent {
  symbol: string;
  paymentDate: string;
  exDividendDate: string;
  /** Betrag je Aktie in der Währung der Notierung */
  dividend: number;
  currency: string;
  frequency?: string;
}

interface EarningsEvent {
  ticker: string;
  companyName: string;
  date: string;
  time: string;
  /** Geschäftsquartal, z. B. "Q4 2026"; leer, wenn die Quelle keines nennt */
  quarter: string;
  estimatedEPS: number | null;
  actualEPS: number | null;
}

// ── Helfer ────────────────────────────────────────────────

/** Kalendertag in Ortszeit. toISOString() rechnet in UTC und liegt nachts einen Tag daneben. */
function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Termine sind reine Kalendertage: mittags verankert, damit keine Zeitzone den Tag verschiebt */
function dayDate(dateStr: string): Date {
  return new Date(`${dateStr}T12:00:00`);
}

function fmtNum(v: number, min = 2, max = 2): string {
  return v.toLocaleString('de-DE', { minimumFractionDigits: min, maximumFractionDigits: max });
}

/** Betrag je Aktie in seiner eigenen Währung, z. B. "0,26 $" oder "3,80 €" */
function fmtAmount(value: number, currency: string): string {
  try {
    return value.toLocaleString('de-DE', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 4 });
  } catch {
    return `${fmtNum(value, 2, 4)} ${currency}`;
  }
}

function earningsTime(time: string): string {
  if (time === 'bmo') return 'vor Börsenstart';
  if (time === 'amc') return 'nach Börsenschluss';
  if (time === 'dmh') return 'während des Handels';
  return '';
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function activeTickersFor(pf: string[], wl: string[], filter: SourceFilter): string[] {
  if (filter === 'portfolio') return pf;
  if (filter === 'watchlist') return wl;
  return [...new Set([...pf, ...wl])];
}

// ── Laden ─────────────────────────────────────────────────

async function fetchTickers(userId: string): Promise<{ pf: string[]; wl: string[] }> {
  const [pfRes, wlRes] = await Promise.all([
    supabase.from('portfolios').select('id, broker_name').eq('user_id', userId),
    supabase.from('watchlists').select('ticker').eq('user_id', userId),
  ]);
  // supabase-js wirft nicht, sondern liefert den Fehler mit. Ohne diese
  // Prüfung sähe ein Ausfall aus wie ein leeres Depot.
  if (pfRes.error) throw new Error(pfRes.error.message);
  if (wlRes.error) throw new Error(wlRes.error.message);

  const pf: string[] = [];
  if (pfRes.data && pfRes.data.length > 0) {
    // Das Beispieldepot zählt nur, solange es kein eigenes Depot gibt (wie in den Summen)
    const ids = countedDepots(pfRes.data as { id: string; broker_name?: string | null }[]).map(p => p.id);
    const { data: holdings, error } = await supabase
      .from('portfolio_holdings').select('symbol').in('portfolio_id', ids);
    if (error) throw new Error(error.message);
    holdings?.forEach((h: any) => { if (h.symbol && !pf.includes(h.symbol)) pf.push(h.symbol); });
  }
  const wl: string[] = (wlRes.data || []).map((w: any) => w.ticker).filter(Boolean);
  return { pf, wl };
}

async function fetchDividends(tickers: string[], token: string): Promise<DividendEvent[]> {
  if (tickers.length === 0) return [];
  const data = await fetchJson(
    `${BASE_URL}/api/dividends-calendar?tickers=${encodeURIComponent(tickers.join(','))}`,
    { headers: { Authorization: `Bearer ${token}` } },
    30000,
  );
  return (Array.isArray(data) ? data : [])
    .map((item: any): DividendEvent => ({
      symbol:         item.ticker || item.symbol || '',
      paymentDate:    String(item.paymentDate || item.date || '').slice(0, 10),
      exDividendDate: String(item.exDate || item.date || '').slice(0, 10),
      dividend:       item.dividend || 0,
      currency:       item.currency || 'USD',
      frequency:      item.frequency,
    }))
    .filter(e => !!e.paymentDate && !!e.symbol)
    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));
}

/** Der Kalender schreibt Aktienklassen mit Punkt (BRK.B), Depot und Watchlist mit Bindestrich (BRK-B) */
function calendarSymbol(ticker: string): string {
  return ticker.trim().toUpperCase().replace(/-/g, '.');
}

// Die Route nimmt höchstens 100 Kürzel je Abfrage an
const EARNINGS_CHUNK = 100;

/**
 * Quartalszahlen der nächsten 90 Tage aus /api/v1/calendar/earnings.
 * Antwort: { dates: [{ date, events: [{ ticker, company, time, fiscalQuarter,
 * fiscalYear, epsEstimate, epsActual, source }] }] }.
 *
 * fallback=fmp: Die Tabelle des Kalenders kennt nur US-Notierungen. Mit dem
 * Schalter ergänzt der Server Termine für die übrigen Kürzel (ALV.DE, SAP.DE),
 * wie es die alte Route /api/earnings-calendar getan hat.
 */
async function fetchEarnings(tickers: string[]): Promise<EarningsEvent[]> {
  if (tickers.length === 0) return [];

  // Kürzel in beiden Schreibweisen anfragen und auf das eigene zurückführen:
  // mit Punkt für die Tabelle, unverändert für die Ergänzung.
  const ownTicker = new Map<string, string>();
  for (const t of tickers) {
    ownTicker.set(t.trim().toUpperCase(), t);
    ownTicker.set(calendarSymbol(t), t);
  }
  const symbols = [...ownTicker.keys()];
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += EARNINGS_CHUNK) chunks.push(symbols.slice(i, i + EARNINGS_CHUNK));

  const responses = await Promise.all(chunks.map(chunk => fetchJson(
    `${BASE_URL}/api/v1/calendar/earnings?tickers=${encodeURIComponent(chunk.join(','))}&days=90&fallback=fmp`,
    {},
    30000,
  )));

  const found: (EarningsEvent & { supplement: boolean })[] = [];
  for (const data of responses) {
    for (const day of data?.dates || []) {
      const date = String(day.date || '').slice(0, 10);
      if (!date) continue;
      for (const ev of day.events || []) {
        if (!ev?.ticker) continue;
        const supplement = ev.source === 'fmp';
        found.push({
          ticker:       ownTicker.get(String(ev.ticker).toUpperCase()) || ev.ticker,
          companyName:  ev.company || '',
          date,
          time:         ev.time || '',
          // Ergänzte Termine tragen kein Geschäftsquartal: der Server leitet
          // es dort nur aus dem Monat des Termins ab. Dann lieber keines zeigen.
          quarter:      !supplement && ev.fiscalQuarter && ev.fiscalYear ? `Q${ev.fiscalQuarter} ${ev.fiscalYear}` : '',
          estimatedEPS: ev.epsEstimate ?? null,
          actualEPS:    ev.epsActual ?? null,
          supplement,
        });
      }
    }
  }

  // Steht eine Aktie in der Tabelle, zählt nur die Tabelle. Sonst käme eine
  // Aktienklasse doppelt: einmal mit Punkt, einmal aus der Ergänzung.
  const inTable = new Set(found.filter(e => !e.supplement).map(e => e.ticker));
  const seen = new Set<string>();
  const events: EarningsEvent[] = [];
  for (const { supplement, ...ev } of found) {
    if (supplement && inTable.has(ev.ticker)) continue;
    const key = `${ev.ticker}|${ev.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(ev);
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}

function groupByDay<T>(events: T[], dayOf: (e: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const e of events) {
    const day = dayOf(e);
    const list = map.get(day);
    if (list) list.push(e); else map.set(day, [e]);
  }
  return map;
}

export default function CalendarScreen() {
  const [showDrawer, setShowDrawer]     = useState(false);
  const [mainTab, setMainTab]           = useState<MainTab>('dividends');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('portfolio');

  const [portfolioTickers, setPortfolioTickers] = useState<string[]>([]);
  const [watchlistTickers, setWatchlistTickers] = useState<string[]>([]);

  const [dividendEvents, setDividendEvents] = useState<DividendEvent[]>([]);
  const [earningsEvents, setEarningsEvents] = useState<EarningsEvent[]>([]);

  const [loading, setLoading]       = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // loadError: Aktienliste nicht ladbar. Die beiden anderen: nur dieser Reiter.
  const [loadError, setLoadError]           = useState<unknown>(null);
  const [dividendsError, setDividendsError] = useState<unknown>(null);
  const [earningsError, setEarningsError]   = useState<unknown>(null);

  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  // Nur die jüngste Abfrage darf den Zustand setzen (schneller Wechsel der Quelle)
  const requestId = useRef(0);

  const todayStr = isoLocal(new Date());

  async function load(filter: SourceFilter = sourceFilter) {
    const id = ++requestId.current;
    try {
      setLoadError(null);
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) { router.replace('/(auth)/login'); return; }
      const token = sessionData.session.access_token;

      const { pf, wl } = await fetchTickers(sessionData.session.user.id);
      if (id !== requestId.current) return;
      setPortfolioTickers(pf);
      setWatchlistTickers(wl);

      const tickers = activeTickersFor(pf, wl, filter);
      const [divRes, earnRes] = await Promise.allSettled([
        fetchDividends(tickers, token),
        fetchEarnings(tickers),
      ]);
      if (id !== requestId.current) return;

      if (divRes.status === 'fulfilled') { setDividendEvents(divRes.value); setDividendsError(null); }
      else setDividendsError(divRes.reason);

      if (earnRes.status === 'fulfilled') { setEarningsEvents(earnRes.value); setEarningsError(null); }
      else setEarningsError(earnRes.reason);
    } catch (e) {
      if (id === requestId.current) setLoadError(e);
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  useEffect(() => { load(); }, []);

  function onFilterChange(f: SourceFilter) {
    if (f === sourceFilter) return;
    setSourceFilter(f);
    setSelectedDay(null);
    // Termine der alten Auswahl nicht unter der neuen stehen lassen
    setDividendEvents([]);
    setEarningsEvents([]);
    setLoading(true);
    load(f);
  }

  function retry() { setLoading(true); load(); }

  function changeMonth(dir: number) {
    // Immer auf den Monatsersten: vom 31. aus würde setMonth() einen Monat überspringen
    setCurrentDate(d => new Date(d.getFullYear(), d.getMonth() + dir, 1));
    setSelectedDay(null);
  }

  // ── Abgeleitet ──────────────────────────────────────────

  const isDiv = mainTab === 'dividends';
  const activeTickers = activeTickersFor(portfolioTickers, watchlistTickers, sourceFilter);

  const dividendsByDay = useMemo(() => groupByDay(dividendEvents, e => e.paymentDate), [dividendEvents]);
  const earningsByDay  = useMemo(() => groupByDay(earningsEvents, e => e.date), [earningsEvents]);
  const countOn = (day: string) => (isDiv ? dividendsByDay.get(day)?.length : earningsByDay.get(day)?.length) ?? 0;

  const year  = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const monthStr = `${year}-${String(month + 1).padStart(2, '0')}`;

  const calDays = useMemo(() => {
    const last = new Date(year, month + 1, 0).getDate();
    let startDow = new Date(year, month, 1).getDay() - 1;
    if (startDow < 0) startDow = 6;
    const days: (string | null)[] = [];
    for (let i = 0; i < startDow; i++) days.push(null);
    for (let d = 1; d <= last; d++) days.push(`${monthStr}-${String(d).padStart(2, '0')}`);
    return days;
  }, [year, month, monthStr]);

  const monthCount = isDiv
    ? dividendEvents.filter(e => e.paymentDate.startsWith(monthStr)).length
    : earningsEvents.filter(e => e.date.startsWith(monthStr)).length;
  const monthMeta = monthCount === 0
    ? 'keine Termine'
    : isDiv ? plural(monthCount, 'Zahlung', 'Zahlungen') : plural(monthCount, 'Termin', 'Termine');

  const upcomingDividends = useMemo(
    () => groupByDay(dividendEvents.filter(e => e.paymentDate >= todayStr).slice(0, 20), e => e.paymentDate),
    [dividendEvents, todayStr],
  );
  const upcomingEarnings = useMemo(
    () => groupByDay(earningsEvents.filter(e => e.date >= todayStr).slice(0, 30), e => e.date),
    [earningsEvents, todayStr],
  );

  const tabError = isDiv ? dividendsError : earningsError;
  const tabHasEvents = isDiv ? dividendEvents.length > 0 : earningsEvents.length > 0;

  const sourceLabel = sourceFilter === 'portfolio' ? 'Depot' : sourceFilter === 'watchlist' ? 'Watchlist' : 'Depot und Watchlist';
  const metaLine = loading
    ? 'Termine werden geladen'
    : loadError
      ? 'Daten nicht geladen'
      : `${plural(activeTickers.length, 'Aktie', 'Aktien')} · ${sourceLabel}`;

  function dayHeading(dateStr: string): string {
    if (dateStr === todayStr) return 'Heute';
    return dayDate(dateStr).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  function renderRows(day: string) {
    if (isDiv) {
      return (dividendsByDay.get(day) || []).map((ev, i) => (
        <DividendRow key={`${ev.symbol}-${i}`} event={ev} first={i === 0} />
      ));
    }
    return (earningsByDay.get(day) || []).map((ev, i) => (
      <EarningsRow key={`${ev.ticker}-${i}`} event={ev} first={i === 0} />
    ));
  }

  // ── Inhalt des Reiters ──────────────────────────────────

  function renderContent() {
    if (loading) return <LoadingBlock />;
    if (loadError) return <ErrorState error={loadError} onRetry={retry} />;
    if (tabError && !tabHasEvents) return <ErrorState error={tabError} onRetry={retry} />;

    if (activeTickers.length === 0) {
      return (
        <EmptyState
          title={sourceFilter === 'watchlist' ? 'Deine Watchlist ist leer' : sourceFilter === 'portfolio' ? 'Noch keine Aktien im Depot' : 'Noch keine Aktien'}
          text="Sobald hier Aktien stehen, zeigt der Kalender ihre Dividenden und Quartalszahlen."
        />
      );
    }

    if (!tabHasEvents) {
      return isDiv ? (
        <EmptyState
          title="Keine Dividenden bekannt"
          text="Für diese Aktien liegen keine Ausschüttungen vor."
          mark={2}
        />
      ) : (
        <EmptyState
          title="Keine Termine in Sicht"
          text="Für diese Aktien sind in den nächsten Wochen keine Quartalszahlen angekündigt."
          mark={2}
        />
      );
    }

    const upcoming = isDiv ? [...upcomingDividends.keys()] : [...upcomingEarnings.keys()];
    const selectedCount = selectedDay ? countOn(selectedDay) : 0;

    return (
      <>
        {/* ── Monat ─────────────────────────────────── */}
        <View style={s.section}>
          <Card style={s.calCard}>
            <View style={s.monthNav}>
              <IconButton icon="chevron-back" size={34} label="Vorheriger Monat" onPress={() => changeMonth(-1)} />
              <View style={s.monthHead}>
                <Text style={s.monthTitle}>{MONTHS_DE[month]} {year}</Text>
                <Text style={s.monthMeta}>{monthMeta}</Text>
              </View>
              <IconButton icon="chevron-forward" size={34} label="Nächster Monat" onPress={() => changeMonth(1)} />
            </View>

            <View style={s.dowRow}>
              {DAYS_DE.map(d => <Text key={d} style={s.dowLabel}>{d}</Text>)}
            </View>

            <View style={s.calGrid}>
              {calDays.map((dateStr, i) => {
                if (!dateStr) return <View key={`e-${i}`} style={s.calCell} />;
                const dayNum    = parseInt(dateStr.slice(8), 10);
                const hasEvents = countOn(dateStr) > 0;
                const isToday   = dateStr === todayStr;
                const isSel     = dateStr === selectedDay;
                return (
                  <TouchableOpacity
                    key={dateStr}
                    disabled={!hasEvents}
                    style={s.calCell}
                    onPress={() => setSelectedDay(isSel ? null : dateStr)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSel, disabled: !hasEvents }}
                  >
                    <View style={[s.calDay, isToday && s.calDayToday, isSel && s.calDaySelected]}>
                      <Text style={[s.calNum, (hasEvents || isToday) && s.calNumStrong]}>{dayNum}</Text>
                    </View>
                    <View style={[s.calDot, hasEvents && s.calDotOn]} />
                  </TouchableOpacity>
                );
              })}
            </View>
          </Card>
        </View>

        {/* ── Gewählter Tag ─────────────────────────── */}
        {selectedDay ? (
          <View style={s.section}>
            <SectionHeader
              title={dayDate(selectedDay).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}
              meta={selectedCount > 0 ? String(selectedCount) : undefined}
            />
            {selectedCount === 0 ? (
              <Text style={s.noData}>{isDiv ? 'Keine Dividende an diesem Tag.' : 'Keine Quartalszahlen an diesem Tag.'}</Text>
            ) : (
              <Card>{renderRows(selectedDay)}</Card>
            )}
          </View>
        ) : null}

        {/* ── Kommende Termine ──────────────────────── */}
        <View style={s.section}>
          <SectionHeader title={isDiv ? 'Kommende Dividenden' : 'Kommende Quartalszahlen'} />
          {upcoming.length === 0 ? (
            <Text style={s.noData}>{isDiv ? 'Keine kommenden Dividenden bekannt.' : 'Keine kommenden Quartalszahlen bekannt.'}</Text>
          ) : upcoming.map(dateStr => (
            <View key={dateStr} style={s.group}>
              <Text style={[s.groupDate, dateStr === todayStr && { color: theme.text.primary }]}>{dayHeading(dateStr)}</Text>
              <Card>{renderRows(dateStr)}</Card>
            </View>
          ))}
        </View>
      </>
    );
  }

  // ── Seite ───────────────────────────────────────────────
  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={theme.text.tertiary} />
        }
      >
        <View style={s.topBar}>
          <DrawerButton onPress={() => setShowDrawer(true)} />
        </View>

        <View style={s.hello}>
          <Text style={s.title}>Kalender</Text>
          <Text style={s.meta}>{metaLine}</Text>
        </View>

        <UnderlineTabs
          options={MAIN_TABS}
          value={mainTab}
          onChange={t => { setMainTab(t); setSelectedDay(null); }}
        />

        <View style={s.sourceRow}>
          <Segmented<SourceFilter> options={SOURCES} value={sourceFilter} onChange={onFilterChange} />
        </View>

        {renderContent()}

        <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ── Zeile: Dividende ──────────────────────────────────────
function DividendRow({ event, first }: { event: DividendEvent; first: boolean }) {
  const freq = event.frequency ? FREQ_DE[event.frequency] : undefined;
  return (
    <TouchableOpacity
      style={[s.row, !first && s.rowBorder]}
      onPress={() => router.push(`/stock/${event.symbol}`)}
      activeOpacity={0.6}
    >
      <StockLogo ticker={event.symbol} size={34} borderRadius={9} />
      <View style={s.rowInfo}>
        <Text style={s.rowSymbol} numberOfLines={1}>{event.symbol}</Text>
        <Text style={s.rowMeta} numberOfLines={1}>
          Ex-Tag {event.exDividendDate
            ? dayDate(event.exDividendDate).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
            : '–'}
        </Text>
      </View>
      <View style={s.rowRight}>
        <Text style={s.rowValue}>{event.dividend > 0 ? fmtAmount(event.dividend, event.currency) : '–'}</Text>
        <Text style={s.rowHint}>{['je Aktie', freq].filter(Boolean).join(' · ')}</Text>
      </View>
    </TouchableOpacity>
  );
}

// ── Zeile: Quartalszahlen ─────────────────────────────────
function EarningsRow({ event, first }: { event: EarningsEvent; first: boolean }) {
  const time = earningsTime(event.time);
  const hasName = !!event.companyName && event.companyName !== event.ticker;
  // Kürzel und Geschäftsquartal, z. B. "ADBE · Q4 2026"
  const meta = [hasName ? event.ticker : '', event.quarter].filter(Boolean).join(' · ');
  const est = event.estimatedEPS;
  const act = event.actualEPS;
  // Grün und Rot nur für den Vergleich mit der Erwartung
  const actColor = act != null && est != null && act !== est
    ? (act > est ? theme.accent.positive : theme.accent.negative)
    : theme.text.primary;
  return (
    <TouchableOpacity
      style={[s.row, !first && s.rowBorder]}
      onPress={() => router.push(`/stock/${event.ticker}`)}
      activeOpacity={0.6}
    >
      <StockLogo ticker={event.ticker} size={34} borderRadius={9} />
      <View style={s.rowInfo}>
        {hasName ? (
          <Text style={s.rowTitle} numberOfLines={1}>{event.companyName}</Text>
        ) : (
          <Text style={s.rowSymbol} numberOfLines={1}>{event.ticker}</Text>
        )}
        {meta ? <Text style={s.rowMeta} numberOfLines={1}>{meta}</Text> : null}
      </View>
      {act != null || est != null || time ? (
        <View style={s.rowRight}>
          {act != null ? (
            <Text style={[s.rowValue, { color: actColor }]}>EPS {fmtNum(act)}</Text>
          ) : null}
          {est != null ? (
            <Text style={act != null ? s.rowHintMono : s.rowValueDim}>EPS erw. {fmtNum(est)}</Text>
          ) : null}
          {act == null && time ? <Text style={s.rowHint}>{time}</Text> : null}
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm },
  hello: { paddingHorizontal: theme.space.xl, paddingTop: 18, paddingBottom: 14 },
  title: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.text.primary },
  meta: { ...type.meta, fontSize: 11.5, marginTop: 10 },

  sourceRow: { paddingHorizontal: theme.space.lg, paddingTop: 14, paddingBottom: 16 },
  section: { paddingHorizontal: theme.space.lg, marginBottom: 26 },

  // Monatsblatt
  calCard: { paddingHorizontal: 8, paddingTop: 12, paddingBottom: 8 },
  monthNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, marginBottom: 12 },
  monthHead: { alignItems: 'center', gap: 3 },
  monthTitle: { ...type.h2, fontSize: 17 },
  monthMeta: { ...type.meta },
  dowRow: { flexDirection: 'row', marginBottom: 2 },
  dowLabel: { ...type.meta, flex: 1, textAlign: 'center', color: theme.text.muted },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCell: { width: `${100 / 7}%`, height: 46, alignItems: 'center', justifyContent: 'center', gap: 3 },
  calDay: { width: 32, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  calDayToday: { borderColor: theme.border.strong },
  calDaySelected: { backgroundColor: theme.bg.cardElevated, borderColor: theme.border.strong },
  calNum: { color: theme.text.muted, fontSize: 13, ...tabularStyle },
  calNumStrong: { color: theme.text.primary, fontFamily: theme.family.monoMedium },
  calDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'transparent' },
  calDotOn: { backgroundColor: theme.text.primary },

  // Terminlisten
  group: { marginBottom: 14 },
  groupDate: { ...type.meta, fontSize: 11.5, color: theme.text.secondary, marginBottom: 7, marginLeft: 2 },
  noData: { color: theme.text.tertiary, fontSize: theme.font.body, paddingVertical: 14, textAlign: 'center' },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  rowInfo: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  rowSymbol: { ...type.num, color: theme.text.primary, fontSize: 14 },
  rowMeta: { ...type.meta, fontSize: 11.5 },
  rowRight: { alignItems: 'flex-end', gap: 2 },
  rowValue: { color: theme.text.primary, fontSize: 13, fontWeight: theme.weight.medium, ...tabularStyle },
  rowValueDim: { color: theme.text.secondary, fontSize: 12.5, ...tabularStyle },
  rowHint: { color: theme.text.tertiary, fontSize: 10.5 },
  rowHintMono: { ...type.meta },
});
