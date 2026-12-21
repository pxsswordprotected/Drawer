---
description: Motion values come from tokens
condition: 'cubic-bezier\(|(transition|animation)[a-z-]*:[^;]*\b[1-9]\d*m?s\b'
scope: "tool:edit(*.css), tool:write(*.css)"
repeatMode: always
---

Use `theme('transitionDuration.press|fast|base|slow')` and `theme('transitionTimingFunction.out-expo')`.
`overshoot`, `hold` and `hold-release` are only for hold-to-delete. Add a `prefers-reduced-motion` fallback
(fade only) next to any new movement. A timing tied to a JS timer, like the 345ms copy blink, stays literal.
