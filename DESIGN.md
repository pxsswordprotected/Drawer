# Drawer design system

`src/design/tokens.ts` holds every value. This file holds the reasons. If the two disagree, the tokens win and this file is wrong.
See it rendered in `design-system.html` (written by every build; do not edit, not committed).

## Two surfaces, one vocabulary

| | Overlay (logo, toolbar, drawer) | Library page |
|---|---|---|
| Lives in | Shadow root on someone else's page | Our own extension page |
| Background behind it | Unknown, so it brings its own | Always `bg-surface` |
| Density | `text-compact` (14px) | `text-body` (16px), `text-title`, `text-quote` |
| Separation | `ring-1 ring-edge` plus a shadow, on every floating surface | `border-divider` lines, no panel shadows |
| Inline styles | Drag position only | None |

Reason: the overlay has to stay legible over any site, so its edge and shadow do real work. The library controls its background, so lines are enough.
A component used on both surfaces looks the same on both. Only text size and layout change.

Tokens compile to literal values. Do not convert them to CSS variables: custom properties inherit through the shadow root, so a host page could change them.

## Color

| Role | Use for | Not for |
|---|---|---|
| `bg-surface` | Drawer, export bar, logo, toolbar, library page | Controls |
| `bg-surface-hover` | Hover on a pressable surface (the logo) | Rows |
| `bg-control` / `-hover` | Anything you press or toggle; skeletons | Panels |
| `bg-thumb` / `-hover` | The library’s scroll pill | Controls with labels |
| `bg-danger` / `-pressed` | Delete-all button; its hold-to-confirm fill | Error messages |
| `bg-success-subtle` | Just-succeeded state on Backup, Restore, Copy, Download | |
| `bg-selection` with `text-inverse` | Text selection | Selected rows |
| `bg-row-selected` | The selected page’s row in the library | The drawer’s list |
| `text-primary` | Content, icons, the active item | |
| `text-muted` | Meta, placeholders, idle items on `bg-surface` | Text on `bg-control` (3.5:1) |
| `text-danger` | Inline errors, trash icon | Fills |
| `border-divider` | The checkbox outline; the scroll rail at rest | Dividing lines |
| `border-muted` | Search underline: the one fixed rule, left flat | Dividing lines |
| `border-etched` with `shadow-etch-lip` | Every line that divides content (pages, folders, highlights, notes), cut into the surface. A top border on a row with content takes `shadow-etch-lip-inset`. The drawer’s list (between pages and between highlights) takes the brighter `shadow-etch-lip-lit` | The search underline |
| `ring-edge` | 1px outline of a floating surface | Dividers |
| `border-ready` / `-disabled`, `ring-ready-halo`, `shadow-float` | The Add button's "press Enter" ring | Anything else |

The highlight palette is user content, not UI. It stays in `src/shared/constants.ts` and never styles interface, with one exception: a color typed into the library search as a filter tints its chip (14% of the color into `bg-control`), so the chip says which color it is. Highlight green and `text-success` share a value by coincidence; do not link them.

## Type

| Role | px | Use for |
|---|---|---|
| `text-caption` | 12/16 | Settings labels, inline errors |
| `text-compact` | 14/20 | Drawer content, all buttons |
| `text-body` | 16/24 | Library meta, notes, search, scopes; drawer group titles |
| `text-title` | 20/26 | Library page titles |
| `text-quote` | 20/30 | Highlight quotes in the library |

