# Storybook Studio — an implementation of "System X" (`design.json`)

![Screenshot of the rebuilt app](screenshot.webp)

Turns learning material into an illustrated children's storybook:
paste material → pick a concept → edit a story plan → get a story checked against the plan →
design characters and places → get a finished, illustrated book.

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # unit tests for tool steps and output validation
npm run check        # syntax check of all modules
```

Requires the Claude Code CLI (`claude`) on the PATH and logged in. Every model step goes through
`callModel()` in `server/provider.js`, which runs `claude -p --output-format json` with
`CLAUDECODE` removed from the environment. Replace that one function to switch providers.
Model roles can be changed with `MODEL_1`, `MODEL_2` and `MODEL_3`. Defaults: `sonnet`, `haiku`, `sonnet`.

## Design → code map

| Design step | Implemented by |
| --- | --- |
| **Process 1** | tabs "Material & plan" and "Story" |
| `(r1)` source material | `#source` textarea, `state.source` (`public/app.js`) |
| `[model_1 extract]~` r1 → r2 | `extractConcepts` (`server/steps.js`), `POST /api/extract`, validated by `validateConcepts` |
| `[human select]` → r3 | concept buttons, `selectFocus` (`public/app.js`) |
| `[model_1 generate]~` → r4_1 | `generatePlan`, `POST /api/plan`, `validatePlan` |
| `[human modify]` r4_1 → r4_2 | plan form, `commitPlanEdits` |
| `[tool compose]` → r5 | `composeStoryPrompt` (`server/tools.js`) |
| `[model_1 generate]~` → r6_1 | `generateStory`, `POST /api/story` |
| `[model_2 match]` → r7* | `matchStory`, `POST /api/match`; quotes must occur verbatim in r6 (`validateMatches`) |
| `[tool translate]` → r8 | `renderAlignment` (`public/views.js`): coverage chart and highlighted story |
| `[human modify]` r6_1 → r6_2, then match + translate again | "Edit text" → "Save edits & re-check", `saveStoryEdits` |
| **Process 2** (from r4_2 + r6_2) | tab "Characters & places", started by "Continue to illustrations" |
| `[model_1 generate]~` → r9_1 | `generateVisualDesign`, `POST /api/visual-design`, `validateVisualDesign` |
| `[tool compose]` → r10* | `composeAssetPrompts` |
| `[model_3 generate]~` → r11*, r12* | `generateAssets` → `generateImage` (SVG), `POST /api/assets`, `validateSvg` |
| `[human modify]` r9_1 → r9_2, then compose + generate again | design form → "Save & redraw", `saveDesignAndRedraw` |
| **Process 3** (from r6_2 + r9_2 + r11_2* + r12_2*) | tab "Storybook", started by "Make the storybook" |
| `[model_1 generate]~` → r13* | `generatePages`, `POST /api/pages`, `validatePages` |
| `[tool compose]` → r14* | `composePagePrompts` |
| `[model_3 generate]~` → r15* | `generatePageImages`, `POST /api/page-images` |
| `[tool compose]` → r16 | `composeStorybook`, `POST /api/storybook`; shown in an iframe and downloadable as HTML |

See `PLAN.md` for the full representation table and `NOTES.md` for the decisions the design left open.
