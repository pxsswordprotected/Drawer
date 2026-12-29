import '../index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { ContentApp } from './ContentApp';
import { createShadowRootUI } from './shadowRoot';
import { followSelectionInPdf, initMarkDimming } from './pageHighlighter';
import { initHighlightHover } from './highlightHover';
import { useDrawerStore } from '@/store/drawerStore';
import { initDebugLog } from '@/shared/debugLog';
import { isPdfViewerUrl } from '@/shared/pageUrl';
import fontDataUrl from '../../public/fonts/Geist-Variable.woff2';

if (__DRAWER_DEBUG__) initDebugLog();
initMarkDimming();
if (isPdfViewerUrl(location)) followSelectionInPdf();

// Cross-browser runtime API (Firefox exposes `browser`, Chrome exposes `chrome`)
const runtime = (typeof browser !== 'undefined' ? browser : chrome).runtime;

// Create shadow DOM and mount React
const { shadowRoot, reactRoot } = createShadowRootUI();
initHighlightHover(shadowRoot);

// Inject built CSS into shadow root
const cssUrl = runtime.getURL('content.css');
const link = document.createElement('link');
link.rel = 'stylesheet';
link.href = cssUrl;
shadowRoot.prepend(link);

// Geist: @font-face does not work inside a shadow root, so the face goes on the page's
// document. Its bytes ship inside the bundle and are handed over as data: a stylesheet rule
// pointing at the extension's file is a font request the page's CSP (`font-src`) can refuse,
// which would drop the UI to the system font.
// A font that fails to register must not stop the UI from mounting: it falls back to system-ui.
try {
  const fontBytes = Uint8Array.from(atob(fontDataUrl.slice(fontDataUrl.indexOf(',') + 1)), (c) =>
    c.charCodeAt(0)
  );
  const geist = new FontFace('Geist', fontBytes.buffer, {
    weight: '100 900',
    style: 'normal',
    display: 'swap',
  });
  document.fonts.add(geist);
  geist.load().catch(() => {});
} catch (error) {
  console.warn('Drawer: could not register the Geist font', error);
}

// Render ContentApp
const root = ReactDOM.createRoot(reactRoot);
root.render(
  <React.StrictMode>
    <ContentApp />
  </React.StrictMode>
);

// Our PDF viewer runs this script as a page of the extension: commands reach it directly, since
// the background can only message content scripts
if (isPdfViewerUrl(location)) {
  chrome.commands.onCommand.addListener((command: string) => {
    if (command === 'toggle-drawer' && document.hasFocus()) {
      useDrawerStore.getState().toggleDrawer('keyboard');
    }
  });
}

// Listen for messages from background script
runtime.onMessage.addListener((message: { type: string }) => {
  if (message.type === 'TOGGLE_DRAWER') {
    useDrawerStore.getState().toggleDrawer('keyboard');
  }
});
