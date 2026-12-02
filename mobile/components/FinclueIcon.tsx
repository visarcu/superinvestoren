import { View, Text } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { theme } from '../lib/theme';

interface Props {
  size?: number;
  /** 'light' = helle Kachel mit dunklen Feldern (wie in der Navigation von finclue.de)
   *  'dark'  = dunkle Kachel mit hellen Feldern */
  variant?: 'light' | 'dark';
}

export default function FinclueIcon({ size = 64, variant = 'light' }: Props) {
  const bg = variant === 'dark' ? theme.paper.text : theme.text.primary;
  const sq = variant === 'dark' ? theme.text.primary : theme.bg.base;

  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Rect x="0" y="0" width="100" height="100" rx="22" fill={bg} />
      <Rect x="18" y="18" width="29" height="29" rx="6" fill={sq} />
      <Rect x="53" y="18" width="29" height="29" rx="6" fill={sq} />
      <Rect x="18" y="53" width="29" height="29" rx="6" fill={sq} />
    </Svg>
  );
}

/** Logo mit Schriftzug, wie oben links auf finclue.de */
export function FinclueWordmark({ size = 28, onPaper = false }: { size?: number; onPaper?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Math.round(size * 0.36) }}>
      <FinclueIcon size={size} variant={onPaper ? 'dark' : 'light'} />
      <Text style={{ fontFamily: theme.family.display, fontSize: Math.round(size * 0.68), letterSpacing: -0.4, color: onPaper ? theme.paper.text : theme.text.primary }}>
        Finclue
      </Text>
    </View>
  );
}
