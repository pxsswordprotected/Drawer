import { useDialKit, type DialConfig } from 'dialkit';

/**
 * Live controls for the library's page rows and the selected row's tint. These are the values the
 * rows use, in production too; "Save changes" in the panel (`npm run dev`) rewrites them.
 * Temporary: once settled, move them to tokens and the row's classes, and remove DialKit.
 */
const config = {
  tint: 'oklch(0.297 0.029 263.6)',
  corners: [6, 0, 16, 1],
  sideReach: [8, 0, 8, 1], // the list's 8px of padding is all the room there is
  rowPadding: [16, 8, 40, 2],
  hideLinesBesideSelected: true,
  outlineSelected: true, // an experiment: the lines above and below wrap round the tint
} satisfies DialConfig;

export interface PageRowDials {
  tint: string;
  corners: number;
  sideReach: number;
  rowPadding: number;
  hideLinesBesideSelected: boolean;
  outlineSelected: boolean;
}

// What the controls start at: all there is in production, which leaves DialKit out altogether
const defaults: PageRowDials = {
  tint: config.tint,
  corners: config.corners[0],
  sideReach: config.sideReach[0],
  rowPadding: config.rowPadding[0],
  hideLinesBesideSelected: config.hideLinesBesideSelected,
  outlineSelected: config.outlineSelected,
};

function useLiveDials(): PageRowDials {
  return useDialKit('Page row', config, { id: 'page-row' });
}

export const usePageRowDials: () => PageRowDials =
  process.env.NODE_ENV === 'development' ? useLiveDials : () => defaults;
