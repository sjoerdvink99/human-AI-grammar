# System X — image studio

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json`: three modes of one app.

1. **Generate** — prompt + settings → several candidate images → pick one.
2. **Reference** — reference image + prompt + strength → new image.
3. **Edit region** — drag a rectangle on the Reference result, describe a change, the model edits only that region; repeat as often as you like, with version history (compare / revert).

Images are SVG drawn by the model (the only model available is Claude via the local Claude Code CLI).

## Run

```bash
npm install
npm run dev        # server on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Requires the `claude` CLI on `PATH`, logged in. Optional: `SYSTEMX_MODEL=sonnet` to pick a model, `PORT` for the server.
Each model call takes ~20–45 s; candidates are generated in parallel.

```bash
npm run typecheck && npm test
```

## Design → code

| process | grammar step | code |
|---|---|---|
| 1 | `(r1: instruction language)` prompt | `prompt` state in `src/client/views/GenerateView.tsx` |
| 1 | `[human specify]` → `(r2: instruction record)` | settings toggles/slider in `GenerateView.tsx`; type `GenerationSettings` + `validateSettings` in `src/shared/types.ts` |
| 1 | `[model generate]~` → `(r3: artifact visual)*` | `POST /api/generate` → `generateCandidates()` in `src/server/operations.ts` |
| 1 | `[human select]` → `(r4: artifact visual)` | gallery + "Choose this image" in `GenerateView.tsx`; `chosen` in `src/client/App.tsx` |
| 2 | `(r5: artifact visual) + (r6: instruction language)` | `reference` in `App.tsx` (from r4 via "Use as reference", or SVG upload validated by `POST /api/import`); `prompt` in `ReferenceView.tsx` |
| 2 | `[human specify]` → `(r7: instruction numeric)` | strength slider in `src/client/views/ReferenceView.tsx` |
| 2 | `[model generate]~` → `(r8: artifact visual)` | `POST /api/reference` → `generateFromReference()` in `operations.ts` |
| 3 | `[human select]` → `(r9: selection spatial)` | `src/client/components/RegionSelector.tsx`; `validateRegion` in `types.ts` |
| 3 | `[human specify]` → `(r10: instruction language)` | instruction field in `src/client/views/EditView.tsx` |
| 3 | `[model modify]~` → `(r8)` (loop) | `POST /api/edit` → `modifyRegion()` + `compositeRegion()` in `operations.ts`; versions in `resultHistory` (`App.tsx`) |

All model calls go through `callModel()` in `src/server/model.ts` — the single place to swap providers.
Every generative output is validated by `checkSvg()` (`src/server/svg.ts`) and retried once with the error as feedback.
