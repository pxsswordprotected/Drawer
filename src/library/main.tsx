// The library: the extension's own page (library.html) for browsing every saved page, its
// highlights and their notes. It reads and writes stored data through the same store as the
// drawer, so changes made here or in any tab show up everywhere.
import '../index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { Agentation } from 'agentation';
import { LibraryApp } from './LibraryApp';
import { useDrawerStore } from '@/store/drawerStore';

void useDrawerStore.getState().loadAllHighlights();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LibraryApp />
    {process.env.NODE_ENV === 'development' && <Agentation />}
  </React.StrictMode>
);
