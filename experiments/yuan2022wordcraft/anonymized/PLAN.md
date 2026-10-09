# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Everything below about *what the text is* is inferred from the structure of the eight processes:
one shared text artifact `r4` (a document) that a human selects spans in, and a family of model
operations (generate / modify / expand / modify-with-instruction / generate-from-instruction /
suggest-instructions) that produce text candidates around it. That is the shape of an
**AI-assisted writing editor**, so that is what is built.

Default taken for every open choice (no confirmation step, per experiment instructions).

## Stack

- Backend: Node 20, built-in `http` module, no dependencies (`server/`).
- Frontend: a single static page, vanilla JS + CSS (`public/`). The document is a `<textarea>`;
  a selection is its `selectionStart/selectionEnd` (the spatial selection).
- Model: the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env),
  behind one function `callModel()` in `server/llm.js`.
- Tests: `node --test` for the deterministic tool steps and output validation.
- Persistence: browser `localStorage` for the document and its version history.

## Representations

| id | type | inferred contents | file |
|---|---|---|---|
| r1 | instruction language | user's brief for a new piece of writing (topic, genre, tone) | `public/app.js` (`state.r1`) |
| r2 | instruction language | prompt composed from r1 | `server/compose.js` `composeR2` |
| r3 | artifact language | generated draft | `state.r3`, shown in Start panel; loads into editor |
| r4 | artifact language | the document being written (versions r4_1, r4_2, …) | `state.r4`, `state.r4History` |
| r5, r8, r12, r15 | selection spatial | `{start, end}` character range in r4 (a cursor when empty) | `state.selection` |
| r6 | instruction language | prompt: continue text at the selection | `composeR6` |
| r7 | artifact language* | candidate continuations (3) | `ops.generateContinuations` |
| r9 | instruction language | prompt: rewrite the selected span | `composeR9` |
| r10 | artifact language* | candidate rewrites (3) | `ops.rewriteSelection` |
| r11 | artifact language | the rewrite the user picked, editable before applying | `state.r11` |
| r13 | instruction language | prompt: elaborate on the selected span | `composeR13` |
| r14 | artifact language* | candidate elaborations (3) | `ops.expandSelection` |
| r16 | instruction language | user's custom instruction for the selection | Selection panel input |
| r17 | instruction language | prompt: apply r16 to the selection | `composeR17` |
| r18 | artifact language* | candidate custom rewrites (3) | `ops.customRewrite` |
| r19 | instruction language | user's freeform request about the whole document | Ask panel input |
| r20 | instruction language | prompt with r4 + r19 | `composeR20` |
| r21 | artifact language | single generated response/text | `ops.freeform` |
| r22 | instruction language | prompt asking for next-step suggestions for r4 | `composeR22` |
| r23 | instruction language* | suggested instructions (4) | `ops.suggestInstructions` |
| r24 | instruction language | the chosen suggestion | `state.r24` |
| r25 | instruction language | prompt with r4 + r24 | `composeR25` |
| r26 | artifact language | generated text following r24 | `ops.followSuggestion` |

## Transformations

| process | step | code |
|---|---|---|
| P1 Start | tool compose r1→r2 | `server/compose.js composeR2` |
| | model generate~ r2→r3 | `server/operations.js generateDraft` → `POST /api/p1/draft` |
| P2 Continue | human select r5 | textarea selection (`app.js readSelection`) |
| | tool compose → r6 | `composeR6` |
| | model generate~ → r7* | `generateContinuations`, `POST /api/p2/continue` |
| P3 Rewrite | human select r8 | textarea selection |
| | tool compose → r9 | `composeR9` |
| | model modify~ → r10* | `rewriteSelection`, `POST /api/p3/rewrite` |
| P4 Apply | human select r11 from r10* | click a rewrite card → editable box |
| | human modify → r4_2 | edit box + "Apply" replaces the selected range, pushes new version |
| P5 Expand | human select r12 | textarea selection |
| | tool compose → r13 | `composeR13` |
| | model expand~ → r14* | `expandSelection`, `POST /api/p5/expand` |
| P6 Instruct | human select r15 | textarea selection |
| | human specify r16 | instruction input in Selection panel |
| | tool compose → r17 | `composeR17` |
| | model modify~ → r18* | `customRewrite`, `POST /api/p6/custom` |
| P7 Ask | human specify r19 | input in Ask panel |
| | tool compose → r20 | `composeR20` |
| | model generate~ → r21 | `freeform`, `POST /api/p7/freeform` |
| P8 Suggest | tool compose → r22 | `composeR22` |
| | model generate~ → r23* | `suggestInstructions`, `POST /api/p8/suggest` |
| | human select r24 | click a suggestion chip |
| | tool compose → r25 | `composeR25` |
| | model generate~ → r26 | `followSuggestion`, `POST /api/p8/follow` |

## Images

None in the design.

## Open choices (defaults taken)

- Layout: editor on the left, tabbed assistant side panel on the right (Start / Selection / Ask / Suggest).
- Candidate count: 3 for collections, 4 suggestions.
- P1→r4 bridge: the design does not connect r3 to r4; a "Use as document" button loads r3 into the editor (the only way to seed r4 besides typing).
- r7, r14, r18 candidates: the design only specifies the select-and-modify-into-r4 step (P4) for r10. Their candidates are shown read-only with a Copy button, so no undeclared step writes into r4.
- r21 and r26: shown in their panel with Copy.
- Version history of r4 kept (undo of applied rewrites), since r4_1 → r4_2 is a version change.
