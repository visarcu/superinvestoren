import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Modal,
  Pressable, Alert,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { supabase } from '../../lib/auth';
import { theme, type, tabularStyle, perfColor } from '../../lib/theme';
import EditTransactionModal from './EditTransactionModal';
import { deleteTransaction } from '../../lib/depots';
import { Card, Button, EmptyState } from '../ui/Controls';
import { LoadingBlock } from '../ui/QuarterMark';

export type TxType = 'buy' | 'sell' | 'dividend' | 'cash_deposit' | 'cash_withdrawal' | 'transfer_in' | 'transfer_out';

export interface Transaction {
  id: string;
  type: TxType;
  symbol: string;
  name: string | null;
  quantity: number;
  price: number;
  total_value: number;
  fee: number | null;
  date: string;
  notes: string | null;
  portfolio_id: string;
}

interface Props {
  portfolioId: string | null;
  refreshKey?: number;
  /** Nach dem Bearbeiten oder Löschen: Bestand und Depotwert haben sich geändert */
  onChanged?: () => void;
}

const TX_LABEL: Record<TxType, string> = {
  buy: 'Kauf', sell: 'Verkauf', dividend: 'Dividende',
  cash_deposit: 'Einzahlung', cash_withdrawal: 'Auszahlung',
  transfer_in: 'Einbuchung', transfer_out: 'Ausbuchung',
};

const TX_ICON: Record<TxType, keyof typeof Ionicons.glyphMap> = {
  buy: 'arrow-down', sell: 'arrow-up', dividend: 'cash-outline',
  cash_deposit: 'add', cash_withdrawal: 'remove',
  transfer_in: 'log-in-outline', transfer_out: 'log-out-outline',
};

const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

// Kennzeichen des Beispieldepots, wie SAMPLE_DEPOT_BROKER_NAME in
// src/lib/sampleDepotShared.ts
const SAMPLE_DEPOT_BROKER_NAME = 'Finclue Beispiel';
// PostgREST liefert höchstens 1000 Zeilen je Abruf
const PAGE_SIZE = 1000;

