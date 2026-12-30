// Printing a PDF. The browser would print the viewer, with only the pages near the view drawn, so
// every page is drawn to an image first and the print stylesheet (pdf.css) shows those alone.

import { AnnotationMode, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

const DOTS_PER_POINT = 150 / 72;
/** Longest side of a page's image: a poster-sized page would not fit in memory at full detail */
const MAX_SIDE = 2400;

export async function printDocument(doc: PDFDocumentProxy): Promise<void> {
  const box = document.createElement('div');
  box.id = 'pdf-print';
  const urls: string[] = [];
  const done = () => {
    box.remove();
    urls.forEach((url) => URL.revokeObjectURL(url));
  };
  try {
    const canvas = document.createElement('canvas');
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      if (n === 1) {
        const paper = document.createElement('style');
        paper.textContent = `@page { size: ${size.width}pt ${size.height}pt; margin: 0 }`;
        box.appendChild(paper);
      }
      const scale = Math.min(DOTS_PER_POINT, MAX_SIDE / Math.max(size.width, size.height));
      const viewport = page.getViewport({ scale });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      // With what has been typed into the form fields
      await page.render({
        canvas,
        viewport,
        intent: 'print',
        annotationMode: AnnotationMode.ENABLE_STORAGE,
      }).promise;
      const drawn = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      if (!drawn) throw new Error(`Page ${n} could not be drawn.`);
      const image = new Image();
      image.src = URL.createObjectURL(drawn);
      urls.push(image.src);
      await image.decode();
      box.appendChild(image);
    }
    document.body.appendChild(box);
    window.addEventListener('afterprint', done, { once: true });
    window.print();
  } catch (error) {
    done();
    throw error;
  }
}
