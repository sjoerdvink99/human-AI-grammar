# System X — camera + voice task guide

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of `design.json` (Human-AI grammar, 1 process, 14 transformations, 1 loop). You show the camera a scene, point at things by clicking on the captured frame, and say (or type) what you want. The system detects objects, works out what you mean, retrieves matching knowledge, plans the task, then speaks and shows the current step. You do it, capture the result, and the system checks it, updates the plan and goes back to capture for the next round.

## Run

```bash
npm install
npm run dev          # server on :3001, client on http://localhost:5173
# or
npm start            # build + serve everything on http://localhost:3001
```

You need the Claude Code CLI (`claude`) on PATH and logged in. Optional environment variables: `CLAUDE_MODEL` (CLI model alias), `CLAUDE_BIN`, `TTS_VOICE` (a macOS `say` voice), `PORT`.
Use Chrome for speech recognition (Web Speech API). Other browsers show a text field for typing the request instead.

```bash
npm run typecheck && npm test && npm run build
```

## Design → code

All model steps go through `callModel()` in `server/provider.ts`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from its environment. Model roles are set up in `server/models.ts`.

| # | Transformation | Implementation |
| --- | --- | --- |
| 1 | `[model_1 extract]` r1 frame + r2 audio + r3* points → r5* objects | `detectObjects` · `server/steps.ts` (Claude vision, boxes validated and clamped) |
| 2 | `[tool_1 translate]` r2 → r6 transcript | browser speech recogniser in `client/src/media.ts`; committed by the `tool_1 translate` step in `client/src/pipeline.ts` |
| 3 | `[tool_2 select]` r3* + r5* → r7 referent | `selectReferent` · `shared/geometry.ts` |
| 4 | `[model_2 extract]~` r1 + r5* + r6 + r7 → r8 intent | `extractIntent` · `server/steps.ts` |
| 5 | `[model_3 translate]` r8 → r9 query vector | `embedIntent` · `server/steps.ts`; the vocabulary comes from `buildVocabulary` in `shared/retrieval.ts` |
| 6 | `[tool_3 match]` r9 + r4* → r10 retrieved | `matchKnowledge` · `shared/retrieval.ts` (cosine similarity against TF‑IDF) |
| 7 | `[model_2 compose]~` r8 + r10 → r11 plan | `composePlan` · `server/steps.ts` |
| 8 | `[model_2 select]` r11 → r12 current step | `selectStep` · `server/steps.ts` |
| 9 | `[model_2 generate]~` r11 + r12 → r13 guidance | `generateGuidance` · `server/steps.ts` |
| 10 | `[model_4 translate]` r13 → r14 speech | `synthesizeSpeech` · `server/tts.ts` (macOS `say`; the browser voice is the fallback) |
| 11 | `[tool_4 translate]` r11 + r12 + r13 → r15 card | `renderStepCard` · `client/src/card.ts` |
| 12 | `[human act]` → r16 attempt | `ActPanel` · `client/src/App.tsx` |
| 13 | `[model_2 evaluate]~` r11 + r15 + r16 → r17 verdict | `evaluateAttempt` · `server/steps.ts` |
| 14 | `[model_2 modify]~` → back to r1 + r2 + r3* + r4* | `modifyPlan` · `server/steps.ts`; the loop closes in `finishRound` in `App.tsx` |

r4* (the knowledge base) is stored in `data/knowledge.json` and can be edited in the side panel. See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
