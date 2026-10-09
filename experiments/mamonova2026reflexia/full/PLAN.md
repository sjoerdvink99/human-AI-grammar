# PLAN — System X (watch-history reflection app)

Empty repository → proposed minimal stack (taken as default, no confirmation wait):
**Node 20 + Express** backend, **vanilla JS/HTML/CSS** mobile-first single-page frontend, JSON-file persistence, `node:test` tests.
All model steps go through one function `callModel()` in `src/llm.js`, which shells out to `claude -p --output-format json` with `CLAUDECODE` removed.

## Representations

| Identifier | Type (role medium) | Contents | File |
|---|---|---|---|
| watch_history | artifact record | parsed Google Takeout `watch-history.json` (or `.html`) entries | `src/pipeline.js` (`parseWatchHistory`) |
| video_urls | artifact language* | `{url, watchedAt}` per YouTube watch link | `src/pipeline.js` |
| video_ids | artifact language* | `{id, watchedAt}` 11-char ids | `src/pipeline.js` |
| video_metadata | artifact record* | `{id, title, channel, category, watchedAt}` | `src/metadata.js` |
| weekly_metadata | artifact record | `{weeks:[{weekStart, count, topCategories, topChannels, videos[]}]}` | `src/pipeline.js` (`composeWeekly`) |
| summary | artifact language | themes + emotional tones of viewing | `src/models.js` |
| image_prompt | instruction language | descriptive image prompt | `src/models.js` |
| image (versions) | artifact visual | SVG image; versions kept (`image_1`, `image_2`, …) | `src/models.js`, `public/app.js` |
| correction | instruction language | user's description of missing/wrong elements | image editor form in `public/app.js` |
| stage_guide | instruction record | `{key, title, prompt, tips[]}` for Gibbs' 6 stages | `src/stageGuide.js` |
| reflection_log (versions) | artifact language | user's entries + follow-ups per stage | session state in `src/store.js` |
| followup | instruction language | one follow-up question from the model | `src/models.js` |
| session_summary | artifact language | key points of the session | `src/models.js` |
| chat_message / chat_reply | instruction / artifact language | free chat turns | `src/models.js`, chat view |

## Transformations

| Process | Step | Function / component | File |
|---|---|---|---|
| 1 | tool_1 extract (history → urls) | `extractVideoUrls` | `src/pipeline.js` |
| 1 | tool_1 extract (urls → ids) | `extractVideoIds` | `src/pipeline.js` |
| 1 | tool_2 execute (ids → metadata) | `fetchVideoMetadata` (YouTube oEmbed + watch-page category; YouTube Data API if `YOUTUBE_API_KEY`) | `src/metadata.js` |
| 1 | tool_1 compose (→ weekly) | `composeWeekly` | `src/pipeline.js` |
| 1 | model_1 generate~ (→ summary) | `generateSummary` | `src/models.js` |
| 1 | model_1 expand~ (→ image_prompt) | `expandImagePrompt` | `src/models.js` |
| 1 | model_2 generate~ (→ image) | `generateImage` | `src/models.js` |
| 2 | human specify (correction) | Image tab → "Correct image" form | `public/app.js` |
| 2 | model_2 modify~ (→ image_2) | `modifyImage` | `src/models.js` |
| 3 | tool_1 select (stage guide) | `selectStage` | `src/stageGuide.js`, `server.js` |
| 3 | human specify (entry) | Reflect tab textarea | `public/app.js` |
| 3 | model_1 generate~ (followup) | `generateFollowup` | `src/models.js` |
| 3 | human specify (answer) | Reflect tab answer textarea | `public/app.js` |
| 3 | tool_1 select (next stage, loop) | `advanceStage` | `server.js` |
| 3 | model_1 generate~ (session summary) | `summarizeSession` | `src/models.js` |
| 4 | human specify (chat message) | Chat tab input | `public/app.js` |
| 4 | model_1 generate~ (chat reply) | `chatReply` | `src/models.js` |

## Images
The design lists no images.

## Open choices (defaults taken)
- **Model provider**: Claude Code CLI behind `callModel()` (swap by editing one file).
- **Text-to-image model (model_2)**: no image API is available, so model_2 is implemented as a separate model role (own system prompt) that returns an **SVG illustration**. `generateImage`/`modifyImage` are the swap points for a real text-to-image API.
- **Video metadata API (tool_2)**: YouTube oEmbed (no key) for title/channel + category scraped from the public watch page; falls back to Takeout title/channel. Capped at 150 most recent unique videos.
- **Time window**: user picks last 1 / 4 / 12 weeks (default 4).
- **Persistence**: one JSON file per analysis under `data/`.
- **Layout**: mobile-first, max-width 480px, bottom tab bar: Overview · Image · Reflect · Chat.
- **Guided reflection**: one follow-up question per stage, exactly as the expression's loop (entry → follow-up → answer → next stage).
