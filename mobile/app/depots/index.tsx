import { useState, useCallback, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, RefreshControl,
  StyleSheet, Modal, Pressable, Alert,
} from 'react-native';
import { router, useFocusEffect, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { supabase } from '../../lib/auth';
import { theme, type, tabularStyle, perfColor } from '../../lib/theme';
import { getBrokerConfig, getBrokerDisplayName, getBrokerColor, BrokerType } from '../../lib/brokerConfig';
import { Card, SectionHeader, Button, EmptyState } from '../../components/ui/Controls';
import { LoadingBlock } from '../../components/ui/QuarterMark';

const BASE_URL = 'https://finclue.de';

interface Depot {
  id: string;
  name: string;
  broker_type: BrokerType;
  broker_name: string | null;
  broker_color: string | null;
  cash_position: number;
  is_default: boolean;
  currency: string;
}

interface DepotStats {
  value: number;
  cost: number;
  gain: number;
  gainPct: number;
  count: number;
}

function fmtDE(v: number, d = 2) {
  return Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtCurrency(v: number) { return `${v < 0 ? '−' : ''}${fmtDE(v)} €`; }
function fmtPct(v: number) {
  return `${v >= 0 ? '+' : '−'}${fmtDE(v)} %`;
}
function fmtBig(v: number) {
  const sign = v < 0 ? '−' : '';
  if (Math.abs(v) >= 1e9) return `${sign}${fmtDE(v / 1e9, 1)} Mrd. €`;
  if (Math.abs(v) >= 1e6) return `${sign}${fmtDE(v / 1e6, 1)} Mio. €`;
  return fmtCurrency(v);
}

export default function DepotsScreen() {
  const [depots, setDepots] = useState<Depot[]>([]);
  const [stats, setStats] = useState<Record<string, DepotStats>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Depot | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Name bleibt stehen, während das Blatt nach unten fährt
  const deleteName = useRef('');
  if (confirmDelete) deleteName.current = confirmDelete.name;

  useFocusEffect(useCallback(() => { loadDepots(); }, []));

  async function loadDepots() {
    try {
      setError(null);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/(auth)/login'); return; }

      const { data, error: dbError } = await supabase
        .from('portfolios')
        .select('id, name, broker_type, broker_name, broker_color, cash_position, is_default, currency')
        .eq('user_id', session.user.id)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: true });

      if (dbError) throw dbError;
      const list = (data as Depot[]) || [];
      setDepots(list);

      // Werte je Depot vom Server (dieselbe Route wie der Depot-Reiter)
      const statsResults = await Promise.allSettled(
        list.map(d =>
          fetch(`${BASE_URL}/api/portfolio/summary?portfolioId=${d.id}`, {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${session.access_token}` },
          }).then(r => r.ok ? r.json() : null)
        )
      );

      const statsMap: Record<string, DepotStats> = {};
      statsResults.forEach((r, i) => {
        if (r.status !== 'fulfilled' || !r.value) return;
        const d = r.value;
        const cost = Number(d.totalCost) || 0;
        const value = Number(d.totalValue) || 0;
        // Der Gewinn bezieht sich auf die Wertpapiere. totalValue enthält auch
        // das Bargeld: Wert minus Einstand hätte Bargeld als Gewinn gezählt.
        const stockValue = Number(d.stockValue) || 0;
        const gain = typeof d.totalGainLoss === 'number' ? d.totalGainLoss : stockValue - cost;
        statsMap[list[i].id] = {
          value, cost, gain,
          gainPct: typeof d.totalGainLossPercent === 'number' ? d.totalGainLossPercent : (cost > 0 ? (gain / cost) * 100 : 0),
          count: d.holdings?.length || 0,
        };
      });
      setStats(statsMap);
    } catch (e: any) {
      console.error(e);
      setError('Prüfe dein Netz und versuche es erneut.');
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }

  async function setAsDefault(depot: Depot) {
    if (depot.is_default) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      // Alle anderen auf false, dann dieses auf true
      const { error: clearErr } = await supabase.from('portfolios')
        .update({ is_default: false }).eq('user_id', session.user.id);
      if (clearErr) throw clearErr;
      const { error: setErr } = await supabase.from('portfolios')
        .update({ is_default: true }).eq('id', depot.id);
      if (setErr) throw setErr;

      setDepots(prev => prev.map(d => ({ ...d, is_default: d.id === depot.id })));
    } catch (e) {
      console.error(e);
      Alert.alert('Nicht gespeichert', 'Das Standard-Depot konnte nicht geändert werden.');
      loadDepots();
    }
  }

  async function handleDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const id = confirmDelete.id;

      // Erst Positionen und Transaktionen, dann das Depot
      await supabase.from('portfolio_holdings').delete().eq('portfolio_id', id);
      await supabase.from('portfolio_transactions').delete().eq('portfolio_id', id);
      const { error: delErr } = await supabase
        .from('portfolios').delete()
        .eq('id', id).eq('user_id', session.user.id);
      if (delErr) throw delErr;

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setConfirmDelete(null);
      await loadDepots();
    } catch (e: any) {
      console.error(e);
      Alert.alert('Nicht gelöscht', 'Das Depot konnte nicht gelöscht werden. Bitte versuche es erneut.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <SafeAreaView style={s.container} edges={['bottom']}>
      <Stack.Screen options={{
        headerRight: () => (
          // iOS zeichnet um Knöpfe in der Kopfzeile selbst eine Kapsel, deshalb ohne eigenen Rahmen
          <TouchableOpacity onPress={() => router.push('/depots/neu')} hitSlop={12} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Neues Depot anlegen">
            <Ionicons name="add" size={24} color={theme.text.primary} />
          </TouchableOpacity>
        ),
      }} />

      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadDepots(); }} tintColor={theme.text.tertiary} />}
      >
        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <>
            <EmptyState title="Depots konnten nicht geladen werden" text={error} />
            <Button label="Erneut versuchen" variant="secondary" onPress={() => { setLoading(true); loadDepots(); }} />
          </>
        ) : depots.length === 0 ? (
          <EmptyState
            mark={0}
            title="Noch kein Depot"
            text="Lege dein erstes Depot an. Danach trägst du deine Käufe ein und siehst Wert und Rendite."
            action="Depot anlegen"
            onAction={() => router.push('/depots/neu')}
          />
        ) : (
          <>
            <SectionHeader title={depots.length === 1 ? 'Dein Depot' : 'Deine Depots'} meta={depots.length > 1 ? String(depots.length) : undefined} />

            {depots.map((depot) => {
              const stat = stats[depot.id];
              const broker = getBrokerConfig(depot.broker_type);
              const brokerColor = getBrokerColor(depot.broker_type, depot.broker_color);
              const brokerLabel = getBrokerDisplayName(depot.broker_type, depot.broker_name);
              const cash = Number(depot.cash_position) || 0;
              return (
                <Card key={depot.id} style={s.card}>
                  <TouchableOpacity
                    style={s.cardHead}
                    onPress={() => router.push(`/depots/${depot.id}/edit`)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`${depot.name} bearbeiten`}
                  >
                    <View style={[s.brokerTile, { backgroundColor: brokerColor }]}>
                      <Ionicons name={broker.ionIcon as any} size={16} color={theme.text.primary} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.depotName} numberOfLines={1}>{depot.name}</Text>
                      <Text style={s.depotBroker} numberOfLines={1}>{brokerLabel}</Text>
                    </View>
                    {depot.is_default ? <Text style={s.tag}>Standard</Text> : null}
                  </TouchableOpacity>

                  {stat ? (
                    <View style={s.statsRow}>
                      <View style={s.statCell}>
                        <Text style={s.statLabel}>Wert</Text>
                        <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit>{fmtBig(stat.value)}</Text>
                      </View>
                      <View style={s.statCell}>
                        <Text style={s.statLabel}>Rendite</Text>
                        <Text style={[s.statValue, stat.cost > 0 && { color: perfColor(stat.gain) }]} numberOfLines={1}>
                          {stat.cost > 0 ? fmtPct(stat.gainPct) : '–'}
                        </Text>
                      </View>
                      <View style={s.statCell}>
                        <Text style={s.statLabel}>Positionen</Text>
                        <Text style={s.statValue}>{stat.count}</Text>
                      </View>
                    </View>
                  ) : (
                    <View style={s.infoRow}>
                      <Text style={s.infoText}>Der Wert ist gerade nicht abrufbar.</Text>
                    </View>
                  )}

                  {cash !== 0 && (
                    <View style={s.infoRow}>
                      <Text style={s.infoText}>Bargeld</Text>
                      <Text style={s.infoValue}>{fmtCurrency(cash)}</Text>
                    </View>
                  )}

                  <View style={s.actionRow}>
                    <Button
                      small
                      variant="ghost"
                      label={depot.is_default ? 'Ist Standard' : 'Als Standard'}
                      onPress={() => setAsDefault(depot)}
                      disabled={depot.is_default}
                      style={s.actionBtn}
                    />
                    <Button small variant="secondary" label="Bearbeiten" onPress={() => router.push(`/depots/${depot.id}/edit`)} style={s.actionBtn} />
                    <Button small variant="danger" label="Löschen" onPress={() => setConfirmDelete(depot)} style={s.actionBtn} />
                  </View>
                </Card>
              );
            })}

            <Button label="Neues Depot anlegen" variant="secondary" icon="add" onPress={() => router.push('/depots/neu')} style={{ marginTop: 4 }} />
          </>
        )}
      </ScrollView>

      {/* Löschen bestätigen */}
      <Modal visible={!!confirmDelete} transparent animationType="slide" onRequestClose={() => !deleting && setConfirmDelete(null)}>
        <Pressable style={s.sheetOverlay} onPress={() => !deleting && setConfirmDelete(null)}>
          <Pressable style={s.sheet} onPress={e => e.stopPropagation()}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>Depot löschen?</Text>
            <Text style={s.sheetText}>
              „{deleteName.current}“ wird mit allen Positionen und Transaktionen gelöscht. Das lässt sich nicht rückgängig machen.
            </Text>
            <Button label="Depot löschen" variant="danger" icon="trash-outline" onPress={handleDelete} loading={deleting} style={{ marginTop: 20 }} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setConfirmDelete(null)} disabled={deleting} style={{ marginTop: 10 }} />
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  content: { paddingHorizontal: theme.space.lg, paddingTop: theme.space.lg, paddingBottom: 40 },

  card: { marginBottom: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  brokerTile: {
    width: 36, height: 36, borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border.strong,
    alignItems: 'center', justifyContent: 'center',
  },
  depotName: { ...type.h3, fontSize: 16 },
  depotBroker: { color: theme.text.tertiary, fontSize: 12.5, marginTop: 2 },
  tag: { ...type.eyebrow },

  statsRow: {
    flexDirection: 'row', gap: 12,
    paddingHorizontal: 14, paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default,
  },
  statCell: { flex: 1, minWidth: 0 },
  statLabel: { ...type.eyebrow, marginBottom: 5 },
  statValue: { color: theme.text.primary, fontSize: 15, fontWeight: theme.weight.medium, ...tabularStyle },

  infoRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingHorizontal: 14, paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default,
  },
  infoText: { color: theme.text.secondary, fontSize: 13 },
  infoValue: { color: theme.text.primary, fontSize: 13, ...type.num },

  actionRow: {
    flexDirection: 'row', gap: 8,
    paddingHorizontal: 14, paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default,
  },
  actionBtn: { flex: 1, paddingHorizontal: 6 },

  // Bottom-Sheet
  sheetOverlay: { flex: 1, backgroundColor: theme.bg.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: theme.bg.cardElevated,
    borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: theme.space.xl, paddingTop: theme.space.md, paddingBottom: 34,
  },
  sheetHandle: {
    width: 36, height: 4, borderRadius: 2, backgroundColor: theme.border.strong,
    alignSelf: 'center', marginBottom: theme.space.lg,
  },
  sheetTitle: { ...type.h2 },
  sheetText: { color: theme.text.secondary, fontSize: 14, lineHeight: 20.5, marginTop: 8 },
});
