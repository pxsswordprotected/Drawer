import { isLinkModifier, openSavedPage } from '@/shared/openPage';
import { extensionApi, isExtensionContext } from '@/shared/storage';

// Only React's own headers can request a thumbnail. The page can modify DOM
// attributes (including data-page-url) or dispatch synthetic pointer events.
export const previewTargets = new WeakMap<HTMLElement, string>();

async function thumbnail(url: string): Promise<ImageBitmap | null> {
  const api = await extensionApi();
  const encoded: string | null = await api.runtime.sendMessage({ type: 'readPreview', url });
  if (!encoded) return null;
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return createImageBitmap(new Blob([bytes]));
}

// Horizontal travel is limited to the drawer's own width: the image shifts toward the
// pointer but never leaves the column the titles are in, so it can't cover other UI.
function leftFor(pointerX: number, width: number, bounds: DOMRect): number {
  const gap = 8;
  const lo = Math.max(gap, bounds.left);
  const hi = Math.max(lo, Math.min(innerWidth - gap, bounds.right) - width);
  return Math.min(Math.max(pointerX - width / 2, lo), hi);
}

// The drawer's open shadow tree isolates styles, not data. Paint a bitmap in a
// separate closed tree: no image src, object URL or readable canvas in the page.
function display(
  bitmap: ImageBitmap,
  title: DOMRect,
  pointerX: number,
  bounds: DOMRect
): { panel: HTMLElement; width: number } {
  const gap = 8;
  const above = title.top - gap * 2;
  const below = innerHeight - title.bottom - gap * 2;
  const scale = Math.min(312 / bitmap.width, (innerWidth - gap * 2) / bitmap.width,
    Math.max(above, below) / bitmap.height);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const onTop = above >= height;
  const panel = document.createElement('div');
  // Transparent padding bridges the gap so users can move into the picture.
  panel.className = `fixed pointer-events-auto z-[1001] ${onTop ? 'pb-2' : 'pt-2'}`;
  panel.dataset.pagePreview = '';
  panel.style.left = `${leftFor(pointerX, width, bounds)}px`;
  panel.style.top = `${onTop ? title.top - height - gap : title.bottom}px`;
  const frame = document.createElement('div');
  frame.className = 'rounded-lg overflow-hidden shadow-card ring-1 ring-edge';
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  frame.attachShadow({ mode: 'closed' }).append(canvas);
  panel.append(frame);
  return { panel, width };
}

