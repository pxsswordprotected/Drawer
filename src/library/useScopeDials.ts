import { useDialKit, type DialConfig } from 'dialkit';

/**
 * Live controls for the Highlights / Notes / Pages bar under the search. These are the values it
 * uses, in builds too; the panel is on the dev server (`npm run dev`), where "Save changes" rewrites
 * them. Temporary: once settled, make them tokens and classes again and remove these.
 */
const config = {
  fill: '#2A2A2A', // a segment
  hoverFill: '#373737',
  selectedFill: '#3a3a3a',
  sheen: [0.06, 0, 0.4, 0.01], // light falling down a segment: white at the top, black at the foot
  bevel: [0.2, 0, 1, 0.05], // the lit top left edge of a segment
  pressed: [0.95, 0, 1, 0.05], // how deep the chosen segment is sunk
  dropShadow: [0.15, 0, 0.8, 0.05], // under the whole bar
  edge: [0, 0, 0.4, 0.01], // a 1px light line round the whole bar
  corners: [6, 0, 16, 1],
  seam: [1, 0, 4, 1], // the gap between segments
  height: [32, 24, 40, 1],
} satisfies DialConfig;

type Colors = 'fill' | 'hoverFill' | 'selectedFill';
type ScopeDials = Record<Colors, string> & Record<Exclude<keyof typeof config, Colors>, number>;

// What the controls start at: all there is in a build, which leaves DialKit out altogether
const defaults = Object.fromEntries(
  Object.entries(config).map(([name, value]) => [name, Array.isArray(value) ? value[0] : value])
) as ScopeDials;

function useLiveDials(): ScopeDials {
  return useDialKit('Scope bar', config, { id: 'scope-bar' });
}

export const useScopeDials: () => ScopeDials = import.meta.hot ? useLiveDials : () => defaults;
