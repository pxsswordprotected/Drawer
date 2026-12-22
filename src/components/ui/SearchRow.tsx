import React, { useRef, useState } from 'react';
import {
  SCOPES,
  SCOPE_LABELS,
  completeOperator,
  readOperator,
  type Filter,
  type Scope,
} from '@/library/search';

interface Props {
  query: string;
  onQueryChange: (query: string) => void;
  filter: Filter | null;
  onFilterChange: (filter: Filter | null) => void;
  counts: Record<Scope, number>;
}

/**
 * The search box and its hairline. At rest that is all there is. While it has focus or a query, one
 * quiet line under the rule says how much matches in each scope. None is chosen to begin with, so
 * everything is searched; a click narrows to one, a second click widens again. The line's height is
 * always reserved, so nothing below moves when it comes and goes.
 *
 * A scope can also be typed: "notes:" at the start becomes a token ahead of the text, and only what
 * follows is searched. A half-typed one is finished in grey, and Tab takes it.
 */
export const SearchRow: React.FC<Props> = ({
  query,
  onQueryChange,
  filter,
  onFilterChange,
  counts,
}) => {
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const scope = filter?.scope ?? null;
  const token = filter?.typed ? filter.scope : null;
  const open = focused || query !== '' || token !== null;
  const completion = focused && !token ? completeOperator(query) : null;

  const takeOperator = (scope: Scope, rest: string) => {
    onFilterChange({ scope, typed: true });
    onQueryChange(rest);
  };

  return (
    <div
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFocused(false);
        if (!query && !token) onFilterChange(null); // the next search starts wide
      }}
    >
      <label className="flex gap-1 pb-4 border-b border-muted text-body">
        {/* Same color as the chosen scope below: it is that filter */}
        {token && <span className="text-primary whitespace-nowrap">{SCOPE_LABELS[token]}:</span>}
        <span className="relative flex-1 min-w-0">
          {completion && (
            // Sits under the input's own text: the typed part holds the place, unseen
            <span aria-hidden className="absolute inset-0 overflow-hidden whitespace-pre">
              <span className="invisible">{query}</span>
              <span data-completion className="text-muted">
                {completion.suffix}
              </span>
            </span>
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              const typed = readOperator(e.target.value);
              if (typed) takeOperator(typed.scope, typed.rest);
              // After a token the space people type is already there
              else onQueryChange(token ? e.target.value.trimStart() : e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const atStart = e.currentTarget.selectionEnd === 0;
              if (e.key === 'Tab' && !e.shiftKey && completion) {
                e.preventDefault();
                takeOperator(completion.scope, '');
              } else if (e.key === 'Backspace' && atStart && token) {
                e.preventDefault();
                onFilterChange(null);
              } else if (e.key === 'Escape') {
                if (query) onQueryChange('');
                else if (token) onFilterChange(null);
                else e.currentTarget.blur();
              }
            }}
            placeholder={scope ? `Search ${scope}…` : 'Search…'}
            aria-label="Search"
            className="relative block w-full bg-transparent text-primary placeholder:text-muted outline-none"
          />
        </span>
      </label>
      <div className="mt-1 mb-3 h-6">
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
                  // With a token in the box, the token follows the choice made here
                  onFilterChange(s === scope ? null : { scope: s, typed: filter?.typed ?? false });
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
