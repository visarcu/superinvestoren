import { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Modal,
  Pressable, KeyboardAvoidingView, Platform, ScrollView, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { updateTransaction } from '../../lib/depots';
import { theme, type } from '../../lib/theme';
import type { Transaction, TxType } from './TransactionsView';
import Field from '../ui/Field';
import { Button } from '../ui/Controls';

interface Props {
  transaction: Transaction | null;
  onClose: () => void;
  onSaved: () => void;
}

const TX_LABEL: Record<TxType, string> = {
  buy: 'Kauf', sell: 'Verkauf', dividend: 'Dividende',
  cash_deposit: 'Einzahlung', cash_withdrawal: 'Auszahlung',
  transfer_in: 'Einbuchung', transfer_out: 'Ausbuchung',
};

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
function toInput(v: number): string {
  if (!v) return '';
  return v.toString().replace('.', ',');
}

const pad = (n: number) => String(n).padStart(2, '0');
/** "2026-11-24" → "24.11.2026" */
function isoToDE(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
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
function todayISO() {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}

export default function EditTransactionModal({ transaction, onClose, onSaved }: Props) {
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState('');
  const [fee, setFee] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  // Inhalt bleibt stehen, während das Blatt nach unten fährt
  const last = useRef<Transaction | null>(null);
  if (transaction) last.current = transaction;
  const shown = transaction ?? last.current;

  useEffect(() => {
    if (transaction) {
      setQuantity(toInput(transaction.quantity));
      setPrice(toInput(transaction.price));
      setDate(isoToDE(transaction.date));
      setFee(transaction.fee ? toInput(transaction.fee) : '');
      setNotes(transaction.notes || '');
    }
  }, [transaction]);

  const isCash = shown?.type === 'cash_deposit' || shown?.type === 'cash_withdrawal';
  const isSell = shown?.type === 'sell';

  async function handleSave() {
    if (!transaction) return;
    const qNum = isCash ? 1 : isSell ? Number(transaction.quantity) : parseAmount(quantity);
    // Ein leeres Feld gilt wie bisher als 0 (etwa bei Einbuchungen ohne Preis)
    const pNum = price.trim() ? parseAmount(price) : 0;
    const fNum = fee.trim() ? parseAmount(fee) : 0;

    if (!isCash && !(qNum > 0)) {
      Alert.alert('Stückzahl prüfen', 'Die Stückzahl muss größer als 0 sein.');
      return;
    }
    if (!(pNum >= 0)) {
      Alert.alert(isCash ? 'Betrag prüfen' : 'Preis prüfen', isCash ? 'Bitte gib den Betrag als Zahl ein.' : 'Bitte gib den Preis als Zahl ein.');
      return;
    }
    if (!(fNum >= 0)) {
      Alert.alert('Gebühren prüfen', 'Bitte gib die Gebühren als Zahl ein.');
      return;
    }
    const isoDate = parseDateDE(date);
    if (!isoDate) {
      Alert.alert('Datum prüfen', 'Bitte gib das Datum als TT.MM.JJJJ ein.');
      return;
    }
    if (isoDate > todayISO()) {
      Alert.alert('Datum prüfen', 'Das Datum darf nicht in der Zukunft liegen.');
      return;
    }

    setSaving(true);
    try {
      // Bestand und Bargeld ziehen mit, wie im Web (lib/depots)
      await updateTransaction(transaction.id, {
        quantity: qNum,
        price: pNum,
        fee: fNum,
        date: isoDate,
        notes: notes.trim() || null,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSaved();
    } catch (e: any) {
      console.error(e);
      Alert.alert('Nicht gespeichert', 'Die Änderungen konnten nicht gespeichert werden. Bitte versuche es erneut.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={!!transaction} transparent animationType="slide" onRequestClose={() => !saving && onClose()}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <Pressable style={s.overlay} onPress={() => !saving && onClose()}>
          <Pressable style={s.sheet} onPress={e => e.stopPropagation()}>
            <View style={s.handle} />
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={s.content}>
              <View style={s.header}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.title}>Transaktion bearbeiten</Text>
                  {shown ? (
                    <Text style={s.meta} numberOfLines={1}>
                      {TX_LABEL[shown.type]}{isCash ? '' : ` · ${shown.symbol}`}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity onPress={onClose} disabled={saving} hitSlop={12} accessibilityRole="button" accessibilityLabel="Schließen">
                  <Ionicons name="close" size={22} color={theme.text.tertiary} />
                </TouchableOpacity>
              </View>

              {!isCash && (
                <Field
                  label="Stückzahl"
                  mono
                  value={quantity}
                  onChangeText={setQuantity}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  // Bei Verkäufen bleibt die Stückzahl fest: Eine Änderung müsste
                  // Stücke zum damaligen Einstand zurückbuchen, das rechnet nur die Website.
                  editable={!isSell}
                  hint={isSell ? 'Die Stückzahl eines Verkaufs lässt sich nur auf finclue.de ändern.' : undefined}
                  containerStyle={{ marginBottom: 14 }}
                />
              )}

              <Field
                label={isCash ? 'Betrag in €' : 'Preis je Stück in €'}
                mono
                value={price}
                onChangeText={setPrice}
                keyboardType="decimal-pad"
                placeholder="0,00"
              />

              <Field
                label="Datum"
                mono
                value={date}
                onChangeText={setDate}
                keyboardType="numbers-and-punctuation"
                placeholder="TT.MM.JJJJ"
                maxLength={10}
                containerStyle={{ marginTop: 14 }}
              />

              {!isCash && (
                <Field
                  label="Gebühren in € (optional)"
                  mono
                  value={fee}
                  onChangeText={setFee}
                  keyboardType="decimal-pad"
                  placeholder="0,00"
                  containerStyle={{ marginTop: 14 }}
                />
              )}

              <Field
                label="Notiz (optional)"
                value={notes}
                onChangeText={setNotes}
                placeholder="Wofür war die Buchung?"
                multiline
                maxLength={200}
                style={s.notesInput}
                hint="Bestand und Bargeld werden an die Änderung angepasst."
                containerStyle={{ marginTop: 14 }}
              />

              <Button label="Speichern" onPress={handleSave} loading={saving} style={{ marginTop: 20 }} />
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: theme.bg.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: theme.bg.cardElevated,
    borderTopLeftRadius: 22, borderTopRightRadius: 22,
    maxHeight: '90%', paddingTop: theme.space.md,
  },
  handle: {
    width: 36, height: 4, borderRadius: 2, backgroundColor: theme.border.strong,
    alignSelf: 'center', marginBottom: theme.space.lg,
  },
  content: { paddingHorizontal: theme.space.xl, paddingBottom: 34 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 18 },
  title: { ...type.h2 },
  meta: { ...type.meta, fontSize: 11.5, marginTop: 4 },
  notesInput: { height: 84, paddingTop: 13, paddingBottom: 13, textAlignVertical: 'top' },
});
