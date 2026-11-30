// Opening a saved page from the drawer. A tab cannot see other tabs, so it asks the background
// script (background/openPage.ts), which switches to the tab already showing the page or opens a
// new one. Without an extension (the dev page) it just opens a new tab.

import { OPEN_PAGE_MESSAGE } from './constants';
import { isWebUrl } from './pageUrl';
import { extensionApi, isExtensionContext } from './storage';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** The modifier that turns a click on a page title into "open that page": Cmd on a Mac (Ctrl-click is a right-click there), Ctrl elsewhere */
export const isLinkModifier = (e: { ctrlKey: boolean; metaKey: boolean }) =>
  isMac ? e.metaKey : e.ctrlKey;

export async function openSavedPage(url: string): Promise<void> {
  if (!isWebUrl(url)) return;
  if (isExtensionContext()) {
    try {
      const api = await extensionApi();
      const reply: unknown = await api.runtime.sendMessage({ type: OPEN_PAGE_MESSAGE, url });
      // Only an explicit ack counts: an older background that does not know this message replies with nothing
      if (reply && typeof reply === 'object' && 'opened' in reply && reply.opened === true) return;
    } catch {
      // the background did not answer: open the page ourselves
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