Two weights: 300 comes with every size, and `font-active` (400) marks the one selected or expanded item, unless a fill already marks it (the library's page rows). Weight means "active", never "important".

The one other case is a word a search matched: it looks two steps heavier (like 500) through `::highlight(search-hit)` (a 0.35px text shadow on each side), not through `font-weight`, so results never rewrap as you type.

## Space, radius, depth

- Steps: 4, 8, 12, 16, 24, 32, 48. `drawer-inset` (28px) is the drawer list's side padding and nothing else.
- **The library page: every corner is 2px** (`borderRadius.square`), put over the role classes by `src/library/corners.css`. No pills or circles there.
- The drawer and the notes tooltip (`Panel`) are `rounded-drawer` (10px) and the logo `rounded-logo` (6px), 2px tighter than a panel and a control.
- The rest of the overlay (toolbar, the drawer’s contents and views, selection `+`): `rounded-control` for controls, `rounded-panel` for the containers around them, `rounded-tight` for checkboxes and the search token, `rounded-full` for round things. Right-click menus close when their list scrolls. They are `rounded-square` (2px), rows too, on both surfaces, as are the settings’ buttons (`Button sharp`).
- **Scrolling content is cut off straight.** No fade, gradient, mask or blur at a scroll edge or under a pinned label, on either surface: not the drawer’s folder names, the tooltip’s notes or the library’s lists.
- Highlight strokes and color swatches keep their hand-drawn highlighter shape on both.
- `shadow-bevel` for controls that sit in a surface; `shadow-bevel-raised` for controls that float on the page; `shadow-bevel-pressed` for their `:active` state.
- `shadow-groove` for what is sunk into its surface (the checked switch, the scroll groove). `shadow-panel` for floating panels, `shadow-panel-footer` for the export bar. Pair floating ones with `ring-1 ring-edge`.

## Motion

| Token | ms | Use for |
|---|---|---|
| `press` | 80 | Going down |
| `fast` | 150 | Release, hover, toggles, drawer open and close, a folder’s rows entering |
| `base` | 200 | Content fading in |
| `slow` | 250 | Staggered entry, notes expanding |
| `hold` / `hold-release` | 1500 / 400 | Hold-to-delete only: a mark, a library quote, a drawer quote, a page |
| `hold-folder` | 1000 | Holding a folder’s Delete |
| `hold-all` | 2500 | Holding Delete all |

One curve: `out-expo`. `overshoot` is only for releasing hold-to-delete. While the icon is being dragged it follows the pointer with no transition. Every movement has a `prefers-reduced-motion` fallback that only fades.

## Components

Components live in `src/components/ui/` and take no `className`. Parents own placement; components own looks.

| Component | Limits |
|---|---|
| Button | 32px tall. Sizes `md`, `sm`, `full`, `square`; `quiet` for a secondary action |
| HoldButton | The only way to delete. `solid` for everything, `menuitem` in a menu |
| MenuItem | A row of a context menu |
| IconButton | 28px in the toolbar. Requires a label |
| GutterCheckbox | Export selection, left of a list row |
| ToggleRow | A labelled switch |
| Swatch | A highlight color |
| Library quote | The highlight drawn as on its page. Press and hold to delete it, exactly as there: the stroke sweeps away (from 150ms, gone at 1500ms) and springs back if let go. A click does nothing |
| Drawer quote | A click expands it. Press and hold to delete it, timed as a mark: under 250ms is still a click, the strokes (here and on the page) sweep away from 150ms and are gone at 1500ms, and they spring back if let go or moved off the row. Off while exporting |
| SearchRow | One per page. Cmd+K (Ctrl+K off the Mac) focuses it and selects its text. Box, rule, then Highlights, Notes, Pages with counts in a row, always shown: 32px tall, 12px under the rule and 20px before the list. Each is `text-compact`, muted with a muted count, 24px apart; no fills. Toggles: none on searches everything; the one on is `text-primary`, with no line or bracket under it. The scope that is on also shows in the box as a 24px `bg-control rounded-tight` chip with `text-primary`, 12px before the text; typing `notes:` first (or Tab on the grey completion) chooses it too. A highlight color typed the same way (`blue:`) is a filter in the same kind of chip, tinted with that color, after the scope’s; several mean any of them, Backspace at the start removes the last, and chips that outgrow a line wrap. The placeholder names the scope, and the color when only one is chosen (“Search blue highlights…”). In a folder (Unfiled too) it reads “Search in Reading…” with the muted 16px folder icon before the name. An empty search’s message sits 32px below the bar |
| Drawer search | SearchRow at the head of the list, scrolling away with it: “Search…” in `text-body` within the list’s 28px margins, 14px over the library’s hairline. Typing, an operator or a color chip swaps the list for results from every folder, best first, with no sort menu; the scope bar shows then, 10px under the hairline (2px less than the library) and 20px before the first result, and the box does not move. Chips never wrap: the row scrolls sideways and is kept at its end, where the field fills what is left, never less than its placeholder and 16px. Typing never changes its width, so nothing moves: longer text scrolls inside it. There is no Cmd+K. A result is its title, “domain / matches” and folder (behind a 12px folder icon) in `text-caption`, then the matching quotes whole, with notes open where a note matched; matched words are a step heavier. A click on a title folds or opens that result. With no scope or color chip on, a page found by its title, site or folder alone starts folded. Empty states and notices are the library’s (`SearchStatus`). Emptying the box brings the list back with its folds and scroll; closing the drawer or clicking a mark ends the search. Results cannot be dragged |
| SortMenu | The page list’s order, flush right on the scope bar: two buttons, a 14px arrow (up, or down when turned round) in a 24px square, then the order’s short name, `text-compact`, in a fixed 48px so that neither moves when the order changes. Both are muted until an order other than Recent is on or the menu is open, and each takes a `bg-control` tint under the pointer. Its menu is the context menu’s surface, 156px, right-aligned 4px under it, with 32px rows, the current one `font-active` with a check. The arrow turns the order round; the name opens and closes the menu (a click, Enter or the arrow keys), and so does nothing else: hovering opens nothing. Opens without a fade, leaves at `press`; the mouse never takes focus from the search box. The menu says what to sort by, Date (Recent ↑ / Oldest ↓), Highlights (Most ↑ / Least ↓) and Title (A–Z ↑ / Z–A ↓), with a check on the one in use; picking another starts it at its up order. The browsing order is remembered; every search starts at Recent, and an order picked during one lasts only as long as it. Reordering scrolls to the top and keeps the page being read |
| PageRow | Active: `text-primary`, at the same weight as the rest, on a `bg-row-selected rounded-tight` tint that runs 8px past the text on each side (12px above the first row). Idle: `text-muted`, no fill. Rows are split by an etched line: 1px `border-etched` with `shadow-etch-lip` under it, not drawn above or below the selected row. Trying out (`outlineSelected` in the page row dials): those two lines become one round the tint, `border-etched shadow-etch-outline`, with no animation. While searching it counts matches; ones found only in the text around a highlight read “nearby”. The meta line reads “domain / count” (“x.com / 1”; while searching “x.com / 2 matches”). A page in a folder also has a 24px chip after it (`rounded-tight`, 1px `ring-edge`, no fill, `text-caption`) with the drawer’s folder icon at 12px; a page in none says nothing. The domain gives way (truncates) before the chip does. Highlight dates read “2026 / 12 / 21”, and the add-note field reads “[+] note”. The selected page and folder fills are solid greys tuned in `useSelectionDials`. Right-click (not on the domain link) opens the page’s menu |
| FolderNav | The library’s sidebar, its first row level with the top of the scope bar, 176px, at the window’s left edge (8px in, so the toggle’s icon and the rows’ icons line up 16px from it), 48px before the page list; without it the list keeps a 48px gutter for the toggle. It holds: All pages, Unfiled, the folders (`text-body`; a 16px icon, the drawer’s folder or a stack of pages for All pages; name and count), and at the foot a New folder field under an etched line. A button in the page gutter beside the search (`SidebarToggle`) keeps it open or puts it away (remembered); the search heads the page list’s column, so it moves with the list when the sidebar is docked or put away. While it is away, hovering the button peeks at it: a full-height floating sheet from the window’s left edge (`bg-surface ring-edge`, drop shadow `6px 0 10px -4px rgba(0, 0, 0, 0.5)`, tunable in `useFlyoutDials` until it settles into a token), its rows where the docked ones are, moving nothing and without animation. It goes the moment the pointer is elsewhere, unless a menu or field in it is in use; a page drag into the 48px left gutter, at any height, opens it too. The selected row is marked as a page row is (`SelectionFill`). A folder narrows the list and the search. Right-click a folder: Rename, hold-to-delete (1s; its pages become unfiled) |
| Dragging a page | A page row’s title (in the library or the drawer) is dragged onto a folder (or Unfiled, to take it out). It starts after 4px of travel with the button down, never on a timer, so a click stays a click. A card follows the pointer naming the page and “Move to …”, the row dims to 40%, the folder under it is tinted with a `ring-edge` line and blinks twice on the drop. Escape cancels. While a page is dragged, the New folder field reads “Drop to create”; dropping there focuses the field (“Name folder”, with a count of 1 where folder counts sit; the tint is a folder row’s size), and Enter or clicking away with a name makes the folder and files the page. Escape, or leaving it blank, does neither. In the drawer every folder closes up as the drag starts: rows go at once and each label slides from where it was (`fast`, a fade under reduced motion), Unfiled stays offered to a filed page, and the list returns to its folds and scroll once it is over. The target is the label or New folder row, filled by a box 32px tall, reaching 8px past the margin on each side. Edge auto-scroll, both views: holding the pointer within 32px of the folder list’s top or foot (or up to 48px past it) for 200ms scrolls it, 100px a second rising to 600 at the edge |
| ContextMenu | A row’s right-click menu: opens at the cursor without a fade, stays in its list, keyboard operable |
| Folder menu | `FolderOptions`: Rename, hold-to-delete (1s), in a `ContextMenu`. The same on a library sidebar row, and a drawer folder label. While Delete is held the folder’s name draws in to 70% as a page’s title does (`holdShrink`). The drawer’s labels also show the right-click hint |
| Page menu | `PageOptions`: Copy, Rename, hold-to-delete, in a `ContextMenu`. The same on a drawer title and a library row. While Delete is held, the page’s title draws in to 70% about the middle of its text over the 1.5s hold, and springs back (`hold-release`) if let go; under reduced motion it fades instead. Only the drawer shows the “Right-click for options” hint (library titles already have their own tooltip) |
| RenameField | A page title being renamed, at the title’s own size and weight |
| ScrollMark | The library list’s only scrollbar, centred 24px right of the list, as far down as the list has been scrolled, counting rows not yet drawn. At rest: a 1×32px `text-muted` hairline (70%) on a `divider` hairline (50%). Awake: an 8×32px raised pill (`bg-thumb`, `shadow-bevel-raised`, a sheen down one side) in its 12px `bg-control shadow-groove` track; never one without the other. It wakes on the reader’s own scrolling (not the code’s), a drag, or the pointer anywhere in the 36px right of the list (never over the list itself), and rests as soon as the pointer leaves or the drag ends, or 250ms after scrolling stops. It fades both ways at `press`. Awake, the pill drags and a press on the groove jumps there. All of it is gone when everything fits |
| TextAction | A line of text that acts, in search results. A link (underlined) or, with `pressed`, a toggle |
| Highlights column | At most 800px, centred in the space right of the list. Docking the sidebar keeps its margins as they are with the sidebar away and narrows the column instead, down to a readable 560px (the `library-column` sizes) |
| NoteField | The library and the drawer's list: add field on top reading “[+] note”, no indent, 24px between notes, no dividers, and each saved note has a `text-primary` dash (“-”) 8px to its left (`DashedNote`). The hover tooltip keeps its “Notes” label and divided rows |
| Drawer folder label | Pinned over its pages, `text-compact`, then the count of pages in `text-caption`: a 16px icon at the list’s margin, level with the titles, the library sidebar’s folder, open while the section is (`FolderOpen`) and shut while it is folded, 8px before the name. No chevron. Unfiled too. Every folder has one, empty or not. After the last, spaced as one folder from the next, the list ends with New folder: a plus level with the folder icons and a `text-compact` field, where Enter adds the folder. The drawer has no separate folders view. Opening by click: its rows fade in and slide down 4px from under the label (`fast`), 20ms apart for the first five, the rest with the fifth. Folding is instant. The folder opened by click also goes to the top of the list, sliding there (`base`, `out-expo`, travelling no further than the drawer’s height; a plain jump under reduced motion), with room added under the last ones so they can reach it. Empty folders stay put |
| Drawer page title | The open page is `font-active`, with no fill; like every page after the first, it keeps the divider above it |
| Panel | The drawer and notes tooltip surface |

A control used once stays where it is, marked `kept raw:`.

## Done means

A reviewer who has only this file and screenshots finds no wrong role.
