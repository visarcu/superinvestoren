import { useState } from 'react';
import {
  View, Text, TouchableOpacity, KeyboardAvoidingView, Platform,
  Alert, StyleSheet, ScrollView, Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FinclueWordmark } from '../../components/FinclueIcon';
import QuarterMark from '../../components/ui/QuarterMark';
import Field from '../../components/ui/Field';
import { Button } from '../../components/ui/Controls';
import { supabase } from '../../lib/auth';
import { theme } from '../../lib/theme';

// Bewusst nur E-Mail/Passwort — kein Google-OAuth wie im Web. Ein
// Drittanbieter-Login würde "Sign in with Apple" verpflichtend machen
// (App Store Guideline 4.8).

const STEPS = [
  'Superinvestoren folgen',
  'Aktien analysieren',
  'Depot im Blick behalten',
];

const BASE_URL = 'https://finclue.de';
const VERIFICATION_TIMEOUT_MS = 12000;

/**
 * Finclues eigene Bestätigungsmail (Website: src/lib/emailVerification.ts).
 * Supabase bestätigt Konten bei der Registrierung selbst und verschickt keine
 * Mail. Die Route verlangt das Token der frischen Sitzung und schreibt nur an
 * die Adresse dieses Kontos. true heißt: Die Mail ist wirklich rausgegangen.
 */
