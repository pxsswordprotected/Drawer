import type { Config } from 'tailwindcss';
import { dsTheme } from './src/design/tailwind-theme';

export default {
  content: ['./src/**/*.{ts,tsx}', './library.html', './pdf.html'],
  // Not inside `extend`: replacing the defaults is what makes off-system classes generate nothing.
  // Values live in src/design/tokens.ts.
  theme: dsTheme,
  plugins: [],
} satisfies Config;
