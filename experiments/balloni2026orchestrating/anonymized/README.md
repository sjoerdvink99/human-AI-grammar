# System X

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from `design.json` (Human-AI grammar design, three processes). See `PLAN.md` for the
interpretation and `NOTES.md` for every decision the design left open.

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
npm test           # unit tests for the deterministic tool steps
```

Requires the `claude` CLI on `PATH` (logged in). Every model step runs `claude -p --output-format json --json-schema …`
with `CLAUDECODE` removed from the environment, through the single function `callModel()` in `server/model.ts`.
Override the model per role with `MODEL_GENERATOR`, `MODEL_ANALYST`, `MODEL_EVALUATOR`, `MODEL_EDITOR`, `MODEL_LAYOUT`.

## Design → code

### Process 1 (runs automatically after "Generate")

| Step | Code |
| --- | --- |
| `(r1) + (r2)` reference image + prompt | `src/components/InputPanel.tsx`, `POST /api/sessions` in `server/index.ts` |
| `[model_1 generate]~` → `(r3_1)*` | `generateImages` — `server/pipeline.ts` |
| `[model_2 extract]~` → `(r4_1)*` | `extractRequirements` — `server/pipeline.ts` |
| `[model_2 decompose]~` → `(r5_1)*` | `decomposeRequirements` + `validateGraphs` — `server/pipeline.ts` |
| `[model_3 evaluate]` → `(r6_1)*` | `answerQuestions` — `server/pipeline.ts` |
| `[tool_1 evaluate]` → `(r7_1)*` | `scoreImages` — `server/pipeline.ts` |
| `[tool_1 compose]` → `(r8_1)*` | `composeFeedback` — `server/pipeline.ts` |
| `[model_2 modify]~` → `(r9_1)*` | `revisePrompts` — `server/pipeline.ts` |
| shown: r3, r7, r9 | `src/components/Gallery.tsx`; r4–r6 in `src/components/ChecksView.tsx` |

### Process 2 (human editing loop)

| Step | Code |
| --- | --- |
| `[human select]` → `(r10_1)*` | click thumbnails — `Gallery.tsx`, `toggleSelect` in `src/App.tsx` |
| `[human specify]` → `(r11) + (r12)* + (r13)` | `src/components/EditPanel.tsx`, `RegionCanvas.tsx` |
| `[tool_2 compose]` → `(r14) + (r15)` | `composeComposite`, `maskOverlaySvg` — `server/compose.ts` |
| `[model_4 modify]~` → `(r16)` | `editComposite` (inside `runEdit`) — `server/pipeline.ts` |
| `[tool_2 decompose]` → `(r17)*` | `splitComposite` — `server/compose.ts` |
| `[tool_2 compose]` → `(r3_2)*` | `mergeIntoGallery` — `server/compose.ts` |
| `[human evaluate]` → `(r18)` | Accept / Reject — `src/components/ReviewPanel.tsx`, `POST /verdict` |
| `[human modify]` → back to `(r3_1)* + (r7_1)* + (r9_1)*` | "Edit again" — `ReviewPanel.tsx`, `POST /edit-again` |

### Process 3

| Step | Code |
| --- | --- |
| `(r3_2)* -> [model_5 translate] -> (r19_1: artifact spatial)` | `extractLayout` — `server/pipeline.ts`; Layout tab `src/components/LayoutView.tsx` |