function fmtDE(v: number, d = 2) {
  return Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtCurrency(v: number) { return `${fmtDE(v)} €`; }
/** Große Summen gekürzt, alles darunter auf den Cent */
function fmtBig(v: number) {
  if (Math.abs(v) >= 1e6) return `${fmtDE(v / 1e6, 2)} Mio. €`;
  return fmtCurrency(v);
}
/** Betrag mit Vorzeichen: "+" und das echte Minuszeichen */
function fmtSigned(v: number, format: (n: number) => string = fmtCurrency) {
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${format(v)}`;
}
/** Stückzahl mit Bruchteilen (Sparpläne), ohne angehängte Nullen */
function fmtQty(v: number) {
  return v.toLocaleString('de-DE', { maximumFractionDigits: 4 });
}
function txTotal(t: Transaction) {
  return Math.abs(t.total_value || t.quantity * t.price);
}
function isCashTx(t: Transaction) {
  return t.type === 'cash_deposit' || t.type === 'cash_withdrawal';
}

/** Symbol in der Zeile: Grün und Rot nur für Kauf und Verkauf */
function TxIcon({ txType, size = 30 }: { txType: TxType; size?: number }) {
  const bg = txType === 'buy' ? theme.accent.positiveSoft : txType === 'sell' ? theme.accent.negativeSoft : theme.bg.cardHover;
  const fg = txType === 'buy' ? theme.accent.positive : txType === 'sell' ? theme.accent.negative : theme.text.secondary;
  return (
    <View style={{ width: size, height: size, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: bg }}>
      <Ionicons name={TX_ICON[txType]} size={Math.round(size * 0.5)} color={fg} />
    </View>
  );
}

export default function TransactionsView({ portfolioId, refreshKey = 0, onChanged }: Props) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [actionTx, setActionTx] = useState<Transaction | null>(null);
  const [editTx, setEditTx] = useState<Transaction | null>(null);
  const [deleteTx, setDeleteTx] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Inhalt bleibt stehen, während das Blatt nach unten fährt
  const lastActionTx = useRef<Transaction | null>(null);
  if (actionTx) lastActionTx.current = actionTx;
  const sheetTx = actionTx ?? lastActionTx.current;

  const load = useCallback(async () => {
    try {
      setError(false);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/(auth)/login'); return; }

      let ids: string[] = [];
      if (portfolioId) {
        ids = [portfolioId];
      } else {
        // Alle Depots. Das Beispieldepot zählt nur mit, solange es kein eigenes
        // Depot gibt, wie in den Summen des Servers (countedDepots).
        const { data: portfolios, error: pErr } = await supabase
          .from('portfolios').select('id, broker_name').eq('user_id', session.user.id);
        if (pErr) throw pErr;
        const all = portfolios || [];
        const own = all.filter((p: any) => p.broker_name !== SAMPLE_DEPOT_BROKER_NAME);
        ids = (own.length > 0 ? own : all).map((p: any) => p.id);
        if (ids.length === 0) { setTransactions([]); return; }
      }

      // Seitenweise laden: sonst fehlen ab 1000 Buchungen still die ältesten,
      // und Summen sowie realisierte Gewinne stimmen nicht mehr.
      const rows: Transaction[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error: dbErr } = await supabase
          .from('portfolio_transactions')
          .select('id, type, symbol, name, quantity, price, total_value, fee, date, notes, portfolio_id')
          .in('portfolio_id', ids)
          .order('date', { ascending: false })
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (dbErr) throw dbErr;
        rows.push(...((data as Transaction[]) || []));
        if (!data || data.length < PAGE_SIZE) break;
      }
      setTransactions(rows);
    } catch (e: any) {
      console.error(e);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [portfolioId]);

  useEffect(() => { setLoading(true); load(); }, [load, refreshKey]);

  // Geldflüsse
  const summary = useMemo(() => {
    let deposits = 0, withdrawals = 0, invested = 0, dividends = 0;
    transactions.forEach(t => {
      const total = txTotal(t);
      if (t.type === 'cash_deposit') deposits += total;
      else if (t.type === 'cash_withdrawal') withdrawals += total;
      else if (t.type === 'buy') invested += total;
      else if (t.type === 'dividend') dividends += total;
    });
    return { deposits, withdrawals, invested, dividends };
  }, [transactions]);

  // Nach Jahr und Monat gruppieren
  const grouped = useMemo(() => {
    const byYear: Record<string, Record<string, Transaction[]>> = {};
    transactions.forEach(t => {
      const d = new Date(t.date);
      const y = String(d.getFullYear());
      const m = String(d.getMonth());
      if (!byYear[y]) byYear[y] = {};
      if (!byYear[y][m]) byYear[y][m] = [];
      byYear[y][m].push(t);
    });
    return byYear;
  }, [transactions]);

  // Zu Beginn ist der jüngste Monat mit Buchungen aufgeklappt
  useEffect(() => {
    if (transactions.length === 0 || expanded.size > 0) return;
    const newest = new Date(transactions[0].date);
    setExpanded(new Set([`${newest.getFullYear()}-${newest.getMonth()}`]));
  }, [transactions.length]);

  function toggleMonth(year: string, month: string) {
    const key = `${year}-${month}`;
    const newSet = new Set(expanded);
    if (newSet.has(key)) newSet.delete(key);
    else newSet.add(key);
    setExpanded(newSet);
    Haptics.selectionAsync();
  }

  async function handleDelete() {
    if (!deleteTx) return;
    setDeleting(true);
    try {
      // Löschen nimmt auch die Wirkung auf Bestand und Bargeld zurück, wie im Web
      await deleteTransaction(deleteTx.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setDeleteTx(null);
      await load();
      onChanged?.();
    } catch (e: any) {
      console.error(e);
      Alert.alert('Nicht gelöscht', 'Die Transaktion konnte nicht gelöscht werden. Bitte versuche es erneut.');
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return <LoadingBlock compact />;
  }

  if (error) {
    return (
      <View>
        <EmptyState title="Transaktionen konnten nicht geladen werden" text="Prüfe dein Netz und versuche es erneut." />
        <Button label="Erneut versuchen" variant="secondary" onPress={() => { setLoading(true); load(); }} />
      </View>
    );
  }

  if (transactions.length === 0) {
    return (
      <View>
        <EmptyState
          mark={0}
          title="Noch keine Buchungen"
          text="Hier stehen Käufe, Verkäufe, Dividenden und Einzahlungen, sobald sie für dieses Depot gebucht sind."
        />
        <Button label="Transaktion hinzufügen" icon="add" onPress={() => router.push(portfolioId ? { pathname: '/add-transaction', params: { portfolioId } } : '/add-transaction')} />
      </View>
    );
  }

  const yearKeys = Object.keys(grouped).sort((a, b) => +b - +a);

  return (
    <View>
      {/* Geldflüsse */}
      <Card>
        <View style={s.summaryRow}>
          <View style={s.summaryCell}>
            <Text style={s.eyebrow}>Eingezahlt</Text>
            <Text style={s.summaryValue} numberOfLines={1} adjustsFontSizeToFit>{fmtBig(summary.deposits)}</Text>
          </View>
          <View style={[s.summaryCell, s.cellBorder]}>
            <Text style={s.eyebrow}>Ausgezahlt</Text>
            <Text style={s.summaryValue} numberOfLines={1} adjustsFontSizeToFit>{fmtBig(summary.withdrawals)}</Text>
          </View>
        </View>
        <View style={[s.summaryRow, s.rowBorder]}>
          <View style={s.summaryCell}>
            <Text style={s.eyebrow}>Käufe</Text>
            <Text style={s.summaryValue} numberOfLines={1} adjustsFontSizeToFit>{fmtBig(summary.invested)}</Text>
          </View>
          <View style={[s.summaryCell, s.cellBorder]}>
            <Text style={s.eyebrow}>Dividenden</Text>
            <Text style={s.summaryValue} numberOfLines={1} adjustsFontSizeToFit>{fmtBig(summary.dividends)}</Text>
          </View>
        </View>
      </Card>


      <Button
        label="Transaktion hinzufügen"
        variant="secondary"
        icon="add"
        onPress={() => router.push(portfolioId ? { pathname: '/add-transaction', params: { portfolioId } } : '/add-transaction')}
        style={{ marginTop: 12 }}
      />

      {/* Buchungen nach Jahr und Monat */}
      {yearKeys.map(year => {
        const monthKeys = Object.keys(grouped[year]).sort((a, b) => +b - +a);
        return (
          <View key={year} style={{ marginTop: 26 }}>
            <Text style={s.yearLabel}>{year}</Text>
            {monthKeys.map(month => {
              const txs = grouped[year][month];
              const key = `${year}-${month}`;
              const isOpen = expanded.has(key);
              // Geldfluss des Monats: Käufe und Einzahlungen fließen ab,
              // Verkäufe, Auszahlungen und Dividenden fließen zu.
              // Kontobewegung des Monats: Einzahlungen, Verkäufe und Dividenden
              // kommen dazu, Käufe und Auszahlungen gehen ab. Vorher zählten
              // Einzahlung und der damit bezahlte Kauf beide als Abgang.
              const monthTotal = txs.reduce((sum, t) => {
                if (t.type === 'buy' || t.type === 'cash_withdrawal') return sum - txTotal(t);
                if (t.type === 'sell' || t.type === 'cash_deposit' || t.type === 'dividend') return sum + txTotal(t);
                return sum;
              }, 0);
              return (
                <Card key={key} style={{ marginBottom: 8 }}>
                  <TouchableOpacity
                    style={s.monthHeader}
                    onPress={() => toggleMonth(year, month)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                  >
                    <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={14} color={theme.text.tertiary} />
                    <Text style={s.monthLabel}>{MONTHS_DE[+month]}</Text>
                    <Text style={s.monthCount}>{txs.length}</Text>
                    <View style={{ flex: 1 }} />
                    <Text style={s.monthTotal}>{fmtSigned(monthTotal, fmtBig)}</Text>
                  </TouchableOpacity>

                  {isOpen && txs.map(t => {
                    const cash = isCashTx(t);
                    return (
                      <TouchableOpacity
                        key={t.id}
                        style={[s.txRow, s.rowBorder]}
                        onPress={() => setActionTx(t)}
                        activeOpacity={0.6}
                      >
                        <TxIcon txType={t.type} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 7 }}>
                            <Text style={s.txType}>{TX_LABEL[t.type]}</Text>
                            {!cash && <Text style={s.txSymbol} numberOfLines={1}>{t.symbol}</Text>}
                          </View>
                          <Text style={s.txMeta} numberOfLines={1}>
                            {!cash && `${fmtQty(t.quantity)} × ${fmtCurrency(t.price)} · `}
                            {new Date(t.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}
                          </Text>
                        </View>
                        <Text style={s.txTotal}>{fmtBig(txTotal(t))}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </Card>
              );
            })}
          </View>
        );
      })}

      {/* Aktionen zu einer Buchung */}
      <Modal visible={!!actionTx} transparent animationType="slide" onRequestClose={() => setActionTx(null)}>
        <Pressable style={s.sheetOverlay} onPress={() => setActionTx(null)}>
          <Pressable style={s.sheet} onPress={e => e.stopPropagation()}>
            <View style={s.sheetHandle} />
            {sheetTx && (
              <>
                <View style={s.sheetHead}>
                  <TxIcon txType={sheetTx.type} size={36} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.sheetTitle} numberOfLines={1}>
                      {TX_LABEL[sheetTx.type]}{isCashTx(sheetTx) ? '' : ` · ${sheetTx.symbol}`}
                    </Text>
                    <Text style={s.sheetMeta} numberOfLines={1}>
                      {new Date(sheetTx.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}
                      {' · '}{fmtCurrency(txTotal(sheetTx))}
                    </Text>
                  </View>
                </View>
                {sheetTx.notes ? <Text style={s.sheetNotes}>„{sheetTx.notes}“</Text> : null}

                <Card style={{ marginTop: 16 }}>
                  {!isCashTx(sheetTx) && (
                    <TouchableOpacity
                      style={s.sheetAction}
                      onPress={() => { router.push(`/stock/${sheetTx.symbol}`); setActionTx(null); }}
                      activeOpacity={0.6}
                    >
                      <Ionicons name="stats-chart-outline" size={17} color={theme.text.secondary} />
                      <Text style={s.sheetActionText}>Aktie öffnen</Text>
                      <Ionicons name="arrow-forward" size={14} color={theme.text.muted} />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[s.sheetAction, !isCashTx(sheetTx) && s.rowBorder]}
                    onPress={() => { setEditTx(sheetTx); setActionTx(null); }}
                    activeOpacity={0.6}
                  >
                    <Ionicons name="create-outline" size={17} color={theme.text.secondary} />
                    <Text style={s.sheetActionText}>Bearbeiten</Text>
                    <Ionicons name="arrow-forward" size={14} color={theme.text.muted} />
                  </TouchableOpacity>
                </Card>

                {sheetTx.type === 'sell' ? (
                  // Ein gelöschter Verkauf muss die Stücke zum damaligen Einstand
                  // zurückbuchen. Den rechnet nur die Website vollständig (Splits,
                  // Überträge), deshalb geht das hier nicht.
                  <Text style={s.sheetHint}>Verkäufe lassen sich in der App nicht löschen, weil dabei der Einstand der Position neu berechnet werden muss. Das geht im Depot auf finclue.de.</Text>
                ) : (
                  <Button
                    label="Löschen"
                    variant="danger"
                    icon="trash-outline"
                    onPress={() => { setDeleteTx(sheetTx); setActionTx(null); }}
                    style={{ marginTop: 12 }}
                  />
                )}
                <Button label="Abbrechen" variant="secondary" onPress={() => setActionTx(null)} style={{ marginTop: 10 }} />
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Bearbeiten */}
      <EditTransactionModal
        transaction={editTx}
        onClose={() => setEditTx(null)}
        onSaved={() => { setEditTx(null); load(); onChanged?.(); }}
      />


      {/* Löschen bestätigen */}
      <Modal visible={!!deleteTx} transparent animationType="slide" onRequestClose={() => !deleting && setDeleteTx(null)}>
        <Pressable style={s.sheetOverlay} onPress={() => !deleting && setDeleteTx(null)}>
          <Pressable style={s.sheet} onPress={e => e.stopPropagation()}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>Transaktion löschen?</Text>
            <Text style={s.sheetText}>
              Die Transaktion wird endgültig gelöscht. Bestand und Bargeld des Depots werden angepasst.
            </Text>
            <Button label="Transaktion löschen" variant="danger" icon="trash-outline" onPress={handleDelete} loading={deleting} style={{ marginTop: 20 }} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setDeleteTx(null)} disabled={deleting} style={{ marginTop: 10 }} />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  eyebrow: { ...type.eyebrow, marginBottom: 5 },

  // Geldflüsse
  summaryRow: { flexDirection: 'row' },
  summaryCell: { flex: 1, minWidth: 0, paddingHorizontal: 14, paddingVertical: 12 },
  cellBorder: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: theme.border.default },
  summaryValue: { color: theme.text.primary, fontSize: 15, fontWeight: theme.weight.medium, ...tabularStyle },

  // Realisierte Gewinne
  sheetHint: { color: theme.text.tertiary, fontSize: 12.5, lineHeight: 18, marginTop: 14 },

  // Jahr und Monat
  yearLabel: { ...type.meta, fontSize: 12, color: theme.text.secondary, marginBottom: 8, paddingHorizontal: 4 },
  monthHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 46 },
  monthLabel: { ...type.h3, fontSize: 14.5 },
  monthCount: { ...type.meta },
  monthTotal: { color: theme.text.secondary, fontSize: 12.5, ...tabularStyle },

  txRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  txType: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  txSymbol: { ...type.meta, fontSize: 12, color: theme.text.secondary, flexShrink: 1 },
  txMeta: { ...type.meta, marginTop: 3 },
  txTotal: { color: theme.text.primary, fontSize: 13.5, fontWeight: theme.weight.medium, ...tabularStyle },

  // Bottom-Sheets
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
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sheetTitle: { ...type.h2 },
  sheetMeta: { ...type.meta, fontSize: 11.5, marginTop: 4 },
  sheetNotes: { color: theme.text.secondary, fontSize: 13.5, lineHeight: 20, marginTop: 14 },
  sheetText: { color: theme.text.secondary, fontSize: 14, lineHeight: 20.5, marginTop: 8 },
  sheetAction: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, height: 50 },
  sheetActionText: { flex: 1, color: theme.text.primary, fontSize: 14.5, fontWeight: theme.weight.medium },
});
