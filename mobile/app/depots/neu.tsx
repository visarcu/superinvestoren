import { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, Switch,
  StyleSheet, KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { supabase } from '../../lib/auth';
import { theme, type } from '../../lib/theme';
import { BROKER_CONFIGS, BrokerType, CUSTOM_COLOR_PRESETS, getBrokerColor, getBrokerConfig } from '../../lib/brokerConfig';
import Field, { fieldStyles } from '../../components/ui/Field';
import QuarterMark from '../../components/ui/QuarterMark';
import { Card, Button } from '../../components/ui/Controls';

type Step = 1 | 2 | 3;

export default function NewDepotScreen() {
  // Broker kann vom Onboarding vorausgewählt übergeben werden (/depots/neu?broker=…)
  const params = useLocalSearchParams<{ broker?: string }>();
  const presetBroker = BROKER_CONFIGS.some(b => b.id === params.broker)
    ? (params.broker as BrokerType)
    : null;

  const [step, setStep] = useState<Step>(presetBroker ? 2 : 1);
  const [broker, setBroker] = useState<BrokerType | null>(presetBroker);
  const [depotName, setDepotName] = useState(() => {
    if (!presetBroker || presetBroker === 'andere' || presetBroker === 'manual') return '';
    return BROKER_CONFIGS.find(b => b.id === presetBroker)!.displayName;
  });
  const [customBrokerName, setCustomBrokerName] = useState('');
  const [customColor, setCustomColor] = useState<string | null>(null);
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createdName, setCreatedName] = useState('');
  // Damit "Zum Depot" das neue Depot öffnet und nicht die Sicht über alle
  const [createdId, setCreatedId] = useState<string | null>(null);

  function selectBroker(b: BrokerType) {
    Haptics.selectionAsync();
    setBroker(b);
    // Namen vorschlagen
    const cfg = BROKER_CONFIGS.find(x => x.id === b)!;
    if (!depotName) setDepotName(b === 'andere' || b === 'manual' ? '' : cfg.displayName);
    setStep(2);
  }

  async function handleSave() {
    if (!broker || !depotName.trim()) return;
    if (broker === 'andere' && !customBrokerName.trim()) {
      Alert.alert('Name des Brokers fehlt', 'Bitte gib den Namen deines Brokers ein.');
      return;
    }

    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/(auth)/login'); return; }

      // Anzahl bestehender Depots prüfen
      const { count } = await supabase
        .from('portfolios')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', session.user.id);

      const shouldBeDefault = isDefault || (count === 0);

      // Wird es das Standard-Depot, verlieren alle anderen die Markierung
      if (shouldBeDefault) {
        await supabase.from('portfolios')
          .update({ is_default: false }).eq('user_id', session.user.id);
      }

      const { data: created, error: insertErr } = await supabase
        .from('portfolios')
        .insert({
          user_id: session.user.id,
          name: depotName.trim(),
          currency: 'EUR',
          cash_position: 0,
          is_default: shouldBeDefault,
          broker_type: broker,
          broker_name: broker === 'andere' ? customBrokerName.trim() || null : null,
          broker_color: customColor || null,
        })
        .select('id')
        .single();
      if (insertErr) throw insertErr;
      setCreatedId(created?.id ?? null);

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCreatedName(depotName.trim());
      setStep(3);
    } catch (e: any) {
      console.error(e);
      Alert.alert('Nicht angelegt', 'Das Depot konnte nicht angelegt werden. Bitte versuche es erneut.');
    } finally {
      setSaving(false);
    }
  }

  const brokerCfg = broker ? getBrokerConfig(broker) : null;

  return (
    <SafeAreaView style={s.container} edges={['bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Fortschritt: mit jedem Schritt füllt sich ein weiteres Feld */}
          {step !== 3 && (
            <View style={s.stepBar}>
              <QuarterMark filled={step} size={14} />
              <Text style={s.stepText}>Schritt {step} von 2</Text>
            </View>
          )}

          {step === 1 && (
            <>
              <Text style={s.h1}>Wo liegt dein Depot?</Text>
              <Text style={s.subtitle}>Der Broker bestimmt Farbe und Symbol. Weitere Depots kannst du jederzeit anlegen.</Text>

              <Card>
                {BROKER_CONFIGS.map((cfg, i) => (
                  <TouchableOpacity
                    key={cfg.id}
                    style={[s.brokerRow, i > 0 && s.rowBorder]}
                    onPress={() => selectBroker(cfg.id)}
                    activeOpacity={0.7}
                  >
                    <View style={[s.brokerTile, { backgroundColor: cfg.color }]}>
                      <Ionicons name={cfg.ionIcon as any} size={17} color={theme.text.primary} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.brokerName} numberOfLines={1}>{cfg.displayName}</Text>
                      {cfg.description ? <Text style={s.brokerDesc} numberOfLines={1}>{cfg.description}</Text> : null}
                    </View>
                    <Ionicons name="arrow-forward" size={14} color={theme.text.muted} />
                  </TouchableOpacity>
                ))}
              </Card>
            </>
          )}

          {step === 2 && broker && brokerCfg && (
            <>
              <Text style={s.h1}>Wie soll es heißen?</Text>
              <Text style={s.subtitle}>Den Namen kannst du später ändern.</Text>

              <Card style={s.chosenBroker}>
                <View style={[s.brokerTile, { backgroundColor: getBrokerColor(broker, customColor) }]}>
                  <Ionicons name={brokerCfg.ionIcon as any} size={17} color={theme.text.primary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.eyebrow}>Broker</Text>
                  <Text style={s.brokerName} numberOfLines={1}>{brokerCfg.displayName}</Text>
                </View>
              </Card>

              <Field
                label="Name des Depots"
                value={depotName}
                onChangeText={setDepotName}
                placeholder="z. B. Hauptdepot"
                autoFocus
                returnKeyType="done"
                maxLength={60}
                containerStyle={{ marginTop: 18 }}
              />

              {broker === 'andere' && (
                <Field
                  label="Name des Brokers"
                  value={customBrokerName}
                  onChangeText={setCustomBrokerName}
                  placeholder="Wie heißt dein Broker?"
                  maxLength={50}
                  containerStyle={{ marginTop: 14 }}
                />
              )}

              {/* Farbe */}
              <Text style={[fieldStyles.label, { marginTop: 18 }]}>Farbe</Text>
              <View style={s.colorRow}>
                <ColorDot
                  color={getBrokerColor(broker, null)}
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

              {/* Standard-Depot */}
              <Card style={s.switchRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.switchTitle}>Als Standard-Depot festlegen</Text>
                  <Text style={s.switchSub}>Steht in der App an erster Stelle.</Text>
                </View>
                <Switch
                  value={isDefault}
                  onValueChange={v => { setIsDefault(v); Haptics.selectionAsync(); }}
                  trackColor={{ false: theme.border.strong, true: theme.text.primary }}
                  thumbColor={isDefault ? theme.bg.base : theme.text.secondary}
                  ios_backgroundColor={theme.border.strong}
                  accessibilityLabel="Als Standard-Depot festlegen"
                />
              </Card>

              <View style={s.actionRow}>
                <Button label="Zurück" variant="secondary" onPress={() => setStep(1)} disabled={saving} />
                <Button
                  label="Depot erstellen"
                  onPress={handleSave}
                  loading={saving}
                  disabled={!depotName.trim()}
                  style={{ flex: 1 }}
                />
              </View>
            </>
          )}

          {step === 3 && (
            <View style={s.success}>
              <QuarterMark filled={4} size={32} />
              <Text style={[s.h1, { marginTop: 18, textAlign: 'center' }]}>Depot angelegt</Text>
              <Text style={[s.subtitle, { textAlign: 'center', marginBottom: 0 }]}>
                „{createdName}“ ist bereit. Im Depot trägst du jetzt deinen ersten Kauf ein.
              </Text>

              <View style={s.successActions}>
                <Button label="Zum Depot" icon="arrow-forward" onPress={() => router.replace(createdId ? { pathname: '/(tabs)/portfolio', params: { depot: createdId } } : '/(tabs)/portfolio')} />
                <Button label="Alle Depots anzeigen" variant="secondary" onPress={() => router.replace('/depots')} style={{ marginTop: 10 }} />
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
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
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },

  stepBar: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 18, paddingHorizontal: 4 },
  stepText: { ...type.meta, fontSize: 11.5 },

  h1: { ...type.h1, paddingHorizontal: 4 },
  subtitle: { color: theme.text.secondary, fontSize: 14, lineHeight: 20.5, marginTop: 6, marginBottom: 20, paddingHorizontal: 4 },
  eyebrow: { ...type.eyebrow, marginBottom: 3 },

  brokerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  brokerTile: {
    width: 36, height: 36, borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border.strong,
    alignItems: 'center', justifyContent: 'center',
  },
  brokerName: { color: theme.text.primary, fontSize: 14.5, fontWeight: theme.weight.medium },
  brokerDesc: { color: theme.text.tertiary, fontSize: 12.5, marginTop: 2 },
  chosenBroker: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },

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

  actionRow: { flexDirection: 'row', gap: 10, marginTop: 24 },

  success: { alignItems: 'center', paddingTop: 48 },
  successActions: { alignSelf: 'stretch', marginTop: 32 },
});
