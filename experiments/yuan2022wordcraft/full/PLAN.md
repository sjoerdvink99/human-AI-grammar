# PLAN — System X (story-writing editor)

Design: `design.json` (8 processes, no representation descriptions, no references, no images).

## Stack (repository was empty)
- Backend: Node 20, built-in `http` module only (no npm dependencies). `server.js`.
- Model provider: one function `callModel()` in `lib/model.js` that shells out to
  `claude -p --output-format json` with `CLAUDECODE` removed from the env. Swap the
  provider by replacing that one function.
- Prompt construction (`[tool compose]` steps): pure functions in `lib/compose.js`, one per process.
- Frontend: static `public/index.html`, `public/app.js`, `public/style.css`, vanilla JS.
- Tests: `node --test` on compose functions and output parsing (`test/`).
- Persistence: story kept in browser `localStorage`; no server database.

## Representations
| Identifier | Type | Contents | File |
|---|---|---|---|
| writing_prompt | string | writer's premise for the story | public/app.js (seed panel input) |
| seed_prompt | string | few-shot prompt for an opening sentence | lib/compose.js `composeSeedPrompt` |
| opening | string | one opening sentence | server `/api/seed` → inserted into story |
| story (story_1 → story_2) | string | the story text in the main editor; version history kept for undo | public/app.js `state.story`, `state.history` |
| cursor | `{pos}` | caret position in the editor | public/app.js `getCursor()` |
| continuation_prompt | string | prompt with text before/after cursor | lib/compose.js `composeContinuationPrompt` |
| continuations | string[] | candidate continuations | `/api/continue` |
| replacement_span | `{start,end}` | highlighted passage | public/app.js `getSpan()` |
| replacement_prompt | string | few-shot prompt with span + context | lib/compose.js |
| alternatives | string[] | alternative wordings | `/api/replace` |
| alternative | string | the chosen alternative (editable before insert) | suggestion card |
| elaboration_span | `{start,end}` | selected passage | public/app.js |
| elaboration_prompt | string | few-shot prompt | lib/compose.js |
| elaborations | string[] | additional details to insert after span | `/api/elaborate` |
| rewrite_span | `{start,end}` | selected passage | public/app.js |
| style_request | string | how to rewrite ("more melodramatic") | rewrite input field |
| rewrite_prompt | string | few-shot prompt | lib/compose.js |
| rewrites | string[] | rewritten versions | `/api/rewrite` |
| custom_request | string | free-form request | custom request field |
| custom_prompt | string | request + story + related-task examples | lib/compose.js |
| custom_output | string | model response | `/api/custom` |
| meta_prompt | string | example stories + probing questions | lib/compose.js |
| suggested_requests | string[] | questions the writer could ask | `/api/meta` |
| suggested_request | string | the chosen question | click in list |
| followup_prompt | string | same related-example method as custom | lib/compose.js `composeCustomPrompt` reused |
| followup_output | string | model response | `/api/custom` (mode followup) |

## Transformations
| Process | Step | Code |
|---|---|---|
| 1 Seed | tool compose | `composeSeedPrompt` (lib/compose.js) |
| 1 Seed | model generate~ | `/api/seed` → `callModel` |
| 2 Continue | human select | caret in editor (textarea) |
| 2 Continue | tool compose | `composeContinuationPrompt` |
| 2 Continue | model generate~ | `/api/continue` |
| 3 Replace | human select | highlight in editor |
| 3 Replace | tool compose | `composeReplacementPrompt` |
| 3 Replace | model modify~ | `/api/replace` |
| 4 Incorporate | human select | click a suggestion card |
| 4 Incorporate | human modify | edit card text, "Insert" → story_2 |
| 5 Elaborate | select / compose / model expand~ | highlight, `composeElaborationPrompt`, `/api/elaborate` |
| 6 Rewrite | select / specify / compose / model modify~ | highlight, style input, `composeRewritePrompt`, `/api/rewrite` |
| 7 Custom | specify / compose / model generate~ | request field, `composeCustomPrompt`, `/api/custom` |
| 8 Meta | compose / generate~ / select / compose / generate~ | `composeMetaPrompt`, `/api/meta`, click question → auto-submit `/api/custom` |

## Open choices (defaults taken)
- Layout: editor left, controls + suggestion panel right.
- Number of candidates: 3 for collections (`*`), 1 otherwise; `opening` and `custom_output` are single.
- Process 2/5 outputs: also shown as cards the writer picks and inserts (mirrors process 4's interaction; insertion is a human step not in those processes' expressions but needed to make outputs usable — treated as the same affordance as process 4).
- Process 7/8 outputs: shown in the panel with "Insert at cursor" and "Copy" buttons.
- Model output format: JSON `{"items":[...]}` validated server-side; fallback line-splitting.
- Model: Claude Code default model, overridable via `MODEL` env var.
- Undo: story version history (story_1 → story_2) with an Undo button.
