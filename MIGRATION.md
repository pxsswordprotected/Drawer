# Migration

Work in this order, one commit per step. Stop and ask if a step needs a decision that is not in `DESIGN.md`.

1. **Baseline.** Screenshot every state: logo (idle, hover, pressed, dragged), toolbar, drawer (empty, list, expanded group, settings, export bar, delete-all held), library (list, selected, notes, each scope). Take the overlay on one light site and one dark site. Run `node scripts/ds-check.ts --report` and save the counts.
2. **Rename.** `node scripts/ds-check.ts --fix`. This applies every one-to-one rename. Review the diff.
3. **Theme.** In `tailwind.config.ts` set `theme: dsTheme` (from `./src/design/tailwind-theme`) and delete the old theme and `extend`. Keep `content`, `plugins` and the rem-to-px PostCSS step. Steps 2 and 3 only work together, so do not ship between them.
   If the code uses `tailwind-merge`, register the new sizes, or it will treat `text-compact` as a color and drop it:
   `extendTailwindMerge({ extend: { classGroups: { 'font-size': [{ text: ['caption', 'compact', 'body', 'title', 'quote'] }] } } })`
4. **CSS modules.** Replace `theme('colors.*')` with `theme('backgroundColor.*')`, `textColor.*` or `borderColor.*` by what the property is. Map motion:

   | Now | Becomes |
   |---|---|
   | 60 to 100ms, pressing | `press` |
   | 60 to 100ms, releasing | `fast` |
   | 150, 160, 180ms | `fast` |
   | 200ms | `base` |
   | 250, 345ms | `slow` (if 345 is a stagger delay, keep the delay as an exception) |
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
   | `pt-[7px]` | `pt-2` |
   | `-translate-y-[0.6px]` | remove; if the icon looks off, keep it as an exception |
   | any other spacing step the check flags | nearest step |

6. **Components.** Extract the components listed in `DESIGN.md` into `src/components/ui/`, starting from `Button.tsx`. Replace every raw control. Behaviour must not change.
7. **Verify.** `ds-check` clean, typecheck and build pass, retake the screenshots and compare. The only expected differences:
   - inline errors and trash icons are a lighter red
   - the delete-all button is a slightly darker red
   - former 6px corners are 8px
   - the expanded drawer group title is weight 400, was 500
   - the page hint chip and preview frame have the panel shadow and a 1px edge
   - some press and entry timings shift slightly
   Anything else is a bug.
8. **Lock it.** Delete `DESIGN_TOKENS.md`. Add `ds-check` to CI and to `npm run lint`. Run `node scripts/ds-page.ts` in the build so the reference page cannot go stale. Add to `AGENTS.md`:

   > UI work: read `DESIGN.md` first. After every UI edit run `node scripts/ds-check.ts` and fix all errors. The task is not done until it is clean.
