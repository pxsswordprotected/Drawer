import React from 'react';
import ReactDOM from 'react-dom/client';
import { TestApp } from './TestApp';
import '../index.css';
import { Agentation } from 'agentation';
import { Slowmo } from 'slowmo/react';
import { initDebugLog } from '@/shared/debugLog';

if (__DRAWER_DEBUG__) initDebugLog();

// slowmo's dial defaults to the bottom-right corner, on top of the drawer logo. Start it
// bottom-left instead; once dragged, slowmo saves and reuses the user's position.
if (process.env.NODE_ENV === 'development' && !localStorage.getItem('slowmo-dial-position')) {
  localStorage.setItem(
    'slowmo-dial-position',
    JSON.stringify({ right: window.innerWidth - 64 - 20, bottom: 20 })
  );
}

// Dev server only: DialKit and its styles stay out of every build
const DrawerDials = import.meta.hot ? React.lazy(() => import('./DrawerDials')) : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TestApp />
    {DrawerDials && (
      <React.Suspense fallback={null}>
        <DrawerDials />
      </React.Suspense>
    )}
    {process.env.NODE_ENV === 'development' && <Agentation />}
    {process.env.NODE_ENV === 'development' && <Slowmo />}
  </React.StrictMode>
);
