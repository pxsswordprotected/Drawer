import type { ButtonHTMLAttributes } from 'react';
import styles from './IconButton.module.css';
import drawerStyles from '../HighlightsDrawer.module.css';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style' | 'aria-label'> & {
  label: string;
  /** toolbar: a 28px toggle. row: the action that appears beside a hovered list row */
  variant?: 'toolbar' | 'row';
  active?: boolean;
};

export function IconButton({ label, variant = 'toolbar', active, ...props }: Props) {
  if (variant === 'row') {
    return (
      <button
        type="button"
        aria-label={label}
        className={drawerStyles.pageRightAction}
        {...props}
      />
    );
  }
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
