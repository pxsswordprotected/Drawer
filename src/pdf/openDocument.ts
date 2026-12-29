import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

/** A file on this computer: fetch() refuses file: URLs, a request object reads them when allowed */
const readFile = (url: string) =>
  new Promise<ArrayBuffer>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('GET', url);
    request.responseType = 'arraybuffer';
    request.onload = () => resolve(request.response as ArrayBuffer);
    request.onerror = () => reject(new Error('This file could not be read.'));
    request.send();
  });

export async function openDocument(source: string | File): Promise<PDFDocumentProxy> {
  const data =
    typeof source !== 'string'
      ? await source.arrayBuffer()
      : source.startsWith('file:')
        ? await readFile(source)
        : null;
  const task = getDocument({
    ...(data ? { data } : { url: source as string, withCredentials: true }),
    // Copied into the build from pdfjs-dist (vite.config.ts)
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
  });
  task.onPassword = (update: (password: string) => void) => {
    const password = window.prompt('This PDF is protected. Password:');
    if (password === null) void task.destroy();
    else update(password);
  };
  return task.promise;
}
