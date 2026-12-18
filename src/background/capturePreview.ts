import type { Runtime, Tabs } from 'webextension-polyfill';
import { STORAGE_KEYS } from '@/shared/constants';
import { isWebUrl, pageUrl } from '@/shared/pageUrl';
import { extensionApi } from '@/shared/storage';
import type { Highlight } from '@/shared/types';
import { hasPreview, storePreview } from './previewCache';

type CaptureRequest = { url: string; id: string; width: number; height: number };

// The request itself identifies this attempt: a cancelled one must not finish a later save.
const pending = new Map<string, CaptureRequest>();

export function cancelCapture(url: string | null): void {
  if (url === null) pending.clear();
  else pending.delete(url);
}

// 2x the 312px display width, so previews stay sharp on high-density screens
const scaleToFit = (width: number, height: number) => Math.min(1, 624 / width, 480 / height);
const TARGET_BYTES = 56_000;

function resize(source: ImageBitmap | OffscreenCanvas, scale: number): OffscreenCanvas {
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Preview canvas unavailable');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

async function thumbnail(dataUrl: string): Promise<Blob> {
  // A hidden background page may never paint, leaving HTMLImageElement.decode()
  // pending indefinitely. Decode the browser's local data URL without a document.
  const image = await createImageBitmap(await (await fetch(dataUrl)).blob());
  let canvas: OffscreenCanvas;
  try {
    canvas = resize(image, scaleToFit(image.width, image.height));
  } finally {
    image.close();
  }

  // Spend quality before pixels: lower the encoder quality first, shrink only when that isn't enough.
  for (;;) {
    for (const quality of [0.6, 0.5, 0.4]) {
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
      if (blob.size <= TARGET_BYTES) return blob;
    }
    if (Math.max(canvas.width, canvas.height) <= 80) throw new Error('Preview exceeds byte budget');
    canvas = resize(canvas, 0.85);
  }
}

function eligible(
  tab: Tabs.Tab | undefined,
  href: string
): tab is Tabs.Tab & { id: number; windowId: number } {
  return (
    tab !== undefined &&
    tab.id !== undefined && tab.id >= 0 &&
    tab.windowId !== undefined && tab.windowId >= 0 &&
    tab.active && tab.incognito === false &&
    tab.url === href && tab.status === 'complete' && !tab.pendingUrl
  );
}

// Before/after queries alone can't rule out switching away and back during captureVisibleTab.
function watchTab(tabs: Tabs.Static, tabId: number, windowId: number, cancel: () => void) {
  const activated = (info: Tabs.OnActivatedActiveInfoType) => {
    if (info.windowId === windowId) cancel();
  };
  const updated = (id: number, change: Tabs.OnUpdatedChangeInfoType) => {
    if (id === tabId && (change.url !== undefined || change.status !== undefined)) cancel();
  };
  const detached = (id: number) => {
    if (id === tabId) cancel();
  };
  tabs.onActivated.addListener(activated);
  tabs.onUpdated.addListener(updated);
  tabs.onDetached.addListener(detached);
  return () => {
    tabs.onActivated.removeListener(activated);
    tabs.onUpdated.removeListener(updated);
    tabs.onDetached.removeListener(detached);
  };
}

// Chromium allows two captureVisibleTab calls per second across all windows.
const recentCaptures: number[] = [];
function reserveCapture(): number {
  const now = performance.now();
  if (recentCaptures.length === 2) {
    const delay = recentCaptures[0] + 1000 - now;
    if (delay > 0) return Math.ceil(delay);
    recentCaptures.shift();
  }
  recentCaptures.push(now);
  return 0;
}

/** Called only after a successful save, separately from the storage writer and its reply. */
export async function capturePreview(
  request: CaptureRequest,
  sender: Runtime.MessageSender
): Promise<void> {
  const { url, id, width, height } = request;
  // The tab's own URL, not sender.url: that is the URL the page had when its script started, so
  // after an in-page navigation (X, YouTube and every other single-page app) it names the old page
  // and the capture was silently skipped.
  const { tab } = sender;
  const href = tab?.url;
  if (
    pending.has(url) || sender.frameId !== 0 || !sender.id ||
    ('documentLifecycle' in sender && sender.documentLifecycle !== 'active') ||
    !href || !isWebUrl(href) || !eligible(tab, href) || pageUrl(href) !== url ||
    !Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(height) || height <= 0
  ) return;

  const { id: tabId, windowId } = tab;
  const current = () => pending.get(url) === request;
  const cancel = () => {
    if (current()) pending.delete(url);
  };
  pending.set(url, request);
  let stopWatching: (() => void) | undefined;
  try {
    const { runtime, storage, tabs, windows } = await extensionApi();
    if (sender.id !== runtime.id || await hasPreview(url) || !current()) return;

    stopWatching = watchTab(tabs, tabId, windowId, cancel);
    const key = STORAGE_KEYS.HIGHLIGHT_PREFIX + id;
    const matchesSource = async () => {
      const [items, win, active] = await Promise.all([
        storage.local.get(key),
        windows.get(windowId),
        tabs.query({ active: true, windowId }),
      ]);
      const saved = items[key] as Highlight | undefined;
      return current() && saved?.id === id && saved.url === url &&
        win.id === windowId && win.incognito === false && win.focused &&
        active.length === 1 && active[0].id === tabId && active[0].windowId === windowId &&
        eligible(active[0], href);
    };

    while (current() && await matchesSource()) {
      let dataUrl: string;
      if (typeof tabs.captureTab === 'function') {
        // Firefox can target this exact tab and avoid producing a full-sized screenshot.
        dataUrl = await tabs.captureTab(tabId, { format: 'png', scale: scaleToFit(width, height) });
      } else {
        const delay = reserveCapture();
        if (delay) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue; // recheck the source after waiting for quota
        }
        dataUrl = await tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 80 });
      }
      if (!current()) return;
      const image = await thumbnail(dataUrl);
      if (current() && await matchesSource()) await storePreview(url, image);
      return;
    }
  } finally {
    stopWatching?.();
    cancel();
  }
}
