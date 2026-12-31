import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { scrollParent } from '@/shared/scrollParent';

const HINT = 'Right-click for options';
const DELAY_MS = 700; // how long the pointer rests on a title before the hint shows
const WIDTH = 152;
const HEIGHT = 24;
const EDGE = 8; // least distance kept from the list's edges
const OFFSET = 16; // distance from the pointer

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * The hint that a row (a page title's header, or a folder's `row`) has a right-click menu. Returns
 * the element to render: it shows
 * once the pointer has rested on the header for DELAY_MS, sits by the pointer, and goes the moment
 * the pointer leaves, a button goes down, a key is pressed or the list scrolls. It stays out of the way
 * while the link modifier is held (that shows the page preview) and over a title being renamed.
 * It is drawn in the drawer's root, not inside the header, so a dimmed page does not dim it.
 */
export function usePageHint(
  anchor: RefObject<HTMLElement>,
  enabled: boolean,
  row = '[data-page-header]'
): ReactNode {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const [root, setRoot] = useState<Element | ShadowRoot | null>(null);

  useEffect(() => {
    const header = anchor.current?.closest<HTMLElement>(row);
    if (!enabled || !header) return;
    const node = header.getRootNode();
    setRoot(node instanceof ShadowRoot ? node : document.body);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let shown = false;
    let x = 0;
    let y = 0;

    const hide = () => {
      clearTimeout(timer);
      if (!shown) return;
      shown = false;
      setAt(null);
    };
    const show = () => {
      if (header.closest('[data-link-mod]')) return;
      const bounds = (scrollParent(header) ?? header).getBoundingClientRect();
      const below = y + OFFSET;
      shown = true;
      setAt({
        left: clamp(x - WIDTH / 2, bounds.left + EDGE, bounds.right - WIDTH - EDGE),
        top: below + HEIGHT + EDGE > bounds.bottom ? y - OFFSET - HEIGHT : below,
      });
    };
    const onMove = (e: PointerEvent) => {
      // once shown it stays put until the pointer leaves; a held button is a drag, not a rest
      if (shown || e.buttons) return;
      clearTimeout(timer);
      if ((e.target as HTMLElement).closest('textarea, input')) return;
      x = e.clientX;
      y = e.clientY;
      timer = setTimeout(show, DELAY_MS);
    };

    header.addEventListener('pointermove', onMove);
    header.addEventListener('pointerleave', hide);
    header.addEventListener('pointerdown', hide);
    header.addEventListener('contextmenu', hide);
    header.addEventListener('wheel', hide, { passive: true });
    window.addEventListener('keydown', hide, true);
    return () => {
      hide();
      header.removeEventListener('pointermove', onMove);
      header.removeEventListener('pointerleave', hide);
      header.removeEventListener('pointerdown', hide);
      header.removeEventListener('contextmenu', hide);
      header.removeEventListener('wheel', hide);
      window.removeEventListener('keydown', hide, true);
    };
  }, [anchor, enabled, row]);

  if (!at || !root) return null;
  return createPortal(
    <div
      role="tooltip"
      data-page-hint
      style={{ left: at.left, top: at.top, width: WIDTH, height: HEIGHT }}
      className="pointer-events-none fixed z-[1001] flex items-center justify-center whitespace-nowrap rounded-control bg-control text-caption text-muted shadow-panel ring-1 ring-edge ring-1 ring-edge"
    >
      {HINT}
    </div>,
    root
  );
}
