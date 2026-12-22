import React, { useRef, useState } from 'react';
import { SCOPES, SCOPE_LABELS, type Scope } from '@/library/search';

interface Props {
  query: string;
  onQueryChange: (query: string) => void;
  scope: Scope | null;
  onScopeChange: (scope: Scope | null) => void;
  counts: Record<Scope, number>;
}

/**
 * The search box and its hairline. At rest that is all there is. While it has focus or a query, one
 * quiet line under the rule says how much matches in each scope. None is chosen to begin with, so
 * everything is searched; a click narrows to one, a second click widens again. The line's height is
 * always reserved, so nothing below moves when it comes and goes.
 */
export const SearchRow: React.FC<Props> = ({
  query,
  onQueryChange,
  scope,
  onScopeChange,
  counts,
}) => {
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = focused || query !== '';

  return (
    <div
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFocused(false);
        if (!query) onScopeChange(null); // the next search starts wide
      }}
    >
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
          if (query) onQueryChange('');
          else e.currentTarget.blur();
        }}
        placeholder="Search…"
        aria-label="Search"
        className="block w-full pb-4 border-b border-muted bg-transparent text-body text-primary placeholder:text-muted outline-none"
      />
      <div className="mt-1 h-6">
        {open && (
          <div role="group" aria-label="Narrow search to" className="flex gap-4">
            {SCOPES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={s === scope}
                // A press must not take focus from the box: typing carries on
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onScopeChange(s === scope ? null : s);
                  inputRef.current?.focus();
                }}
                className={`text-body tabular-nums whitespace-nowrap ${s === scope ? 'text-primary' : 'text-muted hover:text-primary'}`}
              >
                {SCOPE_LABELS[s]} {counts[s]}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
