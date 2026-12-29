// Sends PDFs to Drawer's viewer (pdf.html). A PDF is known by its response's Content-Type, not its
// name. Chromium redirects with a declarativeNetRequest rule (header conditions: Chrome 128);
// Firefox has no such condition but kept blocking webRequest. A download stays a download.

import type { Menus, Runtime, Storage, Tabs, WebRequest } from 'webextension-polyfill';
import { STORAGE_KEYS, DEFAULT_SETTINGS } from '@/shared/constants';
import { OPEN_PDF_MESSAGE, PDF_VIEWER_PAGE } from '@/shared/pdf';
import type { Settings } from '@/shared/types';

const RULE_ID = 1;
const MENU_LINK = 'open-pdf-link';
const MENU_PAGE = 'open-pdf-page';
const MENU_FILE = 'open-pdf-file';
// A menu is made before anything is fetched, so it goes by the address: what looks like a PDF
const PDF_LIKE = ['*://*/*.pdf', '*://*/*.pdf?*', '*://*/pdf/*', 'file:///*.pdf'];

const enabledIn = (stored: unknown) =>
  (stored as Partial<Settings> | undefined)?.openPdfs ?? DEFAULT_SETTINGS.openPdfs;

export function initPdfRouting(api: typeof browser): void {
  const viewer = api.runtime.getURL(PDF_VIEWER_PAGE);
  const viewerFor = (file: string) => `${viewer}?file=${file}`;
  const enabled = async () =>
    enabledIn((await api.storage.local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS]);

  // Only Firefox has it (the cast: the typings say every browser does)
  if ('getBrowserInfo' in (api.runtime as object)) {
    // Firefox. Registered at once, so the event page is woken for it
    api.webRequest.onHeadersReceived.addListener(
      (details: WebRequest.OnHeadersReceivedDetailsType) => {
        const header = (name: string) =>
          details.responseHeaders?.find((h) => h.name.toLowerCase() === name)?.value?.toLowerCase();
        if (details.method !== 'GET') return {};
        if (header('content-type')?.split(';')[0].trim() !== 'application/pdf') return {};
        if (header('content-disposition')?.startsWith('attachment')) return {};
        // Firefox takes a promise from a blocking listener
        return enabled().then((on) => (on ? { redirectUrl: viewerFor(details.url) } : {}));
      },
      { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] },
      ['blocking', 'responseHeaders']
    );
  } else {
    // Header conditions are newer than the typings (and than Chrome 127, which the manifest rules out)
    const rule = {
      id: RULE_ID,
      priority: 1,
      action: { type: 'redirect', redirect: { regexSubstitution: viewerFor('\\0') } },
      condition: {
        regexFilter: '^https?://.*',
        resourceTypes: ['main_frame'],
        requestMethods: ['get'],
        responseHeaders: [
          { header: 'content-type', values: ['application/pdf', 'application/pdf;*'] },
        ],
        excludedResponseHeaders: [{ header: 'content-disposition', values: ['attachment*'] }],
      },
    };
    const apply = async () =>
      api.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [RULE_ID],
        addRules: (await enabled()) ? ([rule] as never) : [],
      });
    api.runtime.onInstalled.addListener(() => void apply());
    api.storage.onChanged.addListener(
      (changes: Storage.StorageAreaOnChangedChangesType, area: string) => {
        const change = changes[STORAGE_KEYS.SETTINGS];
        if (area !== 'local' || !change) return;
        if (enabledIn(change.oldValue) !== enabledIn(change.newValue)) void apply();
      }
    );
  }

  api.runtime.onInstalled.addListener(() => {
    void api.contextMenus.removeAll().then(() => {
      api.contextMenus.create({
        id: MENU_LINK,
        title: 'Open PDF in Drawer',
        contexts: ['link'],
        targetUrlPatterns: PDF_LIKE,
      });
      api.contextMenus.create({
        id: MENU_PAGE,
        title: 'Open PDF in Drawer',
        contexts: ['page', 'frame'],
        documentUrlPatterns: PDF_LIKE,
      });
      // On the toolbar button: the empty viewer, to drop or choose a file in. The way to a file on
      // this computer where the browser lets no extension read it by address (Firefox)
      api.contextMenus.create({ id: MENU_FILE, title: 'Open a PDF file…', contexts: ['action'] });
    });
  });

  api.contextMenus.onClicked.addListener((info: Menus.OnClickData, tab?: Tabs.Tab) => {
    if (info.menuItemId === MENU_FILE) {
      void api.tabs.create({ url: viewer });
    } else if (info.menuItemId === MENU_LINK && info.linkUrl) {
      void api.tabs.create({ url: viewerFor(info.linkUrl), openerTabId: tab?.id });
    } else if (info.menuItemId === MENU_PAGE && tab?.id !== undefined) {
      const url = info.frameUrl ?? info.pageUrl;
      if (url) void api.tabs.update(tab.id, { url: viewerFor(url) });
    }
  });

  // From the button on a PDF the browser's own viewer is showing
  api.runtime.onMessage.addListener((message: unknown, sender: Runtime.MessageSender) => {
    if ((message as { type?: unknown } | null)?.type !== OPEN_PDF_MESSAGE) return;
    if (sender.tab?.id !== undefined && sender.url) {
      void api.tabs.update(sender.tab.id, { url: viewerFor(sender.url) });
    }
  });
}
