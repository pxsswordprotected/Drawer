import { isWebUrl, pageUrl } from '@/shared/pageUrl';

export interface TabInfo {
  id?: number;
  windowId?: number;
  url?: string;
}

/** The browser calls openPage needs, so it can be tested without a browser */
export interface TabOpener {
  allTabs(): Promise<TabInfo[]>;
  focus(tab: { id: number; windowId?: number }): Promise<void>;
  create(url: string, openerTabId: number | undefined): Promise<void>;
}

export interface Requester {
  tabId?: number;
  windowId?: number;
}

/**
 * Takes the user to the saved page `url`: switches to the tab already showing that page (same
 * canonical URL, so tracking parameters and #anchors don't matter; one in the asking tab's window
 * wins, and the asking tab itself never counts), otherwise opens it in a new tab next to the
 * asking one.
 */
export async function openPage(opener: TabOpener, url: string, from: Requester): Promise<void> {
  if (!isWebUrl(url)) return;
  const showing = (await opener.allTabs()).filter(
    (tab) => tab.id !== undefined && tab.id !== from.tabId && tab.url && pageUrl(tab.url) === url
  );
  const existing = showing.find((tab) => tab.windowId === from.windowId) ?? showing[0];
  if (existing?.id !== undefined)
    await opener.focus({ id: existing.id, windowId: existing.windowId });
  else await opener.create(url, from.tabId);
}
