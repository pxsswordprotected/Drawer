# Migration

Work in this order, one commit per step. Stop and ask if a step needs a decision that is not in `DESIGN.md`.

1. **Baseline.** Screenshot every state: logo (idle, hover, pressed, dragged), toolbar, drawer (empty, list, expanded group, settings, export bar, delete-all held), library (list, selected, notes, each scope). Take the overlay on one light site and one dark site: `node scripts/ds-shots.mjs design-baseline`.
2. **Rename.** Apply these one-to-one renames to class names in `src/`, leaving comments and other prose alone. Review the diff.

   | Now | Becomes |
   |---|---|
   | `bg-bg-main`, `bg-bg-elevated` | `bg-surface` |
   | `bg-selected` | `bg-selection` |
   | `bg-button`, `bg-button-hover` | `bg-control`, `bg-control-hover` |
   | `bg-error` | `bg-danger` |
   | `text-text-main` | `text-primary` |
   | `text-text-secondary`, `text-text-secondary-raised` | `text-muted`, `text-muted-raised` |
   | `text-bg-main` | `text-inverse` |
   | `text-error` | `text-danger` |
   | `text-xs`, `text-sm`, `text-base` | `text-caption`, `text-compact`, `text-body` |
   | `text-xl leading-[1.3]` | `text-title` |
   | `text-xl leading-[1.5]` | `text-quote` |
   | `rounded`, `rounded-md` | `rounded-control` |
   | `rounded-lg` | `rounded-panel` |
   | `shadow-card` | `shadow-panel ring-1 ring-edge` |
   | `font-light` | `font-default` |
   | `font-normal`, `font-medium` | `font-active` |
   | `px-[38px]` | `px-drawer-inset` |
   | `w-96` | `w-library-list` |

3. **Theme.** In `tailwind.config.ts` set `theme: dsTheme` (from `./src/design/tailwind-theme`) and delete the old theme and `extend`. Keep `content`, `plugins` and the rem-to-px PostCSS step. Steps 2 and 3 only work together, so do not ship between them.
   If the code uses `tailwind-merge`, register the new sizes, or it will treat `text-compact` as a color and drop it:
   `extendTailwindMerge({ extend: { classGroups: { 'font-size': [{ text: ['caption', 'compact', 'body', 'title', 'quote'] }] } } })`
4. **CSS modules.** Map motion (the `theme('colors.*')` calls moved in step 3, which cannot build without that):

   | Now | Becomes |
   |---|---|
   | 60 to 100ms, pressing | `press` |
   | 60 to 100ms, releasing | `fast` |
   | 150, 160, 180ms | `fast` |
   | 200ms | `base` |
   | 250ms | `slow` (the 345ms copy blink stays: it is timed to `PageOptions.tsx`) |
   | `(0.23, 1, 0.32, 1)` | `out-expo` |

5. **Loose values.**

   | Now | Becomes |
   |---|---|
   | `#2A2A2A` | `bg-surface-hover` |
   | `#2A3A2A` | `bg-success-subtle` |
   | `#4CAF50` checkmark | `text-success` |
   | `#DC2626` | `bg-danger` |
   | `#991B1B` | `bg-danger-pressed` |
   | `#1A1A1A` in `SelectionPlusIcon.tsx` | `currentColor` with `text-inverse`, or `bg-surface`, by what it paints |
   | inline `borderRadius: '8px'` | `rounded-control` |
   | inline logo, panel and export bar shadows | `shadow-bevel-pressed`, `shadow-panel ring-1 ring-edge`, `shadow-panel-footer ring-1 ring-edge` |
   | `pt-[7px]` | kept: it lines the export options up with the select screen |
   | `-translate-y-[0.6px]` | kept: an optical nudge |
   | any other off-scale spacing step | nearest step, unless it holds alignment: then keep the exact pixels and mark it `kept off-scale:` |
   | Add button ready ring (`border-white/60`, `border-white/20`, `ring-bg-main/30`, `shadow-lg`) | new tokens that keep today's look: a faint edge disappears on light pages |
   | export scope dots (`bg-text-main`, `bg-text-secondary`) | `bg-current` with `text-primary` or `text-muted` |
   | `text-white` | `text-primary` |
   | page title rename field (`bg-edge rounded-sm`) | `bg-control rounded-tight` |
   | `border-text-secondary` | `border-muted` |

   The dev test page (`src/test/`) never ships: leave its styling as it falls.

6. **Components.** Extract the components listed in `DESIGN.md` into `src/components/ui/`, starting from `Button.tsx`. Replace every raw control. Behaviour must not change.
7. **Verify.** Typecheck and build pass, retake the screenshots and compare (`node scripts/ds-diff.mjs design-baseline design-after`). The only expected differences:
   - inline errors and trash icons are a lighter red
   - the delete-all button is a slightly darker red
   - former 6px corners are 8px
   - the expanded drawer group title is weight 400, was 500
   - the page hint chip and preview frame have the panel shadow and a 1px edge
   - some press and entry timings shift slightly
   Anything else is a bug.
8. **Lock it.** Delete `DESIGN_TOKENS.md`. Run `node scripts/ds-page.ts` in the build so the reference page cannot go stale. Add to `AGENTS.md`:

   > UI work: read `DESIGN.md` first.
