---
description: Use the components, not raw controls
condition: '<(button|input|textarea)[\s>]'
scope: "tool:edit(*.tsx), tool:write(*.tsx)"
repeatMode: always
interruptMode: never
---

If this file is outside `src/components/ui/`, use the component from that folder, adding a variant there if
it is close. A control used once stays where it is, marked `kept raw: reason`. Inside that folder, or on a
control already marked, ignore this reminder.
