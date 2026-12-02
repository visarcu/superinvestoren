import { ReactNode, useEffect, useRef } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, StyleSheet,
  StyleProp, ViewStyle, TextStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme, type, cardStyle } from '../../lib/theme';
import QuarterMark, { QuarterLoader } from './QuarterMark';

// ── Karte ────────────────────────────────────────────────────────────────

export function Card({ children, style, padded = false }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  return <View style={[cardStyle, { overflow: 'hidden' }, padded && { padding: theme.space.lg }, style]}>{children}</View>;
}

// ── Abschnittstitel ──────────────────────────────────────────────────────

interface SectionHeaderProps {
  title: string;
  /** Kleiner Zusatz rechts neben dem Titel (Stand, Anzahl) */
  meta?: string;
  /** Text des Links rechts, z. B. "Alle" */
  action?: string;
  onAction?: () => void;
  /** Vier-Felder-Motiv vor dem Titel: Anzahl gefüllter Felder */
  mark?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Titel über einem Abschnitt. Normal geschrieben in Instrument Sans statt
 * gesperrter Großbuchstaben, wie die Kartentitel im Web.
 */
export function SectionHeader({ title, meta, action, onAction, mark, style }: SectionHeaderProps) {
  return (
    <View style={[c.sectionHeader, style]}>
      <View style={c.sectionTitleWrap}>
        {mark !== undefined && <QuarterMark filled={mark} size={12} />}
        <Text style={type.h3} numberOfLines={1}>{title}</Text>
        {meta ? <Text style={c.sectionMeta} numberOfLines={1}>{meta}</Text> : null}
      </View>
      {action && onAction ? (
        <TouchableOpacity onPress={onAction} hitSlop={10} activeOpacity={0.7} style={c.sectionAction}>
          <Text style={c.sectionActionText}>{action}</Text>
          <Ionicons name="arrow-forward" size={13} color={theme.text.secondary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

// ── Segmentierter Schalter ───────────────────────────────────────────────

interface SegmentedProps<T extends string> {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  /** Zahlen und Kürzel (1T, 1W, YTD) in Mono */
  mono?: boolean;
  /** Über die ganze Breite verteilen */
  stretch?: boolean;
  /** Horizontal wischbar, wenn es nicht passt */
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Flacher Schalter wie `.st-seg` auf der Aktienseite im Web */
export function Segmented<T extends string>({ options, value, onChange, mono, stretch, scroll, style }: SegmentedProps<T>) {
  const items = options.map(o => {
    const active = o.key === value;
    return (
      <TouchableOpacity
        key={o.key}
        onPress={() => onChange(o.key)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        style={[c.segBtn, stretch && { flex: 1, paddingHorizontal: 3 }, active && c.segBtnActive]}
      >
        <Text style={[c.segText, mono && c.segTextMono, active && c.segTextActive]} numberOfLines={1}>{o.label}</Text>
      </TouchableOpacity>
    );
  });
  if (scroll) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[{ flexGrow: 0 }, style]} contentContainerStyle={c.segScroll}>
        <View style={c.seg}>{items}</View>
      </ScrollView>
    );
  }
  return <View style={[c.seg, stretch && { alignSelf: 'stretch' }, style]}>{items}</View>;
}

// ── Reiter (Unterstrich) ─────────────────────────────────────────────────

interface TabsProps<T extends string> {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  style?: StyleProp<ViewStyle>;
}

/** Wischbare Reiterzeile mit Unterstrich für den aktiven Reiter */
export function UnderlineTabs<T extends string>({ options, value, onChange, style }: TabsProps<T>) {
  const scroller = useRef<ScrollView>(null);
  const spots = useRef<Record<string, { x: number; w: number }>>({});
  const viewW = useRef(0);

  // Der aktive Reiter soll immer ganz zu sehen sein, auch nach einem Sprung von außen
  const reveal = (animated: boolean) => {
    const spot = spots.current[value];
    if (!spot || !viewW.current) return;
    const x = Math.max(0, spot.x - (viewW.current - spot.w) / 2);
    scroller.current?.scrollTo({ x, animated });
  };
  useEffect(() => { reveal(true); }, [value]);

  return (
    <View style={[c.tabsWrap, style]}>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={c.tabsRow}
        onLayout={e => { viewW.current = e.nativeEvent.layout.width; reveal(false); }}
      >
        {options.map(o => {
          const active = o.key === value;
          return (
            <TouchableOpacity
              key={o.key}
              onPress={() => onChange(o.key)}
              onLayout={e => {
                spots.current[o.key] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width };
                if (active) reveal(false);
              }}
              activeOpacity={0.7}
              style={c.tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text style={[c.tabText, active && c.tabTextActive]}>{o.label}</Text>
              <View style={[c.tabLine, active && c.tabLineActive]} />
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

// ── Auswahl-Chip ─────────────────────────────────────────────────────────

export function Chip({ label, active, onPress, icon, style }: { label: string; active?: boolean; onPress?: () => void; icon?: keyof typeof Ionicons.glyphMap; style?: StyleProp<ViewStyle> }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={!onPress} activeOpacity={0.7} style={[c.chip, active && c.chipActive, style]}>
      {icon ? <Ionicons name={icon} size={13} color={active ? theme.text.inverse : theme.text.secondary} /> : null}
      <Text style={[c.chipText, active && c.chipTextActive]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

// ── Knöpfe ───────────────────────────────────────────────────────────────

interface ButtonProps {
  label: string;
  onPress: () => void;
  /** primary = hell auf dunkel, secondary = Rahmen, ghost = nur Text, danger = rot umrandet */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Auf hellem Grund (Papier): dunkel statt hell */
  onPaper?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

/** Primär-Knopf hell auf dunkel wie im Web, nicht mehr grün */
export function Button({ label, onPress, variant = 'primary', loading, disabled, icon, onPaper, small, style, textStyle }: ButtonProps) {
  const primary = variant === 'primary';
  const bg = primary
    ? (onPaper ? theme.paper.text : theme.text.primary)
    : 'transparent';
  const fg = primary
    ? (onPaper ? theme.paper.bg : theme.text.inverse)
    : variant === 'danger'
      ? theme.accent.negative
      : (onPaper ? theme.paper.text : theme.text.primary);
  const borderColor = variant === 'secondary'
    ? (onPaper ? theme.paper.border : theme.border.strong)
    : variant === 'danger'
      ? 'rgba(248,113,113,0.35)'
      : 'transparent';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.85}
      accessibilityRole="button"
      style={[
        c.btn,
        small && c.btnSmall,
        { backgroundColor: bg, borderColor, borderWidth: variant === 'secondary' || variant === 'danger' ? 1 : 0 },
        (disabled && !loading) && { opacity: 0.45 },
        style,
      ]}
    >
      {loading ? (
        <QuarterLoader size={18} light={primary ? !onPaper : !!onPaper} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={small ? 15 : 17} color={fg} /> : null}
          <Text style={[c.btnText, small && c.btnTextSmall, { color: fg }, textStyle]}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

/** Runder Symbolknopf für Kopfzeilen (Menü, Glocke, Plus) */
export function IconButton({ icon, onPress, badge, size = 38, label }: { icon: keyof typeof Ionicons.glyphMap; onPress: () => void; badge?: number; size?: number; label?: string }) {
  return (
    <TouchableOpacity style={[c.iconBtn, { width: size, height: size }]} onPress={onPress} activeOpacity={0.75} hitSlop={6} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={theme.text.primary} />
      {badge && badge > 0 ? (
        <View style={c.iconBadge}>
          <Text style={c.iconBadgeText}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

// ── Leerzustand ──────────────────────────────────────────────────────────

export function EmptyState({ title, text, action, onAction, mark = 1 }: { title: string; text?: string; action?: string; onAction?: () => void; mark?: number }) {
  return (
    <View style={c.empty}>
      <QuarterMark filled={mark} size={28} />
      <Text style={c.emptyTitle}>{title}</Text>
      {text ? <Text style={c.emptyText}>{text}</Text> : null}
      {action && onAction ? <Button label={action} onPress={onAction} small style={{ marginTop: 8 }} /> : null}
    </View>
  );
}

// ── Kennzahl-Zeile ───────────────────────────────────────────────────────

export function StatRow({ label, value, valueColor, last }: { label: string; value: string; valueColor?: string; last?: boolean }) {
  return (
    <View style={[c.statRow, !last && c.statRowBorder]}>
      <Text style={c.statLabel} numberOfLines={1}>{label}</Text>
      <Text style={[c.statValue, valueColor ? { color: valueColor } : null]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const c = StyleSheet.create({
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, minHeight: 22 },
  sectionTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  sectionMeta: { ...type.meta, marginLeft: 2 },
  sectionAction: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 12 },
  sectionActionText: { color: theme.text.secondary, fontSize: theme.font.body, fontWeight: theme.weight.medium },

  seg: { flexDirection: 'row', alignSelf: 'flex-start', padding: 2, borderRadius: 9, borderWidth: 1, borderColor: theme.border.default },
  segScroll: { paddingRight: 2 },
  segBtn: { height: 28, minWidth: 34, paddingHorizontal: 11, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  segBtnActive: { backgroundColor: theme.bg.cardElevated },
  segText: { color: theme.text.tertiary, fontSize: 12.5, fontWeight: theme.weight.medium },
  segTextMono: { fontFamily: theme.family.monoMedium, fontSize: 11.5, letterSpacing: -0.2 },
  segTextActive: { color: theme.text.primary },

  tabsWrap: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border.default },
  tabsRow: { paddingHorizontal: theme.space.lg, gap: 20 },
  tab: { paddingTop: 10, alignItems: 'center' },
  tabText: { color: theme.text.tertiary, fontSize: 14, fontFamily: theme.family.displayMedium, paddingBottom: 9 },
  tabTextActive: { color: theme.text.primary, fontFamily: theme.family.display },
  tabLine: { height: 2, alignSelf: 'stretch', borderRadius: 1, backgroundColor: 'transparent' },
  tabLineActive: { backgroundColor: theme.text.primary },

  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: theme.border.default },
  chipActive: { backgroundColor: theme.text.primary, borderColor: theme.text.primary },
  chipText: { color: theme.text.secondary, fontSize: 12.5, fontWeight: theme.weight.medium },
  chipTextActive: { color: theme.text.inverse },

  btn: { height: 50, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  btnSmall: { height: 38, borderRadius: 10, paddingHorizontal: 14 },
  btnText: { fontFamily: theme.family.display, fontSize: 16, letterSpacing: -0.2 },
  btnTextSmall: { fontSize: 13.5 },

  iconBtn: { borderRadius: theme.radius.full, backgroundColor: theme.bg.card, borderWidth: 1, borderColor: theme.border.default, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  iconBadge: { position: 'absolute', top: -3, right: -3, backgroundColor: theme.text.primary, borderRadius: 9, minWidth: 17, height: 17, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: theme.bg.base },
  iconBadgeText: { color: theme.text.inverse, fontSize: 9, fontFamily: theme.family.monoBold },

  empty: { alignItems: 'center', paddingVertical: 44, paddingHorizontal: 32, gap: 8 },
  emptyTitle: { ...type.h3, fontSize: 16, marginTop: 10, textAlign: 'center' },
  emptyText: { color: theme.text.tertiary, fontSize: theme.font.body, lineHeight: 19, textAlign: 'center' },

  statRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 11, gap: 12 },
  statRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border.default },
  statLabel: { color: theme.text.secondary, fontSize: theme.font.body, flexShrink: 1 },
  statValue: { color: theme.text.primary, fontSize: theme.font.body, ...type.num },
});
