# System X — AI-assisted multimodal video annotation

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Import a video, get AI-suggested labelled boxes on keyframes,
accept or draw annotations, turn them into labelled time segments, edit segments on a timeline or
during playback, and retrain the suggestion scorer from your annotations.

## Run

```bash
npm install
npm run dev        # server :3001 + Vite client :5173 → open http://localhost:5173
npm test           # unit tests for the deterministic tool steps
npm run build      # typecheck + production client build
npm start          # production: serves dist/ and the API on :3001
```

Model steps call the local Claude Code CLI (`claude -p --output-format json --json-schema …`, with
`CLAUDECODE` removed from the environment) through `callModel()` in `server/llm.ts`. Optional env:
`MODEL_1`, `MODEL_2`, `MODEL_3` or `CLAUDE_MODEL` (per-role model), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`.
Data is stored under `data/<project>/` (project.json, frames/*.jpg, audio/*.wav).

## Design → code

See `PLAN.md` for what each identifier holds. Transformations:

| Process | Step | Code |
|---|---|---|
| 1 | `[tool decompose]` r1 → r2\*, r3\* | `client/src/tools/decompose.ts` `decompose()`; upload `POST /api/projects/:id/media` |
| 1 | `[tool select]` → r4, r5 | `shared/tools.ts` `selectNextKeyframe()`; “Next keyframe” button in `Workspace.tsx` |
| 1 | `[model_1 extract]` → r6\*, r7\* | `server/models.ts` `detectRegions()`; `POST …/frames/:i/extract` |
| 1 | `[model_2 assign]` → r8\* | `server/models.ts` `assignLabels()`; `POST …/frames/:i/assign` |
| 1 | `[model_3 evaluate]` → r9\* | `server/models.ts` `scoreProposals()` + `shared/tools.ts` `calibrate()`; `POST …/frames/:i/evaluate` |
| 1 | `[tool select]` → r10\* | `shared/tools.ts` `filterByThreshold()` |
| 1 | `[human select]` → r11, r12 | click box in `components/FrameCanvas.tsx` / suggestion list; label chips (“AI suggest” tab) |
| 1 | `[human compose]` → r13 | “Accept as annotation” (track picker) in `Workspace.tsx` `compose()` |
| 1, 2 | `[tool compose]` → r14\* | `POST /api/projects/:id/annotations` |
| 2 | `[human specify]` → r15 | label menu, “Manual” tab |
| 2 | `[human select]` → r16 | drag a box in `FrameCanvas.tsx` (draw mode) |
| 2 | `[human compose]` → r13 | “Add annotation” |
| 3 | `[tool expand]` → r17\* | `shared/tools.ts` `expandTracks()` |
| 3 | `[tool evaluate]` → r18 | `checkConsistency()` |
| 3 | `[tool select]` → r19 | `selectValidIntervals()` |
| 3 | `[tool expand]` → r20\* | `intervalsToSegments()`; all four run from “Build” (`POST …/build-segments`) |
| 4 | `[tool expand]` r13 → r21 | `propagateAnnotation()`; “Propose segment” (`POST …/propagate`) |
| 4 | `[human evaluate]` → r22 | Accept / Reject buttons in `SegmentsPanel` |
| 4 | `[tool compose]` → r20\* | `POST …/segments` |
| 5 | `[tool translate]` → r23 | `components/Timeline.tsx` |
| 5 | `[human select]` → r24 | click on timeline |
| 5 | `[human modify]` → r20_2 | `components/SegmentEditor.tsx`, edge dragging in `Timeline.tsx`; `PUT …/segments` |
| 6 | `[tool compose]` → r25 | `components/Player.tsx` (frames + concatenated audio clips + segment overlays) |
| 6 | `[human select]` → r24_2 | pause / scrub the player |
| 6 | `[human modify]` → r20_3 | `SegmentEditor.tsx` (“Start ← time”, “End ← time”, “Split at time”) |
| 7 | `[model_3 train]` → r26 | `shared/tools.ts` `buildTrainingExamples()` + `trainScorer()`; “Train” tab (`POST …/train`) |
