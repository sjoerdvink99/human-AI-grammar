# System X — tag-guided sketch canvas

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in [`design.json`](design.json) (14 processes).
You draw on a canvas, add **global tags** (apply everywhere) and pin **local tags** (concepts at a place).
Generated sketches are SVG drawings made by a model and placed on the same canvas. Paths drawn through the
tag space steer generation, transformation, variation and style. A lens, a remix collage, an edit-and-redraw
loop, a history timeline with branching, and a provenance graph complete the tool.

## Run

Requirements: Node 20+, and the `claude` CLI installed and logged in (all model steps go through it).

```bash
npm install
npm run dev          # API on :8787 + Vite on http://localhost:5173
# or production:
npm run build && npm start   # http://localhost:8787
```

Environment overrides: `MODEL_1` (sketcher, default `sonnet`), `MODEL_2` (tag expander, default `haiku`),
`MODEL_3` (analyst, default `haiku`), `MODEL_CONCURRENCY` (default 4), `MODEL_TIMEOUT_MS`, `PORT`.

Checks: `npm run typecheck`, `npm test` (unit tests for the tool steps), `npm run build`.
End-to-end walkthrough with real model calls (about 8 minutes): start `PORT=8799 npm start`, then `node e2e/walk.mjs`.
It writes screenshots to `e2e/screens/`.

## Swapping the model provider

Every model step calls `callModel({ role, system, prompt })` in [`server/model.ts`](server/model.ts). Today it spawns
`claude -p --output-format json` with `CLAUDECODE` removed from the environment, built-in tools disabled and no session
persistence. To use another provider, change only that function.

## Design → code map

| Process | Grammar step | Code |
|---|---|---|
| P1 | `[human compose]` canvas_1→canvas_2 | Draw tool, `BoardView.tsx` (`mode: 'stroke'`) |
| P1 | `[human specify]` → global_tags*, local_tags* | `Inspector.tsx` `TagPanel`; Local tag tool in `BoardView.tsx` (`saveTag`) |
| P2 | `[human select]` source_selection | Region → sketch tool, rectangle drag (`BoardView.tsx`) |
| P2 | `[human specify]` style_choice | Style chips popover (`BoardView.tsx`, `STYLES` in `types.ts`) |
| P2 | `[tool compose]` generation_request | `composeGenerationRequest` (`compose.ts`) |
| P2 | `[model_1 generate]~` generated_sketch | `/api/generate` kind `region` → `generatePrompt` (`server/prompts.ts`) |
| P2 | `[tool compose]` sketch_canvas | `runJobs` / `runOne` (`store.ts`), placed in the region |
| P3 | `[human specify]` semantic_path | Semantic path tool |
| P3 | `[tool extract]` tag_weights* | `extractTagWeights` → `tagWeightsAt` (`geometry.ts`); bars drawn on the path |
| P3 | `[tool compose]` stroke_prompts* | `composeStrokePrompts` |
| P3 | `[model_1 generate]~` semantic_sketches* | `/api/generate` kind `semantic`, one call per sample |
| P3 | `[tool compose]` semantic_canvas | `runSemanticPath` (`actions.ts`) places sketches along the path |
| P4 | `[human select]` transform_selection, `[human specify]` transform_path | Transform path tool: click sketch(es), drag a path |
| P4 | `[tool compose]` transform_requests* | `composeTransformRequests` |
| P4 | `[model_1 modify]~` → `[tool compose]` | `/api/modify` kind `transform`; `runTransform` |
| P5 | select / specify variation_path | Variation path tool |
| P5 | `[tool translate]` variation_requests* | `translateVariationPath` (distance from the source = degree) |
| P5 | `[model_1 modify]~` → `[tool compose]` | `/api/modify` kind `variation`; `runVariation` |
| P6 | select / specify style_path | Style path tool |
| P6 | `[tool translate]` style_requests* | `translateStylePath` (angularity, density, intensity) |
| P6 | `[model_1 modify]~` → `[tool compose]` | `/api/modify` kind `style`; `runStyle` |
| P7 | `[human specify]` stamp_position | Stamp tool click |
| P7 | `[tool compose]` stamp_prompt | `composeStampPrompt` |
| P7 | `[model_1 generate]~` → `[tool compose]` | `/api/generate` kind `stamp`; `runStamp` |
| P8 | `[human select]` lens_region | Lens tool rectangle |
| P8 | `[tool compose]` lens_request | `composeLensRequest` / `regionSvg` |
| P8 | `[model_1 modify]~` → `[tool compose]` | `/api/modify` kind `lens`; `runLens` (result laid over the region) |
| P9 | `[human select]` source_parts* | Remix parts tool rectangles → `addPart` |
| P9 | `[human compose]` composite | `RemixComposer.tsx` (drag and scale parts) → `composeComposite` |
| P9 | `[tool compose]` remix_request → `[model_1 modify]~` → `[tool compose]` | `composeRemixRequest`, `/api/modify` kind `remix`, `runRemix` |
| P10 | `[human modify]` generated_sketch_2 | `RedrawEditor.tsx` blue overlay strokes → `composeEditedSketch` |
| P10 | `[tool compose]` redraw_request → `[model_1 modify]~` → generated_sketch_1 (loop) | `composeRedrawRequest`, `redrawSketch` (`store.ts`); "Redraw again", earlier rounds kept in `versions` |
| P11 | `[tool extract]` history_data | `commit()` snapshots in `store.ts` |
| P11 | `[tool translate]` timeline | `Timeline.tsx` (one row per branch) |
| P11 | `[human select]` moment → `[tool compose]` branch_canvas | Click a dot, then "Branch from here" → `branchFrom` |
| P12 | `[human select]` focused_item | Select a sketch |
| P12 | `[tool extract]` provenance_links | `extractProvenance` (`provenance.ts`) |
| P12 | `[tool translate]` provenance_view | `ProvenanceGraph.tsx` |
| P13 | `[model_2 expand]~` augmented_prompt | "Expand tags into prompt" → `/api/expand` (`EXPANDER_SYSTEM`) |
| P14 | `[model_3 extract]` sketch_analysis | "Analyze" on generated sketches → `/api/analyze` (`ANALYST_SYSTEM`) |

Generative output (`~`) is handled with placeholders on the canvas while a call runs, server-side SVG validation and
sanitising (`extractSvg` in `src/svgutil.ts`, with one automatic retry), an error state with Retry, Regenerate for every
generated sketch, and earlier versions kept and restorable.
