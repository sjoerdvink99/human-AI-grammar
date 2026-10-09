# System X — visual ideation canvas

![Screenshot of the rebuilt app](screenshot.webp)

A freeform canvas where sketches, images and text tags guide generative AI through spatial relationships: direct generation from selected content, four path-stroke modes (semantic, transformation, variation, style), prompt stamps, remix lenses, recomposition, iterative sketch refinement, history replay with branching, and provenance inspection. Built from `design.json` (Human-AI grammar).

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. No API key is needed.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm start          # production build served from http://localhost:8787
npm test           # unit tests for the deterministic tool steps
npm run typecheck
```

Environment variables: `MODEL_1`, `MODEL_2`, `MODEL_3` (CLI model aliases, defaults `sonnet`, `haiku`, `sonnet`), `MODEL_CONCURRENCY` (default 4), `MODEL_TIMEOUT_MS`, `PORT`.

## Using it

- **Compose** (left bar): Select (V), Draw (P), Text (T), Local tag (G), Import (or drop image files). Global tags live in the right panel.
- **Generate sketch**: select content, choose a style in the top bar, press *Generate sketch*.
- **Path strokes**: Semantic (1) — draw among tags. Transform (2), Variation (3), Style (4) — select a source first, then draw. Live markers show tag weights or the distance mapping while you draw.
- **Stamp** (S): click to generate at that spot. **Lens** (L): drag a square over content. **Crop part** (C): cut parts, then *Recompose* in the top bar.
- **Refine**: select a generated sketch → *Draw over* → mark changes → *Revise sketch*; ◀ ▶ browse versions.
- **History** (top right): scrub the timeline, *Branch from this moment* opens a new page.
- **Provenance**: hover over any item with the Select tool.
- Pan: scroll / space-drag / middle-drag. Zoom: ⌘/Ctrl + scroll or pinch.

## Model provider

Every model step goes through `callModel()` in `server/model.ts`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment, a per-role system prompt, no tools (or only `Read` when images are attached as temp PNG files). Replace that one function to change provider. `model_1` (the design's diffusion model) is realized as Claude rendering an **SVG sketch**; outputs are validated and sanitized in `server/svg.ts` and retried once if invalid.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 Prepare ideation canvas | human compose | `src/components/Canvas.tsx` (draw/text/move/resize), `src/importer.ts` |
| | human specify | global tags `src/components/SidePanel.tsx`; local tags `Canvas.tsx` (`tag` tool) |
| 2 Generate sketch from selected content | human select | Select tool, `Canvas.tsx` |
| | human specify (style_choice) | style menu, `src/components/ContextBar.tsx` |
| | tool compose → generation_request | `buildGenerationRequest` `src/pipeline.ts`; `sourceFromItems` `src/processes.ts` |
| | model_1 generate~ | `POST /api/model1` → `model1Prompt` `server/prompts.ts` |
| | tool compose → sketch_canvas | `runModel1` placement, `generateFromSelection` `src/processes.ts` |
| 3 Semantic path stroke | human specify (semantic_path) | `semantic` tool, `Canvas.tsx` |
| | tool extract → tag_weights | `samplePath`, `computeTagWeights` `src/pipeline.ts` |
| | tool compose → stroke_prompts | `composeStrokePrompts` `src/pipeline.ts` |
| | model_1 generate~ ; tool compose | `runSemanticPath` `src/processes.ts` |
| 4 Transformation path stroke | select, specify path | Select tool + `transform` tool |
| | tool compose → transform_requests | `buildTransformRequests` |
| | model_1 modify~ ; tool compose | `runTransformPath` |
| 5 Variation path stroke | tool translate → variation_requests | `mapVariation`, `buildVariationRequests` |
| | model_1 modify~ ; tool compose | `runVariationPath` |
| 6 Style path stroke | tool translate → style_requests | `mapFidelity`, `buildStyleRequests` |
| | model_1 modify~ ; tool compose | `runStylePath` |
| 7 Prompt stamp | specify stamp_position; tool compose → stamp_prompt | `stamp` tool; `composeStampPrompt` |
| | model_1 generate~ ; tool compose | `runStamp` |
| 8 Remix lens | select lens_region; tool compose → lens_request | `lens` tool; `buildLensRequest` |
| | model_1 modify~ ; tool compose | `runLens` |
| 9 Recompose and remix | select source_parts | `crop` tool, `cropRegion` |
| | human compose → composite | `src/components/Composer.tsx` |
| | tool compose → remix_request; model_1 modify~; tool compose | `buildRemixRequest`, `runRemix` |
| 10 Iterative sketch refinement (loop) | human modify | *Draw over* (overlay strokes on the item's current version) |
| | tool compose → redraw_request; model_1 modify~ | `buildRedrawRequest`, `runRedraw` (appends a version) |
| 11 History replay and branching | tool extract → history_data | `commit()` snapshots in `src/store.ts` |
| | tool translate → timeline | `src/components/Timeline.tsx` |
| | human select moment; tool compose → branch_canvas | `branchFromMoment` `src/store.ts` |
| 12 Provenance inspection | human select (hover) | `onItemEnter` `Canvas.tsx` |
| | tool extract → provenance_links | `extractProvenance` `src/provenance.ts` |
| | tool translate → provenance_view | `ProvenanceOverlay` `Canvas.tsx` |
| 13 Text prompt augmentation | model_2 expand~ | *Elaborate intent* → `POST /api/model2/expand` |
| 14 Image and sketch analysis | model_3 extract | *Analyze* → `POST /api/model3/extract` |
