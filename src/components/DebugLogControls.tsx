import React, { useState } from 'react';
import { clearDebugLog, exportDebugLog } from '@/shared/debugLog';

interface DebugLogControlsProps {
  buttonClass: string;
}

// Debug builds only: render behind `__DRAWER_DEBUG__` so the normal extension build drops
// this component and the debug log module. Sits in the Settings "General" row; narrower
// padding keeps it beside "Reset position" within the drawer's width.
export const DebugLogControls: React.FC<DebugLogControlsProps> = ({ buttonClass }) => {
  const [cleared, setCleared] = useState(false);

  const handleClear = async () => {
    await clearDebugLog();
    setCleared(true);
    setTimeout(() => setCleared(false), 2000);
  };

  return (
    <>
      <button onClick={() => void exportDebugLog()} className={`${buttonClass} px-3`}>
        Export log
      </button>
      <button
        onClick={() => void handleClear()}
        className={`${buttonClass} px-3 ${cleared ? 'pointer-events-none' : ''}`}
      >
        {cleared ? 'Cleared' : 'Clear'}
      </button>
    </>
  );
};
