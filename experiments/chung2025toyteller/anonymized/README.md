# Plan Studio (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A floor-plan co-design studio built from the Human-AI grammar design in [`design.json`](design.json).
The design names no domain (its identifiers are `r1`…`r20` and it has no descriptions), so the
domain interpretation is documented in [PLAN.md](PLAN.md) and [NOTES.md](NOTES.md).

## Run

```bash
npm install
npm start            # http://localhost:5173
npm test             # deterministic tool steps and validators
```

Requires Node 20+ and a logged-in Claude Code CLI (`claude`) on the PATH. All model steps go through
`callModel()` in `server/model.js`. It runs `claude -p --output-format json` with `CLAUDECODE` removed
from the environment. Per-role models can be overridden with `MODEL_MODEL_3=opus` etc., effort with `EFFORT_MODEL_6=high`,
and the binary with `CLAUDE_BIN`.

## How to use

1. Fill in the **design brief** (r1). Optionally **Expand brief ✨** (P1: review the proposal, then accept or discard) and **Mood board ✨** (P2).
2. **Draw footprint** on the canvas (click corners, Shift for right angles, click the first point to close), then **Plan from brief + sketch ✨** (P3).
3. **Edit plan**: drag rooms or resize them from the dark corner handle. Every edit is a new plan version (P9).
4. **Describe plan ✨** (P4). Edit the text directly (P8), or **Discard & regenerate ✨** (P10). **Export report** downloads an HTML report (P11).
5. Alternatively, write an **idea** and press **Write program ✨** (P5), then **Plan from program ✨** (P6), or
   **Sketch footprint for program** followed by **Plan from program + sketch ✨** (P7).

## Design → code map

| Process | Step | Actor op | Code |
|---|---|---|---|
| P1 | r1_1 → r1_2 | `[model_6 expand]~` | `expandBrief` (server/processes.js), `runExpandBrief` + accept/discard review (public/app.js) |
| P2 | r1 → r2* | `[model_7 generate]~` | `generateMoodImages`, `validateMoodImages`/`sanitizeSvg` (server/schemas.js), `runMoodBoard` |
| P3 | r1 → r3 | `[human generate]` | footprint sketching on `#canvas` (public/app.js, `mousedown` handler) |
| P3 | → r4_1 | `[model_1 extract]` | `extractFeatures` |
| P3 | → r5_1 | `[model_2 assign]` | `assignTypology` |
| P3 | → r6_1 | `[model_3 generate]` | `generateRooms` + `validateRooms` |
| P3 | → r7_1 | `[model_4 generate]` | `generateFurnishing` + `validateItems` |
| P3 | → r8_1 | `[tool compose]` | `composePlan` (server/tools.js) |
| P4 | r8 → r4_4 → r5_4 | `[model_1 extract]`, `[model_2 assign]` | `extractFeatures`, `assignTypology` (plan variant) |
| P4 | → r9_1 | `[tool translate]` | `translateTypology` / `TYPOLOGY_TARGETS` |
| P4 | → r10_1 | `[tool compose]` | `composeDescribePrompt` (plan SVG + metrics + brief) |
| P4 | → r11_1 | `[model_6 generate]~` | `describePlan`, `runDescribe` |
| P5 | r1 + r12 → r13 | `[tool compose]` | `composeProgramPrompt` |
| P5 | → r14 | `[model_6 generate]~` | `writeProgram`, `runWriteProgram` |
| P6 | r14 → r15 | `[model_5 translate]` | `encodeProgram` |
| P6 | → r16* | `[tool match]` | `matchPrecedents` over `PRECEDENTS` (server/precedents.js) |
| P6 | → r4_2 | `[tool compose]` | `composeFeatures` |
| P6 | → r5_2 | `[model_6 assign]` | `assignTypologyFromProgram` |
| P6 | → r6_2 → r7_2 → r17 | `[model_3 generate]`, `[model_4 generate]`, `[tool compose]` | `generateRooms` (no footprint), `generateFurnishing`, `composePlan` (envelope) |
| P7 | → r3_2 | `[human generate]` | `startSketchForProgram` + canvas |
| P7 | → r6_3 → r7_3 → r18 | `[model_3 generate]`, `[model_4 generate]`, `[tool compose]` | `runPlanFromProgramSketch` |
| P8 | r11_1 → r11_2 | `[human modify]` | `#description` textarea `change` handler |
| P9 | r8_1 → r8_2 | `[human modify]` | room drag/resize handlers (`mousedown`/`mousemove`/`mouseup`) |
| P10 | drop r11 → … → r19 | `[human modify]` + P4 pipeline without r1 | `runDescribe(btn, { regenerate: true })` |
| P11 | r8 + r11 → r20 | `[tool execute]` | `buildReport` (server/tools.js), `runExport` |

Representation types and validators: `server/schemas.js`. Plan rendering shared by client and server: `public/shared/plan-svg.js`.
