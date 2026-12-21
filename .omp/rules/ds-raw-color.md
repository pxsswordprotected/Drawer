---
description: No raw colors in UI code
condition: '[''"\[(:\s,]#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|\brgba?\(\s*\d'
scope: "tool:edit(*.tsx), tool:write(*.tsx), tool:edit(*.css), tool:write(*.css)"
repeatMode: always
---

Use a role, not a value. Pick by purpose from `src/design/tokens.ts`:

- fills: `bg-surface` (panel or page), `bg-control` (anything you press), `bg-danger` (destructive)
- text: `text-primary`, `text-muted` (on surface), `text-muted-raised` (on control), `text-danger`
- lines: `border-divider` (between rows), `ring-edge` (outline of a floating surface)

In CSS modules: `theme('backgroundColor.surface')`, `theme('textColor.muted')`.
Highlight colors are user data: import them from `src/shared/constants.ts`.
If no role fits, say so and propose one. Do not add a value inline.
An existing untokened value carries a `kept:` comment; leave it.
