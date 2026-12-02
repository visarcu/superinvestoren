// mobile/lib/theme.ts
// Farbwelt und Schrift der neuen Finclue-Seiten (Startseite, Depot, Aktienseite):
// warmes Fast-Schwarz statt kühlem Blau-Schwarz, helles Papier als Gegenfarbe,
// Instrument Sans für Überschriften, JetBrains Mono für Zahlen. Farbe gibt es
// nur klein und nur für Veränderungen (Grün/Rot).
//
// Die Werte entsprechen dem Block `.depot-surface` in src/app/globals.css und
// `.stock-ui` in src/components/stock/stock.css. Wer dort etwas ändert, zieht
// es hier nach.

export const theme = {
  // === Hintergründe ===
  bg: {
    base: '#0D0E0C',          // App-Hintergrund (warmes Schwarz)
    elevated: '#101210',      // leicht abgehoben (Kopfzeilen)
    card: '#121410',          // Karten
    cardHover: '#191B17',     // gedrückt / aktiv
    cardElevated: '#1F211D',  // stark abgehoben (Sheets, aktive Schalter)
    overlay: 'rgba(5,6,4,0.72)',
  },

  // === Linien ===
  border: {
    default: '#22251F',
    strong: '#3A3D36',
    subtle: '#1A1C18',
  },

  // === Text ===
  text: {
    primary: '#ECEDE8',
    secondary: '#B4B6AE',
    tertiary: '#85887F',
    muted: '#5F6259',
    inverse: '#0D0E0C',       // auf hellem Grund
  },

  // === Akzente (sparsam) ===
  accent: {
    positive: '#34D399',
    positiveSoft: 'rgba(52,211,153,0.12)',
    negative: '#F87171',
    negativeSoft: 'rgba(248,113,113,0.12)',
    warning: '#E5B567',
    warningSoft: 'rgba(229,181,103,0.12)',
    info: '#9DB4C9',
  },

  // === Papier: helle Gegenfarbe für einzelne Flächen (Antwortblatt, Einstieg) ===
  paper: {
    bg: '#EDEEE8',
    card: '#FAFAF7',
    hover: '#E4E5DF',
    border: '#D9DBD2',
    text: '#111210',
    secondary: '#4B4D46',
    muted: '#7C7F76',
    positive: '#059669',
    negative: '#DC2626',
  },

  // === Schriftfamilien (geladen in app/_layout.tsx) ===
  family: {
    display: 'InstrumentSans-SemiBold',
    displayMedium: 'InstrumentSans-Medium',
    displayBold: 'InstrumentSans-Bold',
    mono: 'JetBrainsMono-Regular',
    monoMedium: 'JetBrainsMono-Medium',
    monoSemibold: 'JetBrainsMono-SemiBold',
    monoBold: 'JetBrainsMono-Bold',
  },

  // === Typografie (Größen) ===
  font: {
    display1: 34,             // Depotwert, Kurs
    display2: 26,             // Seitentitel
    title1: 19,
    title2: 16,
    title3: 14,
    body: 13,
    bodySm: 12,
    caption: 11,
    captionSm: 10,
    micro: 9,
  },

  weight: {
    regular: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
  },

  tracking: {
    tight: -0.6,
    normal: -0.2,
    wide: 0.4,
    wider: 0.8,
  },

  space: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    xxxl: 32,
  },

  radius: {
    sm: 6,
    md: 10,
    lg: 14,
    xl: 18,
    full: 999,
  },
}

// Performance-Farbe nach Vorzeichen
export function perfColor(value: number, defaultColor = theme.text.primary): string {
  if (value > 0) return theme.accent.positive
  if (value < 0) return theme.accent.negative
  return defaultColor
}

// Zahlen stehen überall in JetBrains Mono, wie auf den Web-Seiten. Das Gewicht
// kommt weiter aus dem jeweiligen Stil (iOS wählt den passenden Schnitt der
// Familie).
export const tabularStyle = {
  fontFamily: theme.family.mono,
  fontVariant: ['tabular-nums'] as ['tabular-nums'],
}

// Fertige Textstile für die wiederkehrenden Rollen. Seitentitel und
// Kartentitel in Instrument Sans, klein gesetzte Gruppenlabel in Mono.
export const type = {
  /** Seitentitel */
  h1: { fontFamily: theme.family.display, fontSize: 26, letterSpacing: -0.7, color: theme.text.primary },
  /** Abschnittstitel auf der Seite */
  h2: { fontFamily: theme.family.display, fontSize: 19, letterSpacing: -0.4, color: theme.text.primary },
  /** Kartentitel */
  h3: { fontFamily: theme.family.display, fontSize: 15, letterSpacing: -0.2, color: theme.text.primary },
  /** Große Zahl (Depotwert, Kurs) */
  hero: { fontFamily: theme.family.display, fontSize: 36, letterSpacing: -1.2, color: theme.text.primary, fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  /** Kleines Gruppenlabel in einer Karte, z. B. GRÖSSTE KÄUFE */
  // Kleine Beschriftung über einem Wert: normal geschrieben wie auf der Website, nie in Großbuchstaben
  eyebrow: { fontSize: 11.5, letterSpacing: 0, color: theme.text.tertiary },
  /** Kürzel, Datumsangaben, Meta in Mono */
  meta: { fontFamily: theme.family.mono, fontSize: 11, letterSpacing: -0.2, color: theme.text.tertiary },
  /** Zahl im Fließtext */
  num: { fontFamily: theme.family.monoMedium, fontVariant: ['tabular-nums'] as ['tabular-nums'], letterSpacing: -0.4 },
}

// Karte wie im Web: flach, feine Linie, 12 px Radius
export const cardStyle = {
  backgroundColor: theme.bg.card,
  borderWidth: 1,
  borderColor: theme.border.default,
  borderRadius: 12,
}
