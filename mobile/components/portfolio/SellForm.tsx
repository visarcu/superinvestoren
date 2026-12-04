// Verkauf eintragen: Position aus dem gewählten Depot, Stückzahl, Kurs in Euro,
// Datum und Gebühr. Gebucht wird über bookSell (lib/depots), wie im Web.
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/auth';
import { bookSell, bookingMessage, isSampleDepot, logBookingError } from '../../lib/depots';
import {
  amountInput, loadQuoteEur, parseAmount, parseDateDE, quantityInput, todayDE, todayISO,
} from '../../lib/booking';
import { fmtPrice, signOf } from '../../lib/format';
import { perfColor, theme, type, tabularStyle } from '../../lib/theme';
import StockLogo from '../StockLogo';
import Field from '../ui/Field';
import Spinner from '../ui/Spinner';
import { Card, SectionHeader, Button, StatRow, Chip } from '../ui/Controls';

export interface DepotOption { id: string; name: string; broker_name?: string | null }

interface HoldingOption {
  id: string;
  symbol: string;
  name: string | null;
  quantity: number;
  /** Durchschnittlicher Einstand je Stück in Euro, Kaufgebühren eingeschlossen */
  purchase_price: number;
}

interface Props {
  depots: DepotOption[];
  depotsLoaded: boolean;
  targetId: string | null;
  onTargetChange: (id: string) => void;
  /** Vorauswahl, z. B. aus dem Depot heraus geöffnet */
  initialSymbol?: string | null;
  onBooked: () => void;
}

/** Stückzahl ohne überflüssige Nullen: 12 → "12", 0,5 → "0,5", 1234,25 → "1.234,25" */
const fmtShares = (value: number) => value.toLocaleString('de-DE', { maximumFractionDigits: 6 });

