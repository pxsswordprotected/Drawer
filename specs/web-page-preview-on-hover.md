# Feature: Web Page Preview on Hover

## 1. Purpose

Help Drawer users recognize a saved page before leaving the current one. A small snapshot of the viewport they highlighted complements the title, especially when several titles look alike. It is a memory cue, not a live view or a readable copy. [Revisitation study, pp. 2023–2032](https://www.dgp.toronto.edu/~bonzo/docs/p2023-teevan.pdf). Below, R§ refers to the numbered sections of the pre-implementation research, *Research findings: Cmd-hover page previews*.

## 2. Target state

1. When done, holding Cmd on macOS or Ctrl elsewhere over a linkable page title shows its saved preview, whether the pointer or key arrives first. Ordinary hover, the current page, non-web URLs, title editing and export mode show none. (R§7E, §8; `HighlightsDrawer.tsx:540–558,924–926`)
2. When done, one recognizable image appears above the title, below if needed, without covering it. It follows the pointer horizontally within the drawer's width and never leaves it. Moving into the preview keeps it visible and it stops following there. Releasing the modifier does not close it while the pointer is on the image or pressing it, and it gets a short grace (700 ms) to reach it from the title; releasing with the pointer elsewhere closes it after that. Switching titles never shows a late result for another title. Leaving both, losing window focus or closing the drawer dismisses it. (R§1, §8; [WCAG hover guidance](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html))
3. When done, a quick modified click still opens or focuses the destination immediately, and so does a click on the preview image itself (the cursor shows it is clickable): it switches to the tab already showing that page, else opens it in a new tab, exactly as Cmd-click on the title does. Pressing the image never dismisses it before the click lands. Plain clicks on titles still toggle groups. Missing previews, including imported pages, leave the existing interaction intact without a spinner, error or network request. Cached previews work offline. (R§3, §8; `src/background/openPage.ts`)
4. When done, with previews enabled, the first eligible successful highlight save supplies one viewport thumbnail per canonical page. Further saves reuse it while present. Failed saves, private browsing, visible selection controls, open Drawer overlays and uncertain tab identity never supply screenshots. (R§3, §5, §7D, §9; `src/content/useSelectionHandler.ts:199–244`)
5. When done, previews are enabled by default without a settings control. Host sites cannot read another site's screenshot or request it themselves. Screenshots never leave the device or enter logs or backups. (Product decision §12; R§9)
6. When done, compressed images average ≤40 KB, each is ≤64 KB and their combined payload is ≤20 MB. Least recently used images yield space first. Removing a page's last highlight removes its image; deleting all data clears all images. Eviction never removes user data. (R§6, §10; owner decision to trade storage for sharpness: stored width is twice the display width; `src/shared/storage.ts:240–254`)
7. When done, normal page load and drawer opening read zero thumbnails. Capturing, encoding or storing a preview never blocks highlight or note writes, even when preview storage fails. (R§7A–C, §10)
8. When done, p95 time from intentional preview request to displayed image is <50 ms warm and <150 ms cold, excluding hover delay. (R§8, §10)

## 3. Checks

Run against the built extension in Firefox and MV2-capable Chromium (Helium), not just the dev page. Use `npm run build:extension` and load `dist/` per `README.md`. Budgets are acceptance targets, not measured baselines. (R§5, §10)

| Target item # | Check | Type (automated test / manual / metric) | How to run |
|---|---|---|---|
| 1 | Both input orders and every exclusion | manual | With a cached page, try key-first and pointer-first on its title, then repeat for each excluded state in #1. |
| 2 | Recognition, placement, following and dismissal | manual | Use text-heavy, dark, photographic and documentation pages. Match each preview to its source by layout. Sweep the pointer across a title: the image tracks it but stays inside the drawer's width. Try both viewport edges, cross into the image, sweep between titles with a delayed first response, then try each dismissal in #2. |
| 3 | Navigation, offline hits and silent misses | manual / automated | With Network recording offline, hover cached and newly imported titles. Click before the preview appears with the destination tab open and absent. Click the preview image itself with the destination open (it comes forward) and absent (it opens). Plain-click twice. Check tab focus/creation, group state and zero preview traffic. `bench/storage/smoke.ts` covers the open-tab click on the image. |
| 4 | Correct capture and reuse | manual | Save on a scrolled page, then save again at another position with a tracking parameter. Inspect the one unchanged thumbnail. Repeat with a failed save, private window, overlays and a tab switch during capture. Check for wrong pixels, UI or unintended records. |
| 5 | Default and isolation | manual | Save and hover on a fresh installation without configuration. From a second site's page context inspect the open shadow tree and attempt direct preview access. Inspect network, debug log and JSON export for image data. Any disclosure fails. |
| 6 | Byte limits, eviction and cleanup | metric | Sum stored image bytes and report mean and maximum on the #2 corpus. Fill past budget after revisiting an older preview. Verify eviction order, retained notes, last-highlight/page deletion, delete-all and a subsequent eligible recapture. |
| 7 | No extra reads or write dependencies | metric | Trace preview reads during page load and drawer open with a full cache. Stall and reject preview work while saving a highlight and editing a note from another tab. Verify both persist before the stall ends. Compare save/open timings and peak memory with the pre-feature build. |
| 7 | Existing drawer and cross-tab regressions | automated test | Run `npx vite build --mode extension --outDir bench/drag/.ext` then `bun bench/drawer/run.ts`; run `bun bench/storage/smoke.ts` against built `dist/` in Helium. (`README.md`, regression and cross-tab checks.) |
| 8 | Warm and cold p95 by browser | metric | Record repeated request-to-first-visible-frame traces for cache hits, separately with the background page already running and after it unloads. Report sample counts and p95 for each group. (`src/background/index.ts:1–6`) |

## 4. Constraints

- Keep image blobs in bounded, extension-origin IndexedDB, outside `storage.local`, Zustand and the highlight schema. Reason: `storageService.load()` reads every key and tabs mirror changes; separate keys alone do not isolate cost. (R§7A–B; `src/shared/storage.ts:339–385`)
- Keep preview work outside `runWrite` and the save acknowledgement. Reason: that queue serializes user edits across tabs; a slow capture must not hold it up. (R§7C; `src/shared/storage.ts:327–364`)
- Use the existing canonical URL, link eligibility and modifier semantics. Reason: the preview must identify exactly the destination a click opens. (R§7D–E; `src/shared/pageUrl.ts`, `src/shared/openPage.ts`)
- Keep pixels and usable image references out of the host-readable DOM. Reason: Drawer uses an open shadow root for CSS isolation, not confidentiality. (R§9; `src/content/shadowRoot.ts:24–25`; [Chrome security guidance](https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure))
- No external services, new dependencies, additional capture permissions or `unlimitedStorage`. Reason: existing browser capabilities suffice and a cache miss is safe. (R§3–6; `public/manifest.json`)

## 5. Scope

- In scope: local viewport capture, bounded cache, isolated title preview and checks on both browser families. (R§3–10)
- Out of scope: full-page archives, live destination loads, remote previews, backup format changes and navigation redesign. (R§1, §3, §7–9)
- Later (do not build now): settings controls, alternative encoders such as AVIF or additional refresh policies beyond recapture on a cache miss. (§12; R§2, §4, §6)

## 6. Modules

| Part | Local target | Inputs → outputs | Local check |
|---|---|---|---|
| Hover intent (R§8) | Only the current eligible title requests a preview | Title, modifier, pointer, drawer state → canonical target and bounds or dismissal | #1–3 |
| Capture (R§3–5, §9) | Only the saved page's clean viewport, never a full-size stored image | Successful save, source identity, eligibility, cache miss → small image or skip | #4, #6–7 |
| Cache (R§6–7) | Bounded, disposable, independent of user data | Canonical key, image, lookup or removal → hit, miss or write outcome | #6–8 |
| Isolated display (R§8–9) | One current, private image or nothing | Current target, bounds, cache result → visible preview or dismissal | #2–3, #5, #8 |

## 7. Failure signals

Intent and display report cancellation, stale results or render failure to the preview owner; dismiss rather than show the wrong page. Capture reports skipped or failed; cache reports miss, quota, read, write or clear failure. The caller preserves navigation and saved data. Keep diagnostics free of pixels. (R§6–10)

The verifier reports failed check numbers, browser and observed results to the builder. Escalate any privacy leak, wrong-tab capture, data loss or unresolved budget conflict to the human owner before release. Never silently relax a check. (R§5, §9–10)

## 8. Shared vs. independent context

All agents share this spec, cited source files, browser targets and check definitions. “Page” means `pageUrl()` identity; “cold” means a stored hit after background unload, not a missing image. (R§7D, §10; `README.md`.) The verifier receives only the spec and delivered output, not builder reasoning, work logs or claimed passes. It runs §3 independently.

## 9. Allowed detours

Temporary preview misses or slower previews are acceptable in isolated development builds while comparing encoding and display options. No temporary privacy bypass, saved-data migration or blocked edit is acceptable. All §3 checks apply at handoff. (R§4, §7, §9–10)

## 10. Stop condition

- Every §3 check passes on its applicable browsers, with results and metric samples recorded.
- Independent verification confirms §4 constraints and no unresolved privacy, wrong-tab or data-loss failures.
- No blocking §12 decision remains.

## 11. Implementation hints

- R§4–5: decoded memory scales with pixels. Stored thumbnails are 624px wide, twice the 312px display width, so they stay sharp on high-density screens. Measured on four real page types at 2x capture: 320px was 8–15 KB, 480px 15–36 KB and 640px 25–50 KB at WebP quality 0.55–0.7. Encoder quality drops before pixels do. [Firefox supports native scaling](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/extensionTypes/ImageDetails); [Chromium captures the active tab](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-captureVisibleTab) and limits calls to two per second.
- R§8: Cmd already signals intent. Trial 180 ms initial dwell, 80 ms between titles and a 100 ms fade, not hard timing gates. [Baymard's longer delay](https://baymard.com/blog/dropdown-menu-flickering-issue) studied unmodified menu hover.

## 12. Open questions

- Resolved by the owner: enable previews by default, no new setting. Delete-all still clears the cache (§2.6).
