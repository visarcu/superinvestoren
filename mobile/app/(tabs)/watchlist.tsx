import { useState, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, RefreshControl, StyleSheet } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../lib/auth';
import { fetchJson } from '../../lib/net';
import StockRow from '../../components/StockRow';
import StockLogo from '../../components/StockLogo';
import SideDrawer, { DrawerButton } from '../../components/SideDrawer';
import ErrorState from '../../components/ErrorState';
import { LoadingBlock } from '../../components/ui/QuarterMark';
import { Card, SectionHeader, IconButton, EmptyState } from '../../components/ui/Controls';
import { theme, type, tabularStyle } from '../../lib/theme';

const BASE_URL = 'https://finclue.de';

interface WatchItem { id: string; ticker: string; created_at: string; }

interface EarningsEvent {
  ticker: string;
  company: string;
  date: string;
  time: string;
  quarter: string;
  estimatedEPS: number | null;
}

/** Der Kalender schreibt Aktienklassen mit Punkt (BRK.B), die Watchlist mit Bindestrich (BRK-B) */
function calendarSymbol(ticker: string): string {
  return ticker.trim().toUpperCase().replace(/-/g, '.');
}

/** Termine sind reine Kalendertage: mittags verankert, damit keine Zeitzone den Tag verschiebt */
function dayDate(dateStr: string): Date {
  return new Date(`${dateStr.slice(0, 10)}T12:00:00`);
}

function daysUntil(dateStr: string): number {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Math.round((dayDate(dateStr).getTime() - today.getTime()) / 86400000);
}

function dateLabel(dateStr: string): string {
  const days = daysUntil(dateStr);
  if (days === 0) return 'Heute';
  if (days === 1) return 'Morgen';
  return dayDate(dateStr).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
}

function timeLabel(time: string): string {
  if (time === 'bmo') return 'vorbörslich';
  if (time === 'amc') return 'nachbörslich';
  return '';
}