/** Share the drawer's link modifier with previews without rendering on pointer movement. */
export function watchPageTitles(list: HTMLElement): () => void {
  const root = list.getRootNode();
  const enabled = root instanceof ShadowRoot && isExtensionContext();
  let active: HTMLElement | null = null;
  let panel: HTMLElement | null = null;
  let panelWidth = 0;
  let pointerX = 0;
  let timer: number | undefined;
  let generation = 0;
  let lastShown = 0;
  // Releasing the modifier is not "leave": the natural way to click the picture is to look at it,
  // let go of Cmd and then click. So the picture outlives the key while the pointer is on it or
  // pressing it, and for a short grace while the pointer travels from the title to it.
  const RELEASE_GRACE_MS = 700;
  let overPanel = false;
  let pressed = false;
  let grace: number | undefined;

  const dismiss = () => {
    generation++;
    clearTimeout(timer);
    clearTimeout(grace);
    overPanel = pressed = false;
    if (panel) lastShown = performance.now();
    panel?.remove();
    panel = active = null;
    observer.disconnect();
  };
  const observer = new MutationObserver(() => {
    if (active && (!list.contains(active) || !active.querySelector(':scope > p'))) dismiss();
  });

  function select(header: HTMLElement | null) {
    if (header === active) return;
    dismiss();
    const url = header && previewTargets.get(header);
    if (!header || !url || !header.querySelector(':scope > p')) return;
    active = header;
    observer.observe(list, { childList: true, subtree: true });
    const request = generation;
    timer = window.setTimeout(async () => {
      try {
        const bitmap = await thumbnail(url);
        if (!bitmap) return;
        try {
          if (request !== generation || !header.isConnected) return;
          ({ panel, width: panelWidth } = display(
            bitmap,
            header.getBoundingClientRect(),
            pointerX,
            list.getBoundingClientRect()
          ));
          // Clicking the picture opens the page it shows, like Cmd-click on the title. The URL
          // comes from this closure, not the DOM, and only a real click counts: page scripts can
          // reach the open shadow tree and call .click() on the panel.
          panel.style.cursor = 'pointer';
          panel.addEventListener('click', (e) => {
            if (!e.isTrusted) return;
            e.preventDefault();
            void openSavedPage(url);
            dismiss();
          });
          panel.addEventListener('pointerenter', () => {
            overPanel = true;
            clearTimeout(grace);
          });
          panel.addEventListener('pointerleave', () => {
            overPanel = false;
            if (!list.hasAttribute('data-link-mod')) startGrace();
          });
          panel.addEventListener('pointerdown', (e) => {
            if (!e.isTrusted) return;
            pressed = true;
            clearTimeout(grace);
            const done = () => {
              pressed = false;
              if (panel && !overPanel && !list.hasAttribute('data-link-mod')) startGrace();
            };
            window.addEventListener('pointerup', done, { once: true, capture: true });
            window.addEventListener('pointercancel', done, { once: true, capture: true });
          });
          root.appendChild(panel);
        } finally {
          bitmap.close();
        }
      } catch {
        if (request === generation) dismiss();
      }
    }, lastShown && performance.now() - lastShown < 500 ? 80 : 180);
  }

  function startGrace() {
    clearTimeout(grace);
    grace = window.setTimeout(() => {
      if (!overPanel && !pressed && !list.hasAttribute('data-link-mod')) dismiss();
    }, RELEASE_GRACE_MS);
  }
  const releaseModifier = () => {
    if (!panel) dismiss(); // nothing to click yet: cancel the pending request
    else if (!overPanel && !pressed) startGrace();
  };

  const sync = (e: KeyboardEvent | PointerEvent) => {
    if (!e.isTrusted) return;
    if (e instanceof PointerEvent) {
      pointerX = e.clientX;
      // Once the pointer is on the image it stays put, or the image would run from the pointer
      if (panel && !e.composedPath().includes(panel)) {
        panel.style.left = `${leftFor(pointerX, panelWidth, list.getBoundingClientRect())}px`;
      }
    }
    const held = isLinkModifier(e);
    if (held === list.hasAttribute('data-link-mod')) return;
    list.toggleAttribute('data-link-mod', held);
    if (!held) releaseModifier();
    else {
      clearTimeout(grace);
      if (enabled) select(list.querySelector('[data-linkable]:hover'));
    }
  };
  const over = (e: Event) => {
    if (!e.isTrusted || !(e instanceof PointerEvent) || !isLinkModifier(e)) return;
    if (!(e.target instanceof HTMLElement) || panel?.contains(e.target)) return;
    const header = e.target.closest<HTMLElement>('[data-linkable]');
    select(header && list.contains(header) ? header : null);
  };
  const out = (e: Event) => {
    if (!active || !e.isTrusted || !(e instanceof PointerEvent)) return;
    const next = e.relatedTarget;
    if (next instanceof Node && (active.contains(next) || panel?.contains(next))) return;
    dismiss();
  };
  const clear = () => {
    list.removeAttribute('data-link-mod');
    dismiss();
    lastShown = 0;
  };
  const events = new AbortController();
  const options = { capture: true, signal: events.signal };
  window.addEventListener('keydown', sync, options);
  window.addEventListener('keyup', sync, options);
  window.addEventListener('pointermove', sync, options);
  // Capture also delivers blur from every element inside the page (the drawer losing focus to
  // the picture being pressed), so only the window's own blur counts
  window.addEventListener('blur', (e) => e.target === window && clear(), options);
  if (enabled) {
    root.addEventListener('pointerover', over, options);
    root.addEventListener('pointerout', out, options);
    // A press on the picture is the start of a click on it, so it must not dismiss it
    root.addEventListener(
      'pointerdown',
      (e) => {
        if (!panel || !e.composedPath().includes(panel)) dismiss();
      },
      options
    );
    root.addEventListener('scroll', dismiss, options);
    window.addEventListener('resize', dismiss, options);
  }
  return () => {
    events.abort();
    clear();
  };
}

