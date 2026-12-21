import type { ButtonHTMLAttributes } from 'react';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style'> & {
  variant?: 'control' | 'danger';
};

const variants = {
  control: 'bg-control hover:bg-control-hover',
  danger: 'bg-danger',
};

/** No className or style prop on purpose: placement belongs to the parent, looks belong here. */
export function Button({ variant = 'control', type = 'button', ...props }: Props) {
  return (
    <button
      type={type}
      className={`inline-flex h-8 items-center justify-center rounded-control px-3 pt-px text-compact text-primary shadow-bevel transition-colors disabled:pointer-events-none disabled:opacity-40 ${variants[variant]}`}
      {...props}
    />
  );
}
