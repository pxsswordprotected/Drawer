import drawerStyles from '../HighlightsDrawer.module.css';

interface Props {
  checked: boolean;
  /** Some, not all, of what it stands for is selected */
  indeterminate?: boolean;
  disabled: boolean;
  /** Plays the way out instead of the way in */
  exiting: boolean;
  onChange: () => void;
}

/** The export-mode checkbox, in the gutter left of a list row. A click on it stays on it. */
export function GutterCheckbox({
  checked,
  indeterminate = false,
  disabled,
  exiting,
  onChange,
}: Props) {
  return (
    <input
      type="checkbox"
      checked={checked}
      ref={(el) => {
        if (el) el.indeterminate = indeterminate;
      }}
      onChange={(e) => {
        e.stopPropagation();
        onChange();
      }}
      onClick={(e) => e.stopPropagation()}
      disabled={disabled}
      className={`${drawerStyles.checkbox} ${exiting ? drawerStyles.checkboxExiting : drawerStyles.checkboxEntering}`}
      // kept: its place in the row's gutter
      style={{ position: 'absolute', left: -24, top: '5px' }}
    />
  );
}
