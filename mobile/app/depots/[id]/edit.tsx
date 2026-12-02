import { useState, useEffect } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, Switch,
  StyleSheet, KeyboardAvoidingView, Platform, Alert, Modal,
  Pressable,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { supabase } from '../../../lib/auth';
import { theme, type } from '../../../lib/theme';
import { getBrokerConfig, getBrokerColor, getBrokerDisplayName, CUSTOM_COLOR_PRESETS, BrokerType } from '../../../lib/brokerConfig';
import Field, { fieldStyles } from '../../../components/ui/Field';
import { Card, Button } from '../../../components/ui/Controls';
import { LoadingBlock } from '../../../components/ui/QuarterMark';

interface DepotData {
  id: string;
  name: string;
  broker_type: BrokerType;
  broker_name: string | null;
  broker_color: string | null;
  is_default: boolean;
  cash_position: number;
}

/** Betrag aus einer Eingabe: "1.234,56", "1234,56" und "1234.56" bedeuten dasselbe */
function parseAmount(input: string): number {
  const t = input.trim().replace(/\s/g, '');
  if (!t) return 0;
  const negative = t.startsWith('-') || t.startsWith('−');
  const body = t.replace(/^[-−]/, '');
  const comma = body.lastIndexOf(',');
  const dot = body.lastIndexOf('.');
  let normalized = body;
  if (comma >= 0 && dot >= 0) {
    // Beide Zeichen: das letzte ist das Dezimalzeichen
    normalized = comma > dot ? body.replace(/\./g, '').replace(',', '.') : body.replace(/,/g, '');
  } else if (comma >= 0) {
    normalized = body.replace(',', '.');
  } else if (body.split('.').length > 2) {
    // Mehrere Punkte können nur Tausenderpunkte sein
    normalized = body.replace(/\./g, '');
  }
  if (!/^(\d+\.?\d*|\.\d+)$/.test(normalized)) return NaN;
  const value = parseFloat(normalized);
  return negative ? -value : value;
}

