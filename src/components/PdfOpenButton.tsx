import { useEffect } from 'react';
import { Button } from './ui/Button';
import { useDrawerStore } from '@/store/drawerStore';
import { openInPdfViewer } from '@/shared/pdf';
import { isExtensionContext } from '@/shared/storage';

/**
 * Over a PDF in the browser's own viewer, which cannot be marked up: the way into Drawer's. A file
 * on this computer has no response headers to be redirected by, so it goes there from here.
 */
export function PdfOpenButton() {
  const isPdf = document.contentType === 'application/pdf' && isExtensionContext();
  const openPdfs = useDrawerStore((s) => s.openPdfs);
  const isLoading = useDrawerStore((s) => s.isLoading);
  const goes = isPdf && !isLoading && openPdfs && location.protocol === 'file:';

  useEffect(() => {
    if (goes) void openInPdfViewer();
  }, [goes]);

  if (!isPdf) return null;
  return (
    <div className="fixed bottom-6 left-6 rounded-square ring-1 ring-edge">
      <Button sharp onClick={() => void openInPdfViewer()}>
        Open in Drawer
      </Button>
    </div>
  );
}
