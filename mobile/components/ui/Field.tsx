import { useState } from 'react';
import { View, Text, TextInput, TextInputProps, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { theme } from '../../lib/theme';

interface Props extends TextInputProps {
  label?: string;
  /** Hinweis unter dem Feld */
  hint?: string;
  /** Zahlenfeld: Eingabe in Mono */
  mono?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
}

/** Eingabefeld mit Label darüber. Flach, feine Linie, beim Tippen hellere Linie. */
export default function Field({ label, hint, mono, containerStyle, style, onFocus, onBlur, ...rest }: Props) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={containerStyle}>
      {label ? <Text style={f.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={theme.text.muted}
        keyboardAppearance="dark"
        selectionColor={theme.text.primary}
        {...rest}
        onFocus={e => { setFocused(true); onFocus?.(e); }}
        onBlur={e => { setFocused(false); onBlur?.(e); }}
        style={[f.input, mono && f.mono, focused && f.focused, style]}
      />
      {hint ? <Text style={f.hint}>{hint}</Text> : null}
    </View>
  );
}

export const fieldStyles = StyleSheet.create({
  label: { color: theme.text.secondary, fontSize: 12.5, fontWeight: theme.weight.medium, marginBottom: 7 },
  input: {
    backgroundColor: theme.bg.card,
    borderWidth: 1, borderColor: theme.border.default,
    borderRadius: 12, paddingHorizontal: 15, height: 50,
    color: theme.text.primary, fontSize: 16,
  },
  mono: { fontFamily: theme.family.monoMedium, letterSpacing: -0.3 },
  focused: { borderColor: theme.border.strong, backgroundColor: theme.bg.cardHover },
  hint: { color: theme.text.tertiary, fontSize: theme.font.bodySm, marginTop: 6, lineHeight: 17 },
});

const f = fieldStyles;
