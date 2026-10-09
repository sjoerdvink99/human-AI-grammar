# NOTES — decisions the design did not determine

The design (`design.json`) gives seven process expressions and nothing else: no goal, no system or
process descriptions, no representation descriptions, no references, no images. Everything below
was chosen by me. The plan is in `PLAN.md`; the transformation → code map is in `README.md`.

## Interpretation of the system

- **Domain.** Inferred from identifiers alone (`video_recipe`, `recipe_knowledge`, `camera_stream`,
  `scene_observation`, `alert`, `clip`, `playback_command`): a hands-free cooking assistant that
  pre-processes a recipe video, watches the cook through a camera, and talks to them.
- **How the processes fit together.** Process 1 runs once per video ("Prepare a recipe" screen).
  Processes 2–7 share one "cooking view". Process 2 is a background loop; processes 3–7 are
  user-initiated voice modes. Process 4 continues from the last answer of process 3; process 7
  needs a clip from process 6.
- **Triggers (no descriptions given).** Process 2 runs while "Start watching" is on: one cycle at a
  time, then a configurable pause (default 4 s), plus an "Observe once" button. Processes 3–7 are
  triggered by push-to-talk.
- **Routing between voice processes.** All five start with `[human specify]` on audio. I did not add
  a model router (that would add a step not in the design); instead each process has its own
  push-to-talk button / number key (1–5). A typed fallback exists for every mode.
- **Process 3 without a camera.** The design's start state includes `scene_observation_1`; if the
  camera has not run yet, the prompt says "no camera observation yet" rather than blocking.
- **Alerts.** `[model_4 generate]~ → alert` is only called when `alignment.needs_alert` is true
  (a check in code), and near-duplicate alerts within 90 s are suppressed. Otherwise the assistant
  would speak after every frame.
- **Session memory.** An append-only event log `{id, t, kind, text, data}` with a version counter;
  each `[tool_6 compose]` appends and increments the version (shown as `session_memory_N`).
  Following the design literally: process 2 records the observation + alignment but not the alert;
  process 3 records question + answer; process 4 records follow-up + revised answer; processes 5,
  6 and 7 do not write to memory (their final states contain no new memory version).
- **Order of TTS vs memory write.** The design puts `[tool_4 translate]` before `[tool_6 compose]`.
  Speech happens in the browser, so the server writes memory in the same request that produced the
  answer and the browser speaks it on arrival; effectively concurrent.
- **Process 4 loop.** The modified answer becomes the current answer; earlier versions remain
  visible (faded) in the same conversation card (`answer_1`, `answer_2`, …), so follow-ups can repeat.

## Data formats (representation contents)

- `transcript`: `{start, end, text}[]` from Whisper timestamps.
- `recipe_audio`: 16 kHz mono Float32 PCM, uploaded as raw bytes.
- `keyframes*`: JPEG 640 px wide + timestamp. Selection: sample ~300 low-res frames, take the largest
  frame differences with ≥4 s spacing (cap ≈ duration/8, max 32), fill gaps longer than 30 s.
- `visual_descriptions*`: one or two sentences per keyframe (action, ingredients, tools, food state).
- `sound_descriptions*`: one phrase per 10 s window.
- `recipe_knowledge`: `{title, duration, videoUrl, segments[{id, start, end, transcript, visual[], sound[]}]}`.
  Segments are bounded by keyframe times; transcript chunks go to the segment containing their
  midpoint; sound windows attach to every segment they overlap. Because the design makes this a
  **tool** compose, it is purely deterministic — there is no model-extracted ingredient list or
  step list.
- `alignment`: `{matched_segment_id, status ∈ on_track|deviation|ahead|behind|unclear, issues[], needs_alert, rationale}`.
- `event` (categorical): `step_navigation, ingredient, technique, timing, troubleshooting, progress, other`.
- `followup_event` (categorical): `elaborate, simplify, shorten, repeat, clarify, correct`.
- `retrieved_context`: current scene, current segment id, top keyword-scored segments, memory events;
  how many of each depends on the event (e.g. `progress` pulls 8 memory events, `ingredient` 5 segments).
