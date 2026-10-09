# NOTES — decisions the design did not determine

The design gave only three expressions with opaque identifiers (`r1`…`r25`). It had no goal, no descriptions, no representation
descriptions, no references and no images. Almost everything about *what the representations are* was therefore a decision.

## Interpretation of the representations

| id | design type | what I decided it is | why |
| --- | --- | --- | --- |
| r1 | artifact multimodal | a video file | a tool decomposes it into many images (r5\*) and one audio track (r6) |
| r2 | artifact record | video metadata: title, channel, URL, published date, description | a record carried along with the video to the final view |
| r3 | artifact visual | the video thumbnail (upload; defaults to the first keyframe) | a single image carried along to the final view |
| r4 | artifact language\* | viewer comments | a set of texts that gets embedded and filtered by similarity to the video |
| r5 | visual\* | keyframes sampled evenly (one per ≥5 s, max 24) | |
| r6 | audio | 16 kHz mono float32 PCM | the format Whisper expects |
| r7 | record | transcript `{source, language, segments:[{start,end,text}]}` | "translate" audio → record |
| r8 | multimodal\* | segment = keyframe + speech aligned to the window around it | tool_1 *compose* of r5 + r7 |
| r9 | language\* | 2–3 sentence description per segment | |
| r10 | language | whole-video summary with [m:ss] citations | one text, kept to the end and used as context for every later step |
| r11 | language\* | 4–8 topics, as "Name (m:ss–m:ss): description" | a collection produced with r10 |
| r12 / r13 | numeric / numeric\* | topic-space vectors of the summary / of each comment | model_4 *translate* to numeric, then a tool *match* |
| r14 | evaluation numeric\* | cosine similarity per comment | |
| r15 | selection language\* | comments with score ≥ 0.30 (max 40) | r4 disappears from the state at this point, so r15 replaces it |
| r16 | language\* | viewer questions (4–8) | |
| r17 / r18 | selection language\* | per question: top-2 topics from r11 / top-3 comments from r15 | tool_3 *select*; r11 and r15 disappear afterwards |
| r19 | language\* | grounded answer per question | |
| r20 | graph | tree: video root → question nodes (with answers) → follow-up nodes | |
| r21 | selection language | the selected node's question + answer text | |
| r22 / r24 | instruction language | follow-up on a node / new question about the video | |
| r23 / r25 | language | model answers | |

`model_1`…`model_5` became separate prompts/roles. `model_5` is the same role for question generation, answering, follow-ups and
new questions, because the design reuses the same actor for all of them. They share the "answer about this video" persona.

## Model provider

- `callModel()` in `server/model.ts` is the only entry point for model_2…model_5. It runs `claude -p --output-format json` with
  `CLAUDECODE` removed from the environment, sends the prompt on stdin, parses `result`, pulls out the JSON, validates it with a
  per-step validator, and retries once with the validation error added to the prompt.
- Images (model_2) are passed as file paths. The CLI gets `--allowedTools Read --add-dir <project dir>` so it can open them.
- **model_1 (audio → transcript) does not use the Claude CLI.** The CLI cannot take audio input. It runs a local Whisper model
  (`onnx-community/whisper-base`, q8) through `@huggingface/transformers`, behind `transcribe()` in the same module. As an
  alternative you can upload a subtitle file (.srt/.vtt) instead. This is the one departure from "every model step via the Claude CLI".
- **model_4 (embeddings)**: the CLI has no embedding endpoint. Instead, the model "translates" each text into a vector of 0–1 scores,
  one per video topic (r11). That gives a fixed-dimension numeric vector the deterministic `tool_2 match` can compare with cosine
  similarity. Off-topic comments get all zeros, so they score 0.
- Batching: model_2 gets 4 segments per call with 3 calls running at once. model_4 gets 50 comments per call, and only the 300
  most-liked comments are embedded. model_5 answers all pipeline questions in one call.
- Prompts are in `server/pipeline.ts` and `server/interact.ts`. Each asks for one JSON shape, which is validated in code:
  array lengths, required ids, vector dimensions, and values clamped to 0..1.

## Deterministic tools

