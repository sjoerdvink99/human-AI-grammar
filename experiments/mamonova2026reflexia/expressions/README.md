# System X — reflect on your week of watching

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in `design.json`. You upload a YouTube watch
history (Google Takeout `watch-history.json`). The app fetches video metadata, summarises one week,
and draws a picture of it, which you can correct. It then leads you through a staged reflection
with model follow-up questions, writes a session summary, and lets you chat about that summary.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # unit tests for the deterministic tools and output validation
npm run check        # syntax check of all modules
```

Requirements: Node 20+ and the Claude Code CLI (`claude`) on `PATH`, logged in. Every model call
runs `claude -p --output-format json` with `CLAUDECODE` removed from its environment
(`server/model.js`, `callModel`). Optional env vars: `MODEL_1`, `MODEL_2` (model alias per role),
`MODEL_TIMEOUT_MS`, `CLAUDE_BIN`, `PORT`.

To try it without your own data, click **Use sample history** (`sample/watch-history.json`,
fictional, made by `scripts/make-sample.mjs`). Drawing the picture takes 1–3 minutes.

## Design → code

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 | `[tool_1 extract]` watch_history → video_urls* | `extractVideoUrls` — `server/tools.js`, `POST /api/extract-urls` |
| 1 | `[tool_1 extract]` video_urls* → video_ids* | `extractVideoIds` — `server/tools.js`, `POST /api/extract-ids` |
| 1 | `[tool_2 execute]` video_ids* → video_metadata* | `fetchVideoMetadata` (YouTube oEmbed) — `server/tools.js`, `POST /api/fetch-metadata` |
| 1 | `[tool_1 compose]` → weekly_metadata | `composeWeeklyMetadata` — `server/tools.js`, `POST /api/compose-weekly` |
| 1 | `[model_1 generate]~` → summary | `generateSummary` — `server/operations.js`, `POST /api/summary` |
| 1 | `[model_1 expand]~` → image_prompt | `expandImagePrompt` — `server/operations.js`, `POST /api/image-prompt` |
| 1 | `[model_2 generate]~` → image | `generateImage` (SVG) — `server/operations.js`, `POST /api/image` |
| 2 | `[human specify]` correction | correction field under the picture — `public/app.js` `imagePanel` |
| 2 | `[model_2 modify]~` → image_2 | `modifyImage` — `server/operations.js`, `POST /api/image/modify`; versions kept in `state.images` |
| 3 | `[tool_1 select]` → stage_guide | `selectStage` — `server/stages.js`, `POST /api/stage` |
| 3 | `[human specify]` reflection_log_1 → _2 | stage entry textarea — `public/app.js` `submitEntry` |
| 3 | `[model_1 generate]~` → followup | `generateFollowup` — `server/operations.js`, `POST /api/followup` |
| 3 | `[human specify]` → reflection_log_3 | follow-up answer textarea — `public/app.js` `submitAnswer` |
| 3 | `[tool_1 select]` → next stage (loop) | `selectStage(index + 1)`; returns `null` after the last stage |
| 3 | `[model_1 generate]~` → session_summary | `generateSessionSummary` — `server/operations.js`, `POST /api/session-summary` |
| 4 | `[human specify]` chat_message | chat input — `public/app.js` `sendChat` |
| 4 | `[model_1 generate]~` → chat_reply | `generateChatReply` — `server/operations.js`, `POST /api/chat` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
