import drawerStyles from '../HighlightsDrawer.module.css';

interface Props {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** A setting with its switch; the whole row toggles it */
export function ToggleRow({ label, checked, onChange }: Props) {
  return (
    <label className="flex items-center justify-between cursor-pointer">
      <span className="text-primary text-compact font-default">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className={drawerStyles.toggle}
      />
    </label>
  );
}