- `clip_selection`: `{segment_id, start, end, reason}`; validated (segment must exist, range clamped
  to the video, falls back to the segment bounds if the model's range is invalid).
- `playback_state`: `playing | paused | ended` (rate and mute shown alongside).

## Model steps and prompts

- **One provider function**: `server/llm.ts callModel()` spawns `claude -p --output-format json
  --json-schema <schema> --system-prompt <role prompt> --model <alias>` with `CLAUDECODE` removed,
  prompt on stdin, 180 s timeout, max 4 concurrent, one retry, and a per-call validator.
  Structured output (`structured_output`) is preferred; a JSON-in-text fallback exists.
- **Images** (model_1, model_3): the CLI cannot take image bytes on stdin, so images are written to
  disk and the model is allowed only the `Read` tool restricted to that directory (`--tools Read
  --add-dir`). Text-only calls run with `--tools ""`.
- **model_2 cannot hear.** Claude via the CLI has no audio input, so `[model_2 extract]` receives
  per-window acoustic features computed by code (loudness, zero-crossing rate, spectral centroid,
  spectral flatness, >4 kHz energy ratio, onset rate, speech present) plus what was said, and infers
  likely kitchen sounds, stating uncertainty. This is the largest deviation from the design's
  intent (an audio-understanding model); with a provider that accepts audio, only `describeSounds`
  changes.
- **Model roles**: model_1 = keyframe annotator, model_2 = sound annotator, model_3 = "eyes" (both
  extract and evaluate, two separate prompts), model_4 = the spoken assistant (assign, generate,
  modify, match — one prompt per operation). All default to the `sonnet` alias for latency;
  configurable per role via `MODEL_1..4`.
- **Prompts** (in `server/prompts.ts` and next to each call): answers are written for speech (short,
  no markdown, ≤3 sentences); memory answers must use only the evidence; alert ≤25 words; clip
  selection 5–40 s. Batched keyframe description: 4 images per call, run in parallel.
- `model_3 evaluate` and `model_4 assign/match` are not marked generative in the design; I still use
  the same LLM but constrain them with enums / ids and validate the output.

## Tools / libraries

- Speech-to-text (`tool_1` transcript, `tool_3`): Whisper `base.en` via `@huggingface/transformers`
  on the server (tiny.en was tried first and misheard short commands). ffmpeg is not installed, so
  all audio decoding/resampling happens in the browser with WebAudio (`decodeAudioData` +
  `OfflineAudioContext` at 16 kHz).
- Text-to-speech (`tool_4`): browser `speechSynthesis`. Answers interrupt current speech; alerts queue.
  A "Voice on/off" toggle mutes it.
- Clip extraction/playback (`tool_5`): no file is cut; the original video plays constrained to
  `[start, end]` and pauses at the end. Playback commands are parsed with a deterministic regex
  grammar (`shared/playback.ts`); unknown commands show "not understood".
- Retrieval (`tool_6 match`): keyword overlap with light stemming and stop-words, plus a recency
  bonus for memory; no embeddings.
- Stack: Express + TypeScript (`tsx`), React 18 + Vite, no state library (React state in `App.tsx`),
  `multer` for uploads, file-based JSON persistence in `data/`, Vitest for tool tests,
  Playwright (`playwright-core`) for the end-to-end script.
- Camera: `getUserMedia` webcam, or any video file looped as a simulated camera (for testing at a desk).
  Frames are 768 px JPEG.

## Layout and styling

- Two screens. **Prepare**: upload form, stage checklist labelled with the design's steps, then three
  cards (transcript · keyframe gallery with descriptions · sound descriptions / loudness bars).
- **Cook**: three columns — left: recipe video/clip player + recipe-knowledge timeline (current
  segment highlighted "you are here", selected clip outlined); middle: camera with status badge
  (on track / deviation / ahead / behind / unclear), observation, issues, alert, and the session
  memory log; right: conversation (answers with versions, grounding details expandable) and the
  voice bar with five mode buttons.
- Warm neutral palette with one orange accent; small monospace tags show design identifiers
  (`answer_2`, `session_memory_4`, …) so the trace to the design stays visible.

## Verification

- `npm run typecheck`, `npm test` (6 tests on the deterministic tools), `npm run build` pass.
- `node scripts/e2e.mjs` synthesises a 3-step shakshuka video (canvas drawings + `say` narration +
  high-passed noise for sizzling) and, in headless Chromium, runs process 1 (~15 s), one camera
  observation (process 2), a spoken question through a fake microphone (process 3), a follow-up
  (4), a memory question (5), a clip request (6) and two playback commands (7). All reached.
  The alert branch of process 2 was verified separately by posting the "eggs" keyframe as a camera
  frame (alignment `needs_alert: true` → alert generated).
- Not verified: a real webcam and a real kitchen; long videos (keyframe scanning is ~300 seeks; whole
  file is decoded in memory); Safari/Firefox (WebM/MediaRecorder decoding differs).

## Did the design remind me of a published system?

Yes, after building it: the combination of (a) mining a recipe video for transcript, visual and
**sound** descriptions, (b) comparing a live camera view against that video knowledge and raising
alerts, and (c) a voice-only conversational loop with follow-ups, a session memory, and "show me the
clip" requests resembles **AROMA** (Ning et al., UIST 2024 — a mixed-initiative assistant for
*non-visual* cooking that grounds information between the user's reality and recipe videos), as far
as I remember it. I am not certain of its details and did not look it up.

What came from the design vs. from that recollection:

- From the design: every step, the split into seven processes, the audio-in/audio-out media,
  the categorical event labels, the memory versions, model_3 doing both observation and evaluation,
  and the clip/playback processes.
- Plausibly influenced by my recollection: treating `alignment` as "does the scene match the
  expected step, and should the user be told" with a `needs_alert` flag; describing *sounds* in
  cooking terms (sizzling, chopping, boiling) as cues; prompting answers to be short and spoken
  for hands-busy use.
- Diverges from what I recall: if the original targets blind and low-vision cooks, its primary
  interface would be audio-only. My application has a visual three-column UI for inspection and
  testing; the voice path works without looking, but I did not design or test for screen readers,
  and alert/answer wording is not tailored to non-visual cues (e.g. describing positions by touch).
