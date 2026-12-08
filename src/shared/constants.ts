// Default values and configuration constants

import { Settings } from './types';

// Extension storage: one key per item, so a write touches only what it changes
export const STORAGE_KEYS = {
  HIGHLIGHT_PREFIX: 'h:', // + highlight id → Highlight (with its notes)
  PAGE_TITLE_PREFIX: 't:', // + page URL → custom page title
  FOLDER_PREFIX: 'f:', // + folder id → Folder
  SITE_FOLDER_PREFIX: 'p:', // + page URL → id of the folder the page is in
  SETTINGS: 'settings',
  AI: 'ai', // → AiConfig: the user's provider, API key and model. Never part of StoredData, backups or Delete all
} as const;

// Message a tab sends the background script to change stored data: { type, op: WriteOp }
export const WRITE_MESSAGE = 'STORAGE_WRITE';

// Message a tab sends the background script to open a saved page: { type, url }. A tab can't see
// other tabs, so the background switches to the tab already showing it, or opens a new one.
export const OPEN_PAGE_MESSAGE = 'OPEN_PAGE';

// Messages between a tab and the background script for AI. The key never travels to a tab.
export const AI_CONFIG_MESSAGE = 'AI_CONFIG'; // { type, action: 'get' | 'set' | 'clear', config?: AiConfig } → AiStatus
export const ASK_PORT = 'ASK_STREAM'; // a long-lived port per question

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

export const DRAWER_CONFIG = {
  SHADOW_DOM_ID: 'drawer-extension-root',
  Z_INDEX: 2147483647, // Max z-index to ensure drawer is always on top
  EDGE_MARGIN: 24, // Margin from viewport edges for logo and drawer
  WIDTH: 376,
  HEIGHT: 270, // also the hover tooltip's max height
} as const;

/** Visual shell shared by the drawer and the hover tooltip */
export const PANEL_SURFACE_CLASS =
  'relative bg-bg-elevated rounded-lg overflow-hidden shadow-[0_2px_5px_-1px_rgba(0,0,0,0.35)] ring-1 ring-edge';

export const XPATH_CONFIG = {
  TEXT_CONTEXT_LENGTH: 50, // Characters before/after for fallback matching
} as const;
