import React, { useEffect, useRef, useState } from 'react';
import { Folder } from 'lucide-react';
import {
  COLOR_NAMES,
  SCOPES,
  SCOPE_LABELS,
  completeOperator,
  readOperator,
  type ColorName,
  type Operator,
  type Scope,
} from '@/library/search';
import { HIGHLIGHT_COLORS } from '@/shared/constants';
import { background } from '@/design/tokens';
import { isLinkModifier } from '@/shared/openPage';
import { useScopeDials } from '@/library/useScopeDials';

/** How much of the highlight color a color chip's fill takes on: a hint, with the text still clear */
const CHIP_TINT = 14; // %

interface Props {
  query: string;
  onQueryChange: (query: string) => void;
  scope: Scope | null;
  onScopeChange: (scope: Scope | null) => void;
  /** The color filters typed, in order */
  colors: readonly ColorName[];
  onColorsChange: (colors: ColorName[]) => void;
  counts: Record<Scope, number>;
  /** The folder being searched, when not everything is */
  within?: string;
  /** The scope bar, whose top the sidebar lines up with */
  barRef?: React.Ref<HTMLDivElement>;
}

/**
 * The search box, its hairline, and under it a bar saying how much matches in each scope. None is
 * chosen to begin with, so everything is searched; a click narrows to one, a second click widens
 * again.
 *
 * The chosen scope also sits in the box as a chip ahead of the text. It can be typed: "notes:" at
 * the start becomes that chip, and only what follows is searched. Colors are filters typed the
 * same way ("blue:"), and several together mean any of them. A half-typed operator is finished in
 * grey, and Tab takes it.
 */
