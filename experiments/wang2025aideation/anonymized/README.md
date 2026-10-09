# System X — prompt & image studio

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human‑AI grammar design in `design.json`. You describe an idea, with an
optional reference image. The system writes candidate text‑to‑image prompts, extracts their
keywords, and renders an image for each prompt. You then select one and refine it in three ways:
by a keyword plus a reference image from the library, by a free‑text edit instruction, or by a new
direction.

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT to change)
npm test             # unit tests (model calls mocked)
npm run check        # syntax check
```

Requirements: Node 20+ and a logged‑in `claude` CLI on `PATH`. Every model step runs
`claude -p … --output-format json` with `CLAUDECODE` removed from the environment.

Optional environment variables:
- `CLAUDE_MODEL`: a model for every role.
- `MODEL_model_4=sonnet` (and the same for the other roles): a model for one role. A faster model
  for model_4 speeds up SVG rendering, which takes about 40 s per image on the default model.
- `MODEL_TIMEOUT_MS`: the timeout for each call (default 180000).
- `CLAUDE_BIN`: the path to the CLI.

To swap the provider, replace `callModel` in `server/model.js`.

## Design mapping

| Design | Code |
|---|---|
| r1 idea | `#idea` textarea (`public/index.html`) |
| r2 settings (r2_1…r2_5) | Settings sliders → `state.settings`; validated by `normalizeSettings` (`server/steps.js`) |
| r6 uploaded image | `#upload` → `POST /api/upload` → library item |
| `[model_1 translate]~` (P2: r6→r7, P5: r16→r17) | `describeImage` (`server/steps.js`), `POST /api/translate` |
| `[model_2 generate]~` (P1, P2, P7) | `generatePrompts`, `POST /api/generate`; called from `startGeneration` / `newDirection` (`public/app.js`) |
| `[model_3 extract]` | `extractKeywords` + `validateKeywords` (keywords must occur verbatim), `POST /api/extract` |
| `[model_4 generate]~` | `renderImage` → SVG checked by `sanitizeSvg` (`server/svg.js`), `POST /api/render`; result stored in the library |
| P3 `[human select]` | "Select" on a candidate card → `selectCandidate` → `state.current` (r11, r12, r13) |
| P4 `[human select]` (r14) | keyword chip → `selectKeyword` |
| P4 `[tool execute]` (r15*) | `retrieveImages` (`server/library.js`), `POST /api/retrieve` |
| P5 `[human select]` (r16) | reference thumbnail → `useReference` |
| `[model_5 modify]~` | `modifyByReference`, `POST /api/modify/reference` |
| P5/P6 closing `[human select]` (loop) | "Use this" → `selectCandidate`; the previous current is kept in History (`revertTo`) |
| P6 `[human specify]` r21 | "Edit this prompt" field → `applyEdit` |
| `[model_6 modify]~` | `modifyByInstruction`, `POST /api/modify/instruction` |
| P7 `[human specify]` r25 + r2_5 | "New direction from here" field + settings → `newDirection` |

The plan is in `PLAN.md`. The decisions not set by the design are in `NOTES.md`.
