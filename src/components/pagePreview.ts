import { isLinkModifier } from '@/shared/openPage';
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

// The drawer's open shadow tree isolates styles, not data. Paint a bitmap in a
// separate closed tree: no image src, object URL or readable canvas in the page.
function display(bitmap: ImageBitmap, title: DOMRect): HTMLElement {
  const gap = 8;
  const above = title.top - gap * 2;
  const below = innerHeight - title.bottom - gap * 2;
  const scale = Math.min(264 / bitmap.width, (innerWidth - gap * 2) / bitmap.width,
    Math.max(above, below) / bitmap.height);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const onTop = above >= height;
  const panel = document.createElement('div');
  // Transparent padding bridges the gap so users can move into the picture.
  panel.className = `fixed pointer-events-auto z-[1001] ${onTop ? 'pb-2' : 'pt-2'}`;
  panel.dataset.pagePreview = '';
  panel.style.left = `${Math.max(gap, Math.min(title.left, innerWidth - width - gap))}px`;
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
  return panel;
}

/** Share the drawer's link modifier with previews without rendering on pointer movement. */
export function watchPageTitles(list: HTMLElement): () => void {
  const root = list.getRootNode();
  const enabled = root instanceof ShadowRoot && isExtensionContext();
  let active: HTMLElement | null = null;
  let panel: HTMLElement | null = null;
  let timer: number | undefined;
  let generation = 0;
  let lastShown = 0;

  const dismiss = () => {
    generation++;
    clearTimeout(timer);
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
          panel = display(bitmap, header.getBoundingClientRect());
          root.appendChild(panel);
        } finally {
          bitmap.close();
        }
      } catch {
        if (request === generation) dismiss();
      }
    }, lastShown && performance.now() - lastShown < 500 ? 80 : 180);
  }

  const sync = (e: KeyboardEvent | PointerEvent) => {
    if (!e.isTrusted) return;
    const held = isLinkModifier(e);
    if (held === list.hasAttribute('data-link-mod')) return;
    list.toggleAttribute('data-link-mod', held);
    if (!held) dismiss();
    else if (enabled) select(list.querySelector('[data-linkable]:hover'));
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
  window.addEventListener('blur', clear, options);
  if (enabled) {
    root.addEventListener('pointerover', over, options);
    root.addEventListener('pointerout', out, options);
    root.addEventListener('pointerdown', dismiss, options);
    root.addEventListener('scroll', dismiss, options);
    window.addEventListener('resize', dismiss, options);
  }
  return () => {
    events.abort();
    clear();
  };
}

