import { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { supabase, hasPremiumAccess } from '../../lib/auth';
import SideDrawer, { DrawerButton } from '../../components/SideDrawer';
import Field from '../../components/ui/Field';
import { Card, SectionHeader, Button } from '../../components/ui/Controls';
import { LoadingBlock } from '../../components/ui/QuarterMark';
import { theme, type } from '../../lib/theme';

interface Profile {
  first_name: string | null;
  last_name: string | null;
  is_premium: boolean;
  subscription_status: string | null;
  subscription_end_date: string | null;
  email_verified: boolean;
}

export default function ProfileScreen() {
  const [showDrawer, setShowDrawer] = useState(false);
  const [email, setEmail] = useState('');
  const [emailConfirmed, setEmailConfirmed] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => { loadProfile(); }, []);

  async function loadProfile() {
    try {
      setLoadFailed(false);
      // Die Sitzung liegt auf dem Gerät. getUser() fragt dagegen den Server und
      // liefert ohne Netz keinen Nutzer: dann landete man auf der Anmeldung.
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/(auth)/login'); return; }
      setEmail(session.user.email || '');
      // Maßgeblich ist die Anmeldung selbst. Das Feld profiles.email_verified wird
      // nicht gepflegt und stand bei fast allen bestätigten Konten auf "nein".
      setEmailConfirmed(!!session.user.email_confirmed_at);

      const { data, error } = await supabase
        .from('profiles')
        .select('first_name, last_name, is_premium, subscription_status, subscription_end_date, email_verified')
        .eq('user_id', session.user.id)
        .maybeSingle();
      if (error) throw error;

      if (data) {
        setProfile(data);
        setFirstName(data.first_name || '');
        setLastName(data.last_name || '');
      }
    } catch (e) {
      console.error(e);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  async function saveProfile() {
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/(auth)/login'); return; }
      const first = firstName.trim() || null;
      const last = lastName.trim() || null;

      // Die App darf in profiles nur first_name, last_name, tour_completed und
      // updated_at ändern. Ein upsert setzt im Konfliktfall auch user_id und
      // wird deshalb von der Datenbank abgelehnt. Also erst ändern und nur
      // anlegen, wenn es die Zeile noch nicht gibt.
      const { data: updated, error: updateError } = await supabase
        .from('profiles')
        .update({ first_name: first, last_name: last, updated_at: new Date().toISOString() })
        .eq('user_id', session.user.id)
        .select('user_id');
      if (updateError) throw updateError;

      if (!updated?.length) {
        const { error: insertError } = await supabase
          .from('profiles')
          .insert({ user_id: session.user.id, first_name: first, last_name: last });
        if (insertError) throw insertError;
        await loadProfile();
      } else {
        setProfile(p => (p ? { ...p, first_name: first, last_name: last } : p));
      }
      setFirstName(first || '');
      setLastName(last || '');
      setEditMode(false);
    } catch (e) {
      console.error(e);
      Alert.alert('Nicht gespeichert', 'Dein Name konnte nicht gespeichert werden. Bitte versuche es erneut.');
    } finally {
      setSaving(false);
    }
  }

  function cancelEdit() {
    setFirstName(profile?.first_name || '');
    setLastName(profile?.last_name || '');
    setEditMode(false);
  }

  async function deleteAccount() {
    setDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Du bist nicht angemeldet.');

      const res = await fetch('https://finclue.de/api/account/delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(res.status === 401
          ? 'Deine Anmeldung ist abgelaufen. Melde dich neu an und versuche es erneut.'
          : (body.error || 'Das Löschen ist fehlgeschlagen.'));
      }

      await supabase.auth.signOut();
      router.replace('/(auth)/login');
    } catch (e: any) {
      Alert.alert('Konto nicht gelöscht', e.message || 'Dein Konto konnte nicht gelöscht werden.');
    } finally {
      setDeleting(false);
    }
  }

  function handleDeleteAccount() {
    Alert.alert(
      'Konto löschen',
      'Dein Konto und alle zugehörigen Daten werden dauerhaft gelöscht: Depots, Transaktionen, Watchlist und Einstellungen. Das lässt sich nicht rückgängig machen.',
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Weiter',
          style: 'destructive',
          onPress: () => Alert.alert(
            'Wirklich löschen?',
            isPremium
              ? 'Dein laufendes Premium-Abo wird gekündigt und nicht erstattet.'
              : 'Letzte Bestätigung: Die Daten sind danach unwiderruflich weg.',
            [
              { text: 'Abbrechen', style: 'cancel' },
              { text: 'Endgültig löschen', style: 'destructive', onPress: deleteAccount },
            ],
          ),
        },
      ],
    );
  }

  function handleSignOut() {
    Alert.alert('Abmelden', 'Möchtest du dich wirklich abmelden?', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Abmelden', style: 'destructive',
        onPress: async () => {
          await supabase.auth.signOut();
          router.replace('/(auth)/login');
        },
      },
    ]);
  }

  const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');
  const isPremium = hasPremiumAccess(profile);

  // Das Enddatum nur zeigen, solange es in der Zukunft liegt
  const endDate = profile?.subscription_end_date ? new Date(profile.subscription_end_date) : null;
  const endLabel = isPremium && endDate && !Number.isNaN(endDate.getTime()) && endDate.getTime() > Date.now()
    ? endDate.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : null;
  const endsForGood = profile?.subscription_status === 'canceled';

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* ── Kopf ────────────────────────────────────── */}
        <View style={s.topBar}>
          <DrawerButton onPress={() => setShowDrawer(true)} />
        </View>
        <View style={s.hello}>
          <Text style={s.helloTitle}>Profil</Text>
          {email ? <Text style={s.helloMeta} numberOfLines={1}>{email}</Text> : null}
        </View>

        {/* Nur die Angaben aus dem Profil warten auf das Laden. Abmelden und
            Konto löschen stehen darunter immer bereit. */}
        {loading ? (
          <LoadingBlock compact />
        ) : (
          <>
            {loadFailed && (
              <View style={s.section}>
                <Card padded>
                  <Text style={s.noticeText}>Dein Profil konnte gerade nicht geladen werden.</Text>
                  <Button
                    label="Erneut versuchen"
                    variant="secondary"
                    small
                    onPress={() => { setLoading(true); loadProfile(); }}
                    style={{ marginTop: 12, alignSelf: 'flex-start' }}
                  />
                </Card>
              </View>
            )}

            {/* ── Konto ───────────────────────────── */}
            <View style={s.section}>
              <SectionHeader title="Konto" />
              <Card>
                {editMode ? (
                  <View style={s.editBox}>
                    <Field
                      label="Vorname"
                      value={firstName}
                      onChangeText={setFirstName}
                      placeholder="Dein Vorname"
                      autoComplete="given-name"
                      textContentType="givenName"
                      autoCapitalize="words"
                      returnKeyType="next"
                      maxLength={60}
                    />
                    <Field
                      label="Nachname"
                      value={lastName}
                      onChangeText={setLastName}
                      placeholder="Dein Nachname"
                      autoComplete="family-name"
                      textContentType="familyName"
                      autoCapitalize="words"
                      returnKeyType="done"
                      onSubmitEditing={saveProfile}
                      maxLength={60}
                      containerStyle={{ marginTop: 14 }}
                    />
                    <View style={s.editActions}>
                      <Button label="Abbrechen" variant="secondary" onPress={cancelEdit} disabled={saving} style={{ flex: 1 }} />
                      <Button label="Speichern" onPress={saveProfile} loading={saving} style={{ flex: 1 }} />
                    </View>
                  </View>
                ) : (
                  <Row
                    first
                    icon="person-outline"
                    label="Name"
                    value={loadFailed ? '–' : (fullName || 'Nicht hinterlegt')}
                    action="Ändern"
                    onPress={loadFailed ? undefined : () => setEditMode(true)}
                  />
                )}
                <Row icon="mail-outline" label="E-Mail" value={email} mono />
                {!loadFailed && (
                  <Row
                    icon="shield-checkmark-outline"
                    label="E-Mail bestätigt"
                    value={emailConfirmed ? 'Ja' : 'Ausstehend'}
                    valueColor={emailConfirmed ? undefined : theme.accent.warning}
                  />
                )}
                <Row
                  icon="lock-closed-outline"
                  label="Passwort ändern"
                  external
                  onPress={() => Linking.openURL('https://finclue.de/auth/forgot-password')}
                />
              </Card>
            </View>

            {/* ── Tarif ───────────────────────────────
                Nur Anzeige. Kein Kaufaufruf und kein Hinweis auf einen Kaufweg
                (App Store 3.1.1). Abos aus dem Web bleiben gültig (3.1.3(b)). */}
            {!loadFailed && (
              <View style={s.section}>
                <SectionHeader title="Tarif" />
                <Card>
                  <Row first icon="layers-outline" label="Dein Tarif" value={isPremium ? 'Premium' : 'Kostenlos'} />
                  {endLabel ? (
                    <Row icon="calendar-outline" label={endsForGood ? 'Endet am' : 'Laufzeit bis'} value={endLabel} mono />
                  ) : null}
                </Card>
              </View>
            )}
          </>
        )}

        {/* ── App ─────────────────────────────── */}
        <View style={s.section}>
          <SectionHeader title="App" />
          <Card>
            <Row first icon="notifications-outline" label="Benachrichtigungen" onPress={() => router.push('/notification-settings')} />
            <Row icon="document-text-outline" label="Datenschutz" external onPress={() => Linking.openURL('https://finclue.de/privacy')} />
            <Row icon="information-circle-outline" label="Impressum" external onPress={() => Linking.openURL('https://finclue.de/impressum')} />
          </Card>
        </View>

        {/* ── Abmelden ────────────────────────── */}
        <View style={s.section}>
          <Button label="Abmelden" variant="secondary" icon="log-out-outline" onPress={handleSignOut} />
        </View>

        {/* ── Konto löschen (Pflicht: App Store 5.1.1(v), DSGVO Art. 17) ── */}
        <View style={s.section}>
          <SectionHeader title="Konto löschen" />
          <Card padded>
            <Text style={s.noticeText}>
              Löscht dein Konto mit allen Depots, Transaktionen, Watchlists und Einstellungen. Das lässt sich nicht rückgängig machen.
            </Text>
            <Button
              label="Konto löschen"
              variant="danger"
              icon="trash-outline"
              onPress={handleDeleteAccount}
              loading={deleting}
              style={{ marginTop: 14 }}
            />
          </Card>
        </View>

        <View style={{ height: 32 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ── Zeile in einer Karte ─────────────────────────────────
function Row({
  icon, label, value, valueColor, mono, onPress, action, external, first,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value?: string;
  valueColor?: string;
  /** Wert in JetBrains Mono (Datum, E-Mail-Adresse) */
  mono?: boolean;
  onPress?: () => void;
  /** Text der Aktion rechts, z. B. "Ändern" */
  action?: string;
  /** Öffnet eine Webseite außerhalb der App */
  external?: boolean;
  first?: boolean;
}) {
  const content = (
    <View style={[s.row, !first && s.rowBorder]}>
      <Ionicons name={icon} size={17} color={theme.text.tertiary} />
      <Text style={s.rowLabel} numberOfLines={1}>{label}</Text>
      {value ? (
        <Text style={[s.rowValue, mono && s.rowValueMono, valueColor ? { color: valueColor } : null]} numberOfLines={1}>
          {value}
        </Text>
      ) : (
        <View style={{ flex: 1 }} />
      )}
      {action && onPress ? <Text style={s.rowAction}>{action}</Text> : null}
      {onPress && !action ? (
        <Ionicons name={external ? 'open-outline' : 'arrow-forward'} size={14} color={theme.text.muted} />
      ) : null}
    </View>
  );
  if (onPress) {
    return <TouchableOpacity onPress={onPress} activeOpacity={0.6} accessibilityRole="button">{content}</TouchableOpacity>;
  }
  return content;
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm },
  hello: { paddingHorizontal: theme.space.xl, paddingTop: 18, paddingBottom: 22 },
  helloTitle: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.text.primary },
  helloMeta: { ...type.meta, fontSize: 11.5, marginTop: 10 },

  section: { paddingHorizontal: theme.space.lg, marginBottom: 26 },
  noticeText: { color: theme.text.secondary, fontSize: 13.5, lineHeight: 20 },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 50, paddingVertical: 12 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  rowLabel: { color: theme.text.primary, fontSize: 14.5, flexShrink: 0 },
  rowValue: { flex: 1, textAlign: 'right', color: theme.text.secondary, fontSize: 13.5 },
  rowValueMono: { fontFamily: theme.family.mono, fontSize: 12, letterSpacing: -0.2 },
  rowAction: { color: theme.text.primary, fontSize: 13, fontFamily: theme.family.display, letterSpacing: -0.1 },

  editBox: { padding: 14 },
  editActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
