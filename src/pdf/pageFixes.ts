// Where a PDF page differs from what the mark engine expects of a web page.

/** Below this mean brightness (0 to 255) a page is light print on dark paper */
const DARK = 100;

/**
 * Flags a drawn page whose paper is dark (a slide, a night-mode export): multiplied over it a
 * highlight would not show, so pdf.css blends it the other way.
 */
export function flagDarkPage(page: HTMLElement): void {
  const drawn = page.querySelector('canvas');
  if (!drawn) return;
  const sample = document.createElement('canvas');
  sample.width = sample.height = 16;
  const context = sample.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(drawn, 0, 0, 16, 16);
  const { data } = context.getImageData(0, 0, 16, 16);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  page.toggleAttribute('data-dark', sum / 256 < DARK);
}

/**
 * pdf.js lays links over the text, so a highlight under one could not be hovered or held. While
 * the pointer is on such a highlight its link lets the pointer through: the highlight wins, as one
 * inside a link does on a web page. Returns the undo.
 */
export function passLinksUnderMarks(box: HTMLElement): () => void {
  let passed: HTMLElement | null = null;
  const onMove = ({ clientX, clientY, target }: PointerEvent) => {
    const under = document.elementsFromPoint(clientX, clientY);
    const marked = under.some((el) => el.closest('mark[data-highlight-id]'));
    if (passed) {
      const link = passed.getBoundingClientRect();
      const inside =
        clientX >= link.left &&
        clientX <= link.right &&
        clientY >= link.top &&
        clientY <= link.bottom;
      if (marked && inside) return;
      passed.style.pointerEvents = '';
      passed = null;
    }
    const link = (target as Element).closest<HTMLElement>('.linkAnnotation');
    if (link && marked) {
      passed = link;
      passed.style.pointerEvents = 'none';
    }
  };
  box.addEventListener('pointermove', onMove);
  return () => box.removeEventListener('pointermove', onMove);
}
