import { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Share, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, Stack, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import StockLogo from '../../components/StockLogo';
import InvestorAvatar from '../../components/InvestorAvatar';
import Skyline from '../../components/ui/Skyline';
import { LoadingBlock } from '../../components/ui/QuarterMark';
import { Card, UnderlineTabs, Segmented, Button, EmptyState } from '../../components/ui/Controls';
import { tickerFromCusip } from '../../lib/cusipMap';
import { supabase } from '../../lib/auth';
import { useInvestorDirectory, investorDisplayName } from '../../lib/investors';
import { reportQuarterLabel, towersFromPositions } from '../../lib/useInvestorCity';
import { theme, tabularStyle, type } from '../../lib/theme';

const BASE_URL = 'https://finclue.de';
const PAGE_SIZE = 15;

interface Position {
  name: string;
  cusip?: string;
  ticker?: string | null;
  shares: number;
  value: number;
  /** Put- oder Call-Option statt Aktienbestand (so in der 13F-Meldung ausgewiesen) */
  option?: 'Put' | 'Call';
  deltaShares?: number;
  pctDelta?: number;
}

interface Transaction {
  ticker: string | null;
  name: string;
  cusip?: string;
  deltaShares: number;
  value: number;
  option?: 'Put' | 'Call';
  type: 'Kauf' | 'Verkauf' | 'Neu' | 'Verkauft';
  pctChange: number;
}


function resolveTicker(pos: { ticker?: string | null; cusip?: string }): string | null {
  if (pos.ticker) return pos.ticker;
  if (pos.cusip) return tickerFromCusip(pos.cusip) || null;
  return null;
}

// Optionen sind kein Aktienbestand: Ein Put auf eine Aktie darf nicht mit der
// Aktie selbst zusammengezählt und nicht als Besitz dargestellt werden.
function posKey(p: { cusip?: string; name: string; option?: 'Put' | 'Call' }): string {
  return (p.cusip || p.name) + (p.option ? `|${p.option}` : '');
}

function dedup(positions: any[]): Position[] {
  const merged = new Map<string, Position>();
  for (const pos of positions) {
    const option: 'Put' | 'Call' | undefined = pos.putCall === 'Put' || pos.putCall === 'Call' ? pos.putCall : undefined;
    const key = posKey({ cusip: pos.cusip, name: pos.name, option });
    const ticker = resolveTicker(pos);
    if (merged.has(key)) {
      const ex = merged.get(key)!;
      ex.shares += pos.shares || 0;
      ex.value += pos.value || 0;
    } else {
      merged.set(key, { name: pos.name, cusip: pos.cusip, ticker, shares: pos.shares || 0, value: pos.value || 0, option });
    }
  }
  return Array.from(merged.values()).sort((a, b) => b.value - a.value);
}

export default function InvestorDetailScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [positions, setPositions] = useState<Position[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [quarters, setQuarters] = useState<string[]>([]);
  const [quarter, setQuarter] = useState('');
  const [totalValue, setTotalValue] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeTab, setActiveTab] = useState<'holdings' | 'activity'>('holdings');

  // Activity tab: separate quarter selection + loading
  const [activityQ, setActivityQ] = useState('');
  const [activityLoading, setActivityLoading] = useState(false);

  // Follow / notification state
  const [following, setFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);

  useEffect(() => { loadData(); checkFollowing(); }, [slug]);

  async function checkFollowing() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const { data } = await supabase
      .from('notification_settings')
      .select('preferred_investors')
      .eq('user_id', session.user.id)
      .maybeSingle();
    const list: string[] = data?.preferred_investors || [];
    setFollowing(list.includes(slug as string));
  }

  async function toggleFollow() {
    if (followLoading) return;
    setFollowLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const { data } = await supabase
        .from('notification_settings')
        .select('preferred_investors')
        .eq('user_id', session.user.id)
        .maybeSingle();
      const list: string[] = data?.preferred_investors || [];
      const newList = following
        ? list.filter(s => s !== slug)
        : [...list, slug as string];
      await supabase
        .from('notification_settings')
        .upsert({ user_id: session.user.id, preferred_investors: newList }, { onConflict: 'user_id' });
      setFollowing(!following);
    } finally {
      setFollowLoading(false);
    }
  }

  function computeTransactions(latest: Position[], prevData: any): Transaction[] {
    if (!prevData) return [];
    const prev = dedup(prevData.positions || []);
    const prevMap = new Map(prev.map(p => [posKey(p), p]));
    const latestMap = new Map(latest.map(p => [posKey(p), p]));
    const txns: Transaction[] = [];
    for (const pos of latest) {
      const key = posKey(pos);
      const prevPos = prevMap.get(key);
      const delta = pos.shares - (prevPos?.shares || 0);
      if (delta === 0) continue;
      const isNew = !prevPos;
      const pctChange = prevPos ? Math.abs(delta / prevPos.shares * 100) : 100;
      txns.push({
        ticker: pos.ticker ?? null, name: pos.name, cusip: pos.cusip, option: pos.option,
        deltaShares: delta,
        value: Math.abs(delta * (pos.value / pos.shares)),
        type: isNew ? 'Neu' : delta > 0 ? 'Kauf' : 'Verkauf',
        pctChange,
      });
    }
    for (const pos of prev) {
      const key = posKey(pos);
      if (!latestMap.has(key)) {
        txns.push({
          ticker: pos.ticker ?? null, name: pos.name, cusip: pos.cusip, option: pos.option,
          deltaShares: -pos.shares, value: pos.value,
          type: 'Verkauft', pctChange: 100,
        });
      }
    }
    return txns.sort((a, b) => b.value - a.value);
  }

  async function loadData() {
    try {
      setError(null);
      setVisibleCount(PAGE_SIZE);

      const qRes = await fetch(`${BASE_URL}/api/investor/${slug}/quarters`);
      if (!qRes.ok) throw new Error(`HTTP ${qRes.status}`);
      const qData = await qRes.json();
      const qs: string[] = qData.quarters || [];
      if (!qs.length) { setLoading(false); return; }
      setQuarters(qs);

      const latestQ = qs[qs.length - 1];
      setQuarter(latestQ);
      setActivityQ(latestQ);

      const fetchQ = (q: string) =>
        fetch(`${BASE_URL}/api/investor/${slug}/holdings?quarter=${q}`).then(r => r.ok ? r.json() : null);

      const [latestData, prevData] = await Promise.all([
        fetchQ(latestQ),
        qs.length >= 2 ? fetchQ(qs[qs.length - 2]) : Promise.resolve(null),
      ]);

      const latest = dedup(latestData?.positions || []);
      setTotalValue(latest.reduce((s, p) => s + p.value, 0));
      setPositions(latest);
      setTransactions(computeTransactions(latest, prevData));
    } catch (e: any) {
      setError(e.message || 'Fehler beim Laden');
    } finally {
      setLoading(false);
    }
  }

  async function loadActivityForQuarter(q: string, allQuarters: string[]) {
    setActivityLoading(true);
    setActivityQ(q);
    try {
      const idx = allQuarters.indexOf(q);
      const fetchQ = (qStr: string) =>
        fetch(`${BASE_URL}/api/investor/${slug}/holdings?quarter=${qStr}`).then(r => r.ok ? r.json() : null);
      const [curData, prevData] = await Promise.all([
        fetchQ(q),
        idx > 0 ? fetchQ(allQuarters[idx - 1]) : Promise.resolve(null),
      ]);
      const cur = dedup(curData?.positions || []);
      setTransactions(computeTransactions(cur, prevData));
    } catch (e) { console.error(e); }
    finally { setActivityLoading(false); }
  }

  const investorDir = useInvestorDirectory();
  const { width } = useWindowDimensions();
  const info = investorDir[slug || ''];
  const displayName = investorDisplayName(investorDir, slug || '');
  const visible = positions.slice(0, visibleCount);
  const hasMore = visibleCount < positions.length;
  const top3Pct = positions.slice(0, 3).reduce((s, p) => s + (totalValue > 0 ? p.value / totalValue * 100 : 0), 0);
  const stockPositions = useMemo(() => positions.filter(p => !p.option), [positions]);
  const towers = useMemo(() => towersFromPositions(stockPositions, totalValue), [stockPositions, totalValue]);
  const optionShare = totalValue > 0 ? positions.filter(p => p.option).reduce((sum, p) => sum + p.value, 0) / totalValue * 100 : 0;
  const quarterLabel = reportQuarterLabel(quarter) || quarter;

  // Teilt die öffentliche Seite des Investors auf finclue.de
  function shareInvestor() {
    const url = `https://finclue.de/superinvestor/${slug}`;
    Share.share({ message: `Das Depot von ${displayName} auf Finclue`, url }).catch(() => {});
  }
  // Die letzten zwölf Meldungen reichen für die Auswahl; ältere wären auf dem Handy eine sehr lange Leiste
  const quarterOptions = useMemo(
    () => [...quarters].reverse().slice(0, 12).map(q => ({ key: q, label: reportQuarterLabel(q) || q })),
    [quarters],
  );

  return (
    <>
      <Stack.Screen options={{
        title: '',
        headerRight: () => (
          // iOS zeichnet um Knöpfe in der Kopfzeile selbst eine Kapsel, deshalb ohne eigenen Rahmen
          <View style={s.headerActions}>
            <TouchableOpacity onPress={shareInvestor} hitSlop={10} style={s.headerIcon} activeOpacity={0.7} accessibilityLabel="Teilen">
              <Ionicons name="share-outline" size={19} color={theme.text.primary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={toggleFollow} disabled={followLoading} hitSlop={10} style={s.followBtn} activeOpacity={0.7}>
              <Ionicons name={following ? 'notifications' : 'notifications-outline'} size={15} color={theme.text.primary} />
              <Text style={s.followText}>{following ? 'Du folgst' : 'Folgen'}</Text>
            </TouchableOpacity>
          </View>
        ),
      }} />

      <SafeAreaView style={s.container} edges={['bottom']}>
        {loading ? (
          <LoadingBlock />
        ) : error ? (
          <View style={{ paddingHorizontal: 16 }}>
            <EmptyState title="Depot konnte nicht geladen werden" text="Prüfe dein Netz und versuche es erneut." />
            <Button label="Erneut versuchen" variant="secondary" onPress={() => { setLoading(true); loadData(); }} />
          </View>
        ) : (
          <ScrollView contentContainerStyle={s.list} showsVerticalScrollIndicator={false}>
            {/* Kopf */}
            <View style={s.hero}>
              <InvestorAvatar slug={slug || ''} name={displayName} size={56} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.name} numberOfLines={2}>{displayName}</Text>
                {info?.subtitle ? <Text style={s.firm} numberOfLines={1}>{info.subtitle}</Text> : null}
              </View>
            </View>
            <Text style={s.heroMeta}>
              {quarterLabel}{positions.length ? ` · ${positions.length} Positionen` : ''}
            </Text>

            {/* Depot als Stadt */}
            {towers.length > 0 ? (
              <View style={s.stage}>
                <Skyline towers={towers} width={width - 20} height={230} variant="night" labels={3} legend />
              </View>
            ) : null}
            {optionShare >= 1 ? (
              <Text style={s.optionNote}>
                {fmtDE(optionShare, 0)} % des gemeldeten Werts sind Optionen. Die Stadt zeigt nur den Aktienbestand.
              </Text>
            ) : null}

            {/* Eckdaten */}
            <View style={s.stats}>
              <View style={s.stat}>
                <Text style={s.statLabel}>Depotwert</Text>
                <Text style={s.statValue}>{formatValue(totalValue)}</Text>
              </View>
              <View style={s.statDivider} />
              <View style={s.stat}>
                <Text style={s.statLabel}>Positionen</Text>
                <Text style={s.statValue}>{positions.length}</Text>
              </View>
              <View style={s.statDivider} />
              <View style={s.stat}>
                <Text style={s.statLabel}>Größte drei</Text>
                <Text style={s.statValue}>{fmtDE(top3Pct, 1)} %</Text>
              </View>
            </View>

            <UnderlineTabs
              options={[
                { key: 'holdings', label: 'Depot' },
                { key: 'activity', label: transactions.length > 0 && activityQ === quarter ? `Käufe und Verkäufe (${transactions.length})` : 'Käufe und Verkäufe' },
              ]}
              value={activeTab}
              onChange={setActiveTab}
              style={{ marginHorizontal: -16, marginBottom: 16 }}
            />

            {/* Depot */}
            {activeTab === 'holdings' && (
              <>
                <Card>
                  {visible.map((pos, index) => {
                    const weight = totalValue > 0 ? (pos.value / totalValue) * 100 : 0;
                    const ticker = pos.ticker;
                    return (
                      <TouchableOpacity
                        key={`${posKey(pos)}-${index}`}
                        style={[s.row, index > 0 && s.rowBorder]}
                        onPress={() => ticker ? router.push(`/stock/${ticker}`) : undefined}
                        activeOpacity={ticker ? 0.7 : 1}
                      >
                        <StockLogo ticker={ticker || initialsOf(pos.name)} size={36} borderRadius={9} />
                        <View style={s.info}>
                          <Text style={s.posName} numberOfLines={1}>{cleanName(pos.name)}</Text>
                          <Text style={s.posMeta} numberOfLines={1}>
                            {ticker ? `${ticker} · ` : ''}{pos.option ? `${pos.option}-Option` : `${pos.shares.toLocaleString('de-DE')} Stück`}
                          </Text>
                        </View>
                        <View style={s.right}>
                          <Text style={s.value}>{formatValue(pos.value)}</Text>
                          <Text style={s.weight}>{fmtDE(weight, 1)} %</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </Card>
                {hasMore && (
                  <Button
                    label={`${positions.length - visibleCount} weitere Positionen`}
                    variant="secondary"
                    small
                    onPress={() => setVisibleCount(c => c + PAGE_SIZE)}
                    style={{ marginTop: 10 }}
                  />
                )}
              </>
            )}

            {/* Käufe und Verkäufe */}
            {activeTab === 'activity' && (
              <>
                {quarterOptions.length > 1 ? (
                  <Segmented
                    mono
                    scroll
                    options={quarterOptions}
                    value={activityQ}
                    onChange={(q) => { if (activityQ !== q) loadActivityForQuarter(q, quarters); }}
                    style={{ marginBottom: 12 }}
                  />
                ) : null}

                {activityLoading ? (
                  <LoadingBlock compact />
                ) : transactions.length === 0 ? (
                  <EmptyState mark={0} title="Keine Veränderungen" text={`In ${reportQuarterLabel(activityQ) || activityQ} wurde nichts gekauft oder verkauft, oder es gibt kein Vorquartal zum Vergleich.`} />
                ) : (
                  <Card>
                    {transactions.map((txn, i) => {
                      const ticker = txn.ticker || (txn.cusip ? tickerFromCusip(txn.cusip) : null);
                      const isBuy = txn.type === 'Kauf' || txn.type === 'Neu';
                      const isNew = txn.type === 'Neu';
                      const isSold = txn.type === 'Verkauft';
                      const typeColor = isBuy ? theme.accent.positive : theme.accent.negative;
                      const label = isNew ? 'Neu gekauft' : isSold ? 'Verkauft' : isBuy ? 'Aufgestockt' : 'Reduziert';
                      return (
                        <TouchableOpacity
                          key={`${posKey(txn)}-${i}`}
                          style={[s.row, i > 0 && s.rowBorder]}
                          onPress={() => ticker ? router.push(`/stock/${ticker}`) : undefined}
                          activeOpacity={ticker ? 0.7 : 1}
                        >
                          <StockLogo ticker={ticker || initialsOf(txn.name)} size={36} borderRadius={9} />
                          <View style={s.info}>
                            <Text style={s.posName} numberOfLines={1}>{cleanName(txn.name)}</Text>
                            <Text style={s.posMeta} numberOfLines={1}>
                              <Text style={{ color: typeColor }}>{label}</Text>{ticker ? `  ${ticker}` : ''}{txn.option ? `  ${txn.option}-Option` : ''}
                            </Text>
                          </View>
                          <View style={s.right}>
                            <Text style={s.value}>{formatValue(txn.value)}</Text>
                            {!isNew && !isSold ? (
                              <Text style={[s.weight, { color: typeColor }]}>
                                {isBuy ? '+' : '−'}{fmtDE(txn.pctChange, 1)} %
                              </Text>
                            ) : (
                              <Text style={s.weight}>{Math.abs(txn.deltaShares).toLocaleString('de-DE')} Stück</Text>
                            )}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </Card>
                )}
              </>
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </>
  );
}

function cleanName(name: string): string {
  const cut = name.replace(/[,.]?\s*\b(INC|CORP|CORPORATION|CO|LTD|LLC|PLC|COM|NEW|DEL|HLDGS?|HOLDINGS?|CL [A-Z]|CAP STK)\b\.?/gi, '').replace(/\s+/g, ' ').trim();
  // 13F-Namen stehen in Großbuchstaben: als normale Schreibweise zeigen
  return cut.toLowerCase().replace(/(^|[\s\-&/])([a-zäöü])/g, (_, a, b) => a + b.toUpperCase());
}

function initialsOf(name: string): string {
  return name.split(' ').map(w => w[0]).slice(0, 2).join('');
}

function fmtDE(v: number, d = 1): string {
  return v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function formatValue(val: number) {
  if (!val) return '–';
  if (val >= 1e9) return `${fmtDE(val / 1e9, 1)} Mrd. $`;
  if (val >= 1e6) return `${fmtDE(val / 1e6, 0)} Mio. $`;
  if (val >= 1e3) return `${fmtDE(val / 1e3, 0)} Tsd. $`;
  return `${fmtDE(val, 0)} $`;
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  list: { paddingHorizontal: 16, paddingBottom: 32, paddingTop: 4 },

  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headerIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  followBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 8 },
  followText: { color: theme.text.primary, fontSize: 13.5, fontFamily: theme.family.display },

  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 4 },
  name: { fontFamily: theme.family.display, fontSize: 26, lineHeight: 29, letterSpacing: -0.8, color: theme.text.primary },
  firm: { color: theme.text.secondary, fontSize: 14, marginTop: 3 },
  heroMeta: { ...type.meta, fontSize: 11.5, marginTop: 12, paddingHorizontal: 4 },

  stage: { marginTop: 4, marginHorizontal: -6, paddingRight: 10 },
  optionNote: { color: theme.text.tertiary, fontSize: 12, lineHeight: 17, marginTop: 8, paddingHorizontal: 4 },

  stats: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.bg.card, borderRadius: 12, borderWidth: 1, borderColor: theme.border.default, paddingVertical: 14, marginTop: 14, marginBottom: 6 },
  stat: { flex: 1, paddingHorizontal: 14 },
  statDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: theme.border.strong },
  statLabel: { color: theme.text.tertiary, fontSize: 11.5, marginBottom: 5 },
  statValue: { color: theme.text.primary, fontSize: 16, fontFamily: theme.family.display, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  info: { flex: 1, minWidth: 0, gap: 2 },
  posName: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  posMeta: { ...type.meta, fontSize: 11.5 },
  right: { alignItems: 'flex-end', gap: 2 },
  value: { color: theme.text.primary, fontSize: 13, fontWeight: theme.weight.medium, ...tabularStyle },
  weight: { color: theme.text.tertiary, fontSize: 11.5, ...tabularStyle },
});
