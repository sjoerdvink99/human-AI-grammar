# System X — reference recombination studio

An implementation of `design.json`. Upload a reference image. The app breaks it into
keywords and their locations. You pick and arrange keywords on a composition canvas, and
models generate new composition ideas: text, a structured spec, a rendered SVG image and a
sketch. Ideas can be generated inside a region you draw or across the whole canvas.

![screenshot](docs/screenshot.png)

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT to change)
npm test             # unit tests for the deterministic tools and validators
npm run check        # syntax check of all modules
```

Every model step calls the local Claude Code CLI (`claude -p --output-format json`, with
`CLAUDECODE` removed from the environment) through one function, `callModel()` in
`server/llm.js`. Environment options:

- `MODEL_1` … `MODEL_6` choose the model for each design role (defaults: `sonnet`; `haiku` for model_6).
- `CLAUDE_MODEL` sets a fallback model for all roles.
- `MODEL_TIMEOUT_MS` sets the timeout for each call.
- `MODEL_CONCURRENCY` caps how many calls run in parallel (default 4).
- `CLAUDE_BIN` points to the `claude` executable.

`scripts/ui-smoke.mjs` drives all six processes in headless Chromium. It needs `playwright`
and a server running on port 3123.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| P1 | tool_1 decompose (r1 → r2*) | `server/tools.js` `tool1Decompose`, `POST /api/p1/decompose` |
| P1 | model_1 translate~ (r2* → r3*) | `server/models.js` `model1Caption`, `POST /api/p1/caption` (one call per crop) |
| P1 | model_2 extract (r3* → r4*) | `model2ExtractKeywords`, `POST /api/p1/keywords` |
| P1 | model_3 extract (r1 + r4* → r5*) | `model3Ground`, `POST /api/p1/ground` |
| P1 | tool_2 extract (r5* → r6) | `public/js/tools.js` `tool2ExtractLayout` |
| P1 | human select (r4* → r7*) | keyword chips (`renderKeywords` in `public/js/app.js`) |
| P1 | tool_4 compose (r7* + r6 → r8) | `tool4Compose` |
| P1 | human modify (r8_1 → r8_2) | drag, resize and delete boxes on the canvas (`startDrag`); Undo restores earlier versions |
| P2 | model_2 expand~ (r7* → r9*) | `model2Expand`, `POST /api/p2/expand`, “Suggest related keywords” |
| P2 | human select, tool_4 compose | suggestion chips → `toggleSelected` → `tool4Compose` |
| P3 | human specify (r10), tool_4 compose | “Add your own keyword” form → `tool4Compose` |
| P4 | human select (r11*, r12) | keyword checkboxes + “Draw region” (or click a reference-layout r6 ghost box) |
| P4 | model_4 generate~ (→ r13*, r14*) | `model4Ideas`, `POST /api/ideas` |
| P4 | tool_3 expand (r12 → r15*) | `tool3ExpandRegion` |
| P4 | model_4 match (→ r16*) | `model4Match` (mode `choose`), `POST /api/match` |
| P4/5/6 | model_5 generate~ (→ r17*) | `model5Render`, `POST /api/render` (SVG) |
| P4/5/6 | model_6 translate (→ r18* / r23*) | `model6Sketch`, `POST /api/sketch` (sketch SVG) |
| P5 | human select (r11*) | “Generate on full canvas” |
| P5 | model_4 generate~ (→ r19*) | `model4Layouts`, `POST /api/layouts` |
| P6 | human select (r20, r21) | “Variations” button on a P4 result |
| P6 | tool_3 select (r15* → r22*) | `tool3SelectLayouts` |
| P6 | model_4 match (→ r16_2*) | `model4Match` (mode `each`) |
