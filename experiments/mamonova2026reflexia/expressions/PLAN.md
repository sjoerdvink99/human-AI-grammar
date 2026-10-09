# PLAN — System X

The design has no goal, description, representation descriptions, references or images. From the
identifiers, I read it as a **viewing-history reflection tool**: a user uploads their (YouTube)
watch history, the system fetches video metadata, a model summarises one week of viewing and
draws a picture of it, the user can correct the picture, then a staged guided reflection runs
(the system picks each stage, the user writes, the model asks a follow-up, the user answers, next
stage), ending in a session summary the user can chat about.

Defaults taken without waiting for confirmation (experiment instructions).

## Stack

- Node 20, Express backend (`server/`), plain HTML/CSS/ES-module frontend (`public/`), no build step.
- Tests: `node --test` for the deterministic tools and output validation.
- Model provider: one function `callModel()` in `server/model.js` that spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the env. Swap provider there.
- `model_2` (image generator): no image API is available, so model_2 is Claude prompted with a
  separate system prompt to produce an **SVG illustration**. Validated and sanitised in code,
  rendered via `<img src="data:image/svg+xml…">` (no script execution).
- Persistence: session state kept in the browser (`localStorage`); the server is stateless.

## Representations

| Identifier | Type | Contents (inferred) | File |
| --- | --- | --- | --- |
| watch_history | record | Google Takeout `watch-history.json`: array of `{title, titleUrl, time, subtitles?}` | public/app.js (state.watchHistory) |
| video_urls | language* | `https://www.youtube.com/watch?v=…` URLs from entries | server/tools.js `extractVideoUrls` |
| video_ids | language* | 11-char YouTube video ids (with watch time kept alongside) | server/tools.js `extractVideoIds` |
| video_metadata | record* | `{videoId, title, channel, thumbnailUrl, watchedAt, source}` | server/tools.js `fetchVideoMetadata` |
| weekly_metadata | record | `{weekStart, weekEnd, totalVideos, byDay, topChannels, videos}` for the most recent 7 days in the history | server/tools.js `composeWeeklyMetadata` |
| summary | language | prose summary of the week's viewing (themes, patterns, time of day) | server/operations.js |
| image_prompt | instruction language | a visual description of a picture that represents the week | server/operations.js |
| image | visual | SVG illustration; versions kept (image_1, image_2, …) | server/operations.js, state.images |
| correction | instruction language | user's request to change the image | public UI |
| stage_guide | instruction record | `{index, total, id, name, goal, question}` from a fixed reflection framework | server/stages.js `selectStage` |
| reflection_log | language | running transcript of the reflection: per stage the guide question, the user's entry, the follow-up and the answer | state.reflectionLog |
| followup | instruction language | one probing follow-up question by the model | server/operations.js |
| session_summary | language | summary of the whole reflection session | server/operations.js |
| chat_message | instruction language | user message | public UI |
| chat_reply | language | model reply grounded in session_summary | server/operations.js |

## Transformations

| Process | Actor op | Function / component | File |
| --- | --- | --- | --- |
| 1 | tool_1 extract | `extractVideoUrls(watchHistory)` | server/tools.js |
| 1 | tool_1 extract | `extractVideoIds(videoUrls)` | server/tools.js |
| 1 | tool_2 execute | `fetchVideoMetadata(videoIds)` (YouTube oEmbed, no key; falls back to Takeout title) | server/tools.js |
| 1 | tool_1 compose | `composeWeeklyMetadata(videoMetadata)` | server/tools.js |
| 1 | model_1 generate~ | `generateSummary(weeklyMetadata)` | server/operations.js |
| 1 | model_1 expand~ | `expandImagePrompt(summary)` | server/operations.js |
| 1 | model_2 generate~ | `generateImage(imagePrompt)` | server/operations.js |
| 2 | human specify | correction form under the image | public/app.js |
| 2 | model_2 modify~ | `modifyImage(image, correction)` | server/operations.js |
| 3 | tool_1 select | `selectStage(stageIndex)` | server/stages.js |
| 3 | human specify | stage entry textarea | public/app.js |
| 3 | model_1 generate~ | `generateFollowup(summary, image, stageGuide, reflectionLog)` | server/operations.js |
| 3 | human specify | follow-up answer textarea | public/app.js |
| 3 | tool_1 select | `selectStage(next)` — loop until all stages done | server/stages.js |
| 3 | model_1 generate~ | `generateSessionSummary(summary, image, reflectionLog)` | server/operations.js |
| 4 | human specify | chat input | public/app.js |
| 4 | model_1 generate~ | `generateChatReply(sessionSummary, chatMessage, history)` | server/operations.js |

## Open choices and defaults

- Week = the 7 days ending at the newest entry in the history (user can pick another week from a menu).
- Max videos fetched for metadata: all in the chosen week, capped at 60, 6 concurrent requests.
- Reflection framework: Gibbs' reflective cycle (6 stages).
- Process 3 uses the image version currently shown (latest unless the user picks an earlier one).
- Layout: single page, four numbered sections (one per process), revealed as they become available.
- A sample watch history (`sample/watch-history.json`) for demo use.
