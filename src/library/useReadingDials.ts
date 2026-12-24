import { useDialKit, type DialConfig } from 'dialkit';

/**
 * Live controls for the spacing of the highlights column on the right of the library. These are the
 * values it uses, in builds too; the panel is on the dev server (`npm run dev`), where "Save
 * changes" rewrites them. Temporary: once settled, make them classes again and remove these.
 */
const config = {
  topSpace: [0, 0, 96, 1], // above the first quote, past the search's line
  sidePadding: [32, 0, 96, 1],
  columnWidth: [800, 400, 1200, 10], // at most
  betweenHighlights: [36, 0, 96, 1], // above and below each divider
  quoteToDate: [16, 0, 64, 1],
  dateToNotes: [40, 0, 96, 1],
  betweenNotes: [24, 0, 64, 1],
  noteIndent: [0, 0, 64, 1],
  dashGap: [8, 0, 24, 1], // from a note's dash to its text
} satisfies DialConfig;

export type ReadingSpacing = Record<keyof typeof config, number>;

// What the controls start at: all there is in a build, which leaves DialKit out altogether
const defaults = Object.fromEntries(
  Object.entries(config).map(([name, [value]]) => [name, value])
) as ReadingSpacing;

function useLiveSpacing(): ReadingSpacing {
  return useDialKit('Highlights spacing', config, { id: 'reading-spacing' });
}

export const useReadingSpacing: () => ReadingSpacing = import.meta.hot
  ? useLiveSpacing
  : () => defaults;
