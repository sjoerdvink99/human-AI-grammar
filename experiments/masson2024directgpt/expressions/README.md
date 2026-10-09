# System X

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar design “System X”): a **Document**
workspace where a model writes and rewrites text (whole document, a selected span, or with
referenced passages), and a **Drawing** workspace where a model draws SVG, edits selected
shapes, draws at clicked locations, and reuses past draw instructions as commands.

## Run

```bash
npm install          # only installs the dev dependency used by the e2e walkthrough
npm start            # http://localhost:3000  (PORT=… to change)
npm test             # unit tests for the deterministic tool steps
npm run check        # syntax check of all sources
```

Every model step calls the locally installed Claude Code CLI
(`claude -p --output-format json --tools ""`, with `CLAUDECODE` removed from the environment).
That happens in one function, `callModel()` in `server/model.js`; replace its body to use
another provider. Optional env: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.

Browser walkthrough of all nine processes (needs a running server and a Playwright Chromium,
`npx playwright-core install chromium-headless-shell`):

```bash
BASE=http://localhost:3000 node e2e/walkthrough.mjs
```

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| P1 | `[model generate]~` text_instruction → text_1 | `generateText` (server/operations.js), `#p1` handler (public/app.js) |
| P2 | `[human select]` span_1 | `captureSelection` (public/app.js) |
| P2 | `[human specify]` local_instruction_1 | `#local-instruction` (public/index.html) |
| P2 | `[tool compose]` → localized_prompt_1 | `composeLocalizedPrompt` (shared/tools.js) |
| P2 | `[model modify]~` → replacement_1 | `modifySpan` (server/operations.js) |
| P2 | `[tool compose]` → text_2 | `spliceReplacement` (shared/tools.js) |
| P3 | `[human specify]` reference_instruction_1 | `#reference-instruction` |
| P3 | `[human select]` referents_1* | `captureSelection` + `#add-referent` (public/app.js) |
| P3 | `[tool compose]` → referential_prompt_1 | `composeReferentialPrompt` (shared/tools.js) |
| P3 | `[model modify]~` → text_3 | `modifyWithReferents` (server/operations.js) |
| P4 | `[human specify]` global_instruction_1 | `#global-instruction` |
| P4 | `[model modify]~` → text_4 | `modifyGlobal` (server/operations.js) |
| P5 | `[tool modify]` → text_5 | `normalizeWhitespace` (shared/tools.js) |
| P5 | `[tool modify]` → text_6 | `smartTypography` (shared/tools.js) |
| P6 | `[model generate]~` → svg_1 | `generateSvg` (server/operations.js) |
| P6 | `[tool modify]` → svg_2 | `sanitizeSvg` (public/svg.js) |
| P6–P9 | `[tool translate]` svg_n → drawing_n | `renderSvg` / `renderCanvas` (public/svg.js, public/app.js) |
| P7 | `[human select]` shapes_1* | canvas click handler, mode `shapes` (public/app.js) |
| P7 | `[human specify]` image_edit_instruction_1 | `#image-edit-instruction` |
| P7 | `[tool compose]` → image_edit_prompt_1 | `composeImageEditPrompt` (shared/tools.js) |
| P7 | `[model modify]~` → svg_3 | `modifySvgShapes` (server/operations.js) |
| P8 | `[human specify]` draw_instruction_1 | `#draw-instruction` |
| P8 | `[human select]` locations_1* | canvas click handler, mode `draw` |
| P8 | `[tool compose]` → svg_prompt_1 | `composeDrawPrompt` (shared/tools.js) |
| P8 | `[model modify]~` → svg_4 | `drawAtLocations` (server/operations.js) |
| P9 | `[tool translate]` draw_instruction_1 → command_1 | `toCommand` (shared/tools.js), called after P8 succeeds |
| P9 | `[human select]` locations_2* | canvas click handler, mode `command` |
| P9 | `[tool compose]` → reused_prompt_1 | `composeDrawPrompt` with the command text |
| P9 | `[model modify]~` → svg_5 | `drawAtLocations` (server/operations.js) |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