export default function WatchlistScreen() {
  const [showDrawer, setShowDrawer] = useState(false);
  const [items, setItems] = useState<WatchItem[]>([]);
  const [quotes, setQuotes] = useState<any[]>([]);
  const [earnings, setEarnings] = useState<EarningsEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Drei getrennte Fehler: Fällt nur der Kurs oder nur der Kalender aus,
  // bleibt die Liste selbst stehen.
  const [error, setError] = useState<unknown>(null);
  const [quotesError, setQuotesError] = useState<unknown>(null);
  const [earningsError, setEarningsError] = useState<unknown>(null);

  useFocusEffect(useCallback(() => { loadWatchlist(); }, []));

  async function loadWatchlist() {
    try {
      setError(null);
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) { router.replace('/(auth)/login'); return; }

      const { data, error: dbErr } = await supabase
        .from('watchlists')
        .select('id, ticker, created_at')
        .eq('user_id', sessionData.session.user.id)
        .order('created_at', { ascending: false });

      if (dbErr) throw new Error(dbErr.message);
      const watchlistItems: WatchItem[] = data || [];
      setItems(watchlistItems);

      if (watchlistItems.length === 0) {
        setQuotes([]); setEarnings([]);
        setQuotesError(null); setEarningsError(null);
        return;
      }

      const tickers = watchlistItems.map(i => i.ticker);
      const ownTicker = new Map(tickers.map(t => [calendarSymbol(t), t]));

      // Kurse und Termine nebeneinander laden.
      // Termine: /api/v1/calendar/earnings, Antwort { dates: [{ date, events: [...] }] }.
      // fallback=fmp ergänzt Nicht-US-Werte, die die Kalender-Tabelle nicht kennt (wie im Kalender).
      const [qRes, eRes] = await Promise.allSettled([
        fetchJson(`${BASE_URL}/api/quotes?symbols=${encodeURIComponent(tickers.join(','))}`),
        fetchJson(`${BASE_URL}/api/v1/calendar/earnings?tickers=${encodeURIComponent([...ownTicker.keys()].join(','))}&days=90&fallback=fmp`),
      ]);

      if (qRes.status === 'fulfilled') {
        setQuotes(Array.isArray(qRes.value) ? qRes.value : []);
        setQuotesError(null);
      } else {
        setQuotesError(qRes.reason);
      }

      if (eRes.status === 'fulfilled') {
        const flat: EarningsEvent[] = [];
        for (const day of eRes.value?.dates || []) {
          for (const ev of day.events || []) {
            flat.push({
              ticker: ownTicker.get(ev.ticker) || ev.ticker,
              company: ev.company || '',
              date: day.date,
              time: ev.time || '',
              // Ergänzte Termine (Nicht-US-Werte) tragen kein verlässliches Geschäftsquartal:
              // Der Server leitet es dort nur aus dem Monat des Termins ab.
              quarter: ev.source !== 'fmp' && ev.fiscalQuarter && ev.fiscalYear
                ? `Q${ev.fiscalQuarter} ${ev.fiscalYear}`
                : '',
              estimatedEPS: ev.epsEstimate ?? null,
            });
          }
        }
        setEarnings(flat.slice(0, 5));
        setEarningsError(null);
      } else {
        setEarningsError(eRes.reason);
      }
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  function retry() { setLoading(true); loadWatchlist(); }

  // Die Liste folgt immer der Watchlist. Für Aktien ohne Kurs steht ein
  // Strich, statt dass sie verschwinden oder mit 0,00 erscheinen.
  const quoteBySymbol = new Map<string, any>(
    quotes.filter(q => q?.symbol).map(q => [String(q.symbol).toUpperCase(), q]),
  );

  // Stand der Kurse wie auf der Startseite: "live" nur bei frischem Kurs
  const quoteStamp = (() => {
    const ts = quotes[0]?.timestamp;
    if (!ts) return '';
    const d = new Date(ts * 1000);
    if (Date.now() - d.getTime() < 5 * 60000) return 'Kurse live';
    const day = d.toLocaleDateString('de-DE', { weekday: 'short' });
    const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return `Stand ${day} ${time}`;
  })();

  const countLabel = `${items.length} ${items.length === 1 ? 'Aktie' : 'Aktien'}`;
  const metaLine = loading
    ? 'Watchlist wird geladen'
    : error
      ? 'Daten nicht geladen'
      : [countLabel, quoteStamp].filter(Boolean).join(' · ');

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadWatchlist(); }} tintColor={theme.text.tertiary} />
        }
      >
        <View style={s.topBar}>
          <DrawerButton onPress={() => setShowDrawer(true)} />
          <IconButton icon="search" label="Aktie suchen" onPress={() => router.push('/')} />
        </View>

        <View style={s.hello}>
          <Text style={s.title}>Watchlist</Text>
          <Text style={s.meta}>{metaLine}</Text>
        </View>

        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <ErrorState error={error} onRetry={retry} />
        ) : items.length === 0 ? (
          <EmptyState
            title="Deine Watchlist ist leer"
            text="Öffne eine Aktie und tippe oben auf das Lesezeichen. Dann erscheint sie hier mit Kurs und Terminen."
            action="Aktie suchen"
            onAction={() => router.push('/')}
          />
        ) : (
          <>
            {/* ── Quartalszahlen der nächsten 90 Tage ───── */}
            {earningsError ? (
              <View style={s.section}>
                <SectionHeader title="Anstehende Quartalszahlen" />
                <Card>
                  <ErrorState error={earningsError} onRetry={retry} compact />
                </Card>
              </View>
            ) : earnings.length > 0 ? (
              <View style={s.section}>
                <SectionHeader
                  title="Anstehende Quartalszahlen"
                  action="Kalender"
                  onAction={() => router.push('/(tabs)/calendar')}
                />
                <Card>
                  {earnings.map((ev, i) => {
                    const soon = daysUntil(ev.date) <= 7;
                    const time = timeLabel(ev.time);
                    return (
                      <TouchableOpacity
                        key={`${ev.ticker}-${ev.date}`}
                        style={[s.row, i > 0 && s.rowBorder]}
                        onPress={() => router.push(`/stock/${ev.ticker}`)}
                        activeOpacity={0.6}
                      >
                        <StockLogo ticker={ev.ticker} size={34} borderRadius={9} />
                        <View style={s.rowInfo}>
                          <Text style={s.rowTitle} numberOfLines={1}>
                            {(ev.company && ev.company !== ev.ticker ? ev.company : quotes.find((q: any) => q.symbol === ev.ticker)?.name) || ev.ticker}
                          </Text>
                          <Text style={s.rowMeta} numberOfLines={1}>
                            {[ev.ticker, ev.quarter].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                        <View style={s.rowRight}>
                          <Text style={[s.rowDate, soon && { color: theme.text.primary }]}>{dateLabel(ev.date)}</Text>
                          {time ? <Text style={s.rowHint}>{time}</Text> : null}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </Card>
              </View>
            ) : null}

            {/* ── Aktien ─────────────────────────────────── */}
            <View style={s.section}>
              <SectionHeader title="Aktien" meta={String(items.length)} />
              {quotesError ? (
                <Card style={{ marginBottom: 8 }}>
                  <ErrorState error={quotesError} onRetry={retry} compact />
                </Card>
              ) : null}
              <Card>
                {items.map((item, idx) => {
                  const quote = quoteBySymbol.get(item.ticker.toUpperCase());
                  const open = () => router.push(`/stock/${item.ticker}`);
                  return (
                    <View key={item.id || item.ticker} style={idx > 0 ? s.rowBorder : undefined}>
                      {quote ? (
                        <StockRow quote={quote} onPress={open} />
                      ) : (
                        <TouchableOpacity style={s.plainRow} onPress={open} activeOpacity={0.6}>
                          <StockLogo ticker={item.ticker} size={34} borderRadius={9} />
                          <View style={s.rowInfo}>
                            <Text style={s.plainSymbol} numberOfLines={1}>{item.ticker}</Text>
                            <Text style={s.plainSub} numberOfLines={1}>
                              {quotesError ? 'Kurs nicht geladen' : 'Kein Kurs verfügbar'}
                            </Text>
                          </View>
                          <Text style={s.plainDash}>–</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
              </Card>
            </View>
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
  hello: { paddingHorizontal: theme.space.xl, paddingTop: 18, paddingBottom: 20 },
  title: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.text.primary },
  meta: { ...type.meta, fontSize: 11.5, marginTop: 10 },

  section: { paddingHorizontal: theme.space.lg, marginBottom: 26 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  rowInfo: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  rowMeta: { ...type.meta, fontSize: 11.5 },
  rowRight: { alignItems: 'flex-end', gap: 2 },
  rowDate: { color: theme.text.secondary, fontSize: 13, fontWeight: theme.weight.medium, ...tabularStyle },
  rowHint: { color: theme.text.tertiary, fontSize: 10.5 },

  // Zeile ohne Kurs, in den Maßen von StockRow
  plainRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingHorizontal: theme.space.lg, paddingVertical: 11 },
  plainSymbol: { ...type.num, color: theme.text.primary, fontSize: 14 },
  plainSub: { color: theme.text.tertiary, fontSize: theme.font.caption },
  plainDash: { color: theme.text.muted, fontSize: theme.font.body, ...tabularStyle },
});
