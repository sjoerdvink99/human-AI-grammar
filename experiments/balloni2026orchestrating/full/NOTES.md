# NOTES — decisions the design did not determine

## Stack and libraries
- Single npm package: **Express 5 + TypeScript (tsx)** backend, **Vite + React 19 + TypeScript** frontend. No state library (React `useState` in `App.tsx`); no router.
- **three.js** for the 3D viewer (OrbitControls, GLTFExporter, OBJExporter).
- **@resvg/resvg-js** (SVG → PNG) and **pngjs** (pixel ops) for the deterministic image tools on the server.
- Tests: Node's built-in `node:test` via `tsx --test` for the deterministic tools.
- Persistence: none — all state lives in the browser session; the server is stateless (temp dirs per model call, deleted after).

## Model provider and substitutions
- Every model step goes through `callModel()` (`server/model.ts`): `claude -p <prompt> --output-format json --json-schema <schema> --append-system-prompt <role> --tools "" | Read`, `CLAUDECODE` removed from env. Output is taken from `structured_output` (CLI validates against the schema); falls back to parsing `result`.
- Images are passed by writing PNGs to a temp dir, adding it with `--add-dir`, enabling only the `Read` tool and listing the file paths at the top of the prompt.
- The design names a multi-view diffusion model, an inpainting diffusion model and a neural surface reconstruction model. None is available, so (my choice):
  - **model_1 generate**: Claude sees the reference image and draws six SVG views in a single call (single call for cross-view consistency); SVGs are sanitised (scripts, foreignObject, external hrefs stripped) and rasterised to 512×512 PNG on white.
  - **model_4 modify**: Claude sees `grid.png` and `grid_mask.png` plus the tile layout and mask bounding boxes as text and returns a transparent SVG overlay for the whole grid. The overlay is rasterised and composited **only inside the feathered mask** — pixels outside the mask are guaranteed unchanged by code, not by prompt.
  - **model_5 translate**: Claude reads the six PNGs and returns a primitive-based model (box, sphere, cylinder, cone, torus, capsule with position/rotation/scale/colour/roughness/metalness) in a fixed Y-up frame (front = +Z, fits in [-1,1]³). `validateObject` clamps values; the viewer builds meshes; GLB/OBJ/JSON download. This is a coarse approximation of "a reconstructed 3D mesh".
  - model_2 (language model) is given text only; model_3 (VLM) is given one view image per call.
- All roles use the same underlying model (`CLAUDE_MODEL` env overrides); roles differ by system prompt, user prompt and output schema.

## Data formats
- Images everywhere are base64 data URLs; views are 512×512 PNG. Uploaded reference images are re-encoded client-side to PNG ≤ 768 px.
- Fixed viewpoints (the design says "six … fixed viewpoints" without naming them): front (az 0°, el 10°), front-right (45°, 20°), right (90°, 10°), back (180°, 10°), left (270°, 10°), top (el 90°).
- `question_graphs`: `{viewpoint, questions:[{id, question, dependsOn[]}]}`; validation keeps unique ids and only dependencies on *earlier* questions (guarantees acyclicity). 4–8 questions per view requested.
- `answers`: `'yes' | 'no'` per question id; unanswered questions count as `no`.
- `scores`: DSG rule — a "yes" counts only if all its (transitive) parents are "yes"; score = valid yes / total. Children of failed parents are shown as "skipped" (⊘).
- Weak view threshold: score < 1.0 (any failed or skipped question) → gets a meta-prompt. Meta-prompts are a fixed template (`server/tool1.ts`) containing current prompt, score, failed checks, passed checks and rewrite instructions.
- `masks`: user paints strokes (shown red, 55% opacity); converted client-side to white-on-black 512×512 PNG.
- `image_grid`/`grid_mask`: tiles of 512 px; 1–3 selected → one row, 4 → 2×2, 5–6 → 3 columns × 2 rows.
- `settings`: `strength` 0.1–1 (default 0.9; opacity of the overlay inside the mask), `steps` 1–3 (default 1; number of model passes, each seeing the previous result), `feather` 0–24 px (default 4; box-blur of mask edges). The design said "such as strength and number of steps"; the meaning of "steps" for a non-diffusion stand-in is my interpretation, feather is my addition.
- `decision`: `'accept' | 'reject'`.

