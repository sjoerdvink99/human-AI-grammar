# System X: language-augmented video editor

![Screenshot of the rebuilt app](screenshot.webp)

A video editor built from `design.json`, a Human-AI grammar design. It writes text descriptions of your footage (frame captions, titles, summaries) and provides a plan-and-execute assistant. The assistant can give an overview of the footage, brainstorm ideas, retrieve videos and storyboard the timeline. You approve every action before it runs. You can reorder, trim and remove clips yourself, and ask for a language-based trim of a single clip.

## Run

Requirements: Node 20+, and the `claude` CLI installed and logged in. ffmpeg comes from the `ffmpeg-static` npm package.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Upload video files (button or drag and drop onto the gallery). Each video is preprocessed in the background: frames are sampled at 1 fps, captioned, and given a title and summary, and the video is then indexed.

| Env var | Default | Meaning |
| --- | --- | --- |
| `MODEL_PROVIDER` | `claude-cli` | provider behind `callModel()` |
| `MODEL_VISION` / `MODEL_LLM` / `MODEL_FUNCTION` | `sonnet` / `sonnet` / `haiku` | models for model_1 / model_2 / model_3 |
| `EMBED_PROVIDER` | `hashed` | provider behind `embed()` (model_4) |
| `CAPTION_BATCH`, `CAPTION_CONCURRENCY` | 12, 3 | frames per captioning call, parallel calls |
| `DATA_DIR` | `./data` | footage, frames, state |
| `PORT` | 3001 | API port |

Checks: `npm run typecheck`, `npm test`. To also run the UI render smoke test, set `SX_STATE_FILE=<a saved /api/state JSON>`.

## Design → code

All model calls go through `server/llm.ts` (`callModel` for model_1/2/3, `embed` for model_4).

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Generate Visual Narrations | tool_1 extract (1-fps frames) | `server/preprocess.ts` `sampleFrames` |
| | model_1 generate~ (frame captions) | `server/preprocess.ts` `captionFrames` |
| | model_2 generate~ (title + summary) | `server/preprocess.ts` `narrate` |
| | tool_1 assign (video IDs) | `server/store.ts` `addVideo` |
| | tool_1 compose (gallery) | `server/store.ts` `getGallery`, `client/src/Gallery.tsx` |
| 2 Construct Semantic Video Index | model_4 translate | `server/llm.ts` `embed`, called in `server/preprocess.ts` `indexVideo` |
| | tool_2 compose | `server/vectorStore.ts` `upsert` |
| 3 Plan Editing Actions | human specify (command) | `client/src/Chat.tsx` composer |
| | tool_1 compose (planning prompt) | `server/agent.ts` `composePlanningPrompt` |
| | model_2 generate~ (goal + plan) | `server/agent.ts` `generatePlan` |
| | human specify (revision) → tool_1 compose (loop) | `Chat.tsx` "Revise…", `server/agent.ts` `revise` |
| 4 Approve and Execute Planned Actions | tool_1 extract (next action) | `server/agent.ts` `extractNextAction` |
| | human specify (approval) | `Chat.tsx` Approve / Revise… / Cancel plan |
| | model_3 translate~ (function call) | `server/agent.ts` `toFunctionCall`, `validateFunctionCall` |
| | tool_1 execute | `server/functions.ts` `execute` |
| | tool_1 modify (history; loop) | `server/agent.ts` `approve` |
| 5 Overview Footage | tool_1 compose, model_2 generate~ | `server/functions.ts` `overview` |
| 6 Brainstorm Video Ideas | tool_1 compose, model_2 generate~ | `server/functions.ts` `brainstorm` |
| 7 Retrieve Relevant Videos | tool_1 extract, model_4 translate, tool_2 match, tool_1 modify | `server/functions.ts` `retrieve`, `server/vectorStore.ts` `match` |
| 8 Select and Add Gallery Videos | human select, tool_1 modify | `client/src/Gallery.tsx`, `server/timeline.ts` `add` |
| 9 Generate and Apply Storyboard | tool_1 extract, compose, model_2 generate~, tool_1 extract, modify | `server/functions.ts` `storyboard`, `validateOrder`; `server/timeline.ts` `reorder` |
| 10 Manually Sequence Clips | human modify (drag and drop) | `client/src/Timeline.tsx`, `server/timeline.ts` `reorder` |
| 11 Trim Clip with Language | human select (double-click), tool_1 extract, human specify, tool_1 compose, model_2 extract~, tool_1 extract, tool_1 modify | `client/src/TrimWindow.tsx`, `server/trim.ts` |
| 12 Manually Trim or Refine Clip | human select (click frames), tool_1 modify | `client/src/TrimWindow.tsx` `clickFrame`, `server/timeline.ts` `setTrim` |
| 13 Remove Timeline Clips | human select, tool_1 modify | `client/src/Timeline.tsx` (Delete / Clear all), `server/timeline.ts` `remove`, `clear` |
| 14 Undo Timeline Edit | human specify, tool_1 modify | Undo button / Ctrl+Z, `server/timeline.ts` `undo` |
| 15 Synthesize and Preview Edited Video | human specify, tool_3 execute | Play button, `server/synth.ts` `synthesize`, `client/src/Preview.tsx` |

The instruction preambles (`planning_preamble_1`, `overview_preamble_1`, …) are in `server/prompts.ts`.
