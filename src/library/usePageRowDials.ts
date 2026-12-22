import { useDialKit, type DialConfig } from 'dialkit';

/**
 * Live controls for the library's page rows and the selected row's tint. These are the values the
 * rows use, in production too; "Save changes" in the panel (`npm run dev`) rewrites them.
 * Temporary: once settled, move them to tokens and the row's classes, and remove DialKit.
 */
const config = {
  tint: '#27303E',
  corners: [4, 0, 16, 1],
  sideReach: [8, 0, 8, 1], // the list's 8px of padding is all the room there is
  rowPadding: [24, 8, 40, 2],
  hideLinesBesideSelected: true,
} satisfies DialConfig;

export interface PageRowDials {
  tint: string;
  corners: number;
  sideReach: number;
  rowPadding: number;
  hideLinesBesideSelected: boolean;
}

// What the controls start at: all there is in production, which leaves DialKit out altogether
const defaults: PageRowDials = {
  tint: config.tint,
  corners: config.corners[0],
  sideReach: config.sideReach[0],
  rowPadding: config.rowPadding[0],
  hideLinesBesideSelected: config.hideLinesBesideSelected,
};

function useLiveDials(): PageRowDials {
  return useDialKit('Page row', config, { id: 'page-row' });
}

export const usePageRowDials: () => PageRowDials =
  process.env.NODE_ENV === 'development' ? useLiveDials : () => defaults;
