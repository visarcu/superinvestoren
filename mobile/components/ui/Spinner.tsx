import { View, StyleProp, ViewStyle } from 'react-native';
import { QuarterLoader } from './QuarterMark';
import { theme } from '../../lib/theme';

interface Props {
  /** Wie beim Standard-Kreisel: 'small' | 'large' oder eine Kantenlänge */
  size?: 'small' | 'large' | number;
  /** Nur zur Wahl hell/dunkel: eine dunkle Farbe heißt, der Kreisel steht auf hellem Grund */
  color?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Ersatz für den grauen System-Kreisel: die vier Felder aus dem Logo.
 * Nimmt dieselben Angaben entgegen, damit er überall eingesetzt werden kann.
 */
export default function Spinner({ size = 'small', color, style }: Props) {
  const px = typeof size === 'number' ? size : size === 'large' ? 26 : 18;
  const onLight = color === theme.text.inverse || color === theme.bg.base || color === theme.paper.text;
  return (
    <View style={[{ alignItems: 'center', justifyContent: 'center' }, style]}>
      <QuarterLoader size={px} light={onLight} />
    </View>
  );
}
