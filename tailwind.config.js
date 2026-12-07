// tailwind.config.js
const palette = require('tailwindcss/colors')

// Farben mit Variable und dem Tailwind-Standardwert als Rückfall:
// rgb(var(--tw-neutral-500, 115 115 115) / <alpha>). Solange die Variable nicht
// gesetzt ist, kommt exakt der Standardwert heraus, an der Seite ändert sich
// also nichts. Gesetzt wird sie nur im hellen Depot (depot-theme.css): dort
// stehen die für dunklen Grund geschriebenen Klassen (text-white,
// bg-white/[0.04], text-neutral-400, text-emerald-400 …) dann für die
// passenden Töne auf hellem Grund.
const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950']
const toRgb = hex => {
  const n = parseInt(hex.slice(1), 16)
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`
}
const themable = name =>
  Object.fromEntries(SHADES.map(shade => [shade, `rgb(var(--tw-${name}-${shade}, ${toRgb(palette[name][shade])}) / <alpha-value>)`]))
const THEMABLE_SCALES = [
  'neutral', 'red', 'rose', 'orange', 'amber', 'yellow', 'green', 'emerald', 'teal',
  'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'pink',
]

module.exports = {
  darkMode: 'class',
  content: [
    './src/app/**/*.{js,ts,jsx,tsx}',
    './src/components/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // Standardfarben mit Variable, siehe oben
        white: 'rgb(var(--tw-white, 255 255 255) / <alpha-value>)',
        black: 'rgb(var(--tw-black, 0 0 0) / <alpha-value>)',
        ...Object.fromEntries(THEMABLE_SCALES.map(name => [name, themable(name)])),

        // ═══════════════════════════════════════════════════════════════
        // BRAND COLORS - EINE STELLE ZUM ÄNDERN
        // Ändere diese Werte und die gesamte App ändert sich
        // ═══════════════════════════════════════════════════════════════
        brand: {
          DEFAULT: '#0d9488',      // bg-brand, text-brand (Blue-600)
          hover: '#0f766e',        // hover:bg-brand-hover (Blue-700)
          light: '#14b8a6',        // text-brand-light (Blue-500)
          muted: '#ccfbf1',        // bg-brand-muted (Blue-100)
          dark: '#115e59',         // text-brand-dark (Blue-800)
        },
        
        // Semantic Colors - NICHT ÄNDERN (universell verstanden)
        positive: {
          DEFAULT: '#16a34a',      // Green-600
          light: '#22c55e',        // Green-500
          muted: '#dcfce7',        // Green-100
        },
        negative: {
          DEFAULT: '#dc2626',      // Red-600
          light: '#ef4444',        // Red-500
          muted: '#fee2e2',        // Red-100
        },
        
        // ═══════════════════════════════════════════════════════════════
        // EXISTING COLORS - Deine bisherigen Farben
        // ═══════════════════════════════════════════════════════════════
        heroFrom: '#000000',
        heroTo: '#1f1f1f',
        accent: '#2563eb',         // ✅ Geändert von #00ff88 zu Brand Blue
        'surface-dark': '#1f1f1f',
        'card-dark': '#37383A',
        section1: '#0f131a',
        section2: '#161c26',
        section3: '#1d2430',
      },
      // 18 px für Symbole (h-4.5 w-4.5), fehlt in der Standardskala
      spacing: {
        4.5: '1.125rem',
      },
      fontFamily: {
        sans: ['Inter', 'Poppins', 'system-ui', 'sans-serif'],
        orbitron: ['Orbitron', 'sans-serif'],
      },
    },
  },
  plugins: [],
}