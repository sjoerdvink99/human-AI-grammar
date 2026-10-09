# Plan — "System X" (AI-assisted story writing editor)

The design has 8 processes that all share one artifact, `story`. No goal, description,
representation descriptions, references or images were given, so contents below are
inferred from identifiers and confirmed here by taking the recommended default.

## Stack (repository was empty)

- **Backend:** Node 20, plain ESM, built-in `http` module — no dependencies, no build step.
- **Frontend:** one static page (`public/index.html`, `app.js`, `style.css`), vanilla JS.
- **Model provider:** one function `callModel()` in `lib/model.mjs`. Default provider spawns
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the
  environment. A `mock` provider (env `MODEL_PROVIDER=mock`) is used by tests.
- **Tests:** `node --test` (compose functions, output validation, HTTP API with mock provider).
- **Persistence:** story and its version history in `localStorage`.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| writing_prompt | instruction language | user's premise for a new story | `public/app.js` (start form) |
| seed_prompt | instruction language | model prompt built from writing_prompt | `lib/compose.mjs#composeSeedPrompt` |
| opening | artifact language | first paragraph(s) of a story; loaded as story | `server.mjs /api/opening` |
| story | artifact language | the document; versions kept in history (story_1 → story_2) | `public/app.js` `state.story`, `state.history` |
| cursor | selection spatial | caret offset in the story | `app.js` (`textarea.selectionStart`) |
| continuation_prompt | instruction language | text before/after cursor + instruction | `compose.mjs#composeContinuationPrompt` |
| continuations | artifact language* | 3 candidate continuations | `/api/continue` |
| replacement_span | selection spatial | {start,end} of selected text | `app.js` |
| replacement_prompt | instruction language | story with span marked, asks for replacements | `compose.mjs#composeReplacementPrompt` |
| alternatives | artifact language* | 3 replacement texts for the span | `/api/replace` |
| alternative | artifact language | the chosen alternative, editable before applying | `app.js` (preview box) |
| elaboration_span | selection spatial | {start,end} | `app.js` |
| elaboration_prompt | instruction language | asks for more detail on span | `compose.mjs#composeElaborationPrompt` |
| elaborations | artifact language* | 3 expanded passages | `/api/elaborate` |
| rewrite_span | selection spatial | {start,end} | `app.js` |
| style_request | instruction language | e.g. "more suspenseful" | `app.js` rewrite input |
| rewrite_prompt | instruction language | span + style_request | `compose.mjs#composeRewritePrompt` |
| rewrites | artifact language* | 3 rewritten versions | `/api/rewrite` |
| custom_request | instruction language | free-form instruction about the story | `app.js` |
| custom_prompt | instruction language | story + custom_request | `compose.mjs#composeCustomPrompt` |
| custom_output | artifact language | single text answering the request | `/api/custom` |
| meta_prompt | instruction language | story + "suggest requests a writer might make" | `compose.mjs#composeMetaPrompt` |
| suggested_requests | instruction language* | 4 short requests | `/api/suggest` |
| suggested_request | instruction language | the chosen one | `app.js` |
| followup_prompt | instruction language | story + suggested_request | `compose.mjs#composeFollowupPrompt` |
| followup_output | artifact language | single text | `/api/followup` |

## Transformations (process order)

| # | Actor op | Implementation |
| --- | --- | --- |
| P1 | tool compose | `composeSeedPrompt` |
| P1 | model generate~ | `generateOpening` → `/api/opening`; result loaded into editor as story |
| P2 | human select | place caret in editor, click **Continue** |
| P2 | tool compose | `composeContinuationPrompt` |
| P2 | model generate~ | `generateContinuations` → `/api/continue` |
| P3 | human select | select text, click **Replace** |
| P3 | tool compose | `composeReplacementPrompt` |
| P3 | model modify~ | `generateAlternatives` → `/api/replace` |
| P4 | human select | click an alternative card |
| P4 | human modify | edit the alternative in the preview box, **Apply** → story_2 (new version) |
| P5 | human select | select text, click **Elaborate** |
| P5 | tool compose | `composeElaborationPrompt` |
| P5 | model expand~ | `generateElaborations` → `/api/elaborate` |
| P6 | human select | select text |
| P6 | human specify | type a style request, click **Rewrite** |
| P6 | tool compose | `composeRewritePrompt` |
| P6 | model modify~ | `generateRewrites` → `/api/rewrite` |
| P7 | human specify | free-form request field, **Ask** |
| P7 | tool compose | `composeCustomPrompt` |
| P7 | model generate~ | `generateCustom` → `/api/custom` |
| P8 | tool compose | `composeMetaPrompt` |
| P8 | model generate~ | `generateSuggestions` → `/api/suggest` (button **Suggest requests**) |
| P8 | human select | click a suggestion chip |
| P8 | tool compose | `composeFollowupPrompt` |
| P8 | model generate~ | `generateFollowup` → `/api/followup` |

## Gaps and decisions (recommended default taken)

- **Collections without a selection step** (continuations, elaborations, rewrites) and single
  outputs (custom_output, followup_output): the design only specifies select+modify for
  `alternatives` (P4). Showing results that cannot be used would be pointless, so every
  result card gets the same P4 affordance (pick → edit → apply), i.e. the P4 pattern reused.
  Proposed expression, validated with `parse`:
  `(story_1: artifact language) + (continuations_1: artifact language)* -> [human select] -> (story_1: artifact language) + (continuation_1: artifact language) -> [human modify] -> (story_2: artifact language)`.
  Applying inserts at the cursor (continuation, custom, follow-up) or replaces the span
  (alternatives, elaborations replace span with expanded text, rewrites).
- **Model:** Claude Code CLI default model; override with `CLAUDE_MODEL`.
- **Layout:** editor left, tool panel + results right.
- **Number of candidates:** 3 per collection, 4 suggested requests.
- **Persistence:** localStorage; versions kept for Undo.
