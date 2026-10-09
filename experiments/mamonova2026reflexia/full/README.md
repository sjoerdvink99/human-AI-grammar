# Rewatch (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A mobile-first web app that analyses your YouTube watch history (Google Takeout export), writes a reflective summary,
draws a reflective image, lets you correct the image, guides you through Gibbs' Reflective Cycle, and then lets you keep talking in a free chat.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # unit + end-to-end API tests (mocked model, offline metadata)
npm run check        # syntax check
```

Requirements: Node 20+, the `claude` CLI logged in (all model steps call `claude -p --output-format json`).
Try it with `samples/watch-history.json`, or export your own from Google Takeout → YouTube → history.

Environment variables: `PORT`, `CLAUDE_MODEL` (model alias for the CLI), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`,
`YOUTUBE_API_KEY` (optional; uses the YouTube Data API instead of oEmbed + page scraping), `MAX_VIDEOS` (default 150),
`OFFLINE_METADATA=1`, `MOCK_MODEL=1`, `DATA_DIR`.

## Design → code

The design is in `design.json` (see also `PLAN.md`). Actors: tool_1 = app/pipeline, tool_2 = video metadata API,
model_1 = LLM, model_2 = text-to-image model (here: SVG-rendering model role). Every model call goes through `callModel()` in `src/llm.js`.

| Process | Transformation | Code |
|---|---|---|
| 1 Generate | `[tool_1 extract]` watch_history → video_urls | `parseWatchHistory`, `extractVideoUrls` — `src/pipeline.js` |
| 1 | `[tool_1 extract]` video_urls → video_ids | `extractVideoIds` (+ `filterWindow` for the chosen period) — `src/pipeline.js` |
| 1 | `[tool_2 execute]` video_ids → video_metadata | `fetchVideoMetadata` — `src/metadata.js` |
| 1 | `[tool_1 compose]` → weekly_metadata | `composeWeekly` — `src/pipeline.js` |
| 1 | `[model_1 generate]~` → summary | `generateSummary` — `src/models.js` |
| 1 | `[model_1 expand]~` → image_prompt | `expandImagePrompt` — `src/models.js` |
| 1 | `[model_2 generate]~` → image | `generateImage` — `src/models.js` |
| 2 Correct image | `[human specify]` correction | Image tab form — `renderImage` in `public/app.js` |
| 2 | `[model_2 modify]~` → image_2 | `modifyImage` — `src/models.js`; route `POST /api/analyses/:id/image/correct` |
| 3 Guided reflection | `[tool_1 select]` stage_guide + reflection_log | `selectStage` — `src/stageGuide.js`; `POST …/reflection/start` |
| 3 | `[human specify]` → reflection_log_2 | Reflect tab — `renderReflect`; `POST …/reflection/entry` |
| 3 | `[model_1 generate]~` → followup | `generateFollowup` — `src/models.js` |
| 3 | `[human specify]` → reflection_log_3 | Reflect tab; `POST …/reflection/answer` |
| 3 | `[tool_1 select]` next stage (loop ×6) | `selectStage(stageIndex+1)` in the answer route — `server.js` |
| 3 | `[model_1 generate]~` → session_summary | `summarizeSession` — `src/models.js` (`finishSession` in `server.js`) |
| 4 Free chat | `[human specify]` chat_message | Chat tab — `renderChat` |
| 4 | `[model_1 generate]~` → chat_reply | `chatReply` — `src/models.js`; `POST …/chat` |
