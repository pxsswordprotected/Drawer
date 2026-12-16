import React from 'react';

interface CopyIconProps {
  size?: number;
  className?: string;
  /** Draws a check mark instead of the two sheets */
  done?: boolean;
}

/** Circled copy glyph (two sheets), or a circled check once copied */
export const CopyIcon: React.FC<CopyIconProps> = ({ size = 16, className, done = false }) => (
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
    {done ? (
      <path d="M8 12.5l2.7 2.7L16 9.5" />
    ) : (
      <>
        <rect x="10" y="10" width="6" height="6" rx="1" />
        <path d="M14 8H9a1 1 0 0 0-1 1v5" />
      </>
    )}
  </svg>
);
