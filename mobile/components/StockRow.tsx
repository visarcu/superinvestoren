import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import PriceChange from './PriceChange';
import StockLogo from './StockLogo';
import { theme, tabularStyle } from '../lib/theme';
import { fmtPrice } from '../lib/format';

interface Props { quote: any; onPress: () => void; }

/** Zeile wie in den Listen auf finclue.de: Name, darunter das Kürzel in Mono, rechts Kurs und Veränderung */
export default function StockRow({ quote, onPress }: Props) {
  const price = quote?.price ?? 0;
  const change = quote?.changesPercentage ?? 0;
  return (
    <TouchableOpacity onPress={onPress} style={s.row} activeOpacity={0.6}>
      <StockLogo ticker={quote.symbol || ''} size={34} borderRadius={9} />
      <View style={s.info}>
        <Text style={s.name} numberOfLines={1}>{quote.name || quote.symbol}</Text>
        <Text style={s.symbol} numberOfLines={1}>{quote.symbol}</Text>
      </View>
      <View style={s.right}>
        <Text style={s.price}>{quote?.price == null ? '–' : fmtPrice(price, quote?.currency)}</Text>
        <PriceChange value={change} small />
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  row: {
    paddingHorizontal: theme.space.lg,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
  },
  info: { flex: 1, marginLeft: theme.space.md, minWidth: 0, gap: 2 },
  name: {
    color: theme.text.primary,
    fontWeight: theme.weight.medium,
    fontSize: 14,
    letterSpacing: theme.tracking.normal,
  },
  symbol: {
    color: theme.text.tertiary,
    fontSize: theme.font.caption,
    fontFamily: theme.family.mono,
  },
  right: { alignItems: 'flex-end', gap: 2, marginLeft: 10 },
  price: {
    color: theme.text.primary,
    fontWeight: theme.weight.medium,
    fontSize: theme.font.body,
    ...tabularStyle,
  },
});
