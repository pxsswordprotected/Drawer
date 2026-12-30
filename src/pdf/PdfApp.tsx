import React, { useEffect, useRef, useState } from 'react';
import { AnnotationEditorType, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { EventBus, PDFLinkService, PDFViewer } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs';
import { Download, Minus, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { pdfFileOf } from '@/shared/pageUrl';
import { openDocument } from './openDocument';
import { flagDarkPage, passLinksUnderMarks } from './pageFixes';
import { printDocument } from './printDocument';
import { FindBar } from './FindBar';

const fileName = (url: string) => {
  const last = url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? url;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

/** A scan is pictures of pages: nothing to select. Judged by its first pages, past a bare cover */
async function hasText(doc: PDFDocumentProxy): Promise<boolean> {
  for (let n = 1; n <= Math.min(doc.numPages, 5); n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    if (items.some((item) => 'str' in item && item.str.trim())) return true;
  }
  return false;
}

/** The content script, run over this page once it knows which document it is on */
function startDrawer(): void {
  const script = document.createElement('script');
  script.src = '/content.js';
  document.body.appendChild(script);
}

export const PdfApp: React.FC = () => {
  const [file] = useState(() => pdfFileOf(location.href));
  const [source, setSource] = useState<string | File | null>(file);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [title, setTitle] = useState('');
  const [findAsked, setFindAsked] = useState(0); // 0: the find bar is away
  const [scanned, setScanned] = useState(false);
  const [printing, setPrinting] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<PDFViewer | null>(null);

  useEffect(() => {
    if (source === null) return;
    let gone = false;
    setError(null);
    void (async () => {
      try {
        const opened = await openDocument(source);
        const info = (await opened.getMetadata()).info as { Title?: string };
        if (gone) return;
        const name = typeof source === 'string' ? fileName(source) : source.name;
        // A file on this computer is known by its contents, wherever it is moved. The address
        // says so before the content script reads it
        if (typeof source !== 'string' || source.startsWith('file:')) {
          const kept = typeof source === 'string' ? `&file=${source}` : '';
          history.replaceState(null, '', `?local=${opened.fingerprints[0]}${kept}`);
        }
        document.title = info.Title?.trim() || name;
        setTitle(document.title);
        setDoc(opened);
        const text = await hasText(opened).catch(() => true);
        if (!gone) setScanned(!text);
      } catch (reason) {
        if (!gone) setError(reason instanceof Error ? reason.message : String(reason));
      }
    })();
    return () => {
      gone = true;
    };
  }, [source]);

  useEffect(() => {
    if (!doc) return;
    const container = containerRef.current!;
    const eventBus = new EventBus();
    const linkService = new PDFLinkService({ eventBus, externalLinkTarget: 2 }); // a new tab
    const viewer = new PDFViewer({
      container,
      eventBus,
      linkService,
      annotationEditorMode: AnnotationEditorType.DISABLE,
    });
    viewerRef.current = viewer;
    linkService.setViewer(viewer);
    eventBus.on('pagesinit', () => {
      viewer.currentScaleValue = 'auto';
      const asked = Number(/#(?:.*&)?page=(\d+)/.exec(location.href)?.[1]);
      if (asked) viewer.currentPageNumber = asked;
      startDrawer();
    });
    eventBus.on('pagechanging', (e: { pageNumber: number }) => setPage(e.pageNumber));
    eventBus.on('pagerendered', (e: { source: { div: HTMLElement } }) =>
      flagDarkPage(e.source.div)
    );
    const unpassLinks = passLinksUnderMarks(container);
    viewer.setDocument(doc);
    linkService.setDocument(doc);

    // The zoom keys and pinch zoom the document, not the whole page with its toolbar
    const zoom = (by: number) => {
      if (by > 0) viewer.increaseScale();
      else viewer.decreaseScale();
    };
    let busy = false;
    const print = async () => {
      if (busy) return;
      busy = true;
      setPrinting(true);
      try {
        await printDocument(doc);
      } catch (reason) {
        window.alert(reason instanceof Error ? reason.message : String(reason));
      }
      busy = false;
      setPrinting(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (e.key.toLowerCase() === 'f' && !e.shiftKey) setFindAsked((n) => n + 1);
      else if (e.key.toLowerCase() === 'p' && !e.shiftKey) void print();
      else if (e.key === '=' || e.key === '+') zoom(1);
      else if (e.key === '-') zoom(-1);
      else if (e.key === '0') viewer.currentScaleValue = 'auto';
      else return;
      e.preventDefault();
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      viewer.updateScale({
        scaleFactor: Math.exp(-e.deltaY / 100),
        origin: [e.clientX, e.clientY],
      });
    };
    // A fitted scale fits the new window; a chosen one stays
    const onResize = () => {
      const value = viewer.currentScaleValue;
      if (Number.isNaN(Number(value))) viewer.currentScaleValue = value;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', onResize);
    container.focus();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
      unpassLinks();
    };
  }, [doc]);

  const download = async () => {
    // Saved anew when form fields were filled in: the file's own bytes have them empty
    const bytes = await (doc!.annotationStorage.size ? doc!.saveDocument() : doc!.getData());
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const link = document.createElement('a');
    link.href = url;
    const name = typeof source === 'string' ? fileName(source) : source!.name;
    link.download = /\.pdf$/i.test(name) ? name : `${name}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const choose = (chosen: File | undefined) => {
    // One document to a page: the marks and drawer belong to the one that loaded
    if (chosen && !doc) setSource(chosen);
  };

  return (
    <div
      className="flex h-screen flex-col"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        choose(e.dataTransfer.files[0]);
      }}
    >
      {doc ? (
        <>
          <header className="flex items-center gap-4 border-b border-etched px-4 py-2 shadow-etch-lip">
            <h1 className="min-w-0 flex-1 truncate text-compact font-default">{title}</h1>
            <span role="status" className="text-compact text-muted">
              {printing ? 'Preparing to print…' : scanned && 'Scanned pages: no text to highlight'}
            </span>
            {findAsked > 0 && (
              <FindBar
                doc={doc}
                viewer={viewerRef}
                container={containerRef}
                asked={findAsked}
                onClose={() => {
                  setFindAsked(0);
                  containerRef.current?.focus();
                }}
              />
            )}
            <span className="text-compact tabular-nums text-muted">
              {page} / {doc.numPages}
            </span>
            <div className="flex gap-1">
              <IconButton label="Find" onClick={() => setFindAsked((n) => n + 1)}>
                <Search size={16} strokeWidth={1.5} />
              </IconButton>
              <IconButton label="Zoom out" onClick={() => viewerRef.current?.decreaseScale()}>
                <Minus size={16} strokeWidth={1.5} />
              </IconButton>
              <IconButton label="Zoom in" onClick={() => viewerRef.current?.increaseScale()}>
                <Plus size={16} strokeWidth={1.5} />
              </IconButton>
              <IconButton label="Download" onClick={() => void download()}>
                <Download size={16} strokeWidth={1.5} />
              </IconButton>
            </div>
          </header>
          <main className="relative flex-1">
            <div
              ref={containerRef}
              tabIndex={-1}
              className="absolute inset-0 overflow-auto outline-none"
            >
              <div className="pdfViewer" />
            </div>
          </main>
        </>
      ) : (
        <main className="m-auto flex max-w-library-list flex-col items-center gap-4 px-4 text-center text-body text-muted">
          {source !== null && !error ? (
            <p>Opening…</p>
          ) : (
            <>
              {error && <p className="break-words text-danger">{error}</p>}
              {file?.startsWith('file:') && (
                <p>
                  To open files by address, allow Drawer access to file URLs in the browser’s
                  extension settings.
                </p>
              )}
              <p>Drop a PDF here, or choose one.</p>
              {/* kept raw: one-off, the file picker behind the button */}
              <label>
                <input
                  id="pdf-file"
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    choose(e.target.files?.[0]);
                    e.target.value = ''; // the same file chosen again is a new attempt
                  }}
                />
                <Button sharp onClick={() => document.getElementById('pdf-file')!.click()}>
                  Choose PDF
                </Button>
              </label>
            </>
          )}
        </main>
      )}
    </div>
  );
};
