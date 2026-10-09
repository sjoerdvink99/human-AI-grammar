# PLAN — System X

The design has one process, no goal, no description, and no representation
descriptions; identifiers are anonymous (`r1` … `r12`). The only information
is the shape of the process: every representation is `language`, it alternates
between model-generated guidance and human-written content, it has a
human-answers-model-questions loop, a candidate gallery, a draft/revise loop and
a final selection-and-compose step. That shape fits a **guided co-writing
studio**: the system interviews the writer, turns their notes into a synthesis,
offers alternative directions, drafts with them, revises with them, and
assembles a final piece from the passages they keep.

Interpretation (confirmed by default, per the experiment instructions).

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 `brief` | instruction language | the writer's writing goal / topic | `public/app.js` (state.brief) |
| r2 `guidingQuestions` | instruction language | 3–6 model-written questions that prompt the writer to think | `src/operations.mjs`, `public/app.js` |
| r3 `notes` | artifact language | writer's own notes, answering questions (grows across interview rounds) | `public/app.js` (state.notes, state.noteRounds) |
| r4 `followUps` | instruction language | 2–4 follow-up questions about gaps in the notes | `src/operations.mjs` |
| r5 `synthesis` | artifact language | coherent synthesis of the notes (core idea, themes, material) | `src/operations.mjs` |
| r6 `directions*` | artifact language collection | 3 alternative directions (title + short paragraph) | `src/operations.mjs` |
| r7 `chosenDirection` | selection language | the direction the writer picked | `public/app.js` |
| r8 `writerPassage` | artifact language | the writer's own opening/passage written for the chosen direction | `public/app.js` |
| r9 `draft` | artifact language | model-written draft, versioned (r9 v1, v2, …) | `src/operations.mjs`, `public/app.js` (state.draftVersions) |
| r10 `revisionText` | artifact language | text the writer writes to be worked into the draft (new passage, rewrite, or notes) | `public/app.js` |
| r11 `keptPassages` | selection language | passages of the draft the writer selects to keep | `public/app.js` |
| r12 `finalPiece` | artifact language | final piece composed from the kept passages | `src/operations.mjs` |

## Transformations

| # | step | function / component | file |
| --- | --- | --- | --- |
| 1 | r1 → [model generate]~ → r2 | `generateGuidingQuestions` / Step 1 panel | `src/operations.mjs` |
| 2 | r2 → [human specify] → r3 | notes textarea under the questions | `public/app.js` |
| 3 | r3 → [model generate]~ → r3 + r4 | `generateFollowUps` / "Ask me more" | `src/operations.mjs` |
| 4 | r3 + r4 → [human specify] → r3 (loop) | answer follow-ups, appended to notes; rounds kept | `public/app.js` |
| 5 | r3 → [model compose]~ → r5 | `composeSynthesis` | `src/operations.mjs` |
| 6 | r5 → [model generate]~ → r6* | `generateDirections` / gallery of cards | `src/operations.mjs` |
| 7 | r6* → [human select] → r7 | click a card | `public/app.js` |
| 8 | r7 → [human specify] → r7 + r8 | passage textarea next to the chosen direction | `public/app.js` |
| 9 | r7 + r8 → [model generate]~ → r9 | `generateDraft` | `src/operations.mjs` |
| 10 | r9 → [human specify] → r9 + r10 | revision textarea beside the draft | `public/app.js` |
| 11 | r9 + r10 → [model modify]~ → r9 (loop) | `modifyDraft`; versions kept with compare/revert | `src/operations.mjs` |
| 12 | r9 → [human select] → r11 | click paragraphs / highlight spans in the draft | `public/app.js` |
| 13 | r11 → [model compose]~ → r12 | `composeFinal` | `src/operations.mjs` |

Each model prompt is built only from the representations in the state just
before the step (e.g. step 3 sees only r3, step 13 sees only r11).

## Images
None in the design.

## Open choices and defaults taken
- Stack: zero-dependency Node 20 (built-in `http`, `node:test`), vanilla HTML/CSS/JS front end. No install step.
- Model provider: `callModel()` in `src/model.mjs` spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed; swappable via one function (`MODEL_PROVIDER=mock` for tests/offline).
- Persistence: browser `localStorage` (single session, reset button); server is stateless.
- Layout: one page, vertical sequence of numbered stages; later stages unlock as earlier ones complete.
