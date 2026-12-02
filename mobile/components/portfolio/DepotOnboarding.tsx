// mobile/components/portfolio/DepotOnboarding.tsx
// Einstieg im Depot-Reiter, solange es noch kein Depot gibt. Angelehnt an den
// Einstieg von finclue.de/depot: helle Fläche, kurze Überschrift, drei Schritte.
// Das Depot legt man hier selbst an, es wird keins automatisch erzeugt.
import { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme, type } from '../../lib/theme';
import { BROKER_CONFIGS, BrokerType } from '../../lib/brokerConfig';
import SideDrawer, { DrawerButton } from '../SideDrawer';
import QuarterMark from '../ui/QuarterMark';
import { Card, SectionHeader, Button } from '../ui/Controls';

const QUICK_BROKERS: BrokerType[] = [
  'trade_republic',
  'scalable_capital',
  'finanzen_zero',
  'flatex',
  'ing',
  'trading212',
];

const STEPS = [
  { title: 'Depot anlegen', text: 'Broker wählen und einen Namen vergeben. Das dauert keine Minute.' },
  { title: 'Käufe eintragen', text: 'Trag deine Käufe ein. Depots, die du auf finclue.de importierst, erscheinen hier von selbst.' },
  { title: 'Depot verstehen', text: 'Wert, Rendite, Aufteilung und Dividenden an einem Ort.' },
];

function openNewDepot(broker?: BrokerType) {
  router.push(broker ? `/depots/neu?broker=${broker}` : '/depots/neu');
}

export default function DepotOnboarding() {
  const [showDrawer, setShowDrawer] = useState(false);

  return (
    <ScrollView style={s.container} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />

      <View style={s.topBar}>
        <DrawerButton onPress={() => setShowDrawer(true)} />
      </View>

      {/* ── Einstieg auf Papier ─────────────────────── */}
      <View style={s.paper}>
        <View style={s.paperTag}>
          <QuarterMark filled={3} size={14} light />
          <Text style={s.paperTagText}>Finclue Depot</Text>
        </View>
        <Text style={s.title}>
          Dein Depot.{'\n'}
          <Text style={s.titleDim}>Auf einen Blick.</Text>
        </Text>
        <Text style={s.lead}>
          Leg dein erstes Depot an und sieh, was drinsteckt: Wert, Rendite und Dividenden deiner Positionen.
        </Text>
        <Button label="Depot anlegen" icon="add" onPaper onPress={() => openNewDepot()} style={{ marginTop: 20 }} />
        <Button label="Ohne Broker starten" variant="secondary" onPaper onPress={() => openNewDepot('manual')} style={{ marginTop: 10 }} />
      </View>

      {/* ── Drei Schritte ───────────────────────────── */}
      <View style={s.section}>
        <SectionHeader title="So geht es los" />
        <Card>
          {STEPS.map((step, index) => (
            <View key={step.title} style={[s.stepRow, index > 0 && s.rowBorder]}>
              <View style={s.stepMark}>
                <QuarterMark filled={index + 1} size={16} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.stepTitle}>{step.title}</Text>
                <Text style={s.stepText}>{step.text}</Text>
              </View>
            </View>
          ))}
        </Card>
      </View>

      {/* ── Broker direkt wählen ────────────────────── */}
      <View style={s.section}>
        <SectionHeader title="Bei welchem Broker bist du?" />
        <Card>
          {QUICK_BROKERS.map((id, index) => {
            const cfg = BROKER_CONFIGS.find(b => b.id === id)!;
            return (
              <TouchableOpacity
                key={id}
                style={[s.brokerRow, index > 0 && s.rowBorder]}
                activeOpacity={0.7}
                onPress={() => openNewDepot(id)}
              >
                <View style={[s.brokerTile, { backgroundColor: cfg.color }]}>
                  <Ionicons name={cfg.ionIcon as any} size={15} color={theme.text.primary} />
                </View>
                <Text style={s.brokerName} numberOfLines={1}>{cfg.displayName}</Text>
                <Ionicons name="arrow-forward" size={14} color={theme.text.muted} />
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity style={[s.brokerRow, s.rowBorder]} activeOpacity={0.7} onPress={() => openNewDepot()}>
            <View style={[s.brokerTile, s.brokerTileNeutral]}>
              <Ionicons name="ellipsis-horizontal" size={15} color={theme.text.secondary} />
            </View>
            <Text style={s.brokerName} numberOfLines={1}>Anderen Broker wählen</Text>
            <Ionicons name="arrow-forward" size={14} color={theme.text.muted} />
          </TouchableOpacity>
        </Card>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },
  content: { paddingBottom: 40 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm },

  paper: {
    backgroundColor: theme.paper.bg, borderRadius: 14,
    marginHorizontal: theme.space.lg, marginTop: 16, marginBottom: 28,
    paddingHorizontal: 18, paddingTop: 18, paddingBottom: 18,
  },
  paperTag: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  paperTagText: { color: theme.paper.secondary, fontSize: 13.5, fontWeight: theme.weight.medium },
  title: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.paper.text, marginTop: 18 },
  titleDim: { color: theme.paper.muted },
  lead: { color: theme.paper.secondary, fontSize: 14.5, lineHeight: 21.5, marginTop: 12 },

  section: { paddingHorizontal: theme.space.lg, marginBottom: 26 },

  stepRow: { flexDirection: 'row', gap: 14, paddingHorizontal: 14, paddingVertical: 14 },
  stepMark: { paddingTop: 2 },
  stepTitle: { ...type.h3 },
  stepText: { color: theme.text.secondary, fontSize: 13.5, lineHeight: 19.5, marginTop: 3 },

  brokerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  brokerTile: {
    width: 30, height: 30, borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border.strong,
    alignItems: 'center', justifyContent: 'center',
  },
  brokerTileNeutral: { backgroundColor: theme.bg.cardHover },
  brokerName: { flex: 1, color: theme.text.primary, fontSize: 14.5, fontWeight: theme.weight.medium },
});
