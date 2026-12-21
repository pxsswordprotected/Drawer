---
description: No one-off bracket values in classes
condition: '\b(p|m|gap|space|w|h|size|min|max|text|leading|rounded|shadow|duration|ease|top|left|right|bottom|inset|translate)[a-z-]*-\[(?!var\()[^\]]+\]'
scope: "tool:edit(*.tsx), tool:write(*.tsx)"
repeatMode: always
---

Use the scale: 1=4px, 2=8, 3=12, 4=16, 6=24, 8=32, 12=48, plus `drawer-inset` and the fixed sizes in
`src/design/tokens.ts`. Line height comes with the `text-*` role, so never set `leading-*`.

For a value that holds alignment or is an optical nudge, keep the exact pixels and mark it
`kept off-scale: reason` in a comment.