export default function EditDepotScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [original, setOriginal] = useState<DepotData | null>(null);
  const [name, setName] = useState('');
  const [customBrokerName, setCustomBrokerName] = useState('');
  const [customColor, setCustomColor] = useState<string | null>(null);
  const [isDefault, setIsDefault] = useState(false);
  const [cashStr, setCashStr] = useState('0');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => { load(); }, [id]);

  async function load() {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/(auth)/login'); return; }

      const { data, error } = await supabase
        .from('portfolios')
        .select('id, name, broker_type, broker_name, broker_color, is_default, cash_position')
        .eq('id', id)
        .eq('user_id', session.user.id)
        .single();

      if (error) throw error;
      const d = data as DepotData;
      setOriginal(d);
      setName(d.name);
      setCustomBrokerName(d.broker_name || '');
      setCustomColor(d.broker_color);
      setIsDefault(d.is_default);
      setCashStr(d.cash_position ? d.cash_position.toString().replace('.', ',') : '0');
    } catch (e: any) {
      console.error(e);
      Alert.alert('Depot nicht geladen', 'Das Depot konnte nicht geladen werden.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function handleSave() {
    if (!original || !name.trim()) return;
    if (original.broker_type === 'andere' && !customBrokerName.trim()) {
      Alert.alert('Name des Brokers fehlt', 'Bitte gib den Namen deines Brokers ein.');
      return;
    }
    const cashNum = parseAmount(cashStr);
    if (Number.isNaN(cashNum)) {
      Alert.alert('Bargeld prüfen', 'Bitte gib das Bargeld als Zahl ein, zum Beispiel 1.250,00.');
      return;
    }

    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      // Wird es jetzt das Standard-Depot, verlieren alle anderen die Markierung
      if (isDefault && !original.is_default) {
        await supabase.from('portfolios')
          .update({ is_default: false })
          .eq('user_id', session.user.id);
      }

      const { error } = await supabase
        .from('portfolios')
        .update({
          name: name.trim(),
          broker_name: original.broker_type === 'andere' ? customBrokerName.trim() || null : original.broker_name,
          broker_color: customColor || null,
          is_default: isDefault,
          cash_position: cashNum,
        })
        .eq('id', original.id)
        .eq('user_id', session.user.id);

      if (error) throw error;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (e: any) {
      console.error(e);
      Alert.alert('Nicht gespeichert', 'Die Änderungen konnten nicht gespeichert werden. Bitte versuche es erneut.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!original) return;
    setDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      await supabase.from('portfolio_holdings').delete().eq('portfolio_id', original.id);
      await supabase.from('portfolio_transactions').delete().eq('portfolio_id', original.id);
      const { error } = await supabase
        .from('portfolios').delete()
        .eq('id', original.id).eq('user_id', session.user.id);
      if (error) throw error;

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setConfirmDelete(false);
      router.replace('/depots');
    } catch (e: any) {
      console.error(e);
      Alert.alert('Nicht gelöscht', 'Das Depot konnte nicht gelöscht werden. Bitte versuche es erneut.');
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={s.container} edges={['bottom']}>
        <LoadingBlock />
      </SafeAreaView>
    );
  }

  if (!original) return <SafeAreaView style={s.container} edges={['bottom']} />;

  const brokerCfg = getBrokerConfig(original.broker_type);
  const previewColor = getBrokerColor(original.broker_type, customColor);

  return (
    <SafeAreaView style={s.container} edges={['bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Broker (nicht änderbar) */}
          <Card style={s.brokerCard}>
            <View style={[s.brokerTile, { backgroundColor: previewColor }]}>
              <Ionicons name={brokerCfg.ionIcon as any} size={18} color={theme.text.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.eyebrow}>Broker</Text>
              <Text style={s.brokerName} numberOfLines={1}>
                {getBrokerDisplayName(original.broker_type, customBrokerName || original.broker_name)}
              </Text>
            </View>
          </Card>
          <Text style={s.brokerHint}>Der Broker lässt sich nach dem Anlegen nicht mehr ändern.</Text>

          <Field
            label="Name des Depots"
            value={name}
            onChangeText={setName}
            placeholder="z. B. Hauptdepot"
            maxLength={60}
            containerStyle={{ marginTop: 20 }}
          />

          {original.broker_type === 'andere' && (
            <Field
              label="Name des Brokers"
              value={customBrokerName}
              onChangeText={setCustomBrokerName}
              placeholder="Wie heißt dein Broker?"
              maxLength={50}
              containerStyle={{ marginTop: 14 }}
            />
          )}

          <Field
            label="Bargeld in €"
            mono
            value={cashStr}
            onChangeText={setCashStr}
            placeholder="0,00"
            keyboardType="decimal-pad"
            containerStyle={{ marginTop: 14 }}
          />

          <Text style={[fieldStyles.label, { marginTop: 18 }]}>Farbe</Text>
          <View style={s.colorRow}>
            <ColorDot
              color={getBrokerColor(original.broker_type, null)}
              active={!customColor}
              label="Farbe des Brokers"
              onPress={() => { setCustomColor(null); Haptics.selectionAsync(); }}
            />
            {CUSTOM_COLOR_PRESETS.map(c => (
              <ColorDot
                key={c}
                color={c}
                active={customColor === c}
                label="Farbe wählen"
                onPress={() => { setCustomColor(c); Haptics.selectionAsync(); }}
              />
            ))}
          </View>

          <Card style={s.switchRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.switchTitle}>Standard-Depot</Text>
              <Text style={s.switchSub}>Steht in der App an erster Stelle.</Text>
            </View>
            <Switch
              value={isDefault}
              onValueChange={v => { setIsDefault(v); Haptics.selectionAsync(); }}
              trackColor={{ false: theme.border.strong, true: theme.text.primary }}
              thumbColor={isDefault ? theme.bg.base : theme.text.secondary}
              ios_backgroundColor={theme.border.strong}
              accessibilityLabel="Standard-Depot"
            />
          </Card>

          <Button
            label="Änderungen speichern"
            onPress={handleSave}
            loading={saving}
            disabled={!name.trim()}
            style={{ marginTop: 24 }}
          />
          <Button
            label="Depot löschen"
            variant="danger"
            icon="trash-outline"
            onPress={() => setConfirmDelete(true)}
            disabled={saving}
            style={{ marginTop: 10 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Löschen bestätigen */}
      <Modal visible={confirmDelete} transparent animationType="slide" onRequestClose={() => !deleting && setConfirmDelete(false)}>
        <Pressable style={s.sheetOverlay} onPress={() => !deleting && setConfirmDelete(false)}>
          <Pressable style={s.sheet} onPress={e => e.stopPropagation()}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>Depot löschen?</Text>
            <Text style={s.sheetText}>
              „{original.name}“ wird mit allen Positionen und Transaktionen gelöscht. Das lässt sich nicht rückgängig machen.
            </Text>
            <Button label="Depot löschen" variant="danger" icon="trash-outline" onPress={handleDelete} loading={deleting} style={{ marginTop: 20 }} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setConfirmDelete(false)} disabled={deleting} style={{ marginTop: 10 }} />
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function ColorDot({ color, active, label, onPress }: { color: string; active: boolean; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={[s.colorDot, active && s.colorDotActive]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
    >
      <View style={[s.colorFill, { backgroundColor: color }]}>
        {active ? <Ionicons name="checkmark" size={14} color={theme.text.primary} /> : null}
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  content: { paddingHorizontal: theme.space.lg, paddingTop: theme.space.lg, paddingBottom: 40 },

  brokerCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  brokerTile: {
    width: 40, height: 40, borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border.strong,
    alignItems: 'center', justifyContent: 'center',
  },
  eyebrow: { ...type.eyebrow, marginBottom: 3 },
  brokerName: { ...type.h3 },
  brokerHint: { color: theme.text.tertiary, fontSize: 12.5, lineHeight: 17, marginTop: 8, paddingHorizontal: 4 },

  colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  colorDot: {
    width: 38, height: 38, borderRadius: 19,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'transparent',
  },
  colorDotActive: { borderColor: theme.text.primary },
  colorFill: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },

  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 13, marginTop: 20 },
  switchTitle: { color: theme.text.primary, fontSize: 14.5, fontWeight: theme.weight.medium },
  switchSub: { color: theme.text.tertiary, fontSize: 12.5, lineHeight: 17, marginTop: 2 },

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
