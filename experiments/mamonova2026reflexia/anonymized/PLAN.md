# PLAN — implementing "System X" (design.json)

The design has no goal, descriptions, representation descriptions, references or images.
Only the structure of the four processes is given. I therefore inferred one coherent
purpose that fits every step, and record it here as my recommended default
(taken without waiting for confirmation, as instructed).

**Inferred purpose: a personalised, illustrated reading-comprehension storybook.**
A learner profile (record) is turned into topic facts via retrieval, a model writes a
short story grounded in those facts and illustrates it; the learner can edit the
illustration, then works through comprehension questions with model feedback, and gets a
reading report they (or a parent/teacher) can ask follow-up questions about.

## Representations

| id | type (role medium) | inferred contents | file |
|---|---|---|---|
| r1 | artifact record | learner profile `{name, age, readingLevel, interests, goal}` | `public/app.js` (form), `server/types.js` |
| r2 | artifact language* | interest phrases extracted from the profile | `server/tools.js` |
| r3 | artifact language* | search queries derived from the interest phrases | `server/tools.js` |
| r4 | artifact record* | retrieved fact records `{query, title, extract, url}` | `server/tools.js` |
| r5 | artifact record | story specification `{reader, topics, facts, length}` | `server/tools.js` |
| r6 | artifact language | the story text (title + paragraphs) | `server/models.js` |
| r7 | instruction language | illustration prompt | `server/models.js` |
| r8 | artifact visual | illustration (SVG; versions r8_1, r8_2… kept) | `server/models.js`, `public/app.js` |
| r9 | instruction language | learner's edit request for the illustration | `public/app.js` |
| r10 | instruction record | comprehension question `{id, kind, text}` from a fixed bank | `server/tools.js` |
| r11 | artifact language | learner's answer (r11_1 empty/starter, r11_2 first answer, r11_3 revised) | `public/app.js` |
| r12 | instruction language | model feedback/hint telling the learner how to improve | `server/models.js` |
| r13 | artifact language | reading report summarising the session | `server/models.js` |
| r14 | instruction language | follow-up question about the report | `public/app.js` |
| r15 | artifact language | answer to the follow-up | `server/models.js` |

## Transformations

| process | step | actor op | implementation |
|---|---|---|---|
| 1 | r1→r2 | tool_1 extract | `extractInterests` (server/tools.js) |
| 1 | r2→r3 | tool_1 extract | `extractQueries` |
| 1 | r3→r4 | tool_2 execute | `executeSearch` (Wikipedia REST API, offline fallback) |
| 1 | r4→r5 | tool_1 compose | `composeStorySpec` |
| 1 | r5→r6 | model_1 generate~ | `generateStory` (server/models.js) |
| 1 | r6→r7 | model_1 expand~ | `expandIllustrationPrompt` |
| 1 | r7→r8 | model_2 generate~ | `generateIllustration` (SVG) |
| 2 | r8→r9 | human specify | "Change the picture" text field |
| 2 | r8+r9→r8_2 | model_2 modify~ | `modifyIllustration` |
| 3 | r6+r8→r10+r11_1 | tool_1 select | `selectQuestion` |
| 3 | →r11_2 | human specify | answer textarea + "Check my answer" |
| 3 | →r12 | model_1 generate~ | `generateFeedback` |
| 3 | →r11_3 | human specify | revise answer + "Submit revision" |
| 3 | →r10+r11_1 (loop) | tool_1 select | `selectQuestion` (next question) |
| 3 | →r13 | model_1 generate~ | `generateReport` (when questions are exhausted or "Finish") |
| 4 | r13→r14 | human specify | follow-up question field |
| 4 | →r15 | model_1 generate~ | `answerFollowUp` |

## Open choices and defaults

- Stack: Node 18+ / Express backend, dependency-free vanilla JS frontend, `node --test` tests.
- Model provider: one function `callModel()` in `server/llm.js` that spawns
  `claude -p --output-format json` with `CLAUDECODE` removed. model_1 (writer/tutor) and
  model_2 (illustrator) are separate role configs with separate system prompts.
- Images: no image model is available, so model_2 produces SVG, validated and sanitised in code.
- Persistence: in-memory session on the server, mirrored in the browser; no database.
- Layout: single page, left column profile/pipeline, centre story + picture, right column questions/report.
