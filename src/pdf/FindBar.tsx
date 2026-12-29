import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFViewer } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs';
import { IconButton } from '@/components/ui/IconButton';
import { documentText, matchesIn, rangesIn } from './findText';

const ALL = 'pdf-find';
const CURRENT = 'pdf-find-current';

interface Match {
  page: number; // from 1
  nth: number; // among the page's matches
}

/**
 * Find in the document, on the platform's Find keys. The browser's own Find sees only the unseen
 * text laid over the pages near the view, broken at every line, and paints it over the print.
 * Matches are marked with CSS highlights, which leave the text (and the marks in it) untouched.
 */
export const FindBar: React.FC<{
  doc: PDFDocumentProxy;
  viewer: React.RefObject<PDFViewer>;
  container: React.RefObject<HTMLDivElement>;
  onClose: () => void;
  /** Changes each time Find is asked for again: the box takes focus back */
  asked: number;
}> = ({ doc, viewer, container, onClose, asked }) => {
  const [query, setQuery] = useState('');
  const [pages, setPages] = useState<string[] | null>(null);
  // The match gone to: `index` into the matches it was chosen from
  const [at, setAt] = useState<{ of: Match[]; index: number }>({ of: [], index: 0 });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let gone = false;
    void documentText(doc).then((text) => !gone && setPages(text));
    return () => {
      gone = true;
    };
  }, [doc]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [asked]);

  const matches = useMemo<Match[]>(
    () =>
      pages?.flatMap((text, i) => matchesIn(text, query).map((_, nth) => ({ page: i + 1, nth }))) ??
      [],
    [pages, query]
  );

  // A new search starts from the page being read
  if (at.of !== matches) {
    const from = viewer.current?.currentPageNumber ?? 1;
    const first = matches.findIndex((m) => m.page >= from);
    setAt({ of: matches, index: Math.max(first, 0) });
  }

  // Marks the matches on the drawn pages, again whenever their text is built or cut
  useEffect(() => {
    const box = container.current!;
    const current = at.of[at.index];
    let going = !!current; // until the match is scrolled to: its page may not be drawn yet
    let frame = 0;
    const paint = () => {
      frame = 0;
      const all: Range[] = [];
      let chosen: Range | undefined;
      for (const layer of box.querySelectorAll('.page .textLayer')) {
        const page = Number(layer.closest<HTMLElement>('.page')!.dataset.pageNumber);
        const ranges = rangesIn(layer, query);
        if (current?.page === page) chosen = ranges.splice(current.nth, 1)[0];
        all.push(...ranges);
      }
      CSS.highlights?.set(ALL, new Highlight(...all));
      CSS.highlights?.set(CURRENT, new Highlight(...(chosen ? [chosen] : [])));
      if (chosen && going) {
        going = false;
        const match = chosen.getBoundingClientRect();
        const view = box.getBoundingClientRect();
        box.scrollTop += match.top - view.top - box.clientHeight / 2;
        if (match.left < view.left || match.right > view.right) {
          box.scrollLeft += match.left - view.left - box.clientWidth / 2;
        }
      } else if (going) {
        box.querySelector(`.page[data-page-number="${current.page}"]`)?.scrollIntoView();
      }
    };
    const later = () => {
      frame ||= requestAnimationFrame(paint);
    };
    const changed = new MutationObserver(later);
    changed.observe(box, { childList: true, subtree: true, characterData: true });
    paint();
    return () => {
      changed.disconnect();
      cancelAnimationFrame(frame);
      CSS.highlights?.delete(ALL);
      CSS.highlights?.delete(CURRENT);
    };
  }, [query, at, container]);

  const step = (by: number) => {
    if (!matches.length) return;
    // A new object, so that the only match is gone back to as well
    setAt({ of: matches, index: (at.index + by + matches.length) % matches.length });
  };

  return (
    <div
      role="search"
      className="flex items-center gap-2"
      onKeyDown={(e) => {
        // The drawer has its own Escape
        if (e.key === 'Escape') onClose();
        else if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
        else if (e.key === 'g' && (e.metaKey || e.ctrlKey)) step(e.shiftKey ? -1 : 1);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {/* kept raw: one-off, the find box, ruled as the library's search is */}
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Find in document…"
        aria-label="Find in document"
        className="w-library-folders border-b border-muted bg-transparent text-compact text-primary outline-none placeholder:text-muted"
      />
      <span aria-live="polite" className="min-w-12 text-compact tabular-nums text-muted">
        {query.trim() && (pages ? `${matches.length ? at.index + 1 : 0} / ${matches.length}` : '…')}
      </span>
      <div className="flex gap-1">
        <IconButton label="Previous match" onClick={() => step(-1)}>
          <ChevronUp size={16} strokeWidth={1.5} />
        </IconButton>
        <IconButton label="Next match" onClick={() => step(1)}>
          <ChevronDown size={16} strokeWidth={1.5} />
        </IconButton>
        <IconButton label="Close find" onClick={onClose}>
          <X size={16} strokeWidth={1.5} />
        </IconButton>
      </div>
    </div>
  );
};
