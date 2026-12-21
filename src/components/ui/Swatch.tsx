import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { highlighterStyle } from '../ColorSwatch';
import pickerStyles from '../HighlightTooltip.module.css';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style' | 'color'> & {
  color: string;
  selected?: boolean;
  size?: number;
  /** Its role in the tooltip's color picker flyout; plain elsewhere */
  inPicker?: 'current' | 'other';
  /** other: how far it sits from the current swatch, and slides from when the flyout opens */
  offset?: number;
};

/** A highlighter stroke that picks its color */
export const Swatch = forwardRef<HTMLButtonElement, Props>(function Swatch(
  { color, selected = false, size, inPicker, offset, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type="button"
      className={inPicker ? `${pickerStyles.swatch} ${pickerStyles[inPicker]}` : 'cursor-pointer'}
      style={
        {
          ...highlighterStyle(color, selected, size),
          ...(offset !== undefined && { right: offset, '--slide': `${offset}px` }),
        } as React.CSSProperties
      }
      {...props}
    />
  );
});
