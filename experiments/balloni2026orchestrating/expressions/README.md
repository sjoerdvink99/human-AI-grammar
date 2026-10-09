# System X

![Screenshot of the rebuilt app](screenshot.webp)

This app is built from the Human-AI grammar design in `design.json`. You give it a reference image and a description. It then:

1. generates several views of the object;
2. checks each view with question graphs and visual question answering (VQA), scores it, and rewrites its prompt;
3. lets you repair chosen views by painting masks, with the selected views inpainted together as one grid;
4. turns the views you accept into a 3D object.

Every model step runs through the local Claude Code CLI (`claude -p --output-format json`, started with `CLAUDECODE` removed from the environment). All calls go through one function, `callModel()` in `server/model.ts`. To use a different provider, replace `runProvider()` in that file.

Claude writes text, not pixels, so the views are **SVG illustrations**. Tool code rasterises them to PNG with resvg so the models that need to look at a view can see it. The 3D object is a JSON scene of primitives, shown with three.js and exportable as `.glb`.

## Run

```bash
npm install
npm start            # builds the UI, serves the app and API on http://localhost:3001
# or, for development:
npm run dev          # API on :3001, Vite UI on http://localhost:5173
npm run typecheck && npm test
```

Requirements: Node 20+ and the `claude` CLI, logged in. Projects are saved under `data/<id>/`.
`MODEL_DEFAULT` sets the fallback model (`haiku`, `sonnet` or `opus`).

## Design → code

| Process | Step | Implementation |
|---|---|---|
| 1 | `(reference_image_1) + (description_1)` | `Setup` form in `client/App.tsx`; `POST /api/projects` in `server/index.ts` |
| 1 | `[model_1 generate]~` → `views_1*` | `generateViews` in `server/pipeline1.ts` |
| 1 | `[model_2 extract]~` → `view_prompts_1*` | `extractViewPrompts` in `server/pipeline1.ts` |
| 1 | `[model_2 decompose]~` → `question_graphs_1*` | `decomposeToQuestionGraph` and `validateGraph` in `server/pipeline1.ts` |
| 1 | `[model_3 evaluate]` → `answers_1*` | `answerQuestions` in `server/pipeline1.ts` (VQA on rendered PNGs) |
| 1 | `[tool_1 evaluate]` → `scores_1*` | `scoreAnswers` and `passedQuestions` in `server/pipeline1.ts` |
| 1 | `[tool_1 compose]` → `meta_prompts_1*` | `composeMetaPrompt` in `server/pipeline1.ts` |
| 1 | `[model_2 modify]~` → `optimized_prompts_1*` | `optimizePrompts` in `server/pipeline1.ts` |
| 2 | `[human select]` → `selected_views_1*` | clicking a `ViewCard` in `client/App.tsx` |
| 2 | `[human specify]` → `inpaint_prompt_1`, `masks_1*`, `settings_1` | `Editor` in `client/App.tsx`, `client/MaskCanvas.tsx` |
| 2 | `[tool_2 compose]` → `image_grid_1`, `grid_mask_1` | `composeGrid` in `server/pipeline2.ts` |
| 2 | `[model_4 modify]~` → `edited_grid_1` | `inpaintGrid` in `server/pipeline2.ts` |
| 2 | `[tool_2 decompose]` → `edited_views_1*` | `splitGrid` in `server/pipeline2.ts` |
| 2 | `[tool_2 compose]` → `views_2*` | `mergeViews` (masked composite) in `server/pipeline2.ts` |
| 2 | `[human evaluate]` → `decision_1` | Accept / Refine buttons in `RoundView`; `POST …/rounds/:rid/decision` |
| 2 | `[human modify]` → back to the start of the process | "Refine again": the editor reappears with your prompt and masks still in place, earlier rounds are listed under "Rounds" |
| 3 | `[model_5 translate]` → `object_3d_1` | `reconstruct3D` in `server/pipeline3.ts`; `client/Viewer3D.tsx` |

The typed state for each identifier is in `shared/types.ts`.
