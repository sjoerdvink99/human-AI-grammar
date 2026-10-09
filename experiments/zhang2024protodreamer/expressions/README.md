# System X — block model → design scheme studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar, four processes). You arrange coloured
blocks on a virtual table (or upload a photo of a real block model) and capture it top-down.
Then you speak your requirements and pick a style. The app turns colour regions into masks and
region prompts, a model draws an initial design scheme, and a second model refines the regions
into three candidates. After you pick one, you can edit it by painting a region (inpainting),
by dragging points, or by changing the block model and recapturing.

## Run

```bash
npm install
npm run dev        # API on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm start          # builds, then serves app + API on http://localhost:8787
```

Requirements: Node 20+, and the `claude` CLI installed and logged in. Every model step calls
`claude -p --output-format json` with `CLAUDECODE` removed from the environment (see
`server/provider.ts`). To use another provider, replace `callModel()`. Optional env:
`CLAUDE_MODEL`, `CLAUDE_BIN`, `PORT`.

Speech-to-text uses the browser Web Speech API (Chrome/Edge). In other browsers the audio is
still recorded, and you type the requirements into the transcript field.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Design → code map

| Process | Step | Implementation |
| --- | --- | --- |
| 1 | `(materials_1)*` | `MATERIALS` in `src/domain/materials.ts`, tray in `src/components/Board.tsx` |
| 1 | `[human compose]` → `physical_model_1` | drag-and-drop board, `src/components/Board.tsx` |
| 1 | `[tool_1 translate]` → `captured_image_1` | `captureBoard()` / `capturePhoto()` in `src/tools/capture.ts` |
| 1 | `[human specify]` → `spoken_requirements_1` | recorder in `src/components/RequirementsPanel.tsx` |
| 1 | `[tool_2 translate]` → `requirements_1` | `startRecording()` (Web Speech API) in `src/tools/speech.ts` |
| 1 | `[human select]` → `style_1` | `src/components/StylePicker.tsx`, styles in `src/domain/styles.ts` |
| 1 | `[tool_3 extract]` → `global_prompt_1`, `local_prompts_1*`, `color_masks_1*` | `extractColorMasks()` in `src/tools/masks.ts`, `extractPrompts()` in `src/tools/extract.ts` |
| 1 | `[tool_3 compose]` → `styled_prompt_1`, `control_weights_1` | `composePrompt()` in `src/tools/compose.ts`, shown in `src/components/PromptPanel.tsx` |
| 1 | `[model_1 generate]~` → `initial_scheme_1` | `generateInitialScheme()` in `server/steps.ts` (`POST /api/generate`) |
| 1 | `[model_2 modify]~` → `candidate_schemes_1*` | `refineRegions()` in `server/steps.ts` (`POST /api/refine`, 3 parallel calls) |
| 1 | `[human select]` → `scheme_1` | candidate gallery, `chooseCandidate()` in `src/App.tsx` |
| 2 | `[human select]` → `masked_region_1` | brush canvas in `src/components/InpaintPanel.tsx` |
| 2 | `[human specify]` → `local_edit_1` | edit field in `InpaintPanel.tsx` |
| 2 | `[model_2 modify]~` → `regenerated_scheme_1` | `inpaintRegion()` in `server/steps.ts` + `compositeInpaint()` in `src/tools/svg.ts` (`POST /api/inpaint`) |
| 3 | `[human select]` → `anchors_1*` | press on the scheme, `src/components/DragPanel.tsx` |
| 3 | `[human specify]` → `displacements_1*` | drag to target, `DragPanel.tsx` |
| 3 | `[model_3 modify]~` → `adjusted_scheme_1` | `dragEdit()` in `server/steps.ts` (`POST /api/drag`) |
| 4 | `[human modify]` → `physical_model_2` | same board; the version is bumped on the first change after a capture (`onBoardChange` in `src/App.tsx`) |
| 4 | `[tool_1 translate]` → `captured_image_2` | "Recapture" in the *Change the model* tab, `captureBoard()` |

Every generative output is validated in `src/tools/svg.ts` (`validateSvg`, `validateFragment`).
A failed output is retried once with the error fed back. Region and drag edits are shown
before/after, and you accept them before they replace the current scheme. Earlier schemes
stay in the history strip.
