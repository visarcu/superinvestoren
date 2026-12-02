import { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle as SvgCircle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { supabase, checkIsPremium } from '../../lib/auth';
import { theme, type, tabularStyle } from '../../lib/theme';
import StockLogo from '../StockLogo';
import QuarterMark, { QuarterLoader, LoadingBlock } from '../ui/QuarterMark';
import { Card, SectionHeader, Button, EmptyState } from '../ui/Controls';

const BASE_URL = 'https://finclue.de';

type Signal = 'bullish' | 'neutral' | 'bearish';

interface Position {
  ticker: string;
  signal: Signal;
  score: number | null;
  reason: string;
  superInvestorActivity?: string;
  newsHighlight?: string;
}

interface AnalysisResult {
  portfolioScore: number;
  portfolioVerdict: string;
  positions: Position[];
  topInsight: string;
  timestamp: string;
}

interface HoldingInput {
  symbol: string;
  quantity: number;
  value: number;
  gain_loss_percent: number;
  /** Name der Position. Der Server sucht damit Nachrichten und zerlegt ETFs. */
  name?: string;
  isin?: string | null;
}

interface Props {
  holdings: HoldingInput[];
}

const SIGNAL_LABEL: Record<Signal, string> = {
  bullish: 'Positiv', neutral: 'Neutral', bearish: 'Kritisch',
};
const SIGNAL_ICON: Record<Signal, keyof typeof Ionicons.glyphMap> = {
  bullish: 'trending-up', neutral: 'remove', bearish: 'trending-down',
};

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const score = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
};

/**
 * Die Antwort stammt aus einem Sprachmodell und wird vom Server nicht geprüft.
 * Fehlt etwas, darf die Ansicht nicht abstürzen: unvollständige Positionen
 * fallen weg, ohne Gesamtwert gilt die Analyse als fehlgeschlagen.
 */
function normalize(data: any): AnalysisResult | null {
  const portfolioScore = score(data?.portfolioScore);
  if (portfolioScore === null) return null;
  const positions: Position[] = (Array.isArray(data?.positions) ? data.positions : [])
    .filter((p: any) => text(p?.ticker))
    .map((p: any) => ({
      ticker: text(p.ticker).toUpperCase(),
      signal: p.signal === 'bullish' || p.signal === 'bearish' ? p.signal : 'neutral',
      score: score(p.score),
      reason: text(p.reason),
      superInvestorActivity: text(p.superInvestorActivity) || undefined,
      newsHighlight: text(p.newsHighlight) || undefined,
    }));
  return {
    portfolioScore,
    portfolioVerdict: text(data?.portfolioVerdict),
    positions,
    topInsight: text(data?.topInsight),
    timestamp: text(data?.timestamp) || new Date().toISOString(),
  };
}

// Ring um den Gesamtwert. Neutral gehalten: Grün und Rot stehen nur für Gewinn und Verlust.
function ScoreRing({ value, size = 104 }: { value: number; size?: number }) {
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        <SvgCircle cx={size / 2} cy={size / 2} r={radius} stroke={theme.border.default} strokeWidth={stroke} fill="transparent" />
        <SvgCircle
          cx={size / 2} cy={size / 2} r={radius}
          stroke={theme.text.primary}
          strokeWidth={stroke}
          fill="transparent"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </Svg>
      <View style={{ position: 'absolute', alignItems: 'center' }}>
        <Text style={s.ringScore}>{Math.round(value)}</Text>
        <Text style={s.ringOutOf}>von 100</Text>
      </View>
    </View>
  );
}

