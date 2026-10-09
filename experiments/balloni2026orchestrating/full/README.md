# System X — reference image + description → multi-view → refine → 3D

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design). A web app where a user uploads a reference image and a
description; six views are generated and evaluated with question graphs; the user selects, masks and inpaints
weak views; accepted views are reconstructed into a 3D object that can be inspected and downloaded.

## Run

```bash
npm install
npm run dev        # API on :8787, web on http://localhost:5173
npm test           # deterministic tool tests (tool_1, tool_2, compositing, validation)
npm run build      # typecheck + production bundle; then `npm start` serves both on :8787
npx tsx scripts/smoke.ts   # end-to-end walk through all processes against a running API (uses the model)
```

Requires the `claude` CLI on `PATH` (logged in). Optional env: `CLAUDE_MODEL`, `CLAUDE_BIN`, `PORT`.

## Model provider

All model steps go through **`callModel()` in `server/model.ts`**, which runs
`claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the environment and,
when images are involved, only the `Read` tool enabled on a temp directory holding the PNGs.
Replace that function to use another provider.

Because only a (vision-)language model is available, the image and 3D models are realised as follows
(see `PLAN.md`): model_1 draws six SVG views (rasterised to PNG); model_4 draws an SVG overlay that is composited
**only inside the user's mask**; model_5 fits a primitive-based 3D model that the viewer turns into a mesh (GLB/OBJ export).

## Design → code map

### Process 1 — Multi-view generation and evaluation (button “Generate views”)

| Step | Code |
| --- | --- |
| `[model_1 generate]~` reference_image + description → views | `generateViews` · `server/process1.ts` · `POST /api/p1/generate` |
| `[model_2 extract]~` → view_prompts | `extractViewPrompts` · `server/process1.ts` · `/api/p1/extract` |
| `[model_2 decompose]~` → question_graphs | `decomposeQuestions` (+ `validateGraph`) · `server/process1.ts` · `/api/p1/decompose` |
| `[model_3 evaluate]` → answers | `answerQuestions` · `server/process1.ts` · `/api/p1/answer` |
| `[tool_1 evaluate]` → scores | `scoreViews` · `server/tool1.ts` · `/api/p1/score` |
| `[tool_1 compose]` → meta_prompts | `composeMetaPrompts` · `server/tool1.ts` · `/api/p1/meta` |
| `[model_2 modify]~` → optimized_prompts | `optimizePrompts` · `server/process1.ts` · `/api/p1/optimize` |

Orchestrated in `runProcess1` (`src/App.tsx`); results shown in `ViewCard` (`src/components/ViewCard.tsx`).

### Process 2 — Score-guided image refinement

| Step | Code |
| --- | --- |
| `[human select]` → selected_views | click view cards · `ViewCard` / `toggle` in `src/App.tsx` |
| `[human specify]` → inpaint_prompt + masks + settings | `MaskCanvas` (`src/components/MaskCanvas.tsx`), prompt field + settings in `Refine` (`src/components/Refine.tsx`) |
| `[tool_2 compose]` → image_grid + grid_mask | `composeGrid` · `server/tool2.ts` |
| `[model_4 modify]~` → edited_grid | `inpaintGrid` + `compositeInMask` · `server/process2.ts` |
| `[tool_2 decompose]` → edited_views | `decomposeGrid` · `server/tool2.ts` |
| `[tool_2 compose]` → views_2 | `composeViews` · `server/tool2.ts` |
| `[human evaluate]` → decision | Accept / Reject buttons in `Refine` review mode |
| `[human modify]` (loop to views_1) | `reject()` in `src/App.tsx`: back to the views with masks, prompt, settings kept; earlier rounds listed |

The four server steps run in `refine()` (`server/process2.ts`, `POST /api/p2/refine`).

### Process 3 — 3D reconstruction (starts when the user accepts)

| Step | Code |
| --- | --- |
| `[model_5 translate]` views_2 → object_3d | `reconstruct3D` (+ `validateObject`) · `server/process3.ts` · `/api/p3/reconstruct`; viewer + downloads in `src/components/Viewer3D.tsx` |
