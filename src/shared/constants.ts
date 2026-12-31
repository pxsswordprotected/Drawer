// Default values and configuration constants

import { Settings } from './types';

// Extension storage: one key per item, so a write touches only what it changes
export const STORAGE_KEYS = {
  HIGHLIGHT_PREFIX: 'h:', // + highlight id → Highlight (with its notes)
  PAGE_TITLE_PREFIX: 't:', // + page URL → custom page title
  FOLDER_PREFIX: 'f:', // + folder id → Folder
  SITE_FOLDER_PREFIX: 'p:', // + page URL → id of the folder the page is in
  SETTINGS: 'settings',
} as const;

// Message a tab sends the background script to change stored data: { type, op: WriteOp }
export const WRITE_MESSAGE = 'STORAGE_WRITE';

// Message a tab sends the background script to open a saved page: { type, url }. A tab can't see
// other tabs, so the background switches to the tab already showing it, or opens a new one.
export const OPEN_PAGE_MESSAGE = 'OPEN_PAGE';

export const DEFAULT_SETTINGS: Settings = {
  defaultColor: '#ffff02', // Yellow highlight
};

export const HIGHLIGHT_COLORS = {
  yellow: '#ffff02',
  green: '#4CAF50',
  orange: '#FF9800',
  blue: '#1780fd',
  pink: '#E91E63',
  purple: '#7c4bf5',
  metal: '#D1C1C1', // brushed grey: the page paints it with its own layers (see metalImage), this is its base
} as const;

/** Whether `color` is the metal highlight, which has a brushed fill of its own instead of a tint */
export const isMetalColor = (color: string): boolean => color.toLowerCase() === HIGHLIGHT_COLORS.metal.toLowerCase();

// How strong the strokes behind each saved quote in the drawer's list are, beside the ones on a
// page. Uneven so they read alike on the dark surface: yellow is far brighter there than blue
const QUOTE_LEVELS: Record<string, number> = {
  [HIGHLIGHT_COLORS.yellow]: 0.35,
  [HIGHLIGHT_COLORS.green]: 0.52,
  [HIGHLIGHT_COLORS.orange]: 0.46,
  [HIGHLIGHT_COLORS.blue]: 0.63,
  [HIGHLIGHT_COLORS.pink]: 0.58,
  [HIGHLIGHT_COLORS.purple]: 0.69,
  [HIGHLIGHT_COLORS.metal]: 0.35,
};

export const quoteLevel = (color: string): number => QUOTE_LEVELS[color] ?? 0.52;

export const DRAWER_CONFIG = {
  SHADOW_DOM_ID: 'drawer-extension-root',
  Z_INDEX: 2147483647, // Max z-index to ensure drawer is always on top
  EDGE_MARGIN: 24, // Margin from viewport edges for logo and drawer
  WIDTH: 376,
  HEIGHT: 270, // also the hover tooltip's max height
} as const;

export const XPATH_CONFIG = {
  TEXT_CONTEXT_LENGTH: 50, // Characters before/after for fallback matching
} as const;

/** When row `index` of the drawer's list starts its entrance. Capped, so a row far down never waits */
export const staggerDelayMs = (index: number) => 20 + Math.min(index, 10) * 35;
