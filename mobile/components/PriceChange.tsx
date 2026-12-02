import { Text } from 'react-native';
import { theme, tabularStyle } from '../lib/theme';
import { currencySymbol } from '../lib/format';

interface Props {
  value: number;
  isAbsolute?: boolean;
  small?: boolean;
  /** Währung der absoluten Veränderung (Code wie USD, EUR); ohne Angabe Dollar */
  currency?: string | null;
}

export default function PriceChange({ value, isAbsolute, small, currency }: Props) {
  const isPositive = value >= 0;
  const color = isPositive ? theme.accent.positive : theme.accent.negative;
  // Echtes Minuszeichen statt Bindestrich, wie im Web
  const sign = isPositive ? '+' : '−';
  const fmt = (n: number, d = 2) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const label = isAbsolute
    ? `${sign}${fmt(Math.abs(value))} ${currencySymbol(currency)}`
    : `${sign}${fmt(Math.abs(value))} %`;

  return (
    <Text
      style={{
        color,
        fontSize: small ? theme.font.bodySm : theme.font.body,
        fontWeight: theme.weight.medium,
        ...tabularStyle,
      }}
    >
      {label}
    </Text>
  );
}
