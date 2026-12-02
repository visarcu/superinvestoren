import { useEffect, useState, useMemo } from 'react';
import {
  View, Text, SectionList, TouchableOpacity, StyleSheet,
  RefreshControl, Alert,
} from 'react-native';
import { Stack, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/auth';
import { fetchJson, isOffline } from '../lib/net';
import ErrorState from '../components/ErrorState';
import { LoadingBlock } from '../components/ui/QuarterMark';
import { SectionHeader, Button, IconButton, EmptyState } from '../components/ui/Controls';
import { theme, type } from '../lib/theme';
import { plainText } from '../lib/format';

const BASE_URL = 'https://finclue.de';

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  created_at: string;
  href?: string;
  data?: { screen?: string; ticker?: string; slug?: string; tab?: string };
}

type IconName = keyof typeof Ionicons.glyphMap;

// Die Art der Meldung zeigt nur das Symbol, keine Farbe
const TYPE_ICON: Record<string, IconName> = {
  analyst_rating:         'trending-up-outline',
  filing_alert:           'document-text-outline',
  earnings_alert:         'bar-chart-outline',
  weekly_earnings_digest: 'bar-chart-outline',
  dividend_alert:         'cash-outline',
  weekly_dividend_digest: 'cash-outline',
  price_alert:            'flash-outline',
  fundamental_alert:      'analytics-outline',
  portfolio_mover:        'pulse-outline',
  portfolio_update:       'pie-chart-outline',
  gainer:                 'pulse-outline',
  watchlist_dip:          'bookmark-outline',
  watchlist_dips:         'bookmark-outline',
  economic_event:         'globe-outline',
};
const DEFAULT_ICON: IconName = 'notifications-outline';

function timeAgo(dateStr: string): string {
  const t = new Date(dateStr).getTime();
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

function getSectionTitle(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday.getTime() - 86400000);
  const startOfWeek = new Date(startOfToday.getTime() - 7 * 86400000);

  if (date >= startOfToday) return 'Heute';
  if (date >= startOfYesterday) return 'Gestern';
  if (date >= startOfWeek) return 'Diese Woche';
  return 'Älter';
}

/** Wohin ein Tipp führt. Meldungen ohne Ziel in der App bleiben ohne Pfeil. */
function targetOf(n: Notification): string | null {
  const d = n.data;
  if (d?.screen === 'stock' && d.ticker) return `/stock/${d.ticker}${d.tab ? `?tab=${d.tab}` : ''}`;
  if (d?.screen === 'investor' && d.slug) return `/investor/${d.slug}`;
  if (d?.screen === 'portfolio') return '/(tabs)/portfolio';
  if (d?.screen === 'watchlist') return '/(tabs)/watchlist';
  return null;
}

