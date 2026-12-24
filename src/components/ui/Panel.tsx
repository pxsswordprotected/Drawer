import { forwardRef, type HTMLAttributes } from 'react';
import drawerStyles from '../HighlightsDrawer.module.css';

type Props = Omit<HTMLAttributes<HTMLDivElement>, 'className'> & {
  /** drawer: fills its positioned box. tooltip: a column as tall as its notes */
  kind: 'drawer' | 'tooltip';
  closing: boolean;
};

const kinds = {
  drawer: 'w-full h-full',
  tooltip: 'flex flex-col selection:bg-selection selection:text-inverse',
};

/** The floating surface the drawer and the notes tooltip share, with their way in and out */
export const Panel = forwardRef<HTMLDivElement, Props>(function Panel(
  { kind, closing, ...props },
  ref
) {
  return (
    <div
      ref={ref}
      className={`relative bg-surface rounded-drawer overflow-hidden shadow-panel ring-1 ring-edge ${kinds[kind]} ${closing ? drawerStyles.drawerClosing : drawerStyles.drawerEntering}`}
      {...props}
    />
  );
});
