# System X: physical prototypes → generative concept schemes

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`. A designer builds a physical prototype with colored parts, photographs it,
says or types what each colored part should become, and picks a style. The app then generates candidate concept
schemes. The designer refines a chosen scheme by regenerating brushed regions or by dragging anchor points, and
can iterate on the physical prototype for a new round.

## Run

```bash
npm install
npm run dev        # server on :8787 (tsx watch) + Vite on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Requirements: Node 20+ and a logged-in `claude` CLI on the PATH. Optional environment variables:
`CLAUDE_MODEL` (default `sonnet`), `CLAUDE_BIN`, `PORT`.
Voice input uses the Web Speech API (Chrome/Edge). The camera needs `localhost` or HTTPS. You can always upload a photo instead.

```bash
npm test           # unit tests for tool_3 and SVG compositing
npm run typecheck
npx tsx scripts/smoke.ts   # end-to-end model_1/2/3 run against a running server; writes .tmp/*.png
```

## Model provider

Every model step goes through `callModel()` in `server/model.ts`. It runs `claude -p --output-format json --json-schema …`
with `CLAUDECODE` removed from the environment, and passes images as files the model reads with its Read tool.
No diffusion model is available here, so generated images are **SVG concept renderings**. To swap in real diffusion
models, replace `callModel()` or the three role functions in `server/models.ts`. Their input and output contracts are
the same as in the design.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 Generate design schemes | `[human compose]` materials → physical_model | step 1 “Build the prototype” in `web/src/App.tsx`, material guide in `web/src/design/materials.ts` |
| | `[tool_1 translate]` → captured_image | `web/src/components/CameraCapture.tsx`, `web/src/tools/camera.ts` |
| | `[human specify]` spoken_requirements | “🎙 Speak” button in step 3 (`App.tsx`) |
| | `[tool_2 translate]` → requirements | `web/src/tools/voice.ts` (Web Speech API), appended to the editable requirements text |
| | `[human select]` style | step 4 style buttons, `web/src/design/styles.ts` |
| | `[tool_3 extract]` → global_prompt, local_prompts*, color_masks* | `extract()` in `web/src/tools/prepare.ts` + `segmentColor()` / `dilate()` in `web/src/tools/segment.ts` |
| | `[tool_3 compose]` → styled_prompt, control_weights | `composeStyledPrompt()`, `DEFAULT_CONTROL_WEIGHTS` in `prepare.ts` |
| | `[model_1 generate]~` → initial_scheme | `POST /api/model1/generate` → `model1Generate()` in `server/models.ts` |
| | `[model_2 modify]~` → candidate_schemes* | `POST /api/model2/inpaint` once per control weight (in parallel) → `model2Modify()`; output clipped to the masks by `compositeMasked()` in `server/svg.ts` |
| | `[human select]` → scheme | candidate gallery → `chooseCandidate()` in `App.tsx` |
| 2 Regenerate a local region | `[human select]` → masked_region | `web/src/components/BrushCanvas.tsx` |
| | `[human specify]` → local_edit | text field, “Regenerate region” mode |
| | `[model_2 modify]~` → regenerated_scheme | `regenerateRegion()` in `App.tsx` → `model2Modify()` |
| 3 Adjust design details | `[human select]` → anchors* | click on `web/src/components/DragCanvas.tsx` |
| | `[human specify]` → displacements* | drag from each anchor (arrow) |
| | `[model_3 modify]~` → adjusted_scheme | `adjustDetails()` → `POST /api/model3/drag` → `model3Modify()` |
| 4 Iterate the physical prototype | `[human modify]` physical_model_1 → _2 | “Iterate prototype” mode: scheme next to the last photo, plus a note on the change |
| | `[tool_1 translate]` → captured_image_2 | `CameraCapture` in that mode → `iterateCaptured()` starts round N+1 of process 1 |
