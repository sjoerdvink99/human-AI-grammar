# System X — video question map

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of `design.json` (Human-AI grammar). You upload a video along with its metadata, thumbnail and viewer comments.
The system transcribes the video and describes each segment. It summarizes the video and finds its topics. It embeds the comments to
keep only those about the video's content, works out the questions viewers raise, answers each one using the video, and lays everything
out as a **question map** (a tree). You explore the map by selecting a node and asking a follow-up, or by asking a new question about the whole video.

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # single server on :3001
```

Requirements: Node 20+ and a logged-in `claude` CLI on `PATH`. The first transcription downloads a Whisper model (~80 MB) from Hugging Face.
Environment variables: `CLAUDE_BIN`, `CLAUDE_MODEL` (e.g. `sonnet`), `CLAUDE_TIMEOUT_MS`, `WHISPER_MODEL`, `PORT`, `DATA_DIR`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Design → code

All model calls go through `callModel()` / `transcribe()` in `server/model.ts`; to swap the provider, replace `claudeCliProvider` (or call `setModelProvider`).

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool_1 decompose]` r1 → r5\* + r6 | `src/lib/decompose.ts` `decomposeVideo()` (browser: canvas keyframes, Web Audio 16 kHz PCM) |
| 1 | `[model_1 translate]` r6 → r7 | `server/model.ts` `transcribe()` via `server/pipeline.ts` `stageTranscribe()` |
| 1 | `[tool_1 compose]` r5 + r7 → r8\* | `server/tools.ts` `composeSegments()` |
| 1 | `[model_2 generate]~` r8 → r9\* | `server/pipeline.ts` `describeSegments()` |
| 1 | `[model_3 generate]~` → r10 + r11\* | `server/pipeline.ts` `summarize()` |
| 1 | `[model_4 translate]` → r12 + r13\* | `server/pipeline.ts` `embed()` |
| 1 | `[tool_2 match]` → r14\* | `server/tools.ts` `matchComments()` |
| 1 | `[tool_2 select]` → r15\* | `server/tools.ts` `selectComments()` |
| 1 | `[model_5 generate]~` → r16\* | `server/pipeline.ts` `generateQuestions()` |
| 1 | `[tool_3 select]` → r17\* + r18\* | `server/tools.ts` `selectEvidence()` |
| 1 | `[model_5 generate]~` → r19\* | `server/pipeline.ts` `answerQuestions()` |
| 1 | `[tool_3 compose]` → r20 | `server/tools.ts` `composeGraph()` |
| 2 | `[human select]` → r21 | `src/components/GraphView.tsx` (click a node) |
| 2 | `[human specify]` → r22 | `src/components/NodePanel.tsx` (follow-up field) |
| 2 | `[model_5 generate]~` → r23 | `server/interact.ts` `answerFollowUp()` |
| 2 | `[tool_3 compose]` → r20 (loop) | `server/tools.ts` `addChild()` |
| 3 | `[human specify]` → r24 | `src/components/AskBar.tsx` |
| 3 | `[model_5 generate]~` → r25 | `server/interact.ts` `answerQuestion()` |
| 3 | `[tool_3 compose]` → r20_2 | `server/tools.ts` `addRoot()` (earlier versions kept in `graphVersions`) |

The **Pipeline** drawer under the map shows the status of each process-1 step and every intermediate representation (segments,
transcript, summary/topics, comment relevance, questions with their evidence). See `PLAN.md` for the full representation table
and `NOTES.md` for the decisions the design left open.
