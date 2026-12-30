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
function blink(element: HTMLElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const lit = { backgroundColor: background['row-selected'] };
  const dark = { backgroundColor: 'transparent' };
  element.animate([lit, { ...dark, offset: 0.33 }, { ...lit, offset: 0.66 }, lit], {
    duration: 240,
    easing: 'steps(1, end)',
  });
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
  onDrop: (folderId: string | null) => void
) {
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

  const move = (e: PointerEvent) => {
    if (cancelled) return;
    if (!drag) {
      if (Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < DRAG_THRESHOLD) return;
      drag = dragCard(page);
      document.body.append(drag.card);
      document.documentElement.setAttribute('data-page-drag', '');
      row.setAttribute('data-dragged', '');
      getSelection()?.removeAllRanges();
    }
    const target = document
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
    document.documentElement.removeAttribute('data-page-drag');
    row.removeAttribute('data-dragged');
  };

  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', end);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('blur', end);
    putDown();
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
    if (dragged) swallowClick();
    if (!target) return;
    onDrop(target.dataset.dropFolder || null);
    blink(target.querySelector<HTMLElement>('[data-drop-box]') ?? target);
  };

  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    cancelled = true; // the button is still down: its release is still to be swallowed
    putDown();
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', end);
  window.addEventListener('keydown', key, true);
  window.addEventListener('blur', end);
}
