import React from 'react';

interface SelectionPlusIconProps {
  visible: boolean;
  x: number;
  y: number;
  onClick: React.MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  onHoverStart?: () => void;
  onHoverEnd?: () => void;
}

export const SelectionPlusIcon: React.FC<SelectionPlusIconProps> = ({
  visible,
  x,
  y,
  onClick,
  disabled = false,
  onHoverStart,
  onHoverEnd,
}) => {
  if (!visible) return null;

  return (
    // kept raw: one-off, the Add button that follows the selection
    <button
      onClick={onClick}
      disabled={disabled}
      data-selection-plus-icon="true"
      aria-keyshortcuts="Enter"
      onPointerEnter={onHoverStart}
      onPointerLeave={onHoverEnd}
      // Ready ring: Enter saves while this is up (see useSelectionHandler), so it reads as
      // focused. Light border for dark pages, dark halo for light ones.
      // kept off-scale: p-[6px] makes the button 30px, the ICON_SIZE useSelectionHandler places it by
      className={`fixed z-[999] rounded-control bg-surface p-[6px] shadow-float cursor-pointer border disabled:cursor-default ${
        disabled ? 'border-ready-disabled' : 'border-ready ring-2 ring-ready-halo'
      }`}
      style={{
        left: `${x}px`,
        top: `${y}px`,
      }}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 16 16"
        width="16"
        height="16"
        className="text-primary"
      >
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        >
          <polyline points="3,8 13,8" />
          <polyline points="8,3 8,13" />
        </g>
      </svg>
    </button>
  );
};
