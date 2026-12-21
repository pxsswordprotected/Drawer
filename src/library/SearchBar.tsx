import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from './SearchBar.module.css';

const SCOPES = ['Highlights', 'Notes', 'Pages'] as const;
type Scope = (typeof SCOPES)[number];

/** The search row. Searching is not built yet: the box and the scope picker only hold their values. */
export const SearchBar: React.FC = () => {
  const [query, setQuery] = useState('');
  return (
    <div className="flex items-center gap-4 pb-4 border-b border-text-secondary">
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search…"
        aria-label="Search"
        className="flex-1 min-w-0 bg-transparent text-base text-text-main placeholder:text-text-secondary outline-none"
      />
      <ScopePicker />
    </div>
  );
};

/**
 * What the search looks through. Closed, it is a pill showing the current scope; a click opens it to
 * the right with every scope, and picking one closes it around that one. The scopes keep their order:
 * the row slides so the current one sits in the closed pill.
 */
const ScopePicker: React.FC = () => {
  const [scope, setScope] = useState<Scope>('Highlights');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  // Widths of the closed and open pill, and how far the row slides left when closed
  const [box, setBox] = useState<{ closed: number; open: number; shift: number } | null>(null);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      const current = row.querySelector<HTMLElement>(`[data-scope="${scope}"]`);
      if (!current) return;
      setBox({ closed: current.offsetWidth, open: row.offsetWidth, shift: current.offsetLeft });
    };
    measure();
    const observer = new ResizeObserver(measure); // the web font arriving changes the widths
    observer.observe(row);
    return () => observer.disconnect();
  }, [scope]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    // Holds the closed pill's place in the row; the open pill spreads over whatever is to its right
    <div ref={rootRef} className="relative shrink-0 h-8" style={{ width: box?.closed }}>
      {/* A raised control, like the drawer's buttons: button fill, bevel, 8px radius. Hover only
          lightens it while closed; open, each scope reacts on its own. */}
      <div
        data-open={open || undefined}
        className={`${styles.pill} absolute left-0 inset-y-0 z-10 flex items-center overflow-hidden rounded bg-button shadow-bevel hover:bg-button-hover data-[open]:hover:bg-button`}
        style={{ width: box ? (open ? box.open : box.closed) : undefined }}
      >
        <div
          ref={rowRef}
          className={`${styles.row} flex w-max`}
          style={{ transform: `translateX(${box && !open ? -box.shift : 0}px)` }}
        >
          {SCOPES.map((s) => {
            const current = s === scope;
            const shown = open || current;
            return (
              <button
                key={s}
                type="button"
                data-scope={s}
                data-shown={shown || undefined}
                tabIndex={shown ? 0 : -1}
                aria-hidden={shown ? undefined : true}
                aria-expanded={current ? open : undefined}
                aria-pressed={open ? current : undefined}
                onClick={() => {
                  if (open) setScope(s);
                  setOpen(!open);
                }}
                className={`${styles.option} px-2 py-1 text-base whitespace-nowrap ${
                  current ? 'text-text-main' : 'text-text-secondary-raised hover:text-text-main'
                }`}
              >
                {s}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
