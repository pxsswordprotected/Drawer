// Background script: an event page the browser starts when it has an event for it and unloads
// when idle. It forwards keyboard commands to the active tab, and it is the one writer of
// stored data: tabs send it WriteOps and it applies them one at a time, in the order they
// arrive, so two tabs can never overwrite each other's changes (see shared/storage.ts). It also
// opens saved pages for the drawer (switching to a tab that already shows one), and the toolbar
// button opens the library page. It keeps nothing in memory between events.
import { runWrite } from '@/shared/storage';
import { OPEN_PAGE_MESSAGE, WRITE_MESSAGE } from '@/shared/constants';
import { openPage, type TabOpener } from './openPage';
import { initPdfRouting } from './pdfRouting';
import type { WriteOp } from '@/shared/types';
import { cancelCapture, capturePreview } from './capturePreview';
import { deletePreview, readPreview } from './previewCache';
import type { Runtime } from 'webextension-polyfill';
import { isWebUrl, pageUrl } from '@/shared/pageUrl';

// Cross-browser extension API (Firefox exposes `browser`, Chrome exposes `chrome`)
const api = typeof browser !== 'undefined' ? browser : chrome;

api.commands.onCommand.addListener(async (command: string) => {
  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  if (!tabs[0]?.id) return;
  // A tab with no content script (our PDF viewer, which hears the command itself) rejects
  const send = (type: string) => api.tabs.sendMessage(tabs[0].id!, { type })?.catch(() => {});
  if (command === 'toggle-drawer') void send('TOGGLE_DRAWER');
  if (command === 'create-highlight') void send('CREATE_HIGHLIGHT');
});

initPdfRouting(api as typeof chrome);

const isWrite = (message: unknown): message is { type: typeof WRITE_MESSAGE; op: WriteOp } =>
  typeof message === 'object' && message !== null && 'type' in message && message.type === WRITE_MESSAGE;

api.runtime.onMessage.addListener(
  (message: unknown, _sender: unknown, sendResponse: (reply: { error?: string }) => void) => {
    if (!isWrite(message)) return;
    runWrite(message.op).then(
      (removed) => {
        sendResponse({});
        if (removed !== undefined) {
          cancelCapture(removed);
          void deletePreview(removed).catch(() => console.warn('Drawer: preview cleanup failed'));
        }
      },
      (error: unknown) => sendResponse({ error: error instanceof Error ? error.message : String(error) })
    );
    return true; // the reply comes after the write; the open reply also keeps the page loaded
  }
);

const isOpenPage = (message: unknown): message is { type: typeof OPEN_PAGE_MESSAGE; url: string } =>
  typeof message === 'object' &&
  message !== null &&
  'type' in message &&
  message.type === OPEN_PAGE_MESSAGE &&
  'url' in message &&
  typeof message.url === 'string';

const opener: TabOpener = {
  allTabs: () => api.tabs.query({}),
  focus: async ({ id, windowId }) => {
    await api.tabs.update(id, { active: true });
    if (windowId !== undefined) await api.windows.update(windowId, { focused: true });
  },
  create: async (url, openerTabId) => {
    await api.tabs.create({ url, openerTabId });
  },
};

// The toolbar button opens the library (library.html), or switches to the tab already showing it
api.action.onClicked.addListener(async () => {
  const url = api.runtime.getURL('library.html');
  const open = (await opener.allTabs()).find(
    (tab) => tab.id !== undefined && tab.url?.startsWith(url)
  );
  if (open?.id !== undefined) await opener.focus({ id: open.id, windowId: open.windowId });
  else await opener.create(url, undefined);
});

api.runtime.onMessage.addListener(
  (
    message: unknown,
    sender: { tab?: { id?: number; windowId?: number } },
    sendResponse: (reply: { opened?: boolean; error?: string }) => void
  ) => {
    if (!isOpenPage(message)) return;
    openPage(opener, message.url, { tabId: sender.tab?.id, windowId: sender.tab?.windowId }).then(
      () => sendResponse({ opened: true }),
      (error: unknown) => sendResponse({ error: error instanceof Error ? error.message : String(error) })
    );
    return true; // the reply comes after the tab is opened or focused
  }
);

// Chromium extension messages use JSON. Only the requested small thumbnail crosses
// into the isolated content script; no URL is published to the page.
async function previewData(url: string): Promise<string | null> {
  const image = await readPreview(url);
  if (!image) return null;
  // Bounded to 64 KB by the cache. Chunked: one huge spread overflows the argument limit in some engines.
  const bytes = new Uint8Array(await image.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

api.runtime.onMessage.addListener(
  (
    message: { type: string; url: string; id: string; width: number; height: number },
    sender: Runtime.MessageSender,
    reply: (data: string | null) => void
  ) => {
    if (!sender.tab || sender.frameId !== 0 || sender.tab.incognito || !sender.url) return;
    const { type, url } = message;
    if (typeof url !== 'string' || !isWebUrl(url)) return;
    if (type === 'cancelPreviewCapture') {
      cancelCapture(url);
      return;
    }
    if (type !== 'capturePreview' && type !== 'readPreview') return;
    // sender.url goes stale on in-page navigation; the tab's URL is current
    if (type === 'readPreview' && pageUrl(sender.tab.url ?? sender.url) === url) return;
    const work = type === 'capturePreview' ? capturePreview(message, sender) : previewData(url);
    work.then(
      (data) => reply(typeof data === 'string' ? data : null),
      () => {
        console.warn('Drawer: page preview unavailable');
        reply(null);
      }
    );
    return true;
  }
);
