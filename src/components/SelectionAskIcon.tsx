import React from 'react';
import { Sparkles } from 'lucide-react';

interface SelectionAskIconProps {
  visible: boolean;
  x: number;
  y: number;
  onClick: (e: React.MouseEvent) => void;
}

/** Sits beside the "+" icon; opens the Ask panel for the selection */
export const SelectionAskIcon: React.FC<SelectionAskIconProps> = ({ visible, x, y, onClick }) => {
  if (!visible) return null;

  return (
    <button
      onClick={onClick}
      data-selection-ask-icon="true"
      aria-label="Ask about this text"
      className="fixed z-[999] rounded-full p-1.5 shadow-lg cursor-pointer border border-white/20"
      style={{
        left: `${x}px`,
        top: `${y}px`,
        backgroundColor: '#1A1A1A',
      }}
    >
      <Sparkles size={16} strokeWidth={2} className="text-text-main" />
    </button>
  );
};
