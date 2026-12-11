import { pageUrl } from '@/shared/pageUrl';
import { extensionApi, isExtensionContext } from '@/shared/storage';
import type { Highlight } from '@/shared/types';

// Wait for a paint without the selection button. Never hide an open drawer to
// take a picture: a later save can fill a missing preview instead.
export function requestPageCapture(ui: ShadowRoot, { id, url }: Highlight): void {
  if (!isExtensionContext() || document.hidden) return;
  const unsafe = () =>
    document.hidden || pageUrl() !== url || !ui.host.isConnected ||
    ui.querySelector('[data-selection-plus-icon], [data-highlight-tooltip], [data-drawer-visible]');

  async function capture() {
    const api = await extensionApi();
    if (unsafe() || api.extension.inIncognitoContext) return;

    const cancel = () => {
      void api.runtime.sendMessage({ type: 'cancelPreviewCapture', url }).catch(() => undefined);
    };
    const observer = new MutationObserver(() => {
      if (unsafe()) cancel();
    });
    observer.observe(ui, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['data-drawer-visible'],
    });
    document.addEventListener('visibilitychange', cancel);
    window.addEventListener('pagehide', cancel);
    try {
      await api.runtime.sendMessage({
        type: 'capturePreview', id, url, width: window.innerWidth, height: window.innerHeight,
      });
    } finally {
      observer.disconnect();
      document.removeEventListener('visibilitychange', cancel);
      window.removeEventListener('pagehide', cancel);
    }
  }

  requestAnimationFrame(() => requestAnimationFrame(() => {
    void capture().catch(() => console.warn('Drawer: preview capture unavailable'));
  }));
}
