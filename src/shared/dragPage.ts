// Dragging a page onto a folder, as a file is dragged in a Mac window. A press on a title becomes
// a drag once the pointer has travelled DRAG_THRESHOLD with the button down: distance, not time,
// so a click stays a click however long it is held, and a drag starts the moment it is meant.
// Apple's guidance shows the drag image at about 3 points and Windows' default is 4px.
import { background } from '@/design/tokens';
import './dragPage.css';

const DRAG_THRESHOLD = 4;
const CARD_WIDTH = 248;
const CARD_OFFSET = 16; // from the pointer, so the folder under it stays readable
const EDGE = 8; // least distance the card keeps from the window's edges
/** The drop target that makes a folder. Folder ids are UUIDs, so it cannot be one */
export const NEW_FOLDER = 'new';

export interface DraggedPage {
  title: string;
  summary: string;
  folderId: string | null;
}

/** The card that travels with the pointer: the page, and where letting go would put it */
function dragCard(page: DraggedPage) {
  const card = document.createElement('div');
  card.setAttribute('aria-hidden', 'true');
  card.setAttribute('data-drag-card', '');
  card.className =
    'pointer-events-none fixed left-0 top-0 z-[1001] rounded-control bg-control px-3 py-2 opacity-90 shadow-panel ring-1 ring-edge';
  card.style.width = `${CARD_WIDTH}px`;
  const line = (className: string, text: string) => {
    const element = card.appendChild(document.createElement('div'));
    element.className = className;
    element.textContent = text;
    return element;
  };
  line('truncate text-compact text-primary', page.title);
  line('truncate text-caption text-primary', page.summary);
  const destination = line('mt-1 truncate text-caption font-active text-primary', '');
  destination.hidden = true;
  return { card, destination };
}

/** The classic Mac double blink of a folder that has just taken something in */
function blink(element: HTMLElement): Animation | undefined {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const lit = { backgroundColor: background['row-selected'] };
  const dark = { backgroundColor: 'transparent' };
  return element.animate([lit, { ...dark, offset: 0.33 }, { ...lit, offset: 0.66 }, lit], {
    duration: 240,
    easing: 'steps(1, end)',
  });
}

interface Options {
  /** Where the card goes, and what says a drag is on. The drawer's lives in a shadow root */
  host?: HTMLElement;
  /** The press has travelled far enough: it is a drag now */
  onStart?: () => void;
  /** The drag is over, after the blink if the page was dropped somewhere */
  onEnd?: () => void;
}

/**
 * Watches a press on `row`'s title. Folder rows say what they are with `data-drop-folder` (an id,
 * '' for no folder, or NEW_FOLDER) and `data-drop-name`. Escape, or letting go anywhere else,
 * leaves the page where it was.
 */
export function startPageDrag(
  press: { clientX: number; clientY: number },
  row: HTMLElement,
  page: DraggedPage,
  onDrop: (folderId: string | null) => void,
  { host = document.body, onStart, onEnd }: Options = {}
) {
  // Taken now: what was pressed may be gone by the time the pointer moves
  const root = row.getRootNode() as Document | ShadowRoot;
  const flagged = host === document.body ? document.documentElement : host;
  let pointer = { clientX: press.clientX, clientY: press.clientY };
  let drag: ReturnType<typeof dragCard> | null = null;
  let over: HTMLElement | null = null;
  let cancelled = false;

  const aim = (target: HTMLElement | null) => {
    if (target === over || !drag) return;
    over?.removeAttribute('data-drop-over');
    over = target;
    over?.setAttribute('data-drop-over', '');
    drag.destination.textContent = over ? `Move to ${over.dataset.dropName}` : '';
    drag.destination.hidden = !over;
  };

  const move = (e: { clientX: number; clientY: number }) => {
    if (cancelled) return;
    pointer = { clientX: e.clientX, clientY: e.clientY };
    if (!drag) {
      if (Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < DRAG_THRESHOLD) return;
      drag = dragCard(page);
      host.append(drag.card);
      flagged.setAttribute('data-page-drag', '');
      row.setAttribute('data-dragged', '');
      getSelection()?.removeAllRanges();
      onStart?.();
    }
    const target = root
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('[data-drop-folder]');
    // Its own folder is no destination
    aim(target && target.dataset.dropFolder !== (page.folderId ?? '') ? target : null);
    // Placed after aiming: naming the destination makes the card taller. Near the window's foot
    // it goes above the pointer, or it would cover what is aimed at
    const x = Math.min(e.clientX + CARD_OFFSET, innerWidth - CARD_WIDTH - EDGE);
    const height = drag.card.offsetHeight;
    const below = e.clientY + CARD_OFFSET;
    const y = below + height <= innerHeight - EDGE ? below : e.clientY - CARD_OFFSET - height;
    drag.card.style.transform = `translate(${x}px, ${y}px)`;
  };

  const putDown = () => {
    aim(null);
    drag?.card.remove();
    flagged.removeAttribute('data-page-drag');
    row.removeAttribute('data-dragged');
  };

  // The wheel moves the folders under a pointer that stays put
  const scrolled = () => drag && move(pointer);
  const noSelect = (e: Event) => drag && e.preventDefault();

  const end = () => {
    window.removeEventListener('scroll', scrolled, true);
    root.removeEventListener('scroll', scrolled, true);
    window.removeEventListener('selectstart', noSelect, true);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('blur', abandon);
    window.removeEventListener('pointercancel', abandon);
    putDown();
  };

  const abandon = () => {
    const dragged = !!drag;
    end();
    if (dragged) onEnd?.();
  };

  // The browser still clicks what was pressed: after a drag that click means nothing
  const swallowClick = () => {
    const swallow = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true));
  };

  const release = () => {
    const target = cancelled ? null : over;
    const dragged = !!drag;
    end();
    if (!dragged) return;
    swallowClick();
    if (!target) return onEnd?.();
    onDrop(target.dataset.dropFolder || null);
    const blinked = blink(target.querySelector<HTMLElement>('[data-drop-box]') ?? target);
    if (blinked) void blinked.finished.then(onEnd, onEnd);
    else onEnd?.();
  };

  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    cancelled = true; // the button is still down: its release is still to be swallowed
    putDown();
    onEnd?.();
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', abandon);
  window.addEventListener('keydown', key, true);
  window.addEventListener('blur', abandon);
  window.addEventListener('scroll', scrolled, true);
  // A scroll inside a shadow root does not reach the window
  if (root !== document) root.addEventListener('scroll', scrolled, true);
  window.addEventListener('selectstart', noSelect, true);
}
