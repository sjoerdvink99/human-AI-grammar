# System X — room planner

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of `design.json` (four Human-AI grammar processes), interpreted as an
interior room planner. See `PLAN.md` for the interpretation and `NOTES.md` for every decision the
design left open.

## Run

```bash
npm install
npm run dev        # Express API on :8787 + Vite on :5173 → open http://localhost:5173
npm test           # unit tests for the deterministic tools and model-output validation
npm run typecheck
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE`
removed from the environment). No API key is needed. All model calls go through
`callModel()` in `server/model.ts`; swap the provider there.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1, 2 | `[tool_1 extract]` r2 + r3 → r4 footprints | `extractFootprints()` — `src/tools/geometry.ts` |
| 1 | `[model_1 assign]` → r5 style label | `assignStyle()` / `assignPrompt()` / `validateStyle()` — `server/model.ts`; "Assess style" in `src/components/Planner.tsx` |
| 1 | `[tool_2 match]` r4 + r5 → r6 candidates | `matchCandidates()` — `src/tools/match.ts` |
| 1 | `[human_1 select]` → r7_1 | candidate gallery cards — `Planner.tsx` |
| 1 | `[human_1 specify]` → r8_1 | ghost preview + click on the plan, R rotates — `Planner.tsx`, `PlanCanvas.tsx` |
| 1 | `[tool_3 modify]` | `placeAsset()` — `src/tools/modify.ts`; r1 re-rendered by `renderRoom()` — `src/tools/render.ts` |
| 2 | `[human_1 select]` → r7_2 | click a piece (`hitTest()`) — `Planner.tsx` |
| 2 | `[human_1 specify]` → r8_2 | drag, rotate buttons, x/y/rotation fields — `Planner.tsx` |
| 2 | `[tool_3 modify]` | `moveItem()`, `removeItem()` — `src/tools/modify.ts` |
| 3 | `[tool_4 translate]` r2 + r1 → r9 + r10 | `buildScene()`, `sceneRecord()` — `src/tools/runtime.ts`; `Walkthrough.tsx` |
| 3 | `[human_2 interact]` → r11 sketch | pointer drawing on the 3D view — `src/components/Walkthrough.tsx` |
| 3 | `[model_2 extract]` → r12 screen targets | `extractTargets()` / `extractPrompt()` / `validateTargets()` — `server/model.ts` |
| 3 | `[tool_1 translate]` r12 → r13 floor targets | `translateTargets()`, `screenToFloor()` — `src/tools/geometry.ts` |
| 3 | `[tool_4 execute]` | `executeCameraPath()` — `src/tools/runtime.ts`; animated in `Walkthrough.tsx` |
| 4 | `[human_1 select]` r14 → r15 | catalog gallery — `src/components/Composer.tsx` (catalog in `src/catalog.ts`) |
| 4 | `[human_1 assign]` → r16 zones | zone menu per pick — `Composer.tsx` |
| 4 | `[human_1 specify]` → r17 brief | brief text area — `Composer.tsx` |
| 4 | `[tool_4 compose]` → r18 + r19 | `compose()`, `parseRoomSize()`, `parseWallPrefs()` — `src/tools/runtime.ts` |

Representation types are in `src/types.ts`, with comments naming each identifier.
