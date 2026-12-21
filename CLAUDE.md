# Claude Instructions for Drawer Project

## Design System - CRITICAL

UI work: read `DESIGN.md` first.

- Every value lives in `src/design/tokens.ts`. `tailwind.config.ts` builds from it, so a class outside the scale renders nothing.
- Repeated controls are components in `src/components/ui/`; they take no `className`.
- `design-system.html` is written by the build. Never edit it.

## File Organization

### When to Use CSS Modules vs Tailwind:
- **CSS Modules** (`.module.css`): Animations, transitions, complex interactions, `-webkit-` prefixes
- **Tailwind Classes**: Colors, spacing, typography, layout, simple styles

### Architecture Patterns:
- **State Management**: Zustand store in `src/store/`
- **Storage**: Abstraction layer in `src/shared/storage.ts` (supports both localStorage and browser.storage)
- **Types**: All interfaces in `src/shared/types.ts`
- **Components**: React components in `src/components/`

## Code Style

- Always prefer editing existing files over creating new ones
- Keep solutions simple, avoid over-engineering
- Use existing patterns from the codebase
- Font weight default is 300 (light)
- All spacing should be even numbers (4px, 8px, 16px, etc.)

## Testing

- Use `npm run dev` to start the test page