export const SearchRow: React.FC<Props> = ({
  query,
  onQueryChange,
  scope,
  onScopeChange,
  colors,
  onColorsChange,
  counts,
  within,
  barRef,
}) => {
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dials = useScopeDials();
  const lit = (alpha: number) => `rgb(255 255 255 / ${alpha})`;
  const shade = (alpha: number) => `rgb(0 0 0 / ${alpha})`;

  // Cmd+K (Ctrl+K off the Mac) comes to the box from anywhere on the page, with what is in it
  // selected so that typing starts over
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // The same modifier that opens links: the platform's command key
      if (e.key.toLowerCase() !== 'k' || !isLinkModifier(e) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const filtered = scope !== null || colors.length > 0;
  const completion = focused
    ? completeOperator(query, [
        ...(scope ? [] : SCOPES),
        ...COLOR_NAMES.filter((color) => !colors.includes(color)),
      ])
    : null;

  // Takes every operator at the front of the text: a paste may bring several
  const takeOperators = (first: Operator) => {
    let next: Operator | null = first;
    let rest = first.rest;
    const added = [...colors];
    while (next) {
      if ('scope' in next) onScopeChange(next.scope);
      else if (!added.includes(next.color)) added.push(next.color);
      rest = next.rest;
      next = readOperator(rest);
    }
    if (added.length !== colors.length) onColorsChange(added);
    onQueryChange(rest);
  };

  const chips: { label: string; color?: ColorName }[] = [
    ...(scope ? [{ label: SCOPE_LABELS[scope] }] : []),
    ...colors.map((color) => ({ label: `${color[0].toUpperCase()}${color.slice(1)}`, color })),
  ];
  // One color is named; several are left to their chips, which leave the text less room
  const searched = [
    colors.length === 1 ? colors[0] : '',
    scope ?? (colors.length ? 'highlights' : ''),
  ]
    .filter(Boolean)
    .join(' ');
  const what = searched ? `Search ${searched}` : 'Search';
  const placeholder = within ? `${what} in ${within}…` : `${what}…`;

  return (
    <div
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFocused(false);
      }}
    >
      <label className="flex flex-wrap gap-3 pb-4 border-b border-muted text-body">
        {/* The filters, as chips one line tall so the rule below stays put (until there are too
            many for one line). A color's chip is tinted with it, as a highlight is */}
        {chips.map(({ label, color }) => (
          <span
            key={label}
            className="rounded-tight bg-control px-2 text-primary whitespace-nowrap"
            // kept: the highlight color is the user's content, not a token, mixed into the chip
            style={
              color && {
                backgroundColor: `color-mix(in srgb, ${HIGHLIGHT_COLORS[color]} ${CHIP_TINT}%, ${background.control})`,
              }
            }
          >
            {label}
          </span>
        ))}
        <span className="relative flex-1 min-w-12">
          {completion && (
            // Sits under the input's own text: the typed part holds the place, unseen
            <span aria-hidden className="absolute inset-0 overflow-hidden whitespace-pre">
              <span className="invisible">{query}</span>
              <span data-completion className="text-muted">
                {completion.suffix}
              </span>
            </span>
          )}
          {within && !query && (
            // Drawn in the placeholder's place, which can hold no icon: in a folder, its name
            // comes after the folder icon
            <span
              aria-hidden
              data-folder-placeholder
              className="pointer-events-none absolute inset-0 flex items-center gap-1 whitespace-nowrap text-muted"
            >
              <span>{what} in</span>
              {/* kept off-scale: 2px more off "in" than off the name */}
              <Folder size={16} strokeWidth={1.5} className="ml-[2px] shrink-0" />
              <span className="truncate">{within}…</span>
            </span>
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              const typed = readOperator(e.target.value);
              if (typed) takeOperators(typed);
              // After a chip the space people type is already there
              else onQueryChange(filtered ? e.target.value.trimStart() : e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const atStart = e.currentTarget.selectionEnd === 0;
              if (e.key === 'Tab' && !e.shiftKey && completion) {
                e.preventDefault();
                takeOperators(readOperator(`${completion.word}:`)!);
              } else if (e.key === 'Backspace' && atStart && filtered) {
                // Removes the last chip
                e.preventDefault();
                if (colors.length) onColorsChange(colors.slice(0, -1));
                else onScopeChange(null);
              } else if (e.key === 'Escape') {
                if (query) onQueryChange('');
                else if (filtered) {
                  onScopeChange(null);
                  onColorsChange([]);
                } else e.currentTarget.blur();
              }
            }}
            placeholder={placeholder}
            aria-label="Search"
            // In a folder the placeholder is still there for screen readers, unseen under the drawn one
            className={`relative block w-full bg-transparent text-primary outline-none ${
              within ? 'placeholder:text-transparent' : 'placeholder:text-muted'
            }`}
          />
        </span>
      </label>
      {/* The 1px gaps let the page through as the seams between segments.
          kept off-scale: 20px before the list */}
      <div
        ref={barRef}
        role="group"
        aria-label="Narrow search to"
        className="mt-3 mb-[20px] flex overflow-hidden rounded-control bg-surface"
        // kept: live values while the bar is being styled (useScopeDials), here and on its segments
        style={
          {
            height: dials.height,
            gap: dials.seam,
            boxShadow: `0 2px 5px -1px ${shade(dials.dropShadow)}, 0 0 0 1px ${lit(dials.edge)}`,
            '--seg-fill': dials.fill,
            '--seg-hover': dials.hoverFill,
            '--seg-on': dials.selectedFill,
          } as React.CSSProperties
        }
      >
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
            className={`flex-1 cursor-pointer whitespace-nowrap text-compact tabular-nums text-primary transition-colors ${
              s === scope
                ? 'bg-[var(--seg-on)] font-active'
                : 'bg-[var(--seg-fill)] hover:bg-[var(--seg-hover)]'
            }`}
            style={
              s === scope
                ? { boxShadow: `inset 1px 1px 2.8px -1px ${shade(dials.pressed)}` }
                : {
                    boxShadow: `inset 1px 1px 2.8px -1px ${lit(dials.bevel)}`,
                    backgroundImage: `linear-gradient(to bottom, ${lit(dials.sheen)}, ${lit(0)} 60%, ${shade(dials.sheen)})`,
                  }
            }
          >
            {SCOPE_LABELS[s]} {counts[s]}
          </button>
        ))}
      </div>
    </div>
  );
};