async function sendVerificationMail(accessToken: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFICATION_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE_URL}/api/auth/send-verification`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const body = await res.json().catch(() => null);
    return body?.status === 'sent';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export default function SignupScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [newsletterOptIn, setNewsletterOptIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const insets = useSafeAreaInsets();

  async function handleSignup() {
    // Gleiche Regeln wie der Web-Signup
    if (!email.trim() || !password) {
      Alert.alert('Angaben fehlen', 'Bitte E-Mail und Passwort eingeben.');
      return;
    }
    if (password !== confirmPassword) {
      Alert.alert('Passwort prüfen', 'Die beiden Passwörter stimmen nicht überein.');
      return;
    }
    if (password.length < 6) {
      Alert.alert('Passwort zu kurz', 'Das Passwort braucht mindestens 6 Zeichen.');
      return;
    }
    if (!acceptTerms) {
      Alert.alert('Zustimmung fehlt', 'Bitte akzeptiere die Nutzungsbedingungen.');
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: name.trim(),
            newsletter_opt_in: newsletterOptIn,
          },
        },
      });
      if (error) throw error;

      // Supabase erzwingt die Bestätigung nicht, die Anmeldung geht sofort.
      // Die Bestätigungsmail kommt von Finclue und ist freiwillig. Der Text
      // nennt sie nur, wenn der Server den Versand gemeldet hat.
      const accessToken = data.session?.access_token;
      const mailSent = accessToken ? await sendVerificationMail(accessToken) : false;

      Alert.alert(
        'Konto erstellt',
        mailSent
          ? 'Du kannst dich direkt anmelden. Wir haben dir außerdem eine Bestätigungsmail geschickt.'
          : 'Du kannst dich direkt anmelden. Die Bestätigungsmail konnten wir gerade nicht senden. Du kannst sie später auf finclue.de in deinem Profil anfordern.',
        [{ text: 'Zur Anmeldung', onPress: () => router.replace('/(auth)/login') }],
      );
    } catch (err: any) {
      Alert.alert('Registrierung fehlgeschlagen', err.message || 'Bitte versuche es erneut.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={s.container}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.flex}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
          {/* ── Kopf auf Papier ───────────────────────────── */}
          <View style={[s.head, { paddingTop: insets.top + 14 }]}>
            <View style={s.headRow}>
              <FinclueWordmark size={28} onPaper />
              <TouchableOpacity onPress={() => router.replace('/(auth)/login')} hitSlop={12} activeOpacity={0.7} style={s.closeBtn} accessibilityLabel="Zurück zur Anmeldung">
                <Ionicons name="close" size={20} color={theme.paper.text} />
              </TouchableOpacity>
            </View>
            <View style={s.steps}>
              {STEPS.map((label, i) => (
                <View key={label} style={s.step}>
                  <QuarterMark filled={i + 1} size={14} light />
                  <Text style={s.stepText}>{label}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* ── Formular ─────────────────────────────────── */}
          <View style={[s.sheet, { paddingBottom: insets.bottom + 20 }]}>
            <Text style={s.title}>
              Konto erstellen.{'\n'}
              <Text style={s.titleDim}>Kostenlos starten.</Text>
            </Text>

            <Field
              label="Name"
              placeholder="Dein Name"
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              containerStyle={{ marginTop: 22 }}
            />
            <Field
              label="E-Mail"
              placeholder="name@beispiel.de"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              keyboardType="email-address"
              containerStyle={{ marginTop: 14 }}
            />
            <Field
              label="Passwort"
              placeholder="Mindestens 6 Zeichen"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
              containerStyle={{ marginTop: 14 }}
            />
            <Field
              label="Passwort bestätigen"
              placeholder="Passwort wiederholen"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
              containerStyle={{ marginTop: 14 }}
            />

            <TouchableOpacity style={s.checkRow} onPress={() => setAcceptTerms(v => !v)} activeOpacity={0.7} accessibilityRole="checkbox" accessibilityState={{ checked: acceptTerms }}>
              <View style={[s.checkbox, acceptTerms && s.checkboxOn]}>
                {acceptTerms && <Ionicons name="checkmark" size={14} color={theme.text.inverse} />}
              </View>
              <Text style={s.checkText}>
                Ich akzeptiere die{' '}
                <Text style={s.link} onPress={() => Linking.openURL('https://finclue.de/terms')}>Nutzungsbedingungen</Text>
                {' '}und die{' '}
                <Text style={s.link} onPress={() => Linking.openURL('https://finclue.de/privacy')}>Datenschutzerklärung</Text>.
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.checkRow} onPress={() => setNewsletterOptIn(v => !v)} activeOpacity={0.7} accessibilityRole="checkbox" accessibilityState={{ checked: newsletterOptIn }}>
              <View style={[s.checkbox, newsletterOptIn && s.checkboxOn]}>
                {newsletterOptIn && <Ionicons name="checkmark" size={14} color={theme.text.inverse} />}
              </View>
              <Text style={s.checkText}>Schick mir den Finclue-Newsletter (optional).</Text>
            </TouchableOpacity>

            <Button label="Konto erstellen" onPress={handleSignup} loading={loading} style={{ marginTop: 22 }} />

            <View style={s.footerRow}>
              <Text style={s.footer}>Schon registriert?</Text>
              <TouchableOpacity onPress={() => router.replace('/(auth)/login')} activeOpacity={0.7} hitSlop={10}>
                <Text style={s.footerLink}>Anmelden</Text>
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

  head: { backgroundColor: theme.paper.bg, paddingHorizontal: 22, paddingBottom: 44 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  closeBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: theme.paper.border, alignItems: 'center', justifyContent: 'center' },
  steps: { marginTop: 22, gap: 10 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepText: { color: theme.paper.secondary, fontSize: 15 },

  sheet: {
    flexGrow: 1,
    backgroundColor: theme.bg.base,
    borderTopLeftRadius: 26, borderTopRightRadius: 26,
    marginTop: -20,
    paddingHorizontal: 22, paddingTop: 28,
  },
  title: { fontFamily: theme.family.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.9, color: theme.text.primary },
  titleDim: { color: theme.text.tertiary },

  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 16 },
  checkbox: {
    width: 22, height: 22, borderRadius: 7, marginTop: 0,
    borderWidth: 1, borderColor: theme.border.strong, backgroundColor: theme.bg.card,
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: theme.text.primary, borderColor: theme.text.primary },
  checkText: { color: theme.text.secondary, fontSize: 13.5, lineHeight: 20, flex: 1 },
  link: { color: theme.text.primary, textDecorationLine: 'underline' },

  footerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: 22, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  footer: { color: theme.text.tertiary, fontSize: 14 },
  footerLink: { color: theme.text.primary, fontSize: 14, fontFamily: theme.family.display },
});
