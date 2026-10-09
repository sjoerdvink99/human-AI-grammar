# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Every identifier is anonymous (`r1`…`r22`), so the domain below is inferred from structure alone.
I took my own recommended default everywhere (as the experiment instructs) and did not wait for confirmation.

## Inferred domain

A collection of **multimodal artifacts** (r1), one of which a human picks (r5), two record libraries (r2, r3),
and a language instruction (r4). A model picks **categories** (r8) and then generates a **collection of records** (r9).
Later, those records are delivered one at a time by **text-to-speech** (tool translate → audio), "executed"
into a multimodal presentation, a **second human** answers with a **categorical** choice, and the loop picks the next.
A separate process has the **first human turn a record into audio** by speaking.

The most coherent reading: **an interactive picture-book reading companion for parents and children.**
- r1 = storybooks (pages of text + illustration), r5 = the selected book.
- r2 = question-type definitions, r3 = exemplar questions, r4 = generation guidelines.
- r8 = question types the model judges suitable for this book; r9 = comprehension questions anchored to pages.
- human_1 = parent (author/curator), human_2 = child (answers during reading).

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 `books` | `Book[]` (multimodal) | id, title, pages[{text, scene(SVG)}] | `server/data/books.ts`, `src/types.ts` |
| r2 `questionTypes` | `QuestionType[]` record* | id, name, description | `server/data/library.ts` |
| r3 `exemplars` | `Exemplar[]` record* | type, passage, question, choices, answer | `server/data/library.ts` |
| r4 `guidelines` | string (instruction language) | generation guidelines, editable | `src/App.tsx` (Library panel) |
| r5 `book` | `Book` | the selected book | `src/App.tsx` |
| r6 `settings` | `GenerationSettings` record | childAge, numQuestions, focus note | `src/components/SetupView.tsx` |
| r7 `generationRequest` | `GenerationRequest` record | book text + guidelines + types + exemplars + settings | `server/compose.ts` |
| r8 `selectedTypes` | `string[]` of type ids (categorical*) | model-chosen question types; human toggles → r8_2 | `src/components/QuestionsView.tsx` |
| r9 `questions` | `Question[]` record* | id, page, type, question, choices[3], answer | `src/components/QuestionsView.tsx` |
| r10 `editSelection` | `{questionId}` | which question is being hand-edited | QuestionsView |
| r11 `regenSelection` | `{questionId}` | which question to regenerate | QuestionsView |
| r12 `modifyRequest` | record | book + question + type defs | `server/compose.ts` |
| r13 `retypeRequest` | record | book + questions + new type set | `server/compose.ts` |
| r14 `mode` | `'ai_led' \| 'parent_led'` | reading mode | `src/components/PlanView.tsx` |
| r15 `plan` | `SessionPlan` record | mode, slots[{questionId, page, enabled}] | `src/plan.ts`, PlanView |
| r16 `currentQuestion` | `Question` | question picked by the tool for the current page | `src/components/ReadingView.tsx` |
| r17 `tone` | categorical: cheerful/curious/gentle/excited/calm | voice tone chosen by model | `server/model.ts` |
| r18 `speech` | audio (WAV) | TTS of the question | `server/tts.ts` |
| r19 `presentation` | multimodal | page + question card + playing audio | ReadingView |
| r20 `childAnswer` | categorical (one of the choices, or "say again") | child's tap | ReadingView |
| r21 `promptQuestion` | `Question` | question picked for parent-led reading | `src/components/ParentReadView.tsx` |
| r22 `parentRecording` | audio (webm blob) | parent reading the question aloud | ParentReadView |

## Transformations

| process | step | implementation |
|---|---|---|
| P1 | human_1 select r1→r5 | book gallery, `SetupView` |
| P1 | human_1 specify r6 | settings form, `SetupView` |
| P1 | tool_1 compose r7 | `composeGenerationRequest` `server/compose.ts` |
| P1 | model select r8 | `selectQuestionTypes` `server/operations.ts` |
| P1 | model generate~ r9 | `generateQuestions` `server/operations.ts` (validated) |
| P2 | human_1 select r10, modify r9→r9_2 | inline edit in `QuestionsView` |
| P3 | human_1 select r11, tool compose r12, model modify~ | "Regenerate" per question; `composeModifyRequest`, `modifyQuestion` |
| P4 | human_1 select r8→r8_2, tool compose r13, model modify~ | type toggles + "Apply types"; `composeRetypeRequest`, `retypeQuestions` |
| P5 | human_1 specify r14, tool_1 assign r15 | mode buttons; `assignPlan` `src/plan.ts` |
| P6 | human_1 modify r15→r15_2 | plan editor (enable/move page) `PlanView` |
| P7 | tool_1 select r16 | `selectNextSlot` `src/plan.ts` |
| P7 | model select r17 | `selectTone` `server/operations.ts` |
| P7 | tool_2 translate r18 | `synthesize` `server/tts.ts` (macOS `say`) |
| P7 | tool_3 execute r19 | audio playback + page display in `ReadingView` |
| P7 | human_2 specify r20 | child answer buttons |
| P7 | tool_1 select (loop) | `selectNextSlot` again → next r16 |
| P8 | tool_1 select r21 | `selectNextSlot` in `ParentReadView` |
| P8 | human_1 translate r22 | MediaRecorder record button |

## Open choices and defaults

- Stack: Vite + React + TypeScript frontend, Express (tsx) backend, one package.
- Model provider: `claude -p --output-format json` with `CLAUDECODE` removed, behind `callModel()` in `server/llm.ts`.
- TTS: macOS `say` → WAV; fallback: browser speechSynthesis when the server can't synthesize.
- Persistence: browser localStorage for app state; recordings kept in memory (object URLs) for the session.
- Layout: top tab bar (Setup → Questions → Plan → Read with child → Parent-led reading).
- Content: three short original stories with generated SVG scenes.
