# System X

![Screenshot of the rebuilt app](screenshot.webp)

A region-focused image abstraction editor built from the Human-AI grammar design in `design.json`.
Load an image, select a region, and a model fits a numeric representation of the image (geometric primitives),
which a second model call translates back into a picture. Then paint over it and refit, refocus the region with a new budget, or export.

## Run

```bash
npm install
npm run dev        # server on :8787 + Vite client on http://localhost:5173
npm test           # unit tests (validation, sanitizing, prompts)
npm run build      # typecheck + production build; then `npm start` serves dist on :8787
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the environment).
Set `MODEL=<model id>` to pass `--model`. The provider boundary is `callModel()` in `src/server/model.ts`.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 fit | (r1, r2) input | `fileToSource()` `src/client/imaging.ts`; `RegionEditor` `src/client/components/RegionEditor.tsx` |
| 1 | `[model train]` → r3 | `runInitial()` `src/client/App.tsx` → `POST /api/train` → `train()` mode `initial` `src/server/steps.ts` |
| 1 | `[model translate]` → r4 | `translateAndCommit()` `App.tsx` → `POST /api/translate` → `translate()` `steps.ts` |
| 2 paint & refit | `[human generate]` → r5 | `PaintLayer` `src/client/components/PaintLayer.tsx` |
| 2 | `[human specify]` → r6 | `PaintPanel` blend sliders `src/client/components/Panels.tsx` |
| 2 | `[tool compose]` → r7 | `composeImage()` `src/client/compose.ts` |
| 2 | `[model train]` → r3_2 | `runRefit()` `App.tsx` → `train()` mode `refit` |
| 2 | `[model translate]` → r4 (loop) | `translateAndCommit()`; round kept in `History` |
| 3 refocus | `[human modify]` → r2_2 | `RegionEditor` with `draft` (move / resize / redraw) |
| 3 | `[human specify]` → r8 | `RefinePanel` budget slider `Panels.tsx` |
| 3 | `[model train]` → r3_2 | `runRefocus()` `App.tsx` → `train()` mode `refocus` |
| 3 | `[model translate]` → r4 (loop) | `translateAndCommit()` |
| 4 export | `[human select]` → r9 | `ExportPanel` format buttons `Panels.tsx` |
| 4 | `[tool execute]` → r10 | `exportImage()` `src/client/exportImage.ts` |

Representation types live in `src/shared/types.ts`, together with the validators applied to model output
(`validateParams` for r3, `sanitizeSvg` / `countShapes` for r4).
