import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { PanelLeft } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { line } from '@/design/tokens';
import { useFlyout } from './useFlyoutDials';

const GUTTER = 48; // the space left of the list (px-12)

interface Props {
  /** The sidebar is kept open, in its own column */
  docked: boolean;
  onToggle: () => void;
  /** Where the docked sidebar's rows begin: the peeking one's begin at the same height */
  column: RefObject<HTMLElement>;
  /** The sidebar, for peeking */
  children: ReactNode;
}

/** Something in the sidebar is in use that must not be taken away: a field, or a menu */
const busy = (area: HTMLElement) =>
  !!area.querySelector('[data-context-menu]') ||
  (area.contains(document.activeElement) && document.activeElement!.matches('input, textarea'));

/**
 * The sidebar's button in the page's top left. A click keeps the sidebar open or puts it away.
 * While it is away, resting the mouse on the button peeks at it: it comes out over the page,
 * moving nothing, and goes as soon as the pointer is elsewhere. A page being dragged opens it from
 * anywhere in the gutter at the window's left, to be dropped on a folder.
 */
export function SidebarToggle({ docked, onToggle, column, children }: Props) {
  const areaRef = useRef<HTMLDivElement>(null);
  // While peeking: how far down the window the sidebar's rows begin
  const [peek, setPeek] = useState<number | null>(null);
  const peeking = !docked && peek !== null;
  const { shadow, keepOpen } = useFlyout();

  useEffect(() => {
    if (docked) return;
    const onDrag = (e: PointerEvent) => {
      if (e.clientX >= GUTTER || !document.documentElement.hasAttribute('data-page-drag')) return;
      setPeek(column.current!.getBoundingClientRect().top);
    };
    window.addEventListener('pointermove', onDrag);
    return () => window.removeEventListener('pointermove', onDrag);
  }, [docked, column]);

  // Tuning it on the dev server: it stays out while the pointer is away at the dials
  useEffect(() => {
    if (!keepOpen || docked) return;
    setPeek(column.current!.getBoundingClientRect().top);
    return () => setPeek(null);
  }, [keepOpen, docked, column]);

  useEffect(() => {
    if (!peeking) return;
    const area = areaRef.current!;
    // Watched on the window, not as a leave: going off the window's edge keeps it open
    const onMove = (e: PointerEvent) => {
      if (keepOpen || area.contains(e.target as Node) || busy(area)) return;
      setPeek(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !keepOpen && !busy(area)) setPeek(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [peeking, keepOpen]);

  return (
    <div ref={areaRef}>
      {/* The full height of the window from its left edge, so the way from the button to any folder
          never leaves it. Its rows stand where the docked ones do: kept off-scale, 48px of gutter,
          the 176px column and 8px for the rows' tint */}
      {peeking && (
        <div
          data-sidebar-peek
          className="fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col bg-surface pl-12 pr-2"
          // kept: the padding is measured (the search can grow); the shadow is tuned
          // (useFlyoutDials), after the 1px edge every floating surface has
          style={{ paddingTop: peek, boxShadow: `0 0 0 1px ${line.edge}, ${shadow}` }}
        >
          {children}
        </div>
      )}
      {/* kept off-scale: the button sits in the page's gutter, level with the search input */}
      <div className="fixed left-[10px] top-[46px] z-50">
        <IconButton
          label={docked ? 'Hide folders' : 'Show folders'}
          title={docked ? 'Hide folders' : undefined}
          aria-expanded={docked || peeking}
          active={docked || peeking}
          onPointerEnter={(e) => {
            if (docked || e.pointerType === 'touch') return;
            setPeek(column.current!.getBoundingClientRect().top);
          }}
          onClick={() => {
            setPeek(null);
            onToggle();
          }}
        >
          <PanelLeft size={16} strokeWidth={1.5} />
        </IconButton>
      </div>
    </div>
  );
}
