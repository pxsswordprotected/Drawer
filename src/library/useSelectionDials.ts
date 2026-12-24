import { useDialKit, type DialConfig } from 'dialkit';

/**
 * Live controls for the fill behind the selected page and the selected folder. These are the values
 * they use, in builds too; the panel is on the dev server (`npm run dev`), where "Save changes"
 * rewrites them. Temporary: once settled, move them to tokens and remove DialKit.
 */
const config = {
  selectedPage: 'linear-gradient(90deg, oklch(0.3258 0 319.61) 25%, #ffffff00 100%)',
  selectedFolder: 'oklch(0.3258 0 263.6)',
} satisfies DialConfig;

type SelectionColors = Record<keyof typeof config, string>;

function useLiveColors(): SelectionColors {
  return useDialKit('Selection', config, { id: 'selection' });
}

// In a build, what the controls start at: DialKit is left out altogether
export const useSelectionColors: () => SelectionColors = import.meta.hot
  ? useLiveColors
  : () => config;
