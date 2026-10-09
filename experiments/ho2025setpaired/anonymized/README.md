# Story Questions (implementation of "System X", `design.json`)

![Screenshot of the rebuilt app](screenshot.webp)

A picture-book reading companion. A parent picks a storybook, AI chooses suitable question types and writes
multiple-choice comprehension questions anchored to pages, the parent refines them, plans a reading session, and
then either the app asks the child the questions aloud (TTS) while the child taps answers, or the parent asks them and records their voice.

## Run

Requirements: Node 20+, the `claude` CLI logged in, macOS `say` for speech. If `say` is missing, the browser's speech synthesis is used instead.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
npm test           # unit tests (plan tools, output validation)
npm run build      # typecheck + production bundle; then `npm start` serves on :3001
```

All model calls go through `callModel()` in `server/llm.ts` (`claude -p --output-format json`, with `CLAUDECODE` removed from the environment). Set `MODEL=...` to choose a model.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 | `[human_1 select]` r1* → r5 (book) | `SetupView` gallery, `App.selectBook` |
| 1 | `[human_1 specify]` r6 (settings) | `SetupView` form |
| 1 | `[tool_1 compose]` r7 | `composeGenerationRequest` — `server/compose.ts` |
| 1 | `[model select]` r8* (question types) | `selectQuestionTypes` — `server/operations.ts` |
| 1 | `[model generate]~` r9* (questions) | `generateQuestions` — `server/operations.ts` (validated by `validateQuestion`) |
| 2 | `[human_1 select]` r10, `[human_1 modify]` r9→r9_2 | "Edit" + `QuestionEditor` — `src/components/QuestionsView.tsx` |
| 3 | `[human_1 select]` r11, `[tool_1 compose]` r12, `[model modify]~` | "↻ Regenerate" → `composeModifyRequest`, `modifyQuestion` |
| 4 | `[human_1 select]` r8→r8_2, `[tool_1 compose]` r13, `[model modify]~` | type chips + "Update questions" → `composeRetypeRequest`, `retypeQuestions` |
| 5 | `[human_1 specify]` r14 (mode), `[tool_1 assign]` r15 (plan) | mode buttons in `PlanView`, `assignPlan` — `src/plan.ts` |
| 6 | `[human_1 modify]` r15→r15_2 | plan table (ask / page / order) in `PlanView` |
| 7 | `[tool_1 select]` r16 | `selectNextSlot` — `src/plan.ts` |
| 7 | `[model select]` r17 (tone) | `selectTone` — `server/operations.ts`, `POST /api/tone` |
| 7 | `[tool_2 translate]` r18 (speech) | `synthesize` — `server/tts.ts`, `GET /api/tts` |
| 7 | `[tool_3 execute]` r19 | audio playback + page display in `ReadingView` |
| 7 | `[human_2 specify]` r20, `[tool_1 select]` (loop) | answer / "Say it again" buttons → `advanceAfterAnswer` |
| 8 | `[tool_1 select]` r21, `[human_1 translate]` r22 | `ParentReadView`: `selectNextSlot`, MediaRecorder recording |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design did not determine.
