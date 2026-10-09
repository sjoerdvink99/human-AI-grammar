# System X — documents → illustrated, narrated data video

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in [`design.json`](design.json) (13 processes). Source
documents become a story outline, a narration script with illustrations, a chart with narrated
animations, and finally a composed video. See [PLAN.md](PLAN.md) for the interpretation of each
identifier and [NOTES.md](NOTES.md) for every decision the design left open.

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) logged in, macOS for speech (`say`; elsewhere narration is silent).

```bash
npm install
npm run dev          # API on :3001 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Other scripts: `npm run typecheck`, `npm test`, `node scripts/ui-walkthrough.mjs` (headless walk through
every process against a running app; set `CHROMIUM_PATH` to a Chromium binary).

Model roles can be pointed at other Claude models with `MODEL_1`, `MODEL_2`, `MODEL_3` (defaults:
sonnet, sonnet, haiku). All model calls go through `callModel()` in `server/model.ts`; replace
`runProvider()` there to switch provider.

## Where each transformation lives

| Process | Transformation | Code |
|---|---|---|
| 1 | `[model_1 decompose]` r1 → r3 | `decomposeDocuments` — server/processes.ts |
| 1 | `[tool_1 match]` r3 + r2 → r4 | `tool1MatchChunks` — server/tools/tfidf.ts |
| 1 | `[model_1 assign]` → r5 | `assignLabels` — server/processes.ts |
| 1 | `[model_1 compose]~` → r6 | `composeSections` — server/processes.ts |
| 1 | `[model_1 compose]~` → r7 | `composeOutline` — server/processes.ts |
| 2 | `[human modify]` r7_1 → r7_2 | `OutlineView` — src/views/OutlineView.tsx |
| 3 | `[human specify]` → r8 | style form — src/views/StoryView.tsx |
| 3 | `[model_1 generate]~` → r9 | `generateScript` — server/processes.ts |
| 3 | `[model_1 expand]~` → r10 | `expandImagePrompts` — server/processes.ts |
| 3 | `[model_2 generate]~` → r11 | `generateIllustration` — server/processes.ts |
| 4 | `[human select]` → r12 + r13 | gallery click — src/views/StoryView.tsx |
| 4 | `[human modify]` r13_1 → r13_2 | prompt editor — src/views/StoryView.tsx |
| 4 | `[model_2 generate]~` → r14 | `generateIllustration` — server/processes.ts |
| 5 | `[human specify]` → r15 | data request form — src/views/DataView.tsx |
| 5 | `[tool_2 match]` → r16 | `tool2MatchCatalog` — server/tools/catalog.ts |
| 6 | `[human specify]` r17 → r15 | CSV upload + form — src/views/DataView.tsx |
| 6 | `[model_1 select]` → r16 | `selectFromTable` — server/processes.ts |
| 7 | `[model_1 generate]~` r16 + r9 → r18 | `generateChartSpec` — server/processes.ts |
| 7 | `[tool_3 evaluate]` → r19 | `tool3Evaluate` — server/tools/vega.ts |
| 7 | `[tool_3 execute]` → r20 | `tool3Execute` — server/tools/vega.ts |
| 8 | `[human modify]` → r16_2 + r21 | table editor + chart settings — src/views/ChartView.tsx |
| 8 | `[tool_3 execute]` → r20_2 | `tool3Execute` — server/tools/vega.ts |
| 9 | `[model_1 generate]~` → r23 | `generateSegments` — server/processes.ts |
| 9 | `[tool_3 translate]` r18 → r24 | `tool3Translate` — server/tools/vega.ts |
| 9 | `[tool_5 match]` → r25 | `tool5Match` — server/tools/bind.ts |
| 9 | `[tool_4 translate]` → r26 + r27 | `tool4Translate` — server/tools/tts.ts |
| 9 | `[tool_5 execute]` → r28 | `tool5Execute` — server/tools/bind.ts, played by src/components/ChartPlayer.tsx |
| 10 | `[human modify]` r23_1 → r23_2 | segment editor — src/views/AnimateView.tsx |
| 10 | `[tool_4 translate]`, `[tool_5 execute]` → r28_2 | same as process 9 |
| 11 | `[model_3 extract]` r11 → r29 | `extractForeground(…, "illustration")` — server/processes.ts |
| 11 | `[tool_6 extract]` → r30 | `tool6ExtractBoxes` — src/tools/layout.ts |
| 11 | `[tool_6 select]` → r31 | `tool6SelectPlacements` — src/tools/layout.ts |
| 11 | `[tool_7 compose]` → r32 | `tool7ComposeIllustrationFrames` — src/tools/compose.ts |
| 12 | `[model_3 extract]` r20 → r33 | `extractForeground(…, "chart")` — server/processes.ts |
| 12 | `[tool_6 select]` → r34 | `tool6SelectChartRegions` — src/tools/layout.ts |
| 12 | `[tool_7 compose]` → r35 | `tool7ComposeChartFrames` — src/tools/compose.ts |
| 13 | `[tool_7 compose]` r32 + r35 → r36 | `tool7ComposeVideo` — src/tools/compose.ts, played/exported by src/components/VideoPlayer.tsx |

The representation types (`r1` … `r36`) are in `shared/types.ts`; the `Project` type holds them all, keeping
versions (`outlineVersions`, `tableVersions`, `chartSvgVersions`, `segmentVersions`, `animatedVersions`)
where the design changes a version.
