import React from 'react';

interface MoreIconProps {
  size?: number;
  className?: string;
}

/** Circled three dots: the page's options menu */
export const MoreIcon: React.FC<MoreIconProps> = ({ size = 16, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <circle cx="12" cy="12" r="10" />
    <path d="M7.5 12h.01M12 12h.01M16.5 12h.01" strokeWidth="2" />
  </svg>
);