export default function NotificationsCenterScreen() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [markingAll, setMarkingAll] = useState(false);

  useEffect(() => { load(); }, []);

  async function load() {
    try {
      setError(null);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setNotifications([]); return; }
      const json = await fetchJson(`${BASE_URL}/api/notifications?limit=50`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      setNotifications(Array.isArray(json?.notifications) ? json.notifications : []);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function markAllRead() {
    if (markingAll) return;
    setMarkingAll(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const res = await fetch(`${BASE_URL}/api/notifications/mark-all-read`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      // Erst nach der Bestätigung des Servers als gelesen zeigen
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    } catch (e) {
      Alert.alert(
        'Nicht gespeichert',
        isOffline(e)
          ? 'Keine Verbindung. Prüfe dein Netz und versuche es erneut.'
          : 'Die Benachrichtigungen konnten nicht als gelesen markiert werden.',
      );
    } finally {
      setMarkingAll(false);
    }
  }

  async function markRead(id: string) {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Keine Sitzung');
      const res = await fetch(`${BASE_URL}/api/notifications/${id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ read: true }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      // Nicht gespeichert: wieder als ungelesen zeigen
      setNotifications(prev => prev.map(x => x.id === id ? { ...x, read: false } : x));
    }
  }

  function handleTap(n: Notification) {
    if (!n.read) {
      // Sofort als gelesen zeigen und nicht auf das Netz warten, bevor es weitergeht
      setNotifications(prev => prev.map(x => x.id === n.id ? { ...x, read: true } : x));
      markRead(n.id);
    }
    const target = targetOf(n);
    if (target) router.push(target as any);
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }

  const unreadCount = notifications.filter(n => !n.read).length;
  const showError = !!error && notifications.length === 0;

  const sections = useMemo(() => {
    if (notifications.length === 0) return [];
    const grouped: Record<string, Notification[]> = {};
    const order = ['Heute', 'Gestern', 'Diese Woche', 'Älter'];
    for (const n of notifications) {
      const section = getSectionTitle(n.created_at);
      if (!grouped[section]) grouped[section] = [];
      grouped[section].push(n);
    }
    return order
      .filter(title => grouped[title]?.length)
      .map(title => ({ title, data: grouped[title] }));
  }, [notifications]);

  const total = notifications.length;
  const metaLine = loading
    ? 'Meldungen werden geladen'
    : showError
      ? 'Daten nicht geladen'
      : total === 0
        ? 'Keine Meldungen'
        : unreadCount > 0
          ? `${unreadCount} ungelesen · ${total} gesamt`
          : `Alles gelesen · ${total} ${total === 1 ? 'Meldung' : 'Meldungen'}`;

  return (
    <>
      {/* Eigene Kopfzeile: die Seite ist im Stack ohne native Kopfzeile angemeldet */}
      <Stack.Screen options={{ headerShown: false }} />
      <SafeAreaView style={s.container} edges={['top']}>
        <View style={s.topBar}>
          <IconButton icon="chevron-back" label="Zurück" onPress={goBack} />
          {unreadCount > 0 ? (
            <Button
              small
              variant="secondary"
              icon="checkmark-done"
              label="Alle gelesen"
              onPress={markAllRead}
              loading={markingAll}
              style={s.markAll}
            />
          ) : null}
        </View>

        <SectionList
          sections={sections}
          keyExtractor={n => n.id}
          showsVerticalScrollIndicator={false}
          stickySectionHeadersEnabled={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
              tintColor={theme.text.tertiary}
            />
          }
          ListHeaderComponent={
            <View style={s.hello}>
              <Text style={s.title} numberOfLines={1} adjustsFontSizeToFit>Benachrichtigungen</Text>
              <Text style={s.meta}>{metaLine}</Text>
            </View>
          }
          ListEmptyComponent={
            loading ? (
              <LoadingBlock />
            ) : showError ? (
              <ErrorState error={error} onRetry={() => { setLoading(true); load(); }} />
            ) : (
              <EmptyState
                title="Noch keine Benachrichtigungen"
                text="Hier erscheinen Einstufungen von Analysten, Quartalszahlen, neue 13F-Meldungen und Bewegungen in deinem Depot."
              />
            )
          }
          renderSectionHeader={({ section }) => (
            <View style={s.sectionHead}>
              <SectionHeader title={section.title} meta={String(section.data.length)} />
            </View>
          )}
          renderItem={({ item: n, index, section }) => {
            const target = targetOf(n);
            const isLast = index === section.data.length - 1;
            return (
              <TouchableOpacity
                style={[s.item, index === 0 ? s.itemFirst : s.itemDivider, isLast && s.itemLast, s.row]}
                onPress={() => handleTap(n)}
                activeOpacity={0.6}
              >
                <View style={s.iconWrap}>
                  <Ionicons
                    name={TYPE_ICON[n.type] || DEFAULT_ICON}
                    size={17}
                    color={n.read ? theme.text.tertiary : theme.text.primary}
                  />
                </View>

                <View style={s.content}>
                  <View style={s.titleRow}>
                    <Text style={[s.rowTitle, !n.read && s.rowTitleUnread]} numberOfLines={2}>{plainText(n.title)}</Text>
                    {!n.read ? <View style={s.unreadDot} accessibilityLabel="Ungelesen" /> : null}
                  </View>
                  {n.message ? (
                    <Text style={[s.message, !n.read && s.messageUnread]} numberOfLines={3}>{plainText(n.message)}</Text>
                  ) : null}
                  <Text style={s.time}>{timeAgo(n.created_at)}</Text>
                </View>

                {target ? (
                  <Ionicons name="arrow-forward" size={14} color={theme.text.muted} style={s.arrow} />
                ) : null}
              </TouchableOpacity>
            );
          }}
          contentContainerStyle={s.listContent}
        />
      </SafeAreaView>
    </>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  listContent: { paddingBottom: 40 },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm, minHeight: 46 },
  // Feste Breite, damit der Knopf beim Speichern nicht schrumpft
  markAll: { minWidth: 136 },
  hello: { paddingHorizontal: theme.space.xl, paddingTop: 18, paddingBottom: 8 },
  title: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.text.primary },
  meta: { ...type.meta, fontSize: 11.5, marginTop: 10 },

  sectionHead: { paddingHorizontal: theme.space.lg, paddingTop: 20 },

  // Zeilen eines Abschnitts als eine durchgehende Karte
  item: {
    marginHorizontal: theme.space.lg,
    backgroundColor: theme.bg.card,
    borderLeftWidth: 1, borderRightWidth: 1, borderColor: theme.border.default,
  },
  itemFirst: { borderTopWidth: 1, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  itemLast: { borderBottomWidth: 1, borderBottomLeftRadius: 12, borderBottomRightRadius: 12 },
  itemDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },

  row: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 14, paddingVertical: 13, gap: 12 },
  iconWrap: {
    width: 34, height: 34, borderRadius: 9,
    backgroundColor: theme.bg.cardElevated,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  content: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  rowTitle: { flex: 1, color: theme.text.secondary, fontSize: 14, lineHeight: 19, fontWeight: theme.weight.medium },
  rowTitleUnread: { color: theme.text.primary, fontWeight: theme.weight.semibold },
  unreadDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: theme.text.primary, marginTop: 6 },
  message: { color: theme.text.tertiary, fontSize: 13, lineHeight: 18.5, marginTop: 3 },
  messageUnread: { color: theme.text.secondary },
  time: { ...type.meta, marginTop: 7 },
  arrow: { marginTop: 3 },
});
