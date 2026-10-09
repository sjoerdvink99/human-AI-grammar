# System X — story editor with language-model writing controls

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 8 processes).

## Run

```bash
npm start            # http://localhost:3000   (PORT=… to change)
MODEL=haiku npm start  # optional: pick the Claude model used by the CLI
npm test             # unit tests for prompt composition and output parsing
npm run check        # syntax check
```

Requires Node ≥ 20 and the Claude Code CLI (`claude`) on `PATH`. There are no npm dependencies.
Every model step goes through `callModel()` in `lib/model.js`, which runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. To use a different provider, replace that one function.

## How to use

- **Start a story:** type a writing prompt and click *Seed story*. Pick the opening, edit it if you like, then click *Start story with this*.
- **Generate text:** place the cursor in the story and click *Generate text*.
- **Replace / Elaborate / Rewrite:** highlight a passage, then click the control. *Rewrite* also needs a "Rewrite selection to be…" request.
- **Ask:** type any request about the story. Or click *What could I ask?* and then click one of the suggested questions.
- **Using a suggestion:** click a suggestion card to choose it. The text becomes editable, and *Insert*/*Replace* applies it to the story. *Undo* goes back to the previous story version.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 Seed a story | `[tool compose]` writing_prompt → seed_prompt | `composeSeedPrompt` — lib/compose.js |
| | `[model generate]~` → opening | `handlers.seed` (server.js) → `callModel` (lib/model.js) |
| 2 Continue text | `[human select]` cursor | caret in `#story`, `getCursor()` — public/app.js |
| | `[tool compose]` → continuation_prompt | `composeContinuationPrompt` |
| | `[model generate]~` → continuations* | `handlers.continue`; cards in `#btn-continue` handler |
| 3 Replace selected text | `[human select]` replacement_span | highlight in `#story`, `getSpan()` |
| | `[tool compose]` → replacement_prompt | `composeReplacementPrompt` |
| | `[model modify]~` → alternatives* | `handlers.replace` |
| 4 Incorporate a replacement | `[human select]` alternative | click card — `renderCards` (public/app.js) |
| | `[human modify]` story_1 → story_2 | editable card + *Replace* → `commitStory` (keeps earlier version) |
| 5 Elaborate selected text | `[human select]` / `[tool compose]` / `[model expand]~` | `getSpan`, `composeElaborationPrompt`, `handlers.elaborate` |
| 6 Rewrite selected text | `[human select]` / `[human specify]` style_request | `getSpan`, `#style-request` |
| | `[tool compose]` / `[model modify]~` → rewrites* | `composeRewritePrompt`, `handlers.rewrite` |
| 7 Custom writing request | `[human specify]` custom_request | `#custom-request` |
| | `[tool compose]` / `[model generate]~` → custom_output | `composeCustomPrompt` (related-task examples), `handlers.custom` |
| 8 Suggested request | `[tool compose]` → meta_prompt / `[model generate]~` → suggested_requests* | `composeMetaPrompt`, `handlers.meta` |
| | `[human select]` suggested_request | click question button (`#btn-meta` handler) |
| | `[tool compose]` → followup_prompt / `[model generate]~` → followup_output | auto-submitted via `requestRound` → `composeCustomPrompt`, `handlers.custom` |

Each result panel has a "prompt sent to model" disclosure, so you can inspect every composed prompt.