- tool_1 decompose runs **in the browser**: a `<video>` element plus a canvas for frames, and Web Audio plus an
  `OfflineAudioContext` to resample to 16 kHz. This is because no ffmpeg is installed. WebM files without a duration header are handled.
- tool_1 compose: each frame owns the window between the midpoints to its neighbours. A transcript segment goes to the window that
  contains its midpoint.
- tool_2 select: threshold 0.30, cap 40, sorted by score.
- tool_3 select: TF-IDF weighted token overlap between a question and each topic/comment. Comments the model named as a question's
  sources get a +5 boost. Top 2 topics, top 3 comments.
- tool_3 compose: builds the tree. Follow-ups (process 2) become children of the selected node, and new questions (process 3) become
  children of the root. `[m:ss]` references are parsed into `times`. Every compose increments `graph.version`, and earlier versions are
  kept in `graphVersions` (stored only; there is no UI to compare or revert them).

## Triggers and flow

- Process 1 starts when the user submits the input form. The same inputs can be run again from "re-run analysis" (the connection
  "process 1 continues from process 2 through r2, r3" is read as permission to re-analyze). The client polls every 1.5 s while it runs.
- Process 2 starts by clicking a node and submitting a follow-up. The new node is then selected, so the loop can continue from it.
- Process 3 starts from the ask bar above the map. It is disabled until the map exists.
- Only one model operation runs per project at a time; the server returns 409 otherwise.

## Data formats and persistence

- Comments input: one per line, or a JSON array of strings or `{text, author, likes}` objects (pasted, or loaded from a file).
- Each project is stored as `data/<id>/project.json` plus the video, keyframes, PCM audio and thumbnail. There is no database.

## Layout and styling

- Home page: an input form (video, thumbnail, metadata fieldset, comments fieldset, optional subtitles) and a list of earlier videos.
- Project page, three columns: on the left, the video player, thumbnail, metadata and summary; in the centre, the ask bar, the map, and
  a collapsible **Pipeline** drawer with tabs for stages and intermediate representations; on the right, the selected-node panel with
  the answer, related topics, "what viewers said" and the follow-up field.
- The map is a left-to-right tidy tree drawn in plain SVG (no graph library) with curved edges. Node colours: dark for the video,
  amber for viewer questions, green for follow-ups, purple for the user's own questions. `[m:ss]` references in any text are buttons that seek the video.
- Plain CSS with system fonts. No UI library.

## Libraries

Vite + React 19 + TypeScript, Express 5 + multer, tsx, `@huggingface/transformers` (Whisper), vitest, and concurrently.

## Verification performed

- `npm run typecheck`, `npm test` (8 unit tests for the tools and JSON extraction), and `npm run build` all pass.
- Process 1 was run end to end twice: once through the API with synthetic slides and speech from macOS `say`, and once through the
  real UI in headless Chromium with a WebM recorded in the page. All 12 steps completed in about 50 s.
- Processes 2 and 3 were run both through the API and through the UI. The map went v1 → v2 → v3.
- Screenshots are in `docs/screenshots/`.

## Did the design remind me of a published system?

Not of one specific system I can name with confidence. The *combination* of a video, a record, a thumbnail and a set of texts read like
**a YouTube video with its metadata, thumbnail and comment section**. That reading comes from general knowledge of video platforms,
not from the design. The design itself only says "multimodal + record + visual + language\*". Choices that came from that background
knowledge rather than from the design:

- Naming r2 as title/channel/URL/description/published date, r3 as a *thumbnail*, and r4 as *viewer comments* with author and likes
  (sorting comments by likes before embedding also comes from this).
- Reading the comment-filtering stage as "keep comments that are about the video's content" (dropping spam, "First!", and
  self-promotion), and the r16 step as "questions viewers raise".
- Presenting the graph as a question/answer map that learners explore. This echoes the HCI research genre of tools that mine video
  comments for learner questions in how-to and educational videos. I know that genre broadly but not one paper's specific design.

Disclosure: while loading the design, I ran the plugin's `similar` command once on process 1. It printed a ranked list of corpus
systems (the top names included TutoAI, ReelFramer and others). I did not open any of them with `show`, and none of my choices came from that list.
