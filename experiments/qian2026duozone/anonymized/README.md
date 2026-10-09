# System X — Room Layout Planner

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (a Human-AI grammar design). You describe a room by voice or text, pick
furniture, and a model chooses and arranges the pieces in a top-down floor plan that you can edit. A
manual mode lets you lay out furniture by hand, draw keep-clear zones, check for conflicts and resolve them
automatically.

## Run

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # UI and API on http://localhost:8787
```

Model steps call the local Claude Code CLI (`claude -p --output-format json --json-schema …`) with
`CLAUDECODE` removed from the environment. Optional env: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.
The provider is isolated in `server/model.ts` → `callModel()`.

Voice input uses the browser's Web Speech API (Chrome, Edge, Safari). Typing always works.

```bash
npm run typecheck
npm test                                   # unit tests for the deterministic tool steps
PORT=8787 npx tsx tests/e2e.manual.ts      # live end-to-end run of process 2 against a running API
```

## Design → code

The design leaves every representation undescribed. The interpretation is in `PLAN.md`; the decisions are in `NOTES.md`.

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 | `(r1 audio) → [tool_2 translate] → (r2 language)` | `src/components/VoiceInput.tsx` (Web Speech API) |
| 2 | `[human select] → r6` | `src/components/CategoryPicker.tsx` |
| 2 | `[human specify] → r7` | `src/components/CandidateSpecifier.tsx`, `buildCandidates()` in `shared/tools.ts` |
| 2 | `[model select] → r8 + r9` | `selectFurniture()` in `server/operations.ts`, `POST /api/select` |
| 2 | `[tool_3 evaluate] → r10` | `evaluateFeasibility()` in `shared/tools.ts` |
| 2 | `[tool_3 compose] → r11` | `composeLayoutPrompt()` in `shared/tools.ts` |
| 2 | `[model assign] → r12` | `assignLayout()` in `server/operations.ts`, `POST /api/assign` |
| 2 | `[tool_3 execute] → r13` | `executeLayoutPlan()` in `shared/tools.ts` |
| 2 | `[tool_1 translate] → r14` | `translateToScene()` in `src/engine/scene.ts` |
| 2, 3 | `[human select] → r15` | click / shift-click in `src/components/FloorPlan.tsx` |
| 2, 3 | `[tool_1 modify] → r16` | `modifySelection()` in `src/engine/scene.ts` (toolbar in `AiMode.tsx`) |
| 3 | `[human modify] r14_1 → r14_2` | drag in `FloorPlan.tsx` → `moveItems()` in `src/engine/scene.ts` |
| 4 | `[human select] → r18` | library in `src/components/ManualMode.tsx` |
| 4 | `[human specify] → r19` | click in room → `placeAssets()` in `src/engine/manual.ts` |
| 4 | `[human specify] → r20` | drag / R key / arrow keys / Delete in `ManualMode.tsx` (`Gesture`) |
| 4 | `[tool_1 modify]` (loop) | `applyGesture()` in `src/engine/manual.ts` |
| 5 | `[human specify] → r21` | "Draw keep-clear zone" in `ManualMode.tsx` / `FloorPlan.tsx` |
| 5 | `[tool_1 evaluate] → r22` | `detectConflicts()` in `src/engine/conflicts.ts`, hatched overlay in `FloorPlan.tsx` |
| 5 | `[tool_1 modify] → r19_2 + r17_2` | `resolveConflicts()` in `src/engine/conflicts.ts` |

Types for every representation are in `shared/types.ts`; the catalog (r3 footprints, r4 records) is in `shared/catalog.ts`.
