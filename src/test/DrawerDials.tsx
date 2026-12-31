import { useLayoutEffect } from 'react';
import { DialRoot, useDialKit, type DialConfig } from 'dialkit';
import 'dialkit/styles.css';
import { DRAWER_CONFIG } from '@/shared/constants';

/**
 * Live controls for the margins of the drawer's views, on the test page only. They override the
 * styles from outside, so no component knows of them. With the extension installed the page has a
 * second drawer, the extension's, in a shadow root: it gets the same styles, so whichever one is
 * open moves. Temporary: once settled, write the values into the components and delete this file.
 */
const config = {
  // px. Each starts at what the drawer has today
  sides: [28, 16, 48, 1],
  top: [16, 0, 48, 1], // above the search box, and above the settings
  bottom: [16, 0, 48, 1], // under the list's last row, and under the settings
} satisfies DialConfig;

// Attributes and utility classes only: a CSS module's class names differ between builds
const css = (sides: number, top: number, bottom: number) => `
  [data-drawer] .px-drawer-inset,
  div:has(> [data-tooltip-list]) .px-drawer-inset {
    padding-left: ${sides}px;
    padding-right: ${sides}px;
  }
  [data-drawer] [data-folder-label] {
    margin: 0 -${sides}px;
    padding-left: ${sides}px;
    padding-right: ${sides}px;
  }
  /* the drop highlight reaches 8px past the margin */
  [data-drawer] [data-folder-label] > [data-drop-box] {
    left: ${sides - 8}px;
    right: ${sides - 8}px;
  }
  [data-tooltip-list][data-tooltip-list] {
    padding-left: ${sides}px;
    padding-right: ${sides}px;
  }
  [data-drawer] .px-drawer-inset.pt-4 {
    padding-top: ${top}px;
  }
  [data-drawer] .px-drawer-inset.pb-4 {
    padding-bottom: ${bottom}px;
  }
  [data-drawer] .px-drawer-inset.py-4 {
    padding-top: ${top}px;
    padding-bottom: ${bottom}px;
  }
`;

export default function DrawerDials() {
  const { sides, top, bottom } = useDialKit('Drawer margins', config, { id: 'drawer-margins' });

  useLayoutEffect(() => {
    // Looked for on every change: the extension's root may arrive after this panel
    const extension = document.getElementById(DRAWER_CONFIG.SHADOW_DOM_ID)?.shadowRoot;
    const styles = [document.head, extension].flatMap((root) => {
      if (!root) return [];
      const style = root.appendChild(document.createElement('style'));
      style.textContent = css(sides, top, bottom);
      return [style];
    });
    return () => styles.forEach((style) => style.remove());
  }, [sides, top, bottom]);

  return <DialRoot position="top-right" theme="dark" defaultOpen />;
}
