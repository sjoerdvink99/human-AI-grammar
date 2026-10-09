# Figure Narrator (System X)

![Screenshot of the rebuilt app](screenshot.webp)

Turns a **figure** (an image such as a chart or diagram) and the **narration** that explains it into a
**narrated, animated presentation**. Models extract the figure's elements and the narration's segments and
place each segment on the figure. Tools link segments to elements and compose a scene graph. You refine
every intermediate result and export a self-contained HTML player with animated emphasis, captions and
spoken narration.

Built from the Human-AI grammar design in `design.json`. The interpretation and plan are in `PLAN.md`;
the decisions the design left open are in `NOTES.md`.

## Run

```bash
npm start          # http://localhost:5173  (PORT=… to change)
npm test           # unit tests for validators and tool steps
npm run check      # syntax check
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) on PATH, already logged in. The app has no npm dependencies.
Optional environment variables: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.
For a quick demo, use `examples/sales.png` with `examples/narration.txt`.

All model calls go through `callModel()` in `server/llm.mjs`. It runs
`claude -p … --output-format json --allowedTools Read` with `CLAUDECODE` removed from the environment.
To use another provider, replace that one function.

## Design → code

| Process | Step | Code |
|---|---|---|
| P1 | `[model_1 extract]~` r1+r2 → r3 elements | `extractEntities` in `server/models.mjs`, validated by `validateEntities` (`shared/validate.mjs`) |
| P1 | `[model_2 select]` → r4 suggested effects | `selectEffects` in `server/models.mjs`, `validateEffectChoices`; shown as ★ previews in panel B |
| P2 | `[model_1 extract]~` r1+r2 → r5 segments | `extractSegments` in `server/models.mjs`, `validateSegments` (faithfulness check) |
| P2 | `[model_3 extract]` → r6 crops + r7 regions | `groundSegments` in `server/models.mjs` (boxes), `validateRegions`; crops by `cropRegion` in `public/app.js` |
| P3 | `[tool_1 match]` → r8 links | `match` in `shared/tools.mjs` |
| P3 | `[tool_2 compose]` → r9_1 | `compose` in `shared/tools.mjs` (called by `process3` in `public/app.js`) |
| P4 | `[human modify]` r3_1 → r3_2 | panel A, element table (`renderEntities`) |
| P4 | `[human select]` → r10 | panel B, effect preview gallery (`renderEffects` / `fillEffects`) |
| P4 | `[human modify]` r5 → r5_2, r8 → r8_2 | panel C, segment text and link chips (`renderSegments`) |
| P4 | `[human select]` → r11 | panel D, framing preview gallery (`renderFramings` / `fillFramings`) |
| P4 | `[human modify]` r7_1 → r7_2 | panel E plus dragging boxes on the figure canvas (`renderRegions`, pointer handlers) |
| P4 | `[tool_2 compose]` → r9_2 | panel F "Compose scenes" (`composeScenes` → `compose`) |
| P4 | `[human modify]` r9_2 → r9_3 | panel F scene list: order, duration, effect, framing, delete (`reorderScenes`) |
| P4 | `[tool_3 translate]` → r12 | panel G (`buildPresentation` → `translate` in `shared/tools.mjs`) |

Each panel header shows the version badge of the representation it edits (e.g. `r3_2`).
