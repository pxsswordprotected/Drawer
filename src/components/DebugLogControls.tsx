import React, { useState } from 'react';
import { Button } from './ui/Button';
import { clearDebugLog, exportDebugLog } from '@/shared/debugLog';

// Debug builds only: render behind `__DRAWER_DEBUG__` so the normal extension build drops
// this component and the debug log module. Sits in the Settings "General" row; narrower
// padding keeps it beside "Reset position" within the drawer's width.
export const DebugLogControls: React.FC = () => {
  const [cleared, setCleared] = useState(false);

  const handleClear = async () => {
    await clearDebugLog();
    setCleared(true);
    setTimeout(() => setCleared(false), 2000);
  };

  return (
    <>
      <Button sharp size="sm" onClick={() => void exportDebugLog()}>
        Export log
      </Button>
      <Button sharp size="sm" blocked={cleared} onClick={() => void handleClear()}>
        {cleared ? 'Cleared' : 'Clear'}
      </Button>
    </>
  );
};
