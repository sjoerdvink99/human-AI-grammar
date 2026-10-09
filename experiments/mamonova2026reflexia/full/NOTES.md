# NOTES — decisions the design did not determine

## Stack and infrastructure
- **Platform**: the design says "mobile application"; I built a **mobile-first web app** (max width 480px, bottom tab bar) rather than a native app, since the task asked for a runnable web application.
- **Libraries**: Node 20 + Express 5 + Multer (uploads). Frontend is vanilla JS/HTML/CSS, no framework or build step. Tests use `node:test`.
- **Persistence**: one JSON file per analysis in `data/`. No accounts or auth.
- **Model provider**: every model step goes through `callModel()` (`src/llm.js`), which runs `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed from the environment, the prompt sent on stdin, and the working directory set to a temp folder. `MOCK_MODEL=1` swaps in a deterministic stub for tests.
- **model_2 (text-to-image)**: no image-generation API was available. I made model_2 a separate model role (its own system prompt) that returns an **SVG illustration** plus a one-sentence description as JSON. The SVG is checked (it must contain a single `<svg>…</svg>`), and scripts, `foreignObject`, event handlers and external hrefs are removed. It is shown through an `<img>` data URI. `generateImage`/`modifyImage` are where a real text-to-image model would be plugged in.
- **tool_2 (video metadata API)**: the YouTube Data API needs a key, so by default I use YouTube **oEmbed** (title, channel) and read `"category"` from the public watch page. If `YOUTUBE_API_KEY` is set, the Data API v3 is used instead. If neither works, the app falls back to the title and channel already in the Takeout file, with category "Unknown". Requests run 8 at a time with timeouts, and results are cached in memory.

## Data formats
- **watch_history**: Google Takeout `watch-history.json` (array of `{title:"Watched …", titleUrl, subtitles:[{name}], time}`) and, on a best-effort basis, `watch-history.html` (parsed with a regex).
- **video_urls / video_ids**: kept as `{url|id, watchedAt, title, channel}` so the timestamp survives to the weekly grouping. Only `youtube.com/watch` and `youtu.be` links count; ads and music.youtube entries without a watch URL are dropped.
- **Time window**: the user picks the last 1, 4 or 12 weeks (default 4), counted back from the **newest watch in the file**, not from today. This is an added input; the design did not say what period to cover.
- **Cap**: at most 150 most-recent unique videos are looked up (`MAX_VIDEOS`).
- **weekly_metadata**: `{totalVideos, weeks:[{weekStart (Monday, UTC), count, topCategories[5], topChannels[5], videos[]}]}`. The summary prompt gets a compact version with up to 40 sample titles per week.
- **image**: `{version, svg, description, source: generated|corrected, basedOn, correction}`. All versions are kept.
- **reflection_log**: a list of `{stage, kind: entry|followup|answer, text}`. The follow-up questions are stored in the log, so the session summary sees the whole exchange.
- **session_summary**: markdown with the headings What happened / Feelings / Insights / Action plan.

## Interaction details
- **Process 1** starts when the user uploads a file and runs in the background. The client polls every 2 s and shows each stage ("Looking up your videos 12/40", "Summarising…", "Drawing…").
- **Regeneration (~)**: on the Overview tab, "Regenerate summary & image" reruns from summary_1, and "New image" reruns image_prompt → image. Either one adds a new image version. These are extra controls for handling generative output; they are not separate steps in the design.
- **image_prompt** appears read-only in a collapsed "Image prompt" disclosure.
- **Process 2**: the Image tab has a textarea ("What is missing, distracting, or inaccurate?") and a button to regenerate. model_2 receives the current SVG, its description and the correction. Earlier versions appear as thumbnails, and tapping one makes it current (revert). The image tab can be used repeatedly.
- **Which image process 3 uses**: the version that is current when the session starts (or the newest).
- **Process 3**: the session follows the loop in the expression. Each stage shows the stage prompt and tips, the user writes an entry, and model_1 asks **exactly one** follow-up question. The user answers, and tool_1 selects the next stage. After the sixth answer, the session summary is generated automatically. A six-segment progress bar shows the stages. The model sees the summary, the **image description** (not the SVG code) and the log. I wrote the stage prompts and tips (`src/stageGuide.js`) myself from the standard descriptions of Gibbs' stages. The user can't skip a stage or end early. "New session" replaces the old session and clears the chat.
- **Process 4**: the chat is available only after a session summary exists. **Deviation**: besides session_summary + chat_message, the prompt also includes the last 10 chat turns, because otherwise the conversation has no memory. Strictly, the design's state contains only the summary and the current message.
- **Validation of generative text**: empty outputs are rejected and lengths are capped. If a model call fails, the user's typed text stays in the field and an error is shown so they can retry. A failed session summary has a "Retry summary" button.
- **Visuals**: warm off-white background, dark navy header, coral accent. The weekly chart is a stacked bar per week, coloured by the top 5 categories.

## Model prompts (summarised; full text in `src/models.js`)
- model_1 shared system prompt: a warm, non-judgemental reflection companion that writes in second person, never moralises, and adds no preamble.
- generateSummary: 120–200 words covering the dominant themes, the emotional tones, and changes from week to week. No advice.
- expandImagePrompt: a 60–110 word symbolic, metaphorical illustration prompt. Themes become visual elements and tones become colour and light. No text, logos or real people.
- generateFollowup: one question of at most 30 words, tied to the current Gibbs stage and the user's latest entry.
- summarizeSession: a bullet list under four headings, at most 180 words, using the user's own words.
- chatReply: concise, under 120 words.
- model_2: "illustration renderer acting as a text-to-image model". It outputs JSON `{svg, description}` with a 512×512 viewBox, no script or text elements, and under 9000 characters.

## Verification
- `npm test`: unit tests for the pipeline, the HTML parser, the SVG sanitiser and the stage guide, plus an end-to-end API test that runs processes 1→2→3 (all 6 stages)→4 with a mocked model.
- I also ran it live against the real `claude` CLI and live YouTube metadata with `samples/watch-history.json`. All 17 transformations were reached and produced sensible output, and I checked each tab in headless Chromium.

## Did the design remind me of a published system?
Partly. Analysing YouTube watch histories from Google Takeout for digital-wellbeing reflection is a recurring theme in HCI research on reflective and personal informatics. The pairing of LLM summaries, generated "reflective images" and Gibbs-cycle guided reflection reads like a recent CHI/CSCW-style research prototype. However, I cannot name one specific published system with confidence, so I did not model my implementation on one. Choices that came from general background knowledge rather than from the design:
- The **Google Takeout `watch-history.json`/`.html` formats** and their field names, which come from my knowledge of Takeout.
- The **wording of the six Gibbs stage prompts and tips**, from the general description of Gibbs' Reflective Cycle (1988), not from any specific system.
- Using **YouTube oEmbed and watch-page category** as a keyless metadata API, from general web knowledge.
Everything else (layout, the tabs, one follow-up per stage, the SVG image model, the time window, versioning) was my own choice.
