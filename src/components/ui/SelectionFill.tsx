import type { PageRowDials } from '@/library/usePageRowDials';
import { useSelectionColors } from '@/library/useSelectionDials';

/**
 * What marks the selected row of the library's lists, as a Mac list marks its selection: a tint,
 * and (outlined) an etched line round it. It lies behind its list, whose column is its stacking
 * context (`isolate`), so its row must not make one.
 */
export function SelectionFill({
  dials,
  place,
}: {
  dials: PageRowDials;
  /** page: a page row, past its text by the dials' reach. folder: the row's own box */
  place: 'page' | 'folder';
}) {
  const colors = useSelectionColors();
  const outline = dials.outlineSelected ? 'border border-etched shadow-etch-outline' : '';
  // A page row, outlined, reaches 1px up and down, to where the lines above and below it run; the
  // first one, with no space of its own above its title, reaches 12px up
  const span =
    place === 'folder'
      ? 'inset-0'
      : `group-first/row:-top-3 ${dials.outlineSelected ? '-inset-y-px' : 'inset-y-0'}`;
  return (
    <span
      aria-hidden
      className={`absolute -z-10 rounded-control ${span} ${outline}`}
      // kept: live values while the rows are being tuned (usePageRowDials)
      style={{
        ...(place === 'page' && { left: -dials.sideReach, right: -dials.sideReach }),
        background: place === 'page' ? colors.selectedPage : colors.selectedFolder,
      }}
    />
  );
}
