import type { ButtonHTMLAttributes } from 'react';
import styles from './IconButton.module.css';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style' | 'aria-label'> & {
  label: string;
  active?: boolean;
};

/** A 28px toggle in the toolbar */
export function IconButton({ label, active, ...props }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`flex h-toolbar w-toolbar cursor-pointer items-center justify-center transition-colors hover:text-primary ${active ? 'text-primary' : 'text-muted'} ${styles.iconButton}`}
      style={{ lineHeight: 0 }} // kept: no line box around the icon
      {...props}
    />
  );
}
