# System X

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`. It has two modes:

* **Write**: generate a Markdown document from a prompt, then refine it by rewriting one selected passage, editing with focus on several selected passages, editing the whole document, and finalizing it with automatic clean-up passes.
* **Draw**: generate an SVG drawing from a prompt, then mark rectangular regions on the rendering and tell the model what to change there. You can also repeat the previous edit on new regions.

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT=… to change)
npm test             # unit tests for the deterministic tool steps
npm run check        # syntax check of all modules
```

Every model step calls the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the environment) through `callModel()` in `server/model.js`. Replace that one function to switch to another provider. Optional environment variables are `CLAUDE_MODEL`, `CLAUDE_BIN` and `MODEL_TIMEOUT_MS`.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 | `(r1) -> [model generate]~ -> (r2_1)` | `#w-generate` handler (public/app.js) → `POST /api/write/generate` → `generateTextPrompt` (server/prompts.js) |
| 2 | `[human select] -> r3` | `mouseup` on `#w-doc` (public/app.js), with snapping to whole words |
| 2 | `[human specify] -> r4` | `#w-r4` field |
| 2 | `[tool compose] -> r5` | `composeSpanPrompt` (shared/tools.js), called in `POST /api/write/rewrite-span` |
| 2 | `[model modify]~ -> r6` | `POST /api/write/rewrite-span`; preview shown with Accept / Try again / Discard |
| 2 | `[tool compose] -> r2_2` | `spliceSpan` (shared/tools.js), runs when the user presses Accept |
| 3 | `[human specify] -> r7` | `#w-r7` field |
| 3 | `[human select] -> r8*` | `#w-r8-add` adds the current selection to the list of focus passages |
| 3 | `[tool compose] -> r9` | `composeMultiSpanPrompt` (shared/tools.js) |
| 3 | `[model modify]~ -> r2_3` | `POST /api/write/edit-spans` |
| 4 | `[human specify] -> r10`, `[model modify]~ -> r2_4` | `#w-r10` field → `POST /api/write/global-edit` → `globalEditPrompt` |
| 5 | `[tool modify] -> r2_5` | `cleanupText` (shared/tools.js) |
| 5 | `[tool modify] -> r2_6` | `numberHeadings` (shared/tools.js); both run in `POST /api/write/finalize` |
| 6 | `(r11) -> [model generate]~ -> r12_1` | `POST /api/draw/generate` → `generateSvgPrompt` |
| 6 | `[tool modify] -> r12_2` | `sanitizeSvg` (shared/tools.js) |
| 6–9 | `[tool translate] -> r13_n` | `renderDraw()` renders the sanitized SVG inline (public/app.js) |
| 7, 8 | `[human select] -> r14* / r18*` | dragging on the `#d-overlay` SVG; `elementsIn()` records which drawing elements each region overlaps |
| 7, 8 | `[human specify] -> r15 / r17` | `#d-instruction` field (you can fill it in before or after marking regions) |
| 7, 8, 9 | `[tool compose] -> r16 / r19 / r21` | `composeRegionPrompt` (shared/tools.js) in `POST /api/draw/edit` |
| 7, 8, 9 | `[model modify]~ -> r12_n` | `POST /api/draw/edit` |
| 9 | `[tool translate] r17 -> r20` | `translateRepeatInstruction` (shared/tools.js), from the **Repeat last edit on new regions** button |

The app keeps every version of `r2` and `r12` in a version list in the side panel, saved in localStorage. You can view any earlier version and restore it as the current one.
