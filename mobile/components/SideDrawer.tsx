import { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  Modal, Pressable, Animated, Dimensions, ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/auth';
import { theme, type } from '../lib/theme';
import { useAiAccess } from '../lib/finclueAi';
import { FinclueWordmark } from './FinclueIcon';

const SCREEN_W = Dimensions.get('window').width;
const DRAWER_W = Math.min(SCREEN_W * 0.82, 330);

// Diese Ziele haben keinen eigenen Reiter und sind sonst nirgends erreichbar.
const GROUPS: { title: string; items: { label: string; icon: keyof typeof Ionicons.glyphMap; route: string }[] }[] = [
  {
    title: 'Werkzeuge',
    items: [
      { label: 'Watchlist', icon: 'bookmark-outline', route: '/(tabs)/watchlist' },
      { label: 'Screener', icon: 'funnel-outline', route: '/(tabs)/screener' },
      { label: 'Kalender', icon: 'calendar-outline', route: '/(tabs)/calendar' },
      { label: 'Finclue AI', icon: 'sparkles-outline', route: '/(tabs)/ai' },
    ],
  },
  {
    title: 'Konto',
    items: [
      { label: 'Benachrichtigungen', icon: 'notifications-outline', route: '/notifications-center' },
      { label: 'Profil und Einstellungen', icon: 'person-outline', route: '/(tabs)/profile' },
    ],
  },
];

interface Props {
  visible: boolean;
  onClose: () => void;
}

/**
 * Seitenmenü mit allen Zielen ohne eigenen Reiter. Lag früher nur im Dashboard,
 * wodurch Watchlist, Screener, AI, Kalender und Profil aus den übrigen Tabs
 * unerreichbar waren.
 */
export default function SideDrawer({ visible, onClose }: Props) {
  const slideAnim = useRef(new Animated.Value(-DRAWER_W)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const [email, setEmail] = useState('');
  const insets = useSafeAreaInsets();
  // Finclue AI erscheint nur, wenn das Konto sie nutzen darf (solange sie nicht für alle offen ist)
  const aiAccess = useAiAccess();

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email || '');
    });
  }, []);

  useEffect(() => {
    Animated.parallel([
      Animated.spring(slideAnim, {
        toValue: visible ? 0 : -DRAWER_W,
        useNativeDriver: true,
        damping: 24,
        stiffness: 240,
      }),
      Animated.timing(fade, { toValue: visible ? 1 : 0, duration: 180, useNativeDriver: true }),
    ]).start();
  }, [visible]);

  function navigate(route: string) {
    onClose();
    setTimeout(() => router.push(route as any), 180);
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[d.backdrop, { opacity: fade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Menü schließen" />
      </Animated.View>
      <Animated.View style={[d.drawer, { transform: [{ translateX: slideAnim }], paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14 }]}>
        <View style={d.head}>
          <FinclueWordmark size={28} />
          <TouchableOpacity onPress={onClose} hitSlop={12} style={d.closeBtn} accessibilityLabel="Menü schließen">
            <Ionicons name="close" size={19} color={theme.text.secondary} />
          </TouchableOpacity>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 8 }}>
          {GROUPS.map(group => (
            <View key={group.title} style={d.group}>
              <Text style={d.groupTitle}>{group.title}</Text>
              {group.items.filter(item => item.route !== '/(tabs)/ai' || aiAccess === true).map(item => (
                <TouchableOpacity key={item.route} style={d.item} onPress={() => navigate(item.route)} activeOpacity={0.6}>
                  <Ionicons name={item.icon} size={20} color={theme.text.secondary} />
                  <Text style={d.itemLabel}>{item.label}</Text>
                  <Ionicons name="arrow-forward" size={14} color={theme.text.muted} />
                </TouchableOpacity>
              ))}
            </View>
          ))}
        </ScrollView>

        {email ? (
          <View style={d.foot}>
            <Text style={d.footLabel}>Angemeldet als</Text>
            <Text style={d.footMail} numberOfLines={1}>{email}</Text>
          </View>
        ) : null}
      </Animated.View>
    </Modal>
  );
}

/** Menü-Button für die Screen-Header, damit alle Tabs gleich aussehen. */
export function DrawerButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity style={d.menuBtn} onPress={onPress} activeOpacity={0.8} hitSlop={8} accessibilityRole="button" accessibilityLabel="Menü öffnen">
      <Ionicons name="menu" size={20} color={theme.text.primary} />
    </TouchableOpacity>
  );
}

const d = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: theme.bg.overlay },
  drawer: {
    position: 'absolute', top: 0, left: 0, bottom: 0,
    width: DRAWER_W, backgroundColor: theme.bg.base,
    borderRightWidth: 1, borderRightColor: theme.border.default,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 18 },
  closeBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: theme.border.default, alignItems: 'center', justifyContent: 'center' },

  group: { paddingTop: 14 },
  groupTitle: { ...type.eyebrow, paddingHorizontal: 20, marginBottom: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, height: 52 },
  itemLabel: { flex: 1, color: theme.text.primary, fontSize: 16, fontFamily: theme.family.displayMedium, letterSpacing: -0.2 },

  foot: { paddingHorizontal: 20, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  footLabel: { color: theme.text.tertiary, fontSize: 11.5 },
  footMail: { ...type.meta, color: theme.text.secondary, fontSize: 12, marginTop: 3 },

  menuBtn: {
    width: 38, height: 38, borderRadius: theme.radius.full,
    backgroundColor: theme.bg.card, borderWidth: 1, borderColor: theme.border.default,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
});
