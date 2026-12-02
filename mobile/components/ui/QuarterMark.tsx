import { useEffect, useRef } from 'react';
import { Animated, Easing, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { theme } from '../../lib/theme';

interface MarkProps {
  /** Füllt die ersten n Felder (Schritt 1, 2, 3 …) */
  filled?: number;
  /** Hebt genau ein Feld hervor (z. B. das Quartal) */
  only?: number;
  size?: number;
  /** Auf hellem Grund (Papier) */
  light?: boolean;
}

/**
 * Das Motiv aus dem Finclue-Logo: vier Felder. Dieselbe Zeichnung wie
 * src/components/landing/QuarterMark.tsx auf der Website.
 */
export default function QuarterMark({ filled = 0, only, size = 12, light = false }: MarkProps) {
  const cell = (size - 2) / 2;
  const on = light ? theme.paper.text : theme.text.primary;
  const off = light ? theme.paper.border : theme.border.strong;
  const positions = [
    [0, 0],
    [cell + 2, 0],
    [0, cell + 2],
    [cell + 2, cell + 2],
  ];
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {positions.map(([x, y], i) => (
        <Rect
          key={i}
          x={x}
          y={y}
          width={cell}
          height={cell}
          rx={size > 20 ? 2.5 : 1.5}
          fill={(only ? i + 1 === only : i < filled) ? on : off}
        />
      ))}
    </Svg>
  );
}

interface LoaderProps {
  size?: number;
  light?: boolean;
}

/**
 * Arbeitsanzeige: die vier Felder leuchten der Reihe nach auf. Ersetzt den
 * grauen Standard-Kreisel und ist dieselbe Anzeige wie bei Finclue AI im Web.
 */
export function QuarterLoader({ size = 22, light = false }: LoaderProps) {
  const t = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(t, { toValue: 4, duration: 1400, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [t]);

  const gap = Math.max(2, Math.round(size * 0.1));
  const cell = (size - gap) / 2;
  const on = light ? theme.paper.text : theme.text.primary;
  const off = light ? theme.paper.border : theme.border.strong;
  // Reihenfolge im Uhrzeigersinn: oben links, oben rechts, unten rechts, unten links
  const order = [0, 1, 3, 2];
  const cells = [
    { left: 0, top: 0 },
    { left: cell + gap, top: 0 },
    { left: 0, top: cell + gap },
    { left: cell + gap, top: cell + gap },
  ];

  return (
    <View style={{ width: size, height: size }} accessibilityRole="progressbar" accessibilityLabel="Lädt">
      {cells.map((pos, i) => {
        // Jedes Feld hat seinen Höhepunkt eine Viertelrunde nach dem vorigen,
        // die Übergänge überlappen leicht.
        const step = order.indexOf(i);
        const opacity = t.interpolate({
          inputRange: [step - 0.3, step + 0.5, step + 1.3],
          outputRange: [0, 1, 0],
          extrapolate: 'clamp',
        });
        return (
          <View key={i} style={{ position: 'absolute', ...pos, width: cell, height: cell, borderRadius: size > 28 ? 3 : 2, backgroundColor: off }}>
            <Animated.View style={{ flex: 1, borderRadius: size > 28 ? 3 : 2, backgroundColor: on, opacity }} />
          </View>
        );
      })}
    </View>
  );
}

/** Zentrierter Ladezustand für ganze Bereiche */
export function LoadingBlock({ label, light = false, compact = false }: { label?: string; light?: boolean; compact?: boolean }) {
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: compact ? 24 : 56, gap: 12 }}>
      <QuarterLoader size={compact ? 18 : 24} light={light} />
      {label ? (
        <Text style={{ color: light ? theme.paper.muted : theme.text.tertiary, fontSize: theme.font.bodySm }}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}
