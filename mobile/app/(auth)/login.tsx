import { useState } from 'react';
import {
  View, Text, TouchableOpacity, KeyboardAvoidingView, Platform,
  Alert, StyleSheet, ScrollView, Linking, useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FinclueWordmark } from '../../components/FinclueIcon';
import Skyline, { floorScaleFor, scaleLegend } from '../../components/ui/Skyline';
import Field from '../../components/ui/Field';
import { Button } from '../../components/ui/Controls';
import { signIn } from '../../lib/auth';
import { useInvestorCity } from '../../lib/useInvestorCity';
import { theme } from '../../lib/theme';

// Die Bühne zeigt das echte Depot von Warren Buffett aus der letzten
// 13F-Meldung, wie der Einstieg auf finclue.de.
const STAGE_INVESTOR = 'buffett';
const STAGE_INVESTOR_NAME = 'Warren Buffett';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const city = useInvestorCity(STAGE_INVESTOR);

  // Bühne: rund 40 % der Höhe, auf kleinen Geräten flacher
  const stageH = Math.max(170, Math.min(300, Math.round(height * 0.33)));

  async function handleLogin() {
    if (!email.trim() || !password) {
      Alert.alert('Angaben fehlen', 'Bitte E-Mail und Passwort eingeben.');
      return;
    }
    setLoading(true);
    try {
      await signIn(email.trim(), password);
      router.replace('/(tabs)');
    } catch (err: any) {
      const msg = /invalid login credentials/i.test(err?.message || '')
        ? 'E-Mail oder Passwort stimmen nicht.'
        : /network|fetch/i.test(err?.message || '')
          ? 'Keine Verbindung. Prüfe dein Netz und versuche es erneut.'
          : (err?.message || 'Bitte versuche es erneut.');
      Alert.alert('Anmeldung fehlgeschlagen', msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={s.container}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.flex}>
        <ScrollView
          contentContainerStyle={s.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          {/* ── Bühne auf Papier ─────────────────────────── */}
          <View style={[s.stage, { paddingTop: insets.top + 14 }]}>
            <View style={s.stageHead}>
              <FinclueWordmark size={28} onPaper />
            </View>
            <View style={{ height: stageH, justifyContent: 'flex-end' }}>
              {city.towers.length > 0 ? (
                <Skyline
                  towers={city.towers}
                  width={width}
                  height={stageH}
                  variant="paper"
                  labels={3}
                  ghost="+ Dein Depot"
                />
              ) : null}
            </View>
            <View style={s.stageFoot}>
              <Text style={s.stageMeta}>
                {city.quarterLabel ? `${STAGE_INVESTOR_NAME} · ${city.quarterLabel}` : ' '}
              </Text>
              <View style={s.legend}>
                <View style={s.legendMark} />
                <Text style={s.stageMeta}>{scaleLegend(floorScaleFor(city.towers[0]?.weight ?? 0), true)}</Text>
              </View>
            </View>
          </View>

          {/* ── Formular ─────────────────────────────────── */}
          <View style={[s.sheet, { paddingBottom: insets.bottom + 20 }]}>
            <Text style={s.title}>
              Sieh, was die Profis kaufen.{'\n'}
              <Text style={s.titleDim}>Entscheide selbst.</Text>
            </Text>

            <Field
              label="E-Mail"
              placeholder="name@beispiel.de"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="username"
              keyboardType="email-address"
              returnKeyType="next"
              containerStyle={{ marginTop: 22 }}
            />
            <Field
              label="Passwort"
              placeholder="Dein Passwort"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={handleLogin}
              containerStyle={{ marginTop: 14 }}
            />

            <Button label="Anmelden" onPress={handleLogin} loading={loading} style={{ marginTop: 20 }} />

            <TouchableOpacity
              onPress={() => Linking.openURL('https://finclue.de/auth/forgot-password')}
              style={s.forgotBtn}
              activeOpacity={0.7}
              hitSlop={8}
            >
              <Text style={s.forgotText}>Passwort vergessen?</Text>
            </TouchableOpacity>

            <View style={s.flexSpacer} />

            <View style={s.footerRow}>
              <Text style={s.footer}>Noch kein Konto?</Text>
              <TouchableOpacity onPress={() => router.push('/(auth)/signup')} activeOpacity={0.7} hitSlop={10}>
                <Text style={s.footerLink}>Kostenlos registrieren</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.paper.bg },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },

  stage: { backgroundColor: theme.paper.bg },
  stageHead: { paddingHorizontal: 22, marginBottom: 6 },
  stageFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 22, paddingTop: 8, paddingBottom: 34 },
  stageMeta: { fontFamily: theme.family.mono, fontSize: 10.5, letterSpacing: -0.2, color: theme.paper.muted },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  legendMark: { width: 10, height: 3, borderRadius: 1, backgroundColor: theme.paper.text },

  sheet: {
    flexGrow: 1,
    backgroundColor: theme.bg.base,
    borderTopLeftRadius: 26, borderTopRightRadius: 26,
    marginTop: -20,
    paddingHorizontal: 22, paddingTop: 28,
  },
  title: { fontFamily: theme.family.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.9, color: theme.text.primary },
  titleDim: { color: theme.text.tertiary },

  forgotBtn: { alignSelf: 'center', paddingVertical: 14 },
  forgotText: { color: theme.text.secondary, fontSize: 14 },

  flexSpacer: { flexGrow: 1, minHeight: 12 },
  footerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  footer: { color: theme.text.tertiary, fontSize: 14 },
  footerLink: { color: theme.text.primary, fontSize: 14, fontFamily: theme.family.display },
});
