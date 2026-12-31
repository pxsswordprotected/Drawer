import React from 'react';
import { SCOPE_LABELS, type ColorName, type Scope, type SearchOutcome, type Suggestion } from '@/library/search';
import { TextAction } from './ui/TextAction';

/** What the search did beyond the words as typed: said quietly, above what it found */
export const SearchNotices: React.FC<
  Pick<SearchOutcome, 'tier' | 'partial' | 'cues'> & { onToggleCue: (key: string) => void }
> = ({ tier, partial, cues, onToggleCue }) => {
  if (!cues.length && tier !== 'close' && !partial) return null;
  return (
    <div className="text-body text-muted">
      {tier === 'close' && <p>Showing close matches</p>}
      {partial && (
        <p className="break-words">
          Matched {partial.matched} of {partial.of} words
          {partial.missing.length > 0 &&
            ` — not found: ${partial.missing.map((word) => `“${word}”`).join(', ')}`}
        </p>
      )}
      {cues.length > 0 && (
        <div className="flex flex-wrap gap-x-3">
          <span>Also matching</span>
          {cues.map((cue) => (
            <TextAction key={cue.key} pressed={cue.on} onClick={() => onToggleCue(cue.key)}>
              {cue.label}
            </TextAction>
          ))}
        </div>
      )}
    </div>
  );
};

interface EmptyProps {
  query: string;
  scope: Scope | null;
  colors: readonly ColorName[];
  total: number;
  suggestions: Suggestion[];
  /** The folder searched, when not everything is, and the way out of it */
  within?: string;
  onSearchAll?: () => void;
  onScopeChange: (scope: Scope | null) => void;
  onColorsChange: (colors: ColorName[]) => void;
  onQueryChange: (query: string) => void;
}

/** Never a dead end: points at the scope that does match, or at ways into what is saved */
export const SearchEmpty: React.FC<EmptyProps> = ({
  query,
  scope,
  colors,
  total,
  suggestions,
  within,
  onSearchAll,
  onScopeChange,
  onColorsChange,
  onQueryChange,
}) => (
  <div className="flex flex-col items-start gap-2 text-body text-muted">
    <p className="break-words">
      {scope && total
        ? `No matches in ${SCOPE_LABELS[scope]} for “${query.trim()}”.`
        : !query.trim()
          ? `No ${colors.join(' or ')} highlights.`
          : colors.length
            ? `Nothing matches “${query.trim()}” in ${colors.join(' or ')} highlights.`
            : `Nothing matches “${query.trim()}”${within ? ` in ${within}` : ''}.`}
    </p>
    {within && <TextAction onClick={onSearchAll!}>Search all pages</TextAction>}
    {scope && total > 0 ? (
      <TextAction onClick={() => onScopeChange(null)}>Show all {total}</TextAction>
    ) : (
      <>
        {colors.length > 0 && query.trim() !== '' && (
          <TextAction onClick={() => onColorsChange([])}>Search every color</TextAction>
        )}
        {suggestions.map((suggestion) => (
          <TextAction
            key={suggestion.label}
            onClick={() => {
              onScopeChange(null);
              onColorsChange(suggestion.color ? [suggestion.color] : []);
              onQueryChange(suggestion.query ?? '');
            }}
          >
            Browse {suggestion.label} ({suggestion.count})
          </TextAction>
        ))}
        <TextAction
          onClick={() => {
            onScopeChange(null);
            onColorsChange([]);
            onQueryChange('');
          }}
        >
          Clear search
        </TextAction>
      </>
    )}
  </div>
);
