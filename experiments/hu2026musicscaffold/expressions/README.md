# System X — text-to-music sketching

You describe the music you want. The system expands the description into musical attributes and guidance, matches it to a library of symbolic patterns, writes refinement rules, and applies them to produce a **symbolic sketch**. You can listen to the sketch and see it as a piano roll. Edit the attributes and re-sketch as often as you like, or confirm the sketch to compose the full piece. The full piece is checked against the attributes and saved to a library.

Built from `design.json` (Human-AI grammar). See `PLAN.md` for the plan and `NOTES.md` for every decision the design left open.

## Run

```bash
npm install
npm start            # http://localhost:3000 — model steps call the local `claude` CLI
npm run mock         # same app with a deterministic offline model stand-in
npm test             # unit tests + end-to-end API walk-through (mock model)
```

Requirements: Node ≥ 20 and a logged-in `claude` CLI on `PATH`. Model roles can be overridden with `MODEL_1`, `MODEL_2` and `MODEL_3` (defaults: `sonnet`, `haiku`, `sonnet`).

![screenshot](docs/screenshot.png)

## Design → code

All model calls go through `callModel(role, prompt, schema)` in `server/model.js`. It runs `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment. Swap that one function to change provider.

| Process | Transformation | Code | Endpoint |
|---|---|---|---|
| 1 | `[model_1 expand]~` intent + music_patterns* → attributes + guidance* | `expandIntent` — server/pipeline.js | POST /api/expand |
| 1, 2, 3 | `[model_2 match]` → matched_pattern | `matchPattern` — server/pipeline.js | POST /api/match |
| 1, 2, 3 | `[model_1 generate]~` → refinement_rules | `generateRules` — server/pipeline.js | POST /api/rules |
| 1, 2, 3 | `[tool_1 modify]` pattern + rules → symbolic_sketch | `applyRules` — server/msk.js | POST /api/apply |
| 1, 2, 3 | `[tool_2 translate]` → sketch_audio + sketch_visual | `renderWav` — server/synth.js, `renderPianoRoll` — server/pianoroll.js | POST /api/render |
| 2, 3 | `[human modify]` attributes_1 → attributes_2 | attributes form + "Re-sketch" button, `processRefine` — public/app.js | — |
| 2, 3 | `[model_1 generate]~` → guidance_2* | `generateGuidance` — server/pipeline.js | POST /api/guidance |
| 3 | `[human specify]` → confirmation | "Confirm sketch" button + confirm dialog, `process3` — public/app.js | — |
| 3 | `[model_3 generate]~` → music | `generateMusic` — server/pipeline.js (symbolic score → synth WAV) | POST /api/compose |
| 3 | `[tool_3 evaluate]` → alignment_report | `evaluateAlignment` — server/evaluate.js | POST /api/evaluate |
| 3 | `[tool_4 compose]` → music_library* | `composeEntry` — server/library.js | POST /api/library |

Representations: `music_patterns*` live in `server/patterns/*.msk` (the MSK format is documented in `server/msk.js`). Schemas and validators for `attributes` and `refinement_rules` are in `server/schemas.js`. Client state named after each identifier is in `public/app.js`. The library is stored in `data/library.json` and `data/audio/`.

Loops: processes 2 and 3 return to the sketch state. Every sketch version is kept under **Sketch versions** so you can compare or restore it. The header shows the running process and the status of each transformation.
