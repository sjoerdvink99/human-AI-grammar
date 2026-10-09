# System X — assisted video editor

![Screenshot of the rebuilt app](screenshot.webp)

This web app is built from `design.json`, a Human-AI grammar design. You upload video footage. The system extracts keyframes, captions them, and writes a title and summary for each video. It also indexes the summaries for semantic search. A chat assistant proposes a plan of actions: overview, brainstorm, search, or storyboard. You can revise the plan, then run or skip each action. You assemble a timeline yourself. You can trim clips with natural language or with sliders, delete clips (with keep/undo), and export an mp4.

## Run

```bash
npm install
npm run build        # builds the UI into dist/
npm start            # http://localhost:3001  (serves API + built UI)
# or, for development with hot reload:
npm run dev          # UI on http://localhost:5173, API on :3001
```

Requirements: Node 20+ and a logged-in `claude` CLI on `PATH`. `ffmpeg` comes from `ffmpeg-static`. The embedding model (`Xenova/all-MiniLM-L6-v2`) downloads on first use.
Environment variables (all optional): `MODEL` sets the model used by the CLI (default `sonnet`). `MODEL_TRANSLATE` sets the model for the action-to-function-call step. You can also set `CLAUDE_BIN`, `FFMPEG`, `DATA_DIR`, and `PORT`.
`samples/` contains three short synthetic test videos.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Design → code

All generative model calls go through `callModel()` in `server/model.ts`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Embeddings go through `embed()` in `server/embed.ts`.

| Process | Step | Code |
|---|---|---|
| 1 | tool_1 extract (r1 → r2 keyframes) | `extractFrames()` in `server/media.ts` |
| 1 | model_1 generate~ (r2 → r3 captions) | `captionFrames()` in `server/processes.ts` |
| 1 | model_2 generate~ (r3 → r4 title + summary) | `summarizeVideo()` in `server/processes.ts` |
| 1 | tool_1 assign (r5 ids) | `assignId()` in `server/processes.ts` |
| 1 | tool_1 compose (r6 gallery) | `composeGallery()` in `server/processes.ts` |
| 2 | model_4 translate (r4 → r7 embeddings) | `embed()` in `server/embed.ts` |
| 2 | tool_2 compose (r8 index) | `upsert()` in `server/vectorIndex.ts` |
| 3 | human specify (r11 message) | composer in `web/ChatPanel.tsx` |
| 3 | tool_1 compose (r12) | `composeAgentPrompt()` in `server/agent.ts` |
| 3 | model_2 generate~ (r13 reply + r14 plan) | `agentRespond()` in `server/agent.ts` |
| 3 | human specify (r15 feedback) → compose → r12 (loop) | "Revise plan" button → `agentRespond(…, "feedback")` |
| 4 | tool_1 extract (r16 next action) | `nextAction()` in `server/agent.ts` |
| 4 | human specify (r17 run/skip) | Run / Skip buttons in `web/ChatPanel.tsx` |
| 4 | model_3 translate~ (r18 function call) | `actionToCall()` in `server/agent.ts` |
| 4 | tool_1 execute (r19 result) | `executeCall()` in `server/agent.ts` |
| 4 | tool_1 modify (r10 history) → next action (loop) | `decideStep()` in `server/agent.ts` |
| 5 | compose r21 + model_2 generate~ r22 | `footageOverview()` in `server/functions.ts` |
| 6 | compose r24 + model_2 generate~ r25* | `brainstorm()` in `server/functions.ts` |
| 7 | extract r26, model_4 translate r27, tool_2 match r28*, modify r6_2 | `searchFootage()` in `server/functions.ts`, `match()` in `server/vectorIndex.ts` |
| 8 | human select r30* + modify r6_3/r29_2 | checkboxes + "Add to timeline" in `web/Gallery.tsx`; `POST /api/timeline/add` |
| 9 | extract r32/r33, compose r34, model_2 generate~ r35, extract r36/r37, modify r29_3 | `storyboard()` in `server/functions.ts` |
| 10 | human modify r29 | drag-to-reorder in `web/Timeline.tsx`; `POST /api/timeline/reorder` |
| 11 | human select r39, extract r40/r41, human specify r42, compose r43, model_2 extract~ r44, extract r45/r46, modify r29_5 | `web/TrimPanel.tsx`; `trimClip()` in `server/functions.ts` |
| 12 | human select r45_2 + modify r29_6 | range sliders + "Apply trim" in `web/TrimPanel.tsx`; `POST /api/timeline/trim` |
| 13 | human select r47* + modify r29_7 | timeline checkboxes + "Delete" in `web/Timeline.tsx`; `POST /api/timeline/delete` |
| 14 | human specify r48 (keep/undo) + modify r29_8 | Keep / Undo bar in `web/Timeline.tsx`; `POST /api/timeline/deletion` |
| 15 | human specify r49 + tool_3 execute → r50 | resolution switch + "Export video" in `web/ExportBar.tsx`; `render()` in `server/media.ts` |

State types are in `server/types.ts`, and each field is annotated with its design identifier. Earlier timeline versions (r29_n) are kept in `state.timelineHistory`.
