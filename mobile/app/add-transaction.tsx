import { useState, useRef, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Alert,
  KeyboardAvoidingView, Platform, Modal, ScrollView, Switch,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/auth';
import { detectTickerCurrency } from '../lib/currency';
import { fmtPrice } from '../lib/format';
import { searchStocks } from '../lib/api';
import StockLogo from '../components/StockLogo';
import Field from '../components/ui/Field';
import Spinner from '../components/ui/Spinner';
import { Card, SectionHeader, Button, StatRow, Chip } from '../components/ui/Controls';
import { bookBuy, countedDepots, isSampleDepot } from '../lib/depots';
import { theme, type, tabularStyle } from '../lib/theme';

const BASE_URL = 'https://finclue.de';
const ALERTS_KEY = 'alerts_modal_shown';

interface SearchSuggestion {
  symbol: string;
  name: string;
  exchangeShortName?: string;
  type?: string;
}

/** Zahl aus einer Eingabe: "1.234,56", "1234,56" und "1234.56" bedeuten dasselbe */
function parseAmount(input: string): number {
  const t = input.trim().replace(/\s/g, '');
  if (!t) return NaN;
  const comma = t.lastIndexOf(',');
  const dot = t.lastIndexOf('.');
  let normalized = t;
  if (comma >= 0 && dot >= 0) {
    // Beide Zeichen: das letzte ist das Dezimalzeichen
    normalized = comma > dot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (comma >= 0) {
    normalized = t.replace(',', '.');
  } else if (t.split('.').length > 2) {
    // Mehrere Punkte können nur Tausenderpunkte sein
    normalized = t.replace(/\./g, '');
  }
  return /^(\d+\.?\d*|\.\d+)$/.test(normalized) ? parseFloat(normalized) : NaN;
}

const pad = (n: number) => String(n).padStart(2, '0');
function todayDE() {
  const n = new Date();
  return `${pad(n.getDate())}.${pad(n.getMonth() + 1)}.${n.getFullYear()}`;
}
function todayISO() {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}
/** "24.11.2026" → "2026-11-24", bei ungültigem Datum null */
function parseDateDE(input: string): string | null {
  const m = input.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** Währung, in der /api/quotes den Kurs liefert ('.L' kommt in Pence) */
function quoteCurrency(quote: any): string {
  if (typeof quote?.currency === 'string' && quote.currency) return quote.currency;
  const detected = detectTickerCurrency(quote?.symbol || '');
  return detected === 'GBP' ? 'GBX' : detected;
}

/** Kurs in Euro. Ohne Wechselkurs null, statt mit einem geschätzten Kurs zu rechnen. */
async function quoteInEur(price: number, currency: string): Promise<number | null> {
  if (currency === 'EUR') return price;
  const from = currency === 'GBX' ? 'GBP' : currency;
  const base = currency === 'GBX' ? price / 100 : price;
  try {
    const res = await fetch(`${BASE_URL}/api/exchange-rate?from=${encodeURIComponent(from)}&to=EUR`);
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.rate === 'number' && data.rate > 0 ? base * data.rate : null;
  } catch {
    return null;
  }
}

interface DepotOption { id: string; name: string; broker_name?: string | null }

export default function AddTransactionScreen() {
  // Das Depot, aus dem die Seite geöffnet wurde. Bei "Alle Depots" fehlt die Angabe.
  const { portfolioId: fromDepot } = useLocalSearchParams<{ portfolioId?: string }>();
  const [depots, setDepots] = useState<DepotOption[]>([]);
  const [depotsLoaded, setDepotsLoaded] = useState(false);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [fees, setFees] = useState('');
  const [symbol, setSymbol] = useState('');
  const [searchResult, setSearchResult] = useState<any>(null);
  const [priceEur, setPriceEur] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [quantity, setQuantity] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayDE);
  const [saving, setSaving] = useState(false);

  // Einmalige Frage nach den Benachrichtigungen
  const [showAlertsModal, setShowAlertsModal] = useState(false);
  const [alertDip, setAlertDip] = useState(true);
  // E-Mails nur nach ausdrücklicher Wahl, wie in den Einstellungen
  const [alertDigest, setAlertDigest] = useState(false);
  const [savingAlerts, setSavingAlerts] = useState(false);

  // Depots laden: der Kauf landet im gewählten Depot, nicht mehr immer im ersten
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) { router.replace('/(auth)/login'); return; }
        const { data, error } = await supabase
          .from('portfolios')
          .select('id, name, broker_name')
          .eq('user_id', session.user.id)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true });
        if (error) throw error;
        if (cancelled) return;
        const list = (data || []) as DepotOption[];
        setDepots(list);
        const preferred = list.find(d => d.id === fromDepot) ?? countedDepots(list)[0] ?? null;
        setTargetId(preferred?.id ?? null);
      } catch (e) {
        console.error(e);
      } finally {
        if (!cancelled) setDepotsLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [fromDepot]);

  function handleSymbolChange(text: string) {
    setSymbol(text);
    setSearchResult(null);
    setPriceEur(null);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (text.trim().length < 1) { setSuggestions([]); setShowSuggestions(false); return; }
    debounceRef.current = setTimeout(() => fetchSuggestions(text.trim()), 250);
  }

  async function fetchSuggestions(query: string) {
    try {
      const results = await searchStocks(query);
      setSuggestions(results.slice(0, 8));
      setShowSuggestions(true);
    } catch { /* Vorschläge sind nur eine Hilfe */ }
  }

  /** Kurs laden und den Kaufkurs in Euro vorbelegen */
  async function loadQuote(sym: string) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setShowSuggestions(false);
    setSuggestions([]);
    setSearching(true);
    setSearchResult(null);
    setPriceEur(null);
    try {
      const res = await fetch(`${BASE_URL}/api/quotes?symbols=${encodeURIComponent(sym)}`);
      if (!res.ok) throw new Error('Netzwerkfehler');
      const data = await res.json();
      const found = Array.isArray(data) ? data[0] : null;
      if (!found?.symbol) {
        Alert.alert('Nicht gefunden', `Zu „${sym}“ gibt es keinen Kurs. Bitte prüfe das Kürzel.`);
        return;
      }
      // Der Einstand wird in Euro gespeichert. Der Kurs kommt in der
      // Handelswährung, deshalb vor dem Vorbelegen umrechnen. Erst danach
      // erscheint das Formular, damit die Vorbelegung keine Eingabe überschreibt.
      const eur = typeof found.price === 'number' && found.price > 0
        ? await quoteInEur(found.price, quoteCurrency(found))
        : null;
      setPriceEur(eur);
      setPurchasePrice(eur !== null ? eur.toFixed(2).replace('.', ',') : '');
      setSearchResult(found);
    } catch {
      Alert.alert('Kurs nicht geladen', 'Die Aktie konnte gerade nicht geladen werden. Bitte versuche es erneut.');
    } finally {
      setSearching(false);
    }
  }

  function selectSuggestion(item: SearchSuggestion) {
    setSymbol(item.symbol);
    loadQuote(item.symbol);
  }

  function searchStock() {
    const sym = symbol.trim().toUpperCase();
    if (!sym) return;
    loadQuote(sym);
  }

  async function saveTransaction() {
    if (!searchResult) return;
    const qty = parseAmount(quantity);
    const price = parseAmount(purchasePrice);
    if (!(qty > 0)) { Alert.alert('Stückzahl fehlt', 'Die Stückzahl muss größer als 0 sein.'); return; }
    if (!(price > 0)) { Alert.alert('Kaufkurs fehlt', 'Der Kaufkurs muss größer als 0 sein.'); return; }
    const isoDate = parseDateDE(purchaseDate);
    if (!isoDate) { Alert.alert('Kaufdatum prüfen', 'Bitte gib das Kaufdatum als TT.MM.JJJJ ein.'); return; }
    if (isoDate > todayISO()) { Alert.alert('Kaufdatum prüfen', 'Das Kaufdatum darf nicht in der Zukunft liegen.'); return; }

    const feeNum = fees.trim() ? parseAmount(fees) : 0;
    if (!(feeNum >= 0)) { Alert.alert('Gebühr prüfen', 'Die Gebühr muss eine Zahl sein, zum Beispiel 1,00.'); return; }

    if (!targetId) {
      Alert.alert(
        'Kein Depot vorhanden',
        'Lege zuerst ein Depot an. Danach kannst du Käufe eintragen.',
        [
          { text: 'Abbrechen', style: 'cancel' },
          { text: 'Depot anlegen', onPress: () => router.push('/depots/neu') },
        ]
      );
      return;
    }

    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/(auth)/login'); return; }
      const userId = session.user.id;

      // Buchung, Bestand und Bargeld wie im Web (lib/depots)
      await bookBuy({
        portfolioId: targetId,
        symbol: searchResult.symbol,
        name: searchResult.name || searchResult.symbol,
        quantity: qty,
        priceEur: price,
        date: isoDate,
        fees: feeNum,
      });

      // Die Frage nach den Benachrichtigungen kommt nur beim ersten Mal
      const shown = await AsyncStorage.getItem(ALERTS_KEY);
      if (!shown) {
        // Bestehende Einstellungen übernehmen, damit die Schalter stimmen
        const { data: current } = await supabase
          .from('notification_settings')
          .select('watchlist_enabled, earnings_email_enabled')
          .eq('user_id', userId)
          .maybeSingle();
        if (current) {
          setAlertDip(!!current.watchlist_enabled);
          setAlertDigest(!!current.earnings_email_enabled);
        }
        setShowAlertsModal(true);
      } else {
        router.back();
      }
    } catch (e: any) {
      console.error(e);
      Alert.alert('Nicht gespeichert', 'Der Kauf konnte nicht gespeichert werden. Bitte versuche es erneut.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAlertsDone() {
    setSavingAlerts(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        // Die Wahl wird immer gespeichert, auch wenn beides aus ist. Die
        // Häufigkeit der E-Mails ändert sich nur, wenn E-Mails gewählt sind.
        const { error } = await supabase.from('notification_settings').upsert({
          user_id: session.user.id,
          watchlist_enabled: alertDip,
          earnings_email_enabled: alertDigest,
          ...(alertDigest ? { email_frequency: 'daily' } : {}),
        }, { onConflict: 'user_id' });
        if (error) throw error;
      }
      await AsyncStorage.setItem(ALERTS_KEY, '1');
    } catch (e) {
      // Ohne Vermerk kommt die Frage beim nächsten Kauf wieder
      console.error(e);
    } finally {
      setSavingAlerts(false);
      setShowAlertsModal(false);
      router.back();
    }
  }

  function handleAlertsAdvanced() {
    AsyncStorage.setItem(ALERTS_KEY, '1');
    setShowAlertsModal(false);
    router.back();
    setTimeout(() => router.push('/notification-settings'), 300);
  }

  const currency = searchResult ? quoteCurrency(searchResult) : 'EUR';
  const qtyNum = parseAmount(quantity);
  const priceNum = parseAmount(purchasePrice);
  const feeParsed = fees.trim() ? parseAmount(fees) : 0;
  const total = qtyNum > 0 && priceNum > 0 ? qtyNum * priceNum + (feeParsed > 0 ? feeParsed : 0) : null;
  const targetDepot = depots.find(d => d.id === targetId) ?? null;
  const canSave = !!quantity.trim() && !!purchasePrice.trim() && !!purchaseDate.trim();

  const hasQuote = typeof searchResult?.price === 'number' && searchResult.price > 0;
  const priceHint = !searchResult ? undefined
    : !hasQuote
      ? 'Trag deinen Kaufkurs in Euro ein.'
      : priceEur === null
        ? `Der aktuelle Kurs liegt nur in ${currency} vor. Trag deinen Kaufkurs in Euro ein.`
        : currency === 'EUR'
          ? 'Vorbelegt mit dem aktuellen Kurs. Trag hier deinen tatsächlichen Kaufkurs ein.'
          : 'Vorbelegt mit dem aktuellen Kurs, umgerechnet in Euro. Trag hier deinen tatsächlichen Kaufkurs ein.';

  return (
    <SafeAreaView style={s.container} edges={['bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

          {/* ── Aktie suchen ── */}
          <SectionHeader title="Aktie" />
          <View style={s.searchRow}>
            <Field
              placeholder="Name, Kürzel oder ISIN"
              value={symbol}
              onChangeText={t => handleSymbolChange(t.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={searchStock}
              containerStyle={{ flex: 1 }}
              accessibilityLabel="Aktie suchen"
            />
            <TouchableOpacity
              style={[s.searchBtn, (!symbol.trim() || searching) && { opacity: 0.45 }]}
              onPress={searchStock}
              disabled={searching || !symbol.trim()}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Kurs laden"
            >
              {searching ? <Spinner size="small" /> : <Ionicons name="search" size={19} color={theme.text.primary} />}
            </TouchableOpacity>
          </View>

          {/* Vorschläge */}
          {showSuggestions && suggestions.length > 0 && (
            <Card style={{ marginTop: 6 }}>
              {suggestions.map((item, i) => (
                <TouchableOpacity
                  key={item.symbol}
                  style={[s.suggestionRow, i > 0 && s.rowBorder]}
                  onPress={() => selectSuggestion(item)}
                  activeOpacity={0.7}
                >
                  <StockLogo ticker={item.symbol} size={28} borderRadius={7} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.suggestionName} numberOfLines={1}>{item.name}</Text>
                    <Text style={s.suggestionMeta} numberOfLines={1}>
                      {item.symbol}{item.exchangeShortName ? ` · ${item.exchangeShortName}` : ''}
                    </Text>
                  </View>
                  <Ionicons name="arrow-forward" size={14} color={theme.text.muted} />
                </TouchableOpacity>
              ))}
            </Card>
          )}

          {/* Gewählte Aktie */}
          {searchResult && (
            <Card style={s.stockCard}>
              <StockLogo ticker={searchResult.symbol} size={40} borderRadius={10} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.stockName} numberOfLines={1}>{searchResult.name || searchResult.symbol}</Text>
                <Text style={s.stockMeta} numberOfLines={1}>
                  {searchResult.symbol}{searchResult.exchange ? ` · ${searchResult.exchange}` : ''}
                </Text>
              </View>
              {hasQuote ? (
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.stockPrice}>{fmtPrice(searchResult.price, currency)}</Text>
                  {currency !== 'EUR' && priceEur !== null ? (
                    <Text style={s.stockMeta}>≈ {fmtPrice(priceEur, 'EUR')}</Text>
                  ) : null}
                </View>
              ) : null}
            </Card>
          )}

          {/* ── Kauf ── */}
          {searchResult && (
            <View style={{ marginTop: 28 }}>
              <SectionHeader title="Kauf" />
              <Field
                label="Stückzahl"
                mono
                placeholder="0"
                value={quantity}
                onChangeText={setQuantity}
                keyboardType="decimal-pad"
              />
              <Field
                label="Kaufkurs je Aktie in €"
                mono
                placeholder="0,00"
                value={purchasePrice}
                onChangeText={setPurchasePrice}
                keyboardType="decimal-pad"
                hint={priceHint}
                containerStyle={{ marginTop: 14 }}
              />
              <View style={s.pairRow}>
                <Field
                  label="Kaufdatum"
                  mono
                  placeholder="TT.MM.JJJJ"
                  value={purchaseDate}
                  onChangeText={setPurchaseDate}
                  keyboardType="numbers-and-punctuation"
                  maxLength={10}
                  containerStyle={{ flex: 1 }}
                />
                <Field
                  label="Gebühr in € (optional)"
                  mono
                  placeholder="0,00"
                  value={fees}
                  onChangeText={setFees}
                  keyboardType="decimal-pad"
                  containerStyle={{ flex: 1 }}
                />
              </View>

              {/* Ziel-Depot: nur fragen, wenn es mehr als eins gibt */}
              {depots.length > 1 && (
                <View style={{ marginTop: 18 }}>
                  <Text style={s.depotLabel}>Depot</Text>
                  <View style={s.depotChips}>
                    {depots.map(d => (
                      <Chip
                        key={d.id}
                        label={isSampleDepot(d) ? `${d.name} (Beispiel)` : d.name}
                        active={d.id === targetId}
                        onPress={() => setTargetId(d.id)}
                      />
                    ))}
                  </View>
                </View>
              )}

              {total !== null && (
                <Card style={s.totalCard}>
                  <StatRow label={feeParsed > 0 ? 'Kaufwert mit Gebühr' : 'Kaufwert'} value={fmtPrice(total, 'EUR')} last={!targetDepot || depots.length < 2} />
                  {targetDepot && depots.length > 1 ? <StatRow label="Geht in" value={targetDepot.name} last /> : null}
                </Card>
              )}

              <Button
                label="Kauf eintragen"
                onPress={saveTransaction}
                loading={saving}
                disabled={!canSave || !depotsLoaded}
                style={{ marginTop: 22 }}
              />
            </View>
          )}

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Benachrichtigungen (einmalig nach dem ersten Kauf) ── */}
      <Modal visible={showAlertsModal} transparent animationType="slide" onRequestClose={handleAlertsDone}>
        <View style={s.modalOverlay}>
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <Text style={s.modalTitle}>Auf dem Laufenden bleiben</Text>
            <Text style={s.modalSub}>
              Dein Kauf ist eingetragen. Soll Finclue dich informieren? Du kannst das jederzeit ändern.
            </Text>

            <Card style={{ marginTop: 18 }}>
              <View style={s.alertRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.alertLabel}>Kursrückgänge melden</Text>
                  <Text style={s.alertSub}>Wenn eine Aktie deiner Watchlist deutlich fällt</Text>
                </View>
                <Switch
                  value={alertDip}
                  onValueChange={setAlertDip}
                  trackColor={{ false: theme.border.strong, true: theme.text.primary }}
                  thumbColor={alertDip ? theme.bg.base : theme.text.secondary}
                  ios_backgroundColor={theme.border.strong}
                  accessibilityLabel="Kursrückgänge melden"
                />
              </View>
              <View style={[s.alertRow, s.rowBorder]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.alertLabel}>Quartalszahlen per E-Mail</Text>
                  <Text style={s.alertSub}>Einmal täglich als Zusammenfassung</Text>
                </View>
                <Switch
                  value={alertDigest}
                  onValueChange={setAlertDigest}
                  trackColor={{ false: theme.border.strong, true: theme.text.primary }}
                  thumbColor={alertDigest ? theme.bg.base : theme.text.secondary}
                  ios_backgroundColor={theme.border.strong}
                  accessibilityLabel="Quartalszahlen per E-Mail"
                />
              </View>
            </Card>

            <Button label="Fertig" onPress={handleAlertsDone} loading={savingAlerts} style={{ marginTop: 18 }} />
            <Button label="Alle Einstellungen öffnen" variant="ghost" onPress={handleAlertsAdvanced} disabled={savingAlerts} style={{ marginTop: 4 }} />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  content: { paddingHorizontal: theme.space.lg, paddingTop: theme.space.lg },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },

  searchRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  searchBtn: {
    width: 50, height: 50, borderRadius: 12,
    borderWidth: 1, borderColor: theme.border.strong,
    alignItems: 'center', justifyContent: 'center',
  },

  suggestionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  suggestionName: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  suggestionMeta: { ...type.meta, marginTop: 2 },

  stockCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginTop: 10 },
  stockName: { color: theme.text.primary, fontSize: 15, fontFamily: theme.family.display, letterSpacing: -0.2 },
  stockMeta: { ...type.meta, marginTop: 3 },
  stockPrice: { color: theme.text.primary, fontSize: 15, fontWeight: theme.weight.medium, ...tabularStyle },

  totalCard: { paddingHorizontal: 14, marginTop: 16 },
  pairRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  depotLabel: { color: theme.text.secondary, fontSize: 12.5, marginBottom: 8 },
  depotChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

  // Bottom-Sheet
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: theme.bg.overlay },
  modalSheet: {
    backgroundColor: theme.bg.cardElevated,
    borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: theme.space.xl, paddingTop: theme.space.md, paddingBottom: 34,
  },
  modalHandle: {
    width: 36, height: 4, borderRadius: 2, backgroundColor: theme.border.strong,
    alignSelf: 'center', marginBottom: theme.space.lg,
  },
  modalTitle: { ...type.h2 },
  modalSub: { color: theme.text.secondary, fontSize: 13.5, lineHeight: 20, marginTop: 6 },
  alertRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 13 },
  alertLabel: { color: theme.text.primary, fontSize: 14.5, fontWeight: theme.weight.medium },
  alertSub: { color: theme.text.tertiary, fontSize: 12.5, lineHeight: 17, marginTop: 2 },
});
