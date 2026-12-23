import { useDialKit, type DialConfig } from 'dialkit';

/**
 * Live controls for the drop shadow of the sidebar's flyout (the peek). These are the values it
 * uses, in builds too; the panel is on the dev server (`npm run dev`), where "Save changes" rewrites
 * them. `keepOpen` holds the flyout out while you are over at the panel; builds ignore it.
 * Temporary: once settled, make it a shadow token and remove these.
 */
const config = {
  keepOpen: true,
  x: [6, -40, 40, 1],
  y: [0, -40, 40, 1],
  blur: [10, 0, 80, 1],
  spread: [-4, -20, 40, 1],
  opacity: [0.5, 0, 1, 0.01],
} satisfies DialConfig;

type FlyoutDials = { keepOpen: boolean } & Record<
  'x' | 'y' | 'blur' | 'spread' | 'opacity',
  number
>;

// What the controls start at: all there is in a build, which leaves DialKit out altogether
const defaults: FlyoutDials = {
  keepOpen: false,
  x: config.x[0],
  y: config.y[0],
  blur: config.blur[0],
  spread: config.spread[0],
  opacity: config.opacity[0],
};

function useLiveDials(): FlyoutDials {
  return useDialKit('Sidebar flyout', config, { id: 'sidebar-flyout' });
}

const useFlyoutDials: () => FlyoutDials = import.meta.hot ? useLiveDials : () => defaults;

/** The flyout's drop shadow, as a box-shadow value, and whether it is held out for tuning */
export function useFlyout() {
  const { keepOpen, x, y, blur, spread, opacity } = useFlyoutDials();
  return { keepOpen, shadow: `${x}px ${y}px ${blur}px ${spread}px rgb(0 0 0 / ${opacity})` };
}
