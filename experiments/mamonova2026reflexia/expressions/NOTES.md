# NOTES — decisions the design did not determine

The design has four process expressions and nothing else: no goal, no descriptions, no
representation descriptions, no references and no images. Everything below was my choice.

## Interpretation and domain

- **Domain.** I read `watch_history` + `video_urls` + `video_ids` as a **YouTube** watch history.
  The design never names YouTube; the identifiers made it the obvious reading.
- **Input format.** `watch_history_1` is the Google Takeout `watch-history.json` file (an array of
  `{title, titleUrl, subtitles, time}`); `{items: [...]}` is accepted too. HTML Takeout exports are not supported.
- **Purpose.** I took the overall goal to be supporting the user's **reflection on their own viewing
  habits** (digital wellbeing / self-reflection). That is what processes 3 and 4 suggest
  (`stage_guide`, `reflection_log`, `followup`, `session_summary`).
- **Week.** `weekly_metadata` covers a 7-day window. By default this is the 7 UTC days ending on
  the newest entry, and the user can pick one of the previous 11 weeks from a menu.

## Process 1 (tools and models)

- **video_urls** items keep the Takeout time, title and channel next to the URL. The weekly
  grouping needs the time, and the title and channel serve as a metadata fallback. Entries without
  a link (removed videos) and non-YouTube links are dropped.
- **video_ids** come from `watch?v=`, `youtu.be/`, `/shorts/`, `/embed/` and `/live/` URLs, validated as 11-character ids.
- **Order change.** The week filter is applied **before** `[tool_2 execute]`, so metadata is only
  fetched for videos in the chosen week (capped at 60, 6 requests at a time). In the design, compose
  comes after execute. Fetching a whole multi-year history would take far too long.
- **tool_2 execute** uses the public **YouTube oEmbed** endpoint, which needs no API key. It returns
  title, channel and thumbnail, but not duration, category or tags. When a lookup fails (deleted,
  private or fictional video), the item falls back to the Takeout title and channel, and the UI
  shows how many items did.
- **weekly_metadata** record: `{weekStart, weekEnd, totalVideos, uniqueChannels, byDay[], byTimeOfDay{night,morning,afternoon,evening}, topChannels[8], videos[{title,channel,watchedAt}]}`.
  Times of day are in UTC, a known limitation; the UI labels them that way.
- **model_2 / images.** No image-generation API is available, so `model_2` is Claude with its own
  system prompt telling it to draw a **standalone SVG** (800×600, symbolic scene, not a chart). The
  output is validated and sanitised: the SVG is extracted; `<script>`, `<foreignObject>`, `on*`
  attributes and external hrefs are stripped; and the image is shown via `<img src="data:…">`, so
  nothing in it can execute. To use a real image model, replace `generateImage`/`modifyImage` or
  point `callModel` for role `model_2` at another provider.
- **Chaining.** The design has no human step between the steps of process 1, so summary → image
  prompt → image run automatically after the user clicks "Look at this week". Each generative output
  has a regenerate button that re-runs it and everything after it. The image prompt is shown,
  collapsed.

## Process 2

- **Correction UI.** A one-line text field with a "Redraw" button sits under the picture.
  `model_2 modify` gets the current SVG source plus the correction and returns a full revised SVG.
- **Versions.** All versions (image_1, image_2, …) are kept as thumbnails. Clicking one makes it
  current, and each version shows the correction that produced it. Corrections can be repeated.
- **Which image process 3 uses.** In the design, process 3 continues from `image_1`. Because
  processes 2 and 3 share the image, I used the **currently selected version**, which is the latest
  correction by default.

## Process 3 (guided reflection)

- **stage_guide.** `tool_1 select` picks the next stage from a fixed framework, **Gibbs' reflective
  cycle** (Description, Feelings, Evaluation, Analysis, Conclusion, Action plan). Each stage is a
  record `{index, total, id, name, goal, question}`. The framework is in `server/stages.js`.
- **Loop.** For each stage: the user writes an entry (reflection_log_2), model_1 asks one follow-up
  question (max ~40 words), the user answers (reflection_log_3), and tool_1 selects the next stage.
  After the last stage, `selectStage` returns `null` and the session summary is generated. The loop
  stop condition is "all six stages done".
- **reflection_log.** One cumulative transcript across all stages, not reset per stage. Each entry
  stores stage, guide question, entry, follow-up and answer, and is sent to the model as plain text.
  Earlier rounds stay visible.
