# System X — question-driven open-data discovery and exploration

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design "System X"). The user asks a question and attaches
material (text and/or an image). Three model roles interpret it into catalog labels. The user then searches a
(synthetic, offline) open-data catalog for the fictional Merrow Valley, picks a dataset and explores it over
time, by group and on a map.

## Run

```bash
npm install
npm run build && npm start        # http://localhost:3001 (production build served by Express)
# or, for development:
npm run dev                       # Vite on :5173, API on :3001
```

You need the Claude Code CLI (`claude`) on your PATH and logged in. Every model step runs
`claude -p … --output-format json` with `CLAUDECODE` removed from the environment
(`server/llm.ts#callModel`). To use a different provider, change only that function.

Checks: `npm run typecheck`, `npm test` (unit tests for the tool steps),
`node scripts/e2e.mjs` (API walk through P1–P3 with real model calls),
`node scripts/walkthrough.mjs` (Playwright walk through all six processes; screenshots go to `docs/screenshots/`).

## Design → code

See `PLAN.md` for the full representation table. Transformations:

| Process | Step | Implementation |
|---|---|---|
| P1 | `(r1) + (r2)` input | `src/components/AskPanel.tsx`, `POST /api/interpret/start` (`server/index.ts`) |
| P1 | `[model_1 extract]` → r3* | `extractConcepts` in `server/pipeline.ts` |
| P1 | `[model_2 assign]` → r4* | `assignAttributes` in `server/pipeline.ts` (attribute values checked against `VOCABULARY`) |
| P1 | `[model_3 assign]` → r5 | `assignTopic` in `server/pipeline.ts` (topic checked against `TOPICS`) |
| P1 | `[tool compose]` → r6 | `composeConceptMap` in `src/lib/tools.ts`, drawn by `src/components/ConceptMap.tsx` |
| P2 | `[human specify]` → r7 | collection buttons in `src/components/SearchPanel.tsx` |
| P2 | `[tool execute]` → r8 | `buildQuery` in `server/search.ts` (`POST /api/query`) |
| P2 | `[human specify]` → r9 | ranking buttons in `SearchPanel.tsx` |
| P2 | `[tool execute]` → r10* | `runSearch` in `server/search.ts` (`POST /api/search`) |
| P3 | `[human select]` → r11 | facet chips in `src/components/ResultsPanel.tsx` |
| P3 | `[tool select]` → r12* | `filterByFacet` in `src/lib/tools.ts` |
| P3 | `[human select]` → r13 | "Open dataset" button, then `GET /api/datasets/:id` (`openDataset` in `src/App.tsx`) |
| P4 | `[tool translate]` → r14 + r15 | `weekly(dailyMean())`, `toHistogram` → `TimeExplorer.tsx` overview + histogram |
| P4 | `[human select]` → r16 | drag-brush on the overview chart (`LineChart` `onBrush`) |
| P4 | `[tool select]` → r17 + r18 | `rowsInRange`, `seriesByStation`, `computeStats` |
| P4 | `[human specify]` → r19 | threshold slider and number field |
| P4 | `[tool select]` → r20 | `selectExceedances` |
| P4 | `[tool translate]` → r21 | `BarChart` of exceedances by station |
| P5 | `[human specify]` → r22 | "Compare by" buttons in `CompareGroups.tsx` (shown next to a small copy of r14) |
| P5 | `[tool compose]` → r23* | `composeSmallMultiples` |
| P5 | `[tool translate]` → r24 | overlay `LineChart` of all groups |
| P6 | `[tool compose]` → r25 + r26* + r27* + r28 | `composeLayers` in `src/lib/spatial.ts` |
| P6 | `[tool translate]` → r29 | SVG map in `src/components/MapView.tsx` |
| P6 | `[human select]` → r30 | drag a rectangle on the map |
| P6 | `[tool match]` → r17_2 + r31 | `matchRegion` in `spatial.ts`; the detail chart (r17) is redrawn for the matched stations and labelled `r17 v2`, and the region summary table is r31 |
