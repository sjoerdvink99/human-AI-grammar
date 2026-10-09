# System X — text → infographic

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar). Paste a document and the app turns it into an editable infographic:

1. extract sections, a narrative outline and typed facts
2. create icons
3. create a style spec, restyle it by tone, and draw illustrations
4. evaluate the content and choose a layout
5. compose, edit on a canvas, and export SVG

## Run

```bash
npm install
npm start          # http://localhost:5173
npm test           # unit tests for the deterministic tool steps
npm run check      # syntax check
```

Every model step calls the local Claude Code CLI:

```
claude -p --output-format json --json-schema … --tools ""
```

The call runs with `CLAUDECODE` removed from the environment. It lives behind one function, `callModel()` in `server/model.js`. Two settings pick the model for each role, both defaulting to `sonnet`:

- `MODEL_1` sets the analyst/writer model.
- `MODEL_2` sets the illustrator model.

## Design → code

| Process | Transformation | Implementation |
|---|---|---|
| P1 | `[model_1 extract]` r1 + r2 → r3*, r4 | `extractSections` (server/operations.js), POST `/api/p1/extract-sections` |
| P1 | `[model_1 extract]` → r5*, r6* | `extractFacts`, `/api/p1/extract-facts` |
| P1 | `[human modify]` r3, r5 | Content view: editable sections and facts (`viewContent`, public/app.js) |
| P2 | `[model_1 extract]` → r7* | `extractKeywords` (keyword must be a span of the fact; enforced by `enforceKeyword`) |
| P2 | `[model_1 generate]~` → r8* | `generateIconPrompts` |
| P2 | `[model_1 translate]` → r9* | `translateIcons` (SVG sanitised by `sanitizeSvg`) |
| P2 | `[human modify]` r7, r8 | Icons view: keyword and prompt fields (`viewIcons`) |
| P3 | `[model_1 generate]~` → r10 | `generateStyleSpec` (validated by `validateStyleSpec`) |
| P3 | `[human modify]` r10 | Style view form (`viewStyle`) |
| P3 | `[model_2 generate]~` → r11* | `generateIllustrations` (illustrator role, separate system prompt) |
| P4 | `[human specify]` r12 | Tone buttons in the Style view |
| P4 | `[model_1 generate]~` → r10, r3 (loop) | `restyle`; earlier rounds are kept in `restyle_history`, each with a Revert control |
| P5 | `[tool_1 evaluate]` → r13 | `evaluateContent` (public/tools.js) |
| P5 | `[tool_2 generate]` → r14* | `generateLayouts` (5 templates, ranked by fit) |
| P5 | `[human select]` → r15 | Layout gallery (`viewLayout`) |
| P6 | `[tool_3 compose]` → r16 | `composeCanvas` |
| P6 | `[human modify]` → r16_2 | SVG canvas editor: drag, inspector, delete, z-order (`mountCanvas`) |
| P6 | `[tool_3 translate]` → r17 | `canvasToSvg`, shown as highlighted code with copy and download |

The state field names follow the identifiers. They are listed in `blank()` in `public/app.js` and in PLAN.md.
