import React from 'react';

interface TrashIconProps {
  size?: number;
}

/** A grey minus in a circle: takes a page out of a folder, deleting nothing */
export const TrashIcon: React.FC<TrashIconProps> = ({ size = 16 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-muted"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M8 12h8" />
    </svg>
  );
};
