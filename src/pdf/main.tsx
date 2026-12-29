// The PDF viewer: the extension's own page (pdf.html), where a PDF's text can be highlighted. It
// draws the document with pdf.js and then runs the content script (content.js) over it, so marks,
// tooltips and the drawer are the very ones web pages have.
import 'pdfjs-dist/legacy/web/pdf_viewer.css';
import '../index.css';
import './pdf.css';
import ReactDOM from 'react-dom/client';
import { PdfApp } from './PdfApp';

// Another site may not show this page inside its own: it reads files with the reader's sign-ins
if (window.top === window.self) {
  ReactDOM.createRoot(document.getElementById('root')!).render(<PdfApp />);
}
