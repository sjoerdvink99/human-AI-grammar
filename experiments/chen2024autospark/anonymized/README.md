# System X — design ideation mind map

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from the Human-AI grammar design in [`design.json`](design.json).
You curate a concept vocabulary from a reference library, grow a mind map from a design brief,
pull in reference images, extract design attributes, compose and generate images, compare
images in a 2D similarity space, and check which image regions match which prompt phrases.

See [PLAN.md](PLAN.md) for how each representation was read, and [NOTES.md](NOTES.md) for every
decision the design left open.

## Run

Requirements: Node 20+ and the [Claude Code CLI](https://claude.com/claude-code) installed and logged in (`claude` on `PATH`).

```bash
npm install
npm run dev          # API on :3107, UI on http://localhost:5173
npm test             # unit tests for the deterministic tools and mind-map composition
npm run build        # type check + production bundle; then `npm start` serves both on :3107
```

Environment: `PORT` (default 3107), `CLAUDE_BIN` (default `claude`), `CLAUDE_MODEL` (optional `--model`), `DATA_DIR` (default `data`).

Every model step goes through one function, `callModel()` in [server/src/model.ts](server/src/model.ts). It spawns
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment, and validates
the output with zod. To switch providers, replace that function.

A sample library of 24 poster records and procedurally drawn SVG images is in `data/` (regenerate it with `npm run seed`).
Your workspace is saved to `data/workspace.json`.

## How to use it

1. **Library**: *Extract keywords*, then click chips to keep or drop them, then *Build concept graph*.
2. **Mind map**: write a brief and click *Start mind map*. Select an idea and click *Expand ideas* (or double-click the idea).
   Select one or more ideas, then *Find reference images*. Select images (shift-click), then *Extract attributes*.
   Select attributes, then *Add to recipe*, and edit them in the right panel. *Compose prompt*, edit the prompt, *Generate*.
   Click *Add to map* to keep a candidate. *Add my images…* puts your own images on the map. *Inspect* opens the prompt–image heatmap,
   where you can edit the prompt and *Regenerate*.
3. **Image space**: choose an aspect and click *Map N images*. Click an image to select it.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 Library → concept graph | `[model_1 extract]` r1 → r3_1 | `extractKeywords` [server/src/steps.ts](server/src/steps.ts), `POST /api/p1/extract` |
| | `[tool_1 select]` r3_1 → r3_2 | `selectKeywords` [server/src/tools.ts](server/src/tools.ts), `POST /api/p1/select` |
| | `[model_1 modify]~` r3_2 → r3_3 | `normalizeKeywords` steps.ts, `POST /api/p1/normalize` (also "Normalize again") |
| | `[human select]` r3_3 → r3_4 | keyword chips in [web/src/views/LibraryView.tsx](web/src/views/LibraryView.tsx) |
| | `[tool_1 compose]` → r4 | `composeConceptGraph` tools.ts, `POST /api/p1/compose` |
| 2 Mind-map expansion | `[tool_2 compose]` r5 → r6_1 + r7 | `createRoot` [web/src/mindmap.ts](web/src/mindmap.ts), `start` in [MindMapView.tsx](web/src/views/MindMapView.tsx) |
| | `[model_2 translate]` r7 → r8 | `translateToConceptVector` steps.ts, `POST /api/p2/translate` |
| | `[tool_1 match]` r8 → r9 | `matchConcepts` tools.ts, `POST /api/p2/match` |
| | `[model_3 expand]~` → r10 | `expandIdeas` steps.ts, `POST /api/p2/expand` |
| | `[tool_2 compose]` → r6_2 | `addIdeas` mindmap.ts |
| | `[human select]` → r7 (loop) | select a node + *Expand ideas* / double-click (`expand` in MindMapView.tsx) |
| 3 References → attributes | `[human select]` → r11 | multi-select of idea nodes, MindMapView.tsx |
| | `[tool_1 match]` → r12 | `matchImages` tools.ts, `POST /api/p3/match-images` |
| | `[tool_2 compose]` → r6_3 | `addImages` mindmap.ts |
| | `[human select]` → r13 | multi-select of image nodes |
| | `[model_4 extract]~` → r14 | `extractAttributes` steps.ts, `POST /api/attributes` |
| | `[tool_2 compose]` → r6_4 | `addAttributes` mindmap.ts |
| | `[human select]` → r15 | multi-select of attribute nodes + *Add to recipe* |
| | `[human modify]` → r16 | recipe editor in [StudioPanel.tsx](web/src/views/StudioPanel.tsx) |
| 4 Prompt → generation | `[model_3 compose]~` → r17 | `composePrompt` steps.ts, `POST /api/p4/compose-prompt` |
| | `[human modify]` → r18 | prompt textarea, StudioPanel.tsx |
| | `[model_5 generate]~` → r19 | `generateImage` (×3, SVG) steps.ts, `POST /api/generate` |
| | `[human select]` → r20 | *Add to map* on a candidate |
| | `[tool_2 compose]` → r6_5 | `addImages` mindmap.ts |
| 5 Own images | `[tool_2 compose]` r21 → r6_6 | *Add my images…* → `POST /api/upload` + `addImages` |
| | `[human select]` → r22 | select the uploaded image node |
| | `[model_4 extract]~` → r23 | `extractAttributes`, `POST /api/attributes` |
| | `[tool_2 compose]` → r6_7 | `addAttributes` |
| | `[human select]` → r24 | select attribute nodes (+ *Add to recipe*) |
| 6 Image space | `[human specify]` → r25 | aspect buttons in [SpaceView.tsx](web/src/views/SpaceView.tsx) |
| | `[model_6 translate]` → r26 | `embed` steps.ts (aspect dimensions), `POST /api/p6/space` |
| | `[tool_3 translate]` → r27 | `projectPCA` tools.ts |
| | `[human select]` → r28 | click a thumbnail in the scatter |
| 7 Prompt–image attribution | `[human select]` → r29 + r30 | *Inspect* + phrase selection in [AttributionView.tsx](web/src/views/AttributionView.tsx) |
| | `[tool_4 decompose]` → r31 | `decomposePatches` (3×3, sharp) tools.ts, `POST /api/p7/attribution` |
| | `[model_6 translate]` → r32 | `embed` (overall dimensions; patches + phrase) |
| | `[tool_4 evaluate]` → r33 | `patchPhraseScores` tools.ts |
| | `[tool_4 translate]` → r34 | `scoresToHeatmap` tools.ts + SVG overlay in AttributionView.tsx |
| | `[human modify]` → r18_2 | prompt editor in the modal |
| | `[model_5 generate]~` → r18 + r19 (loop) | *Regenerate*: a new round; earlier rounds stay in the Generations list |
