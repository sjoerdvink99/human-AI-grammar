# Tile Triage — implementation of "System X" (design.json)

![Screenshot of the rebuilt app](screenshot.webp)

A web app for AI-guided, multi-scale review of large images. Three model roles score the tiles of an uploaded
image; deterministic code proposes candidate regions at three zoom levels (coarse 3×3 tiles, medium 2×2, fine 1×1),
ranks and describes them; the human zooms coarse → medium → fine, judges fine regions, makes annotated snapshots,
re-filters candidates with their own criteria and jumps between medium regions.

## Run

```bash
npm install
npm run dev          # server on :3001 (tsx watch) + Vite client on :5173 → open http://localhost:5173
# or
npm run build && npm start   # single server on :3001 serving dist/
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from the env).
Process 1 takes roughly 1 minute with a 4×4 grid. Options:

| env | effect |
| --- | --- |
| `MODEL_PROVIDER=mock` | deterministic pixel-statistics stand-in for the three models (no CLI calls) |
| `CLAUDE_MODEL=<id>` | passes `--model` to the CLI |
| `MODEL_TIMEOUT_MS` | per-call timeout (default 600000) |
| `PORT` | server port (default 3001) |

Checks: `npm run typecheck`, `npm test` (vitest, tool steps), `npm run build`.
End-to-end walkthrough of all six processes in a headless browser (server must be running in production mode):
`node scripts/walkthrough.mjs http://localhost:3001 shots`.

## Design → code map

Representations are typed in `shared/types.ts` (each type is commented with its design id).

| process | transformation | code |
| --- | --- | --- |
| 1 | `[tool decompose]` r1 → r2* | `decomposeImage()` — `server/tools/image.ts` |
| 1 | `[model_1 extract]~` r2* → r3* | `extractFeatures()` — `server/models.ts` |
| 1 | `[model_2 evaluate]~` → r4* | `evaluateTiles()` — `server/models.ts` |
| 1 | `[model_3 evaluate]~` → r5* | `prioritizeTiles()` — `server/models.ts` |
| 1 | `[tool compose]` → r6 | `composeTable()` — `shared/tools.ts` |
| 1 | `[tool select]` → r7*, r8*, r9* | `selectRegions()` — `shared/tools.ts` |
| 1 | `[tool rank]` → r10* | `rankRegions()` — `shared/tools.ts` |
| 1 | `[tool translate]` → r11* | `describeRegions()` — `shared/tools.ts` |
| 1 | orchestration, step status, regenerate | `runAnalysis()`, `POST /api/sessions/:id/rerun` — `server/index.ts` |
| all | swappable model provider | `callModel()` — `server/model.ts` |
| 2 | `[human select]` r7 → r12 | overview boxes / coarse list → `pickCoarse` — `src/App.tsx`, `src/components/RegionView.tsx` |
| 2 | `[tool translate]` → r13 | `GET /api/sessions/:id/crop` → `cropRegion()` — `server/tools/image.ts` |
| 2 | `[human select]` r8 → r14 | `pickMedium` — `src/App.tsx` |
| 2 | `[tool translate]` → r15 | crop endpoint |
| 3 | `[human select]` r9 → r16 | `pickFine` — `src/App.tsx` |
| 3 | `[tool translate]` → r17 | crop endpoint (max 1600 px) |
| 3 | `[human evaluate]` → r18 | `ReviewControls` — `src/components/Panels.tsx` |
| 4 | `[human select]` → r19 | layer toggle in `SnapshotPanel` — `src/components/Panels.tsx` |
| 4 | `[tool compose]` → r20 | `composeSnapshot()` — `src/lib/snapshot.ts` |
| 5 | `[human specify]` → r21 | `CriteriaPanel` — `src/components/Panels.tsx` |
| 5 | `[tool select]` → r7_2, r8_2, r9_2 | `applyCriteria` → `selectRegions()` — `src/App.tsx` |
| 5 | `[tool rank]` → r10_2 | `rankRegions()` |
| 6 | `[human select]` r8 + r10 → r22 | "Jump" tab → `jumpMedium` — `src/App.tsx` |
| 6 | `[tool translate]` → r15_2 | crop endpoint |
