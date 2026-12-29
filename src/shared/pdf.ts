// PDFs are read in Drawer's own viewer (pdf.html): the browser's PDF viewers cannot be marked up.
// The viewer stands for the file it shows: highlights are saved under the file's address, or for a
// file on this computer under its contents' fingerprint, never under the viewer's own URL.

import { extensionApi } from './storage';

export const PDF_VIEWER_PAGE = 'pdf.html';
/** Asks the background script to show the sending tab's PDF in the viewer */
export const OPEN_PDF_MESSAGE = 'OPEN_PDF';

export async function openInPdfViewer(): Promise<void> {
  const api = await extensionApi();
  await api.runtime.sendMessage({ type: OPEN_PDF_MESSAGE });
}