export default function SellForm({ depots, depotsLoaded, targetId, onTargetChange, initialSymbol, onBooked }: Props) {
  const [holdings, setHoldings] = useState<HoldingOption[]>([]);
  const [loadingHoldings, setLoadingHoldings] = useState(false);
  const [selected, setSelected] = useState<HoldingOption | null>(null);
  const [preselect, setPreselect] = useState<string | null>(initialSymbol ?? null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [currentEur, setCurrentEur] = useState<number | null>(null);
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState(todayDE);
  const [fees, setFees] = useState('');
  const [saving, setSaving] = useState(false);

  // Positionen des gewählten Depots
  useEffect(() => {
    if (!targetId) { setHoldings([]); return; }
    let cancelled = false;
    setLoadingHoldings(true);
    setSelected(null);
    (async () => {
      const { data, error } = await supabase
        .from('portfolio_holdings')
        .select('id, symbol, name, quantity, purchase_price')
        .eq('portfolio_id', targetId)
        .order('symbol', { ascending: true });
      if (cancelled) return;
      if (error) {
        console.error(error);
        setHoldings([]);
      } else {
        const list = (data || [])
          .map((h: any) => ({
            id: h.id,
            symbol: h.symbol,
            name: h.name,
            quantity: Number(h.quantity) || 0,
            purchase_price: Number(h.purchase_price) || 0,
          }))
          .filter(h => h.quantity > 0);
        setHoldings(list);
        if (preselect) {
          const hit = list.find(h => h.symbol === preselect);
          if (hit) choose(hit);
          setPreselect(null);
        }
      }
      setLoadingHoldings(false);
    })();
    return () => { cancelled = true; };
    // choose und preselect gehören zum ersten Laden, nicht zum Auslöser
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId]);

  /** Position wählen und den Verkaufskurs mit dem aktuellen Kurs in Euro vorbelegen */
  async function choose(h: HoldingOption) {
    setSelected(h);
    setQuantity('');
    setFees('');
    setPrice('');
    setCurrentEur(null);
    setQuoteLoading(true);
    try {
      const loaded = await loadQuoteEur(h.symbol);
      if (loaded?.priceEur != null) {
        setCurrentEur(loaded.priceEur);
        setPrice(amountInput(loaded.priceEur));
      }
    } catch {
      // Ohne Kurs trägt der Nutzer ihn selbst ein
    } finally {
      setQuoteLoading(false);
    }
  }

  async function save() {
    if (!selected || !targetId) return;
    const qty = parseAmount(quantity);
    const px = parseAmount(price);
    if (!(qty > 0)) { Alert.alert('Stückzahl fehlt', 'Die Stückzahl muss größer als 0 sein.'); return; }
    if (qty > selected.quantity + 1e-6) {
      Alert.alert('Stückzahl prüfen', `Im Bestand sind nur ${fmtShares(selected.quantity)} Stück.`);
      return;
    }
    if (!(px >= 0)) { Alert.alert('Verkaufskurs fehlt', 'Bitte gib den Verkaufskurs in Euro ein.'); return; }
    const isoDate = parseDateDE(date);
    if (!isoDate) { Alert.alert('Verkaufsdatum prüfen', 'Bitte gib das Datum als TT.MM.JJJJ ein.'); return; }
    if (isoDate > todayISO()) { Alert.alert('Verkaufsdatum prüfen', 'Das Datum darf nicht in der Zukunft liegen.'); return; }
    const feeNum = fees.trim() ? parseAmount(fees) : 0;
    if (!(feeNum >= 0)) { Alert.alert('Gebühr prüfen', 'Die Gebühr muss eine Zahl sein, zum Beispiel 1,00.'); return; }

    setSaving(true);
    try {
      await bookSell({
        portfolioId: targetId,
        symbol: selected.symbol,
        name: selected.name || selected.symbol,
        quantity: qty,
        priceEur: px,
        date: isoDate,
        fees: feeNum,
      });
      onBooked();
    } catch (e) {
      logBookingError(e);
      Alert.alert('Nicht gespeichert', bookingMessage(e, 'Der Verkauf konnte nicht gespeichert werden. Bitte versuche es erneut.'));
    } finally {
      setSaving(false);
    }
  }

  const qtyNum = parseAmount(quantity);
  const priceNum = parseAmount(price);
  const feeNum = fees.trim() ? parseAmount(fees) : 0;
  const fee = feeNum > 0 ? feeNum : 0;
  const ready = !!selected && qtyNum > 0 && priceNum >= 0 && !Number.isNaN(priceNum);
  const proceeds = ready ? qtyNum * priceNum - fee : null;
  const gain = ready && selected ? (priceNum - selected.purchase_price) * qtyNum - fee : null;
  const rest = ready && selected ? selected.quantity - qtyNum : null;
  const targetDepot = depots.find(d => d.id === targetId) ?? null;

  const priceHint = !selected || quoteLoading ? undefined
    : currentEur !== null
      ? 'Vorbelegt mit dem aktuellen Kurs in Euro. Trag hier deinen tatsächlichen Verkaufskurs ein.'
      : 'Trag deinen Verkaufskurs in Euro ein.';

  return (
    <View>
      {/* Depot: nur fragen, wenn es mehr als eins gibt */}
      {depots.length > 1 && (
        <View style={{ marginBottom: 22 }}>
          <Text style={s.depotLabel}>Depot</Text>
          <View style={s.depotChips}>
            {depots.map(d => (
              <Chip
                key={d.id}
                label={isSampleDepot(d) ? `${d.name} (Beispiel)` : d.name}
                active={d.id === targetId}
                onPress={() => onTargetChange(d.id)}
              />
            ))}
          </View>
        </View>
      )}

      <SectionHeader title="Position" />
      {!depotsLoaded || loadingHoldings ? (
        <View style={s.loading}><Spinner size="small" /></View>
      ) : !targetId ? (
        <Text style={s.empty}>Lege zuerst ein Depot an und trag einen Kauf ein.</Text>
      ) : holdings.length === 0 ? (
        <Text style={s.empty}>In {targetDepot ? `„${targetDepot.name}“` : 'diesem Depot'} liegt keine Position, die sich verkaufen lässt.</Text>
      ) : selected ? (
        <Card style={s.selectedCard}>
          <StockLogo ticker={selected.symbol} size={40} borderRadius={10} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.stockName} numberOfLines={1}>{selected.name || selected.symbol}</Text>
            <Text style={s.meta} numberOfLines={1}>
              {fmtShares(selected.quantity)} Stück · Einstand {fmtPrice(selected.purchase_price, 'EUR')}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setSelected(null)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Andere Position wählen"
          >
            <Text style={s.change}>Ändern</Text>
          </TouchableOpacity>
        </Card>
      ) : (
        <Card>
          {holdings.map((h, i) => (
            <TouchableOpacity
              key={h.id}
              style={[s.holdingRow, i > 0 && s.rowBorder]}
              onPress={() => choose(h)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${h.name || h.symbol} verkaufen`}
            >
              <StockLogo ticker={h.symbol} size={30} borderRadius={8} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.holdingName} numberOfLines={1}>{h.name || h.symbol}</Text>
                <Text style={s.meta} numberOfLines={1}>{h.symbol}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.holdingQty}>{fmtShares(h.quantity)} Stück</Text>
                <Text style={s.meta}>Einstand {fmtPrice(h.purchase_price, 'EUR')}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </Card>
      )}

      {selected && (
        <View style={{ marginTop: 28 }}>
          <SectionHeader title="Verkauf" />
          <View style={s.qtyRow}>
            <Field
              label="Stückzahl"
              mono
              placeholder="0"
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="decimal-pad"
              hint={`Im Bestand: ${fmtShares(selected.quantity)} Stück`}
              containerStyle={{ flex: 1 }}
            />
            <TouchableOpacity
              style={s.allBtn}
              onPress={() => setQuantity(quantityInput(selected.quantity))}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Alle Stück verkaufen"
            >
              <Text style={s.allText}>Alle</Text>
            </TouchableOpacity>
          </View>
          <Field
            label="Verkaufskurs je Aktie in €"
            mono
            placeholder={quoteLoading ? 'Kurs wird geladen' : '0,00'}
            value={price}
            onChangeText={setPrice}
            keyboardType="decimal-pad"
            hint={priceHint}
            containerStyle={{ marginTop: 14 }}
          />
          <View style={s.pairRow}>
            <Field
              label="Verkaufsdatum"
              mono
              placeholder="TT.MM.JJJJ"
              value={date}
              onChangeText={setDate}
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

          {proceeds !== null && gain !== null && rest !== null && (
            <Card style={s.totalCard}>
              <StatRow label={fee > 0 ? 'Erlös nach Gebühr' : 'Erlös'} value={fmtPrice(proceeds, 'EUR')} />
              <StatRow
                label="Gewinn oder Verlust"
                value={`${signOf(gain)}${fmtPrice(Math.abs(gain), 'EUR')}`}
                valueColor={perfColor(gain)}
              />
              <StatRow
                label="Danach im Depot"
                value={rest <= 1e-6 ? 'Position geschlossen' : `${fmtShares(rest)} Stück`}
                last
              />
            </Card>
          )}

          <Button
            label="Verkauf eintragen"
            onPress={save}
            loading={saving}
            disabled={!quantity.trim() || !price.trim() || !date.trim() || quoteLoading}
            style={{ marginTop: 22 }}
          />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  loading: { paddingVertical: 24, alignItems: 'center' },
  empty: { color: theme.text.secondary, fontSize: 14, lineHeight: 20, marginTop: 4 },

  depotLabel: { color: theme.text.secondary, fontSize: 12.5, marginBottom: 8 },
  depotChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

  holdingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  holdingName: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  holdingQty: { color: theme.text.primary, fontSize: 13.5, ...tabularStyle },
  meta: { ...type.meta, marginTop: 2 },

  selectedCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  stockName: { color: theme.text.primary, fontSize: 15, fontFamily: theme.family.display, letterSpacing: -0.2 },
  change: { color: theme.text.secondary, fontSize: 13.5, fontWeight: theme.weight.medium },

  qtyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  allBtn: {
    height: 50, paddingHorizontal: 16, borderRadius: 12, marginTop: 22,
    borderWidth: 1, borderColor: theme.border.strong,
    alignItems: 'center', justifyContent: 'center',
  },
  allText: { color: theme.text.primary, fontSize: 14, fontWeight: theme.weight.medium },
  pairRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  totalCard: { paddingHorizontal: 14, marginTop: 16 },
});