export default function AIAnalysisView({ holdings }: Props) {
  const [premiumChecked, setPremiumChecked] = useState(false);
  const [isPremium, setIsPremium] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    checkIsPremium().then(p => { setIsPremium(p); setPremiumChecked(true); });
  }, []);

  async function runAnalysis() {
    if (!isPremium) return;
    if (holdings.length === 0) return;

    setLoading(true);
    setError(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.replace('/(auth)/login'); return; }

      const res = await fetch(`${BASE_URL}/api/portfolio/ai-analyse`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ holdings }),
      });

      if (res.status === 429) {
        throw new Error('Du hast das Limit von 5 Analysen in 30 Minuten erreicht. Bitte versuche es später erneut.');
      }
      if (res.status === 403) {
        // Der Server entscheidet über den Premium-Zugang, nicht die App
        setIsPremium(false);
        return;
      }
      if (res.status === 401) {
        throw new Error('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.');
      }
      if (!res.ok) {
        throw new Error('Die Analyse konnte gerade nicht erstellt werden. Bitte versuche es erneut.');
      }

      const result = normalize(await res.json());
      if (!result) throw new Error('Die Analyse kam unvollständig zurück. Bitte versuche es erneut.');
      setAnalysis(result);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e: any) {
      const offline = /network request failed|failed to fetch/i.test(e?.message || '');
      setError(offline ? 'Keine Verbindung. Prüfe dein Netz und versuche es erneut.' : (e.message || 'Die Analyse ist fehlgeschlagen.'));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setLoading(false);
    }
  }

  if (!premiumChecked) {
    return <LoadingBlock compact />;
  }

  // Nur mit Premium. Bewusst ohne Kaufaufruf und ohne Hinweis auf einen Kaufweg (App Store 3.1.1).
  if (!isPremium) {
    return (
      <Card padded>
        <View style={s.gateTag}>
          <Ionicons name="lock-closed-outline" size={12} color={theme.text.tertiary} />
          <Text style={s.eyebrow}>Nur mit Premium</Text>
        </View>
        <Text style={s.cardTitle}>KI-Analyse</Text>
        <Text style={s.cardText}>
          Die KI-Analyse bewertet dein Depot und jede einzelne Position anhand von Kennzahlen, Nachrichten und den Käufen der Superinvestoren.
        </Text>
      </Card>
    );
  }

  if (holdings.length === 0) {
    return (
      <EmptyState
        mark={0}
        title="Noch keine Positionen"
        text="Trag zuerst einen Kauf ein. Danach kannst du dein Depot analysieren lassen."
      />
    );
  }

  // Analyse läuft
  if (loading) {
    return (
      <Card padded style={{ alignItems: 'center', paddingVertical: 36 }}>
        <QuarterLoader size={26} />
        <Text style={[s.cardTitle, { marginTop: 18, textAlign: 'center' }]}>Finclue AI liest dein Depot</Text>
        <Text style={[s.cardText, { textAlign: 'center' }]}>
          Kurse, Nachrichten und die Käufe der Superinvestoren werden zusammengetragen. Das dauert meist 30 bis 60 Sekunden.
        </Text>
      </Card>
    );
  }

  // Vor der ersten Analyse
  if (!analysis) {
    return (
      <Card padded>
        <QuarterMark filled={4} size={22} />
        <Text style={[s.cardTitle, { marginTop: 16 }]}>Depot analysieren lassen</Text>
        <Text style={s.cardText}>
          Finclue AI bewertet {holdings.length === 1 ? 'deine Position' : `deine ${holdings.length} Positionen`}: Kennzahlen, Nachrichten und was die Superinvestoren gerade tun.
        </Text>
        {error ? (
          <View style={s.errorBox}>
            <Text style={s.errorText}>{error}</Text>
          </View>
        ) : null}
        <Button label={error ? 'Erneut versuchen' : 'Analyse starten'} onPress={runAnalysis} style={{ marginTop: 18 }} />
        <Text style={s.hint}>30 bis 60 Sekunden · höchstens 5 Analysen in 30 Minuten</Text>
        {/* Offenlegung vor dem Start: Depotdaten gehen an einen KI-Dienst (App Store 5.1.2) */}
        <Text style={s.disclosure}>
          Mit dem Start gehen Kürzel, Stückzahl und Wert deiner Positionen an OpenAI, auch in die USA. Dein Name und deine E-Mail gehen nicht mit.{' '}
          <Text style={s.disclosureLink} onPress={() => Linking.openURL('https://finclue.de/privacy')}>Datenschutz</Text>
        </Text>
      </Card>
    );
  }

  return (
    <View>
      {/* Gesamtwert */}
      <Card padded style={s.scoreCard}>
        <ScoreRing value={analysis.portfolioScore} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.eyebrow}>Depot-Score</Text>
          {analysis.portfolioVerdict ? <Text style={s.verdict}>{analysis.portfolioVerdict}</Text> : null}
        </View>
      </Card>

      {/* Wichtigste Beobachtung, als Antwortblatt auf Papier */}
      {analysis.topInsight ? (
        <View style={s.paperCard}>
          <View style={s.paperHead}>
            <QuarterMark filled={4} size={14} light />
            <Text style={s.paperTitle}>Wichtigste Beobachtung</Text>
          </View>
          <Text style={s.paperText}>{analysis.topInsight}</Text>
        </View>
      ) : null}

      {/* Positionen */}
      {analysis.positions.length > 0 && (
        <View style={{ marginTop: 26 }}>
          <SectionHeader title="Positionen im Einzelnen" meta={String(analysis.positions.length)} />
          <Card>
            {analysis.positions.map((p, i) => (
              <TouchableOpacity
                key={`${p.ticker}-${i}`}
                style={[s.position, i > 0 && s.rowBorder]}
                onPress={() => router.push(`/stock/${p.ticker}`)}
                activeOpacity={0.7}
              >
                <View style={s.positionHead}>
                  <StockLogo ticker={p.ticker} size={32} borderRadius={8} />
                  <Text style={s.positionTicker} numberOfLines={1}>{p.ticker}</Text>
                  <View style={s.signal}>
                    <Ionicons name={SIGNAL_ICON[p.signal]} size={12} color={theme.text.secondary} />
                    <Text style={s.signalText}>{SIGNAL_LABEL[p.signal]}</Text>
                  </View>
                  {p.score !== null ? <Text style={s.positionScore}>{Math.round(p.score)}/100</Text> : null}
                </View>
                {p.reason ? <Text style={s.positionReason}>{p.reason}</Text> : null}
                {p.superInvestorActivity ? (
                  <View style={s.positionMeta}>
                    <Ionicons name="people-outline" size={13} color={theme.text.tertiary} style={{ marginTop: 2 }} />
                    <Text style={s.positionMetaText}>{p.superInvestorActivity}</Text>
                  </View>
                ) : null}
                {p.newsHighlight ? (
                  <View style={s.positionMeta}>
                    <Ionicons name="newspaper-outline" size={13} color={theme.text.tertiary} style={{ marginTop: 2 }} />
                    <Text style={s.positionMetaText}>{p.newsHighlight}</Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ))}
          </Card>
        </View>
      )}

      <Text style={s.disclaimer}>
        Die Analyse dient nur der Information und ist keine Anlageberatung.
      </Text>

      {error ? (
        <View style={[s.errorBox, { marginTop: 12 }]}>
          <Text style={s.errorText}>{error}</Text>
        </View>
      ) : null}

      <Button label="Erneut analysieren" variant="secondary" icon="refresh" onPress={runAnalysis} style={{ marginTop: 14 }} />

      <Text style={s.timestamp}>
        Stand {new Date(analysis.timestamp).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  eyebrow: { ...type.eyebrow },

  cardTitle: { ...type.h2 },
  cardText: { color: theme.text.secondary, fontSize: 14, lineHeight: 20.5, marginTop: 8 },
  hint: { ...type.meta, textAlign: 'center', marginTop: 12 },
  disclosure: { color: theme.text.tertiary, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 12 },
  disclosureLink: { color: theme.text.secondary, textDecorationLine: 'underline' },

  gateTag: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 12 },

  errorBox: {
    marginTop: 14, paddingHorizontal: 12, paddingVertical: 10,
    borderRadius: 10, borderWidth: 1, borderColor: theme.border.strong,
  },
  errorText: { color: theme.text.primary, fontSize: 13, lineHeight: 18.5 },

  // Gesamtwert
  scoreCard: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  ringScore: { fontFamily: theme.family.display, fontSize: 30, letterSpacing: -1, color: theme.text.primary, fontVariant: ['tabular-nums'] },
  ringOutOf: { ...type.meta, fontSize: 10, marginTop: -1 },
  verdict: { color: theme.text.primary, fontSize: 13.5, lineHeight: 19.5, marginTop: 7 },

  // Antwortblatt
  paperCard: { backgroundColor: theme.paper.bg, borderRadius: 14, padding: 16, marginTop: 8 },
  paperHead: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 },
  paperTitle: { fontFamily: theme.family.display, fontSize: 15, letterSpacing: -0.2, color: theme.paper.text },
  paperText: { color: theme.paper.text, fontSize: 14.5, lineHeight: 21.5 },

  // Positionen
  position: { paddingHorizontal: 14, paddingVertical: 13 },
  positionHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  positionTicker: { flex: 1, color: theme.text.primary, fontSize: 14, fontFamily: theme.family.monoMedium, letterSpacing: -0.2 },
  signal: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    height: 24, paddingHorizontal: 8, borderRadius: 7,
    borderWidth: 1, borderColor: theme.border.default,
  },
  signalText: { color: theme.text.secondary, fontSize: 11.5, fontWeight: theme.weight.medium },
  positionScore: { color: theme.text.primary, fontSize: 12.5, minWidth: 48, textAlign: 'right', ...tabularStyle },
  positionReason: { color: theme.text.secondary, fontSize: 13.5, lineHeight: 19.5, marginTop: 10 },
  positionMeta: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 8 },
  positionMetaText: { flex: 1, color: theme.text.tertiary, fontSize: 12.5, lineHeight: 17.5 },

  disclaimer: { color: theme.text.tertiary, fontSize: 11.5, lineHeight: 16, marginTop: 16, paddingHorizontal: 4 },
  timestamp: { ...type.meta, textAlign: 'center', marginTop: 12 },
});
