import React, { useState } from 'react';
import { ScopePill } from './ScopePill';

/** The search row. Searching is not built yet: the box and the scope picker only hold their values. */
export const SearchRow: React.FC = () => {
  const [query, setQuery] = useState('');
  return (
    <div className="flex items-center gap-4 pb-4 border-b border-muted">
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search…"
        aria-label="Search"
        className="flex-1 min-w-0 bg-transparent text-body text-primary placeholder:text-muted outline-none"
      />
      <ScopePill />
    </div>
  );
};
