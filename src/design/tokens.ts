/**
 * The only place a design value is written down.
 * The tailwind theme and design-system.html are both derived from this file.
 *
 * Values compile to literals on purpose (no CSS variables): custom properties inherit
 * through a shadow root, so a host page could otherwise reach into the overlay.
 */

/* Layer 1: primitives. Raw values, no meaning. Never referenced outside this file. */
const p = {
  gray50: '#F5F5F5',
  gray300: '#A8A8A8',
  gray400: '#8C8C8C',
  gray500: '#484848',
  gray600: '#444444',
  gray700: '#373737',
  gray800: '#2A2A2A',
  gray900: '#0B0C0D',
  whiteA10: 'rgba(255, 255, 255, 0.10)',
  whiteA20: 'rgba(255, 255, 255, 0.20)',
  whiteA60: 'rgba(255, 255, 255, 0.60)',
  gray900A30: 'rgba(11, 12, 13, 0.30)',
  blackA70: 'rgba(0, 0, 0, 0.70)',
  blue200: '#B3D7FE',
  orange300: '#FFB35C',
  blueGray800: '#27303E',
  green500: '#4CAF50',
  green900: '#2A3A2A',
  red400: '#F26D6D',
  red600: '#CC2424',
  red800: '#991B1B',
} as const;

/* Layer 2: roles. One namespace per utility, so `text-divider` or `bg-primary` cannot exist. */
export const background = {
  surface: p.gray900,
  'surface-hover': p.gray800,
  control: p.gray700,
  'control-hover': p.gray600,
  // The scroll pill: a bare shape on the surface, so lighter than a control with a label
  thumb: p.gray400,
  'thumb-hover': p.gray300,
  selection: p.blue200,
  // Find in a PDF, multiplied onto the paper: every match, and the one gone to
  find: p.blue200,
  'find-current': p.orange300,
  'row-selected': p.blueGray800,
  danger: p.red600,
  'danger-pressed': p.red800,
  'success-subtle': p.green900,
} as const;

export const text = {
  primary: p.gray50,
  muted: p.gray400,
  inverse: p.gray900,
  danger: p.red400,
  success: p.green500,
} as const;

export const line = {
  divider: p.gray500,
  // The cut of a line etched into the surface; shadow-etch-lip is the light it catches below
  etched: p.blackA70,
  edge: p.whiteA10,
  // The Add button's "press Enter" ring: it has to show on light and dark pages alike
  ready: p.whiteA60,
  'ready-disabled': p.whiteA20,
  'ready-halo': p.gray900A30,
} as const;

/** [size, line height] in px. Weight 300 is built in. */
export const type = {
  caption: [12, 16],
  compact: [14, 20],
  body: [16, 24],
  title: [20, 26],
  quote: [20, 30],
} as const;

export const weight = { default: 300, active: 400 } as const;

export const spacing = {
  0: 0, px: 1, 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32, 12: 48,
  'drawer-inset': 38,
} as const;

/** Fixed dimensions, usable as w-*, h-*, min/max-w-*. */
export const size = {
  logo: 44,
  toolbar: 28,
  'drawer-w': 376,
  'drawer-h': 270,
  'library-folders': 176,
  'library-list': 384,
  'library-sort-menu': 156,
  'library-column': 800,
  'library-column-min': 560,
} as const;

// tight to full are the overlay's (logo, toolbar, drawer, tooltip, +). square: right-click menus,
// and every corner on the library page (src/library/corners.css)
export const radius = { none: 0, square: 2, tight: 4, control: 8, panel: 12, full: 9999, logo: 6, drawer: 10 } as const;

const bevel = 'inset 1px 1px 2.8px -1px rgba(255, 255, 255, 0.65)';
export const shadow = {
  none: 'none',
  bevel,
  'bevel-raised': `${bevel}, 0 2px 5px -1px rgba(0, 0, 0, 0.35)`,
  'bevel-pressed': 'inset 1px 1px 2.8px -1px rgba(255, 255, 255, 0.55), 0 1px 2px -1px rgba(0, 0, 0, 0.45)',
  // The bevel inverted: something sunk into its surface
  groove: 'inset 1px 1px 2.8px -1px rgba(0, 0, 0, 0.7)',
  'etch-lip': '0 1px 0 rgba(255, 255, 255, 0.10)', // under a bottom border, or a bare divider
  'etch-lip-lit': '0 1px 0 rgba(255, 255, 255, 0.25)', // the drawer list's lines, seen at a glance
  'etch-lip-inset': 'inset 0 1px 0 rgba(255, 255, 255, 0.10)', // under a top border on a filled row
  // An etched line run round a box: lit under its top edge and under its bottom one
  'etch-outline': '0 1px 0 rgba(255, 255, 255, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.10)',
  panel: '0 2px 5px -1px rgba(0, 0, 0, 0.35)',
  'panel-footer': '0 -2px 8px rgba(0, 0, 0, 0.30)',
  float: '0 10px 15px -3px rgba(0, 0, 0, 0.10), 0 4px 6px -4px rgba(0, 0, 0, 0.10)',
} as const;

export const duration = { press: 80, fast: 150, base: 200, slow: 250, 'hold-release': 400, hold: 1000 } as const;

export const ease = {
  'out-expo': 'cubic-bezier(0.19, 1, 0.22, 1)',
  overshoot: 'cubic-bezier(0.175, 0.885, 0.32, 1.275)',
  linear: 'linear',
} as const;

/** Allowed text-on-fill pairs and their minimum contrast, shown in design-system.html. */
export const pairs: [keyof typeof text, keyof typeof background, number][] = [
  ['primary', 'surface', 4.5],
  ['primary', 'surface-hover', 4.5],
  ['primary', 'control', 4.5],
  ['primary', 'control-hover', 4.5],
  ['primary', 'danger', 4.5],
  ['primary', 'danger-pressed', 4.5],
  ['muted', 'surface', 4.5],
  ['inverse', 'selection', 4.5],
  ['danger', 'surface', 4.5],
  ['success', 'surface', 4.5],
  ['success', 'success-subtle', 3], // checkmark icon, not text
];
