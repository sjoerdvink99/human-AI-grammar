# PLAN — System X

The design has three processes, no goal, no descriptions and no representation descriptions.
Interpretation (default taken without waiting, per the experiment instructions):
an **image studio** with three modes of one application.

1. **Generate** — text prompt + generation settings → model generates several candidate images → human picks one.
2. **Reference** — a reference image + prompt + numeric strength → model generates a new image guided by the reference.
3. **Edit region** — on the Reference result, the human drags a rectangle, types an instruction, the model modifies only that region; repeatable (loop), with history kept.

Because the only model available is Claude via the CLI (text output), every `visual` artifact is an **SVG image**
generated as markup, validated and sanitized server-side, and rendered as `<img src="data:image/svg+xml…">`.

## Representations

| id | grammar type | contents (inferred) | file |
|---|---|---|---|
| r1 `prompt` | instruction language | text description of the desired image | `src/client/views/GenerateView.tsx` (state), `src/shared/types.ts` |
| r2 `settings` | instruction record | `{ style, aspectRatio, palette, count }` with fixed enums / bounds | `src/shared/types.ts` (`GenerationSettings`) |
| r3 `candidates` | artifact visual * | list of 1–6 SVG images (`ImageArtifact[]`) | `GenerateView.tsx` |
| r4 `chosenImage` | artifact visual | the picked candidate | `src/client/App.tsx` |
| r5 `referenceImage` | artifact visual | SVG reference: the chosen image from mode 1, or an uploaded `.svg` | `src/client/views/ReferenceView.tsx` |
| r6 `referencePrompt` | instruction language | what the new image should show | `ReferenceView.tsx` |
| r7 `strength` | instruction numeric | 0–1, how far the output may depart from the reference | `ReferenceView.tsx` (slider) |
| r8 `result` | artifact visual | the generated image; versioned by the edit loop | `App.tsx` (`resultHistory`) |
| r9 `region` | selection spatial | rectangle `{x,y,width,height}` in SVG viewBox coordinates | `src/client/components/RegionSelector.tsx` |
| r10 `editInstruction` | instruction language | what to change inside the region | `src/client/views/EditView.tsx` |

## Transformations (process order)

| process | step | implementation | file |
|---|---|---|---|
| 1 | `[human specify]` r1 → r1+r2 | settings form (style buttons, aspect toggles, palette, count) | `GenerateView.tsx` |
| 1 | `[model generate]~` → r3* | `POST /api/generate` → `generateCandidates()` (N parallel model calls) | `src/server/operations.ts` |
| 1 | `[human select]` → r4 | click a candidate in the gallery → "Use this image" | `GenerateView.tsx` |
| 2 | `[human specify]` r5+r6 → +r7 | strength slider | `ReferenceView.tsx` |
| 2 | `[model generate]~` → r8 | `POST /api/reference` → `generateFromReference()` | `operations.ts` |
| 3 | `[human select]` → +r9 | drag rectangle on the image | `RegionSelector.tsx` |
| 3 | `[human specify]` → +r10 | instruction field | `EditView.tsx` |
| 3 | `[model modify]~` → r8 (loop) | `POST /api/edit` → `modifyRegion()`; new version appended to history, revert/compare available | `operations.ts`, `EditView.tsx` |

All model calls go through one function `callModel()` in `src/server/model.ts` (Claude Code CLI:
`claude -p --output-format json --json-schema … --tools ""`, prompt on stdin, `CLAUDECODE` removed from env).

## Connections

- Process 3 continues from process 2 through r8 (the Reference result opens in Edit mode).
- Process 1 → 2 is not declared; r5 may be filled from r4 ("Use as reference") or by uploading an SVG. This only
  sources r5; no step is added.

## Images
None in the design.

## Open choices (defaults taken)

| choice | default |
|---|---|
| stack | Vite + React + TypeScript client, Express (tsx) server, one package |
| model provider | Claude Code CLI behind `callModel()` |
| image format | SVG (model writes markup) |
| persistence | in-memory in the browser (session only) |
| layout | three tabs: Generate / Reference / Edit region |
| tests | vitest for SVG validation, settings validation and region prompt building |
