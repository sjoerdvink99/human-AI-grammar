# System X — room scene graph with voice editing

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from `design.json` (Human-AI grammar, 16 processes). It reconstructs a room from posed photos into a 3D scene graph, localizes you in it, answers spoken questions, and lets you rearrange the room by hand, by voice, or through a property form or action menu. New objects are generated as image → 3D asset.

## Run

```bash
npm install
npm run dev        # server on :8787, UI on http://localhost:5173
# or: npm run build && npm start   (serves the built UI on :8787)
npm test           # unit tests of the deterministic tools
npm run typecheck
```

Requirements:

* Node 20.
* The `claude` CLI, logged in. Every model step runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
* Chrome, for speech input (Web Speech API). The UI falls back to typed input.

Optional environment variables:

* `CLAUDE_MODEL`: model alias.
* `MODEL_CONCURRENCY`: parallel model calls (default 4).
* `CLAUDE_BIN`, `DATA_DIR`, `PORT`.

Getting started: **Scan & locate → Capture demo scan → Reconstruct** (about 2 min), then **Take photo in demo room → Localize**. All other tabs then work. To use your own scan, upload photos plus a `scan.json`:

```json
{ "frames": [ { "position": [x, y, z], "quaternion": [x, y, z, w], "fovY": 60, "sparseDepth": [ { "u": 10, "v": 10, "z": 2.3 } ] } ] }
```

One frame per photo, in file-name order. Use three.js camera conventions: y up, camera looks down −z. `z` is depth along the camera's forward axis, in meters.

`e2e/walkthrough.mjs` (headless Chromium via playwright-core) and `e2e/api-walk.mjs` walk every process against a running dev server.

## Design → code map

The model provider is the single function `callModel()` in `server/llm.ts`. Speech-to-text is `startTranslateSpeech()` in `web/src/speech.ts`. Representation types are named after the design identifiers in `server/types.ts`.

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | model_1 modify (r1_1→r1_2) | `model1EnhanceImage` (server/models.ts) + `applyEnhancement` (server/flows.ts) |
| P1 | model_2 extract (→r4) | `model2EstimateDepth` (server/models.ts) |
| P1 | tool_1 compose (→r5_1, r2_2) | `tool1ComposePointMap` (server/tools.ts) |
| P1 | model_3 extract (→r6_1) | `model3DetectObjects` |
| P1 | tool_2 select (→r6_2) | `tool2FilterMasks` |
| P1 | tool_3 extract (→r7, r8) | `tool3ExtractCrops` |
| P1 | model_4 assign (→r9) | `model4LabelObjects` |
| P1 | tool_4 compose (→r5_2) | `tool4LabelPoints` |
| P1 | tool_5 cluster (→r6_3) | `tool5ClusterInstances` |
| P1 | tool_6 extract (→r10_1) | `tool6ExtractSceneGraph`; orchestrated by `runProcess1` (server/flows.ts) |
| P2 | tool_7 match (r10+r11→r12) | `tool7Localize`; UI `ScanPanel` |
| P3 | human specify (→r13*) | `NotesPanel` (web/src/panels/AskPanel.tsx), `POST /api/notes` |
| P4 | model_5 translate → model_6 generate~ (→r16) | `VoiceInput` / `speech.ts` → `model6Answer` |
| P5 | model_5 → model_6 generate~ (→r17*) → human specify (loop) | `model6Ideas`; "Ideas — refine" keeps every round |
| P6 | human select (→r18) | "select" on an idea, `POST /api/ideas/select` |
| P7 | tool_8 execute (→r19*) → human select (r20) → human specify (r21) → tool_9 execute | `tool8ObjectsInReach`, click in `SceneView`, floor click + rotation slider, `tool9Execute` (`DirectPanel`) |
| P8 | model_5 → model_7 assign → tool_9 extract → model_8 expand~ → model_9 generate~ → model_10 extract → model_11 translate → model_12 generate~ → tool_9 execute | `model7Interpret`, `tool9ExtractDescription`, `model8Expand`, `model9GenerateImage`, `model10Foreground`, `model11ImageTo3D`, `model12Place`, `tool9Execute` — `startCommand` (server/flows.ts), "Let me choose" off |
| P9 | same with r32*/r33*/r34* → human select (r35) → model_12 generate~ (r36*) → human select (r37) → tool_9 execute | `startCommand` + `chooseOption`, "Let me choose" on |
| P10 | model_5 → model_7 → tool_8 match (r41) → model_12 generate~ (r42*) → human select → tool_9 execute | `tool8MatchObject`, `model12Place` (intent `move`) |
| P11 | model_5 → model_7 → model_12 generate~ (r47) → tool_9 execute | `model12Edit(n=1)` (intent `modify`) |
| P12 | … model_12 generate~ (r48*) → human select (r49) → tool_9 execute | `model12Edit(n=3)` + ghosts in the view |
| P13 | … model_12 select (r53*) → tool_9 execute (all) | `model12Select('all')` (intent `act_on_set`) |
| P14 | … model_12 select (r54*) → human select (r55) → tool_9 execute | `model12Select('candidates')` |
| P15 | human select in render (r56) → human specify record (r57) → tool_9 execute | `InspectPanel` property form |
| P16 | human select (r58) → human specify categorical (r59) → tool_9 execute | `InspectPanel` action buttons |

r22 (the rendered view) is `web/src/SceneView.tsx`, a three.js render of the current graph. Every graph version is written to `data/graphs/r10_<n>.json`.
