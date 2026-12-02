import { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, Switch, StyleSheet, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { supabase } from '../lib/auth';
import { useInvestorDirectory, investorDisplayName } from '../lib/investors';
import { Card, SectionHeader, Segmented, Chip } from '../components/ui/Controls';
import { LoadingBlock } from '../components/ui/QuarterMark';
import { theme, type } from '../lib/theme';

interface NotifSettings {
  watchlist_enabled: boolean;
  watchlist_threshold_percent: number;
  earnings_enabled: boolean;
  earnings_days_before: number;
  earnings_email_enabled: boolean;
  email_frequency: 'immediate' | 'daily' | 'weekly';
  filings_enabled: boolean;
  preferred_investors: string[];
  analyst_ratings_enabled: boolean;
}

const DEFAULTS: NotifSettings = {
  watchlist_enabled: true,
  watchlist_threshold_percent: 10,
  earnings_enabled: true,
  earnings_days_before: 3,
  earnings_email_enabled: false,
  email_frequency: 'immediate',
  filings_enabled: true,
  preferred_investors: [],
  analyst_ratings_enabled: true,
};

// Auswahl für die 13F-Meldungen. Der angezeigte Name kommt aus dem
// Investoren-Verzeichnis des Servers, der Name hier ist nur die Ausweiche.
const TOP_INVESTORS: { slug: string; name: string }[] = [
  { slug: 'buffett', name: 'Warren Buffett' },
  { slug: 'ackman', name: 'Bill Ackman' },
  { slug: 'burry', name: 'Michael Burry' },
  { slug: 'dalio', name: 'Ray Dalio' },
  { slug: 'soros', name: 'George Soros' },
  { slug: 'druckenmiller', name: 'Stanley Druckenmiller' },
  { slug: 'marks', name: 'Howard Marks' },
  { slug: 'einhorn', name: 'David Einhorn' },
  { slug: 'klarman', name: 'Seth Klarman' },
  { slug: 'icahn', name: 'Carl Icahn' },
  { slug: 'coleman', name: 'Chase Coleman' },
  { slug: 'tepper', name: 'David Tepper' },
  { slug: 'greenblatt', name: 'Joel Greenblatt' },
  { slug: 'pabrai', name: 'Mohnish Pabrai' },
  { slug: 'gates', name: 'Bill Gates Foundation' },
  { slug: 'fisher', name: 'Ken Fisher' },
  { slug: 'tangen', name: 'Nicolai Tangen' },
  { slug: 'loeb', name: 'Daniel Loeb' },
  { slug: 'peltz', name: 'Nelson Peltz' },
  { slug: 'russo', name: 'Thomas Russo' },
];

const THRESHOLDS = [5, 10, 15, 20, 25];
const DAYS_BEFORE = [1, 2, 3, 5, 7];
const FREQUENCIES: { key: NotifSettings['email_frequency']; label: string }[] = [
  { key: 'immediate', label: 'Sofort' },
  { key: 'daily', label: 'Täglich' },
  { key: 'weekly', label: 'Wöchentlich' },
];

export default function NotificationSettingsScreen() {
  const [settings, setSettings] = useState<NotifSettings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Letzter Stand unabhängig vom nächsten Render: zwei schnelle Wechsel
  // hintereinander dürfen sich nicht gegenseitig überschreiben.
  const latest = useRef<NotifSettings>(DEFAULTS);
  const investorDir = useInvestorDirectory();

  useEffect(() => { loadSettings(); }, []);

  function apply(next: NotifSettings) {
    latest.current = next;
    setSettings(next);
  }

  async function loadSettings() {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data, error } = await supabase
        .from('notification_settings')
        .select('*')
        .eq('user_id', session.user.id)
        .maybeSingle();
      if (error) throw error;

      if (data) {
        apply({
          watchlist_enabled: data.watchlist_enabled ?? DEFAULTS.watchlist_enabled,
          watchlist_threshold_percent: data.watchlist_threshold_percent ?? DEFAULTS.watchlist_threshold_percent,
          earnings_enabled: data.earnings_enabled ?? DEFAULTS.earnings_enabled,
          earnings_days_before: data.earnings_days_before ?? DEFAULTS.earnings_days_before,
          earnings_email_enabled: data.earnings_email_enabled ?? DEFAULTS.earnings_email_enabled,
          email_frequency: data.email_frequency ?? DEFAULTS.email_frequency,
          filings_enabled: data.filings_enabled ?? DEFAULTS.filings_enabled,
          preferred_investors: data.preferred_investors ?? DEFAULTS.preferred_investors,
          analyst_ratings_enabled: data.analyst_ratings_enabled ?? DEFAULTS.analyst_ratings_enabled,
        });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  async function save(updated: NotifSettings) {
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Nicht angemeldet');

      // supabase-js wirft bei einem Fehler nicht, es gibt ihn zurück. Ohne diese
      // Prüfung sah ein abgelehntes Speichern wie ein gelungenes aus.
      const { error } = await supabase.from('notification_settings').upsert({
        user_id: session.user.id,
        ...updated,
      }, { onConflict: 'user_id' });
      if (error) throw error;
    } catch (e) {
      console.error(e);
      Alert.alert('Nicht gespeichert', 'Deine Einstellungen konnten nicht gespeichert werden. Bitte versuche es erneut.');
      // Anzeige wieder auf den gespeicherten Stand bringen
      loadSettings();
    } finally {
      setSaving(false);
    }
  }

  function update<K extends keyof NotifSettings>(key: K, value: NotifSettings[K]) {
    const updated = { ...latest.current, [key]: value };
    apply(updated);
    save(updated);
  }

  function toggleInvestor(slug: string) {
    const current = latest.current.preferred_investors;
    update('preferred_investors', current.includes(slug) ? current.filter(x => x !== slug) : [...current, slug]);
  }

  // Investoren, denen man auf ihrer Seite folgt, stehen in derselben Liste.
  // Sie erscheinen hier mit, damit man sie auch wieder abwählen kann.
  const investorOptions = [
    ...TOP_INVESTORS,
    ...settings.preferred_investors
      .filter(slug => !TOP_INVESTORS.some(t => t.slug === slug))
      .map(slug => ({ slug, name: '' })),
  ];

  return (
    <SafeAreaView style={s.container} edges={['bottom']}>
      <Stack.Screen options={{ title: 'Benachrichtigungen' }} />

      {loading ? (
        <LoadingBlock />
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.content}>
          <View style={s.intro}>
            <Text style={s.introText}>
              Lege fest, worüber dich Finclue auf dem Handy informiert. Die Einstellungen gelten auch auf finclue.de.
            </Text>
            <Text style={s.introMeta}>{saving ? 'Wird gespeichert …' : 'Änderungen werden sofort gespeichert'}</Text>
          </View>

          {/* ── Kursrückgänge ─────────────────────── */}
          <View style={s.section}>
            <SectionHeader title="Kursrückgänge in der Watchlist" />
            <Card>
              <SwitchRow
                label="Kursrückgang melden"
                sub="Wenn eine Aktie deiner Watchlist unter die Schwelle fällt"
                value={settings.watchlist_enabled}
                onValueChange={v => update('watchlist_enabled', v)}
              />
              {settings.watchlist_enabled && (
                <View style={s.optionBlock}>
                  <Text style={s.optionLabel}>Abstand zum 52-Wochen-Hoch</Text>
                  <Segmented
                    mono
                    stretch
                    options={THRESHOLDS.map(pct => ({ key: String(pct), label: `${pct} %` }))}
                    value={String(settings.watchlist_threshold_percent)}
                    onChange={key => update('watchlist_threshold_percent', Number(key))}
                  />
                </View>
              )}
            </Card>
          </View>

          {/* ── Quartalszahlen ────────────────────── */}
          <View style={s.section}>
            <SectionHeader title="Quartalszahlen" />
            <Card>
              <SwitchRow
                label="An Quartalszahlen erinnern"
                sub="Vor anstehenden Terminen"
                value={settings.earnings_enabled}
                onValueChange={v => update('earnings_enabled', v)}
              />
              {settings.earnings_enabled && (
                <View style={s.optionBlock}>
                  <Text style={s.optionLabel}>Tage vor dem Termin</Text>
                  <Segmented
                    mono
                    stretch
                    options={DAYS_BEFORE.map(d => ({ key: String(d), label: String(d) }))}
                    value={String(settings.earnings_days_before)}
                    onChange={key => update('earnings_days_before', Number(key))}
                  />
                </View>
              )}
            </Card>
          </View>

          {/* ── Analysten ─────────────────────────── */}
          <View style={s.section}>
            <SectionHeader title="Analysten" />
            <Card>
              <SwitchRow
                label="Hoch- und Herabstufungen"
                sub="Neu aufgenommene Bewertungen werden nicht gemeldet"
                value={settings.analyst_ratings_enabled}
                onValueChange={v => update('analyst_ratings_enabled', v)}
              />
            </Card>
          </View>

          {/* ── Superinvestoren ───────────────────── */}
          <View style={s.section}>
            <SectionHeader
              title="Superinvestoren"
              meta={settings.filings_enabled && settings.preferred_investors.length > 0 ? `${settings.preferred_investors.length} gewählt` : undefined}
            />
            <Card>
              <SwitchRow
                label="Neue 13F-Meldungen"
                sub="Wenn ein Superinvestor sein Depot verändert hat"
                value={settings.filings_enabled}
                onValueChange={v => update('filings_enabled', v)}
              />
              {settings.filings_enabled && (
                <View style={s.optionBlock}>
                  <Text style={s.optionLabel}>Von diesen Investoren</Text>
                  <View style={s.chipWrap}>
                    {investorOptions.map(inv => {
                      const selected = settings.preferred_investors.includes(inv.slug);
                      return (
                        <Chip
                          key={inv.slug}
                          label={investorDisplayName(investorDir, inv.slug, inv.name)}
                          active={selected}
                          icon={selected ? 'checkmark' : undefined}
                          onPress={() => toggleInvestor(inv.slug)}
                        />
                      );
                    })}
                  </View>
                  {settings.preferred_investors.length === 0 && (
                    <Text style={s.optionHint}>
                      Noch niemand gewählt. Ohne Auswahl bekommst du keine Meldungen.
                    </Text>
                  )}
                </View>
              )}
            </Card>
          </View>

          {/* ── E-Mail ────────────────────────────── */}
          <View style={s.section}>
            <SectionHeader title="E-Mail" />
            <Card>
              <SwitchRow
                label="Quartalszahlen per E-Mail"
                sub="Zusammenfassung nach den Zahlen"
                value={settings.earnings_email_enabled}
                onValueChange={v => update('earnings_email_enabled', v)}
              />
              <View style={s.optionBlock}>
                <Text style={s.optionLabel}>Häufigkeit der E-Mails</Text>
                <Segmented
                  stretch
                  options={FREQUENCIES}
                  value={settings.email_frequency}
                  onChange={key => update('email_frequency', key)}
                />
              </View>
            </Card>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function SwitchRow({ label, sub, value, onValueChange }: { label: string; sub?: string; value: boolean; onValueChange: (v: boolean) => void }) {
  return (
    <View style={s.row}>
      <View style={s.rowText}>
        <Text style={s.rowLabel}>{label}</Text>
        {sub ? <Text style={s.rowSub}>{sub}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: theme.border.strong, true: theme.text.primary }}
        thumbColor={value ? theme.bg.base : theme.text.secondary}
        ios_backgroundColor={theme.border.strong}
        accessibilityLabel={label}
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  content: { paddingHorizontal: theme.space.lg, paddingTop: theme.space.lg, paddingBottom: 40 },

  intro: { paddingHorizontal: 4, marginBottom: 24 },
  introText: { color: theme.text.secondary, fontSize: 14, lineHeight: 20.5 },
  introMeta: { ...type.meta, marginTop: 8 },

  section: { marginBottom: 26 },

  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 13 },
  rowText: { flex: 1, minWidth: 0 },
  rowLabel: { color: theme.text.primary, fontSize: 14.5, fontWeight: theme.weight.medium },
  rowSub: { color: theme.text.tertiary, fontSize: 12.5, lineHeight: 17, marginTop: 2 },

  optionBlock: {
    paddingHorizontal: 14, paddingTop: 13, paddingBottom: 14,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default,
  },
  optionLabel: { color: theme.text.secondary, fontSize: 12.5, fontWeight: theme.weight.medium, marginBottom: 9 },
  optionHint: { color: theme.text.tertiary, fontSize: 12.5, lineHeight: 17, marginTop: 10 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