- **Model context.** The follow-up and session-summary prompts include the week summary, the
  **SVG source** of the image (truncated to 8,000 characters; the model reads the SVG as text), the
  stage guide and the log.
- **Session summary.** Max ~250 words, addressed to the user, using their own words, with no advice
  they did not arrive at themselves.
- Once the reflection starts, regenerating the summary or picture is locked, so the reflection
  stays consistent with what it discussed. "Start over" clears everything.

## Process 4 (chat)

- A simple chat panel with the session summary pinned beside it. Each reply prompt contains the
  session summary, the last 12 chat turns and the new message. Replies are max ~150 words.

## Model prompts (summary)

- **model_1** system prompt: a warm, curious, non-judgemental helper for reflecting on one's own
  YouTube viewing; it never moralises about screen time and writes plain prose. Per-operation prompts
  are in `server/operations.js`: summary (2–3 paragraphs, ≤220 words, descriptive not evaluative),
  expand (an 80–140-word illustrator brief for a symbolic scene), follow-up, session summary, chat.
- **model_2** system prompt: an SVG illustrator that outputs exactly one SVG document.
- **Provider.** One function, `callModel({role, system, prompt})` in `server/model.js`, runs
  `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with
  `CLAUDECODE` removed from the environment, the prompt on stdin, and cwd set to the OS temp dir. The
  two roles can be given different models via `MODEL_1` / `MODEL_2`. Plain-text outputs are
  validated (non-empty, length-capped), and SVG outputs are validated as described above.

## Stack, layout, styling

- Node 20 + Express (only dependency); vanilla HTML/CSS/ES modules with no build step; `node --test`.
- The server is stateless. Session state lives in the browser's `localStorage` (the raw history file
  is not stored).
- Layout: a top bar with four numbered steps, one per process: "Watch history", "Your week",
  "Reflect", "Talk it over". Each step unlocks when its input exists.
  - *Your week*: two columns, with weekly stats as bars (by day, time of day, top channels) and a
    collapsible video list with thumbnails on the left; summary, image prompt and picture with
    correction on the right.
  - *Reflect*: a sticky side panel with the picture and summary (the design's `summary + image +
    …` state, kept in view together); on the right a six-segment progress bar, the log, and the
    current stage card.
  - *Talk it over*: session summary on the side, chat on the right.
- Styling: warm off-white background, a single orange accent (#c2410c), system font, rounded cards.
- Every generative step shows a loading state, an error box, and retry/regenerate.
- Keyboard: Enter submits the correction and chat; Cmd/Ctrl+Enter submits reflection entries.
- Sample data: `sample/watch-history.json`, 82 fictional entries over 15 days (their ids are not
  real, so metadata falls back to Takeout titles).

## Verification done

- `npm test`: 5 tests pass (URL/id extraction, week windows, metadata fallback, weekly composition,
  stage selection and loop end, SVG sanitising).
- A real end-to-end API walk-through of every endpoint, with real Claude CLI calls: all 13 steps
  returned valid output. Image generation took about 160 s and image modification about 70 s; text
  steps took 5–13 s. An example generated image is `docs/example-image.png`.
- A headless-browser walk-through of the full UI (model endpoints stubbed for speed): load sample,
  analyse week, correct the image, run all 6 stages, session summary, chat. No console errors.
  Screenshots are in `docs/`.

## Did the design remind me of a specific published system?

Not of one I can name with confidence. The combination (YouTube watch history from Takeout → a
weekly summary → a generated image of the week → staged guided reflection with LLM follow-ups →
chat about the session) fits a line of HCI research on **reflecting on personal media consumption
and digital wellbeing with LLMs**. I do not remember a specific paper with this exact pipeline, so
I did not reconstruct any particular system.

Choices that came from general background knowledge rather than from the design:
- **Google Takeout `watch-history.json`** as the input format, and the **YouTube oEmbed** endpoint
  for keyless metadata: general technical knowledge.
- **Gibbs' reflective cycle** (Gibbs, 1988) as the stage framework: a well-known reflection model
  from education. The design only says a tool selects a stage guide. Stage-based models from
  personal informatics (e.g. Li et al.'s stage model) were an alternative I considered and did not use.
- The non-judgemental, "do not moralise about screen time" tone of the prompts reflects common
  practice in digital-wellbeing research, not anything in the design.