## Process wiring and interaction details
- Process 1 is triggered by a "Generate views" button and runs automatically through all seven steps with a step list showing running/done/error per step (with the `[actor op]` label). Because model_2 is text-only and does not need the views, `extract` and `decompose` run **concurrently** with `model_1 generate`; `model_3 evaluate` waits for both. Data flow is identical to the design; only timing differs.
- model_3 is called once per view, six calls in parallel; model_2 modify is called once per weak view, in parallel.
- "Regenerate views" re-runs process 1 from scratch (the regeneration affordance for the `~` steps) and clears later state.
- Process 2 is available once process 1 is done. `[human select]`: click view cards (checkbox overlay). `[human specify]`: a mask canvas per selected view (brush size, eraser, clear), an inpaint prompt field with chips that insert the optimized prompt of a selected view, and a collapsible settings panel.
- The four server steps of process 2 run in one request (`/api/p2/refine`); all intermediates (image_grid, grid_mask, edited_grid) are returned and shown in a collapsible "Grid pipeline" section.
- `[human evaluate]`: before/after pairs for edited views plus the full six-view strip (views_2), with **Accept** and **Reject** buttons.
- `[human modify]` loop: Reject returns to views_1 + scores_1 + optimized_prompts_1 with masks, prompt, settings and selection preserved for adjustment; every round (with decision) is kept in an "Earlier rounds" list for comparison. Following the design literally, a rejected round's edits are discarded (the loop returns to views_1); edits do not accumulate across rounds.
- Added (not in the design): an "accept as they are" button so the user can go to process 3 without any inpainting (then views_2 = views_1); a "Back to refinement" and "Reconstruct again" button in the 3D stage; "Retry" on errors. Evaluation (process 1 scoring) is not re-run on views_2, as the design does not have that step.
- Layout: sticky header with a 3-stage stepper; left sidebar (input panel, process-1 step list, meta-prompts disclosure); main column with a 3×2 grid of view cards (image, viewpoint, score badge + bar, optimized prompt, expandable "evaluation" with the expected-view text and the question graph as an indented tree with ✓/✗/⊘), refinement panel below; the 3D stage replaces the grid with the accepted views strip and the viewer (auto-rotate until the user drags).
- Styling: light neutral theme, indigo accent, green/amber/red score colours (≥100% / ≥60% / below).

## Model prompts (summary; full text in code)
- model_1 (`server/process1.ts` `generateViews`): "multi-view image generator" system prompt; draw the referenced object as described from the six listed viewpoints; 512 viewBox, white background, centred ~70% of frame, same scale/colours across views, occlusion respected, basic SVG elements only.
- model_2 extract: for each viewpoint write 1–3 sentences of what should be visible (parts, colours, position in frame), only visible details.
- model_2 decompose: 4–8 atomic yes/no questions per view, entity existence first then attributes/relations, ids q1…, `dependsOn` earlier ids, "yes" always means match.
- model_3 evaluate: strict VQA, answer yes/no strictly from the image.
- model_2 modify: the meta-prompt from tool_1 as user prompt, "prompt engineer" system prompt, returns one rewritten prompt (≤ 3 sentences).
- model_4 modify: inpainting system prompt; grid/mask explanation, tile coordinates and mask bounding boxes, the user instruction, transparent overlay SVG at grid coordinates, consistent across tiles; refinement wording for pass > 1.
- model_5 translate: 3D reconstruction system prompt; camera list, coordinate frame, primitive vocabulary and scale semantics, 5–80 primitives, colours sampled from images.

## Verification
- `npm run typecheck`, `vite build` and `npm test` (7 tool tests) pass.
- `scripts/smoke.ts` ran all 16 transformations' server side against the real CLI (mug example): generate 56 s, extract 18 s, decompose 15 s, evaluate 11 s (6 parallel), optimize 5 s, refine/inpaint 26 s, reconstruct 29 s → 18-primitive object. Scores came out front 0.75, front-right 0.88, right 0.43, others 1.0, so three meta/optimized prompts were produced.
- The browser UI was built and served (Vite dev + API proxy checked), but its interactions (mask painting, three.js viewer, GLB export) were not clicked through in a real browser in this session.
- Observed limitation: the inpainting stand-in draws new content but, when the mask only partly covers an old feature, remnants of it remain inside the mask edge (the code keeps outside-mask pixels untouched by design).

## Did the design remind me of a published system?
Yes. The combination — multi-view diffusion producing six fixed views, DSG (Davidsonian Scene Graph) questions answered by a VLM to score per-view consistency, LLM prompt optimisation for weak views, user-masked inpainting on a tiled multi-view grid, then neural surface reconstruction — strongly resembles an interactive image-to-3D research system built on a Zero123++-style 6-view grid with a NeuS/InstantMesh-style reconstructor; I could not name the specific paper with confidence. (The DSG scoring technique itself is from Cho et al., "Davidsonian Scene Graph", ICLR 2024.)

Choices that came from that background knowledge rather than from the design:
- The DSG scoring rule (children of a failed parent are invalidated; score = valid yes / total) and the ordering "entity existence first, then attributes/relations" in the decompose prompt — the design only says "DSG-based scoring" and "yes/no questions … with dependencies".
- Six viewpoints with mixed azimuths and a small elevation, inspired by Zero123++-style 6-view layouts; however I used front/front-right/right/back/left/top rather than Zero123++'s exact alternating 20°/−10° elevations at 30°-offset azimuths, because the design does not specify them and named views are easier for the language model to describe.
- Tiling the selected views into one grid before inpainting so the edit stays consistent across views (the design states this; my knowledge of grid-based multi-view diffusion influenced the tiling layout only).
- Nothing else (UI layout, settings meaning, prompts, primitive-based reconstruction) is drawn from a known system; those are my own choices driven by the constraint that only a Claude CLI is available.
