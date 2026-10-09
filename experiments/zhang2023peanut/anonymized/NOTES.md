# NOTES — decisions the design did not determine

The design had seven processes with anonymous identifiers (r1…r26) and **no** goal, descriptions,
representation descriptions, references or images. Only roles, media, operations and how the
processes connect were given. Everything below is my choice.

## What the system is (interpretation)

- **Domain**: multimodal *video* annotation. r1 (multimodal) decomposed into r2\* visual + r3\* audio
  read as a video split into frames and audio clips; spatial selections + categorical labels read as
  bounding boxes with labels; records composed into collections read as annotations and time segments.
- **r6/r7 vs r8**: model_1 gives boxes plus a generic *detector class* (person, face, animal, vehicle,
  object, text); model_2 maps each box onto the *project label schema* using image **and** audio.
  That is why audio matters for labels like “person speaking” vs “person silent”.
- **r9/model_3**: plausibility score per proposal. Because process 7 trains model_3 into a numeric
  artifact (r26), model_3 is a Claude raw score followed by a **learned per-label logistic calibration**
  (`score = σ(a·logit(raw)+b)`). Training fits a, b. An LLM can't be fine-tuned through the CLI, so
  this was the smallest way to make `[model_3 train] → (r26: artifact numeric)` real.
- **Training labels for process 7**: positives are scored proposals on annotated frames that match a
  human annotation (same label, IoU ≥ 0.5). All other proposals on those frames are negatives.
  Per-label weights are used once a label has ≥ 3 examples, otherwise the global weights. After
  training, all stored proposals are re-scored.
- **r10 tool select**: keep proposals with score ≥ threshold (default 0.5, can be changed in Settings).
  Proposals already accepted are hidden.
- **r4/r5 tool select**: “Next keyframe” takes the next un-annotated frame that starts a shot (frame-signature
  distance ≥ 0.12) or comes 5 frames after the last annotated frame. Clicking a thumbnail also opens a
  frame directly (navigation that is not in the design).
- **r13 / tracks**: an annotation record is `{id, trackId, frameIndex, time, box, label, source, proposalId}`.
  Tracks were not in the design but are needed for process 3 interpolation. The track picker defaults
  to “Auto”: it continues the same-label track whose nearest keyframe overlaps (IoU > 0.1), and
  otherwise starts a new track.
- **Process 3** (all tool steps, run by one “Build” button): r17 = linear interpolation of boxes between
  consecutive keyframes of a track when the gap is ≤ max-gap (default 5 s). r18 = verdict ok/warning/conflict,
  with issues for label changes within a track (conflict), gaps (warning) and box jumps (warning).
  r19 = issue-free intervals per track. r20 = segments over those intervals. Each build replaces the
  previous track-built segments and keeps propagated or edited ones.
- **Process 4**: r21 = extend one annotation forwards and backwards until a shot change, optionally until
  the audio is silent, up to 60 s. r22 = Accept/Reject. An accepted segment absorbs same-track
  segments that it fully covers.
- **Processes 5/6** share r24 (selected time) as one state variable. The timeline (r23) shows thumbnails,
  one lane per track, segment bars, keyframe diamonds and two cursors (current frame, selected time).
  Modify means: change label, start or end; set start or end to the selected time; split at that time;
  delete; drag bar edges. In process 6 the playhead (pausing or scrubbing) sets r24.
- **Process 2** is offered at any time in the “Manual” tab, not only after suggestions exist.
- **Label schema**: an editable project setting (default: person speaking, person silent, animal, vehicle,
  musical instrument, on-screen text, other object). It is enforced where r8, r13 and r20 are produced
  (JSON-schema enum, then server-side validation with fallback or rejection).

## Data formats

- Boxes are normalised `{x,y,w,h}` in 0–1, with x,y at the top-left.
- Frames: JPEG (max 960 px wide), sampled at a user-chosen fps (default 1) and capped at a maximum
  frame count (default 180). Each frame also stores a 16×9 grayscale signature for shot detection.
- Audio clips: mono 16 kHz 16-bit WAV covering `[i/fps, (i+1)/fps)`, plus features (RMS, peak,
  zero-crossing rate, and a heuristic `speechLikely` flag).
- Persistence: `data/<projectId>/project.json`, `frames/`, `audio/`. Export via `GET /api/projects/:id/export`.

## Model calls and prompts

- One provider function, `callModel()` in `server/llm.ts`. It spawns `claude -p` with
  `--output-format json --json-schema <schema> --system-prompt … --no-session-persistence`, deletes
  `CLAUDECODE` from the environment and reads `structured_output`. If that is missing, it falls back to
  JSON in `result`.
- Vision: the frame JPEG is on disk. The CLI gets `--tools Read --allowedTools Read --add-dir <frames dir>`,
  and the prompt asks it to Read the file.
- Audio: Claude can't hear, so r5 enters every prompt as a deterministic text description of the clip
  features (`describeAudio()`).
- model_1 prompt: detect up to 8 salient regions, return normalised boxes and a detector class from the
  fixed enum. Output is validated: boxes are clamped, tiny boxes dropped and duplicates (IoU > 0.8) removed.
- model_2 prompt: label schema + audio description + numbered region list → one schema label per index
  (enum-constrained). Missing or invalid labels fall back to “other object” or the last schema label.
- model_3 prompt: “strict quality checker”. It estimates the probability that a careful annotator accepts
  each proposal as-is, with a short rationale (shown in the UI). Raw scores are clamped to 0–1 and default to 0.5.
- The three calls run in sequence from the client (one HTTP call per step), so the UI shows a stage
  checklist with a spinner. “Regenerate suggestions” reruns all three. An option runs them
  automatically on “Next keyframe”. Per-role models can be set with `MODEL_1/2/3`.

## Stack, layout, styling

- Vite + React 19 + TypeScript client; Express 5 run with tsx; vitest for the pure tool functions
  (`tests/tools.test.ts`). No UI library and no state library: plain React state, re-fetching the project
  after each mutation.
- Decompose runs in the **browser** (`<video>` + canvas for frames, WebAudio `decodeAudioData` +
  OfflineAudioContext for 16 kHz mono), because ffmpeg is not installed. WebM files without a duration
  header are handled by seeking far ahead.
- Layout: a header (project, counts, Export JSON), a frame strip on the left (with badges for annotation
  count, AI proposals and speech-like audio), a centre keyframe canvas or player, a right panel with tabs
  (AI suggest · Manual · Segments · Train · Settings), and a footer with the timeline plus the segment editor.
- Styling: a light neutral theme with a blue accent and system fonts. Each label gets a hashed colour from a
  10-colour palette. Suggestions are dashed boxes with a “label · score%” tag, accepted annotations are
  solid boxes, a picked suggestion has a thick border, and a drawn box is dashed yellow.
- Keyboard: ← / → step through frames.

## Verification done

- `npm run typecheck`, `npm test` (9 tests) and `npm run build` pass. Production `npm start` serves the app.
- I walked through all seven processes in headless Chromium against a generated 9 s test video
  (emoji person + dog with buzzing audio, then a car scene with no audio). Real Claude CLI calls
  returned accurate boxes and labels in about 6–8 s per step. I accepted a suggestion, used “Next keyframe”
  with auto-suggest, drew a manual box, built segments (verdict ok), proposed and accepted a propagated
  segment (it stopped at the shot change), split a segment on the timeline, played back with overlays,
  paused to set the time, and trained the scorer (4 examples).

## Did the design remind me of a published system?

Not a specific one that I could name with confidence. The structure (video → frames + audio,
detector → label assignment → confidence scoring → threshold → human accepts or draws boxes →
interpolation into tracks/segments → timeline and playback editing → retraining from human labels) is
the generic shape of model-assisted video annotation tools. Examples are CVAT-style interpolation
with auto-annotation, VIA/ELAN-style timeline segment editing, and active-learning loops where human
labels retrain the suggestion model. I did not recall a particular paper whose seven processes match these.

Choices that came from that general background knowledge rather than from the design:
- reading spatial selections as **bounding boxes** and records as **keyframe annotations with track IDs**;
- **linear keyframe interpolation** for process 3's expand and the gap/jump/label-conflict checks for its evaluate;
- **shot-boundary propagation** (frame difference) for process 4's expand;
- a **timeline with lanes per track** and draggable segment edges for process 5, and a playback view
  with overlays plus “set boundary at playhead”/split for process 6;
- treating process 7 as **retraining the confidence model** from accepted/rejected suggestions
  (an active-learning-style loop), and building it as score calibration;
- the default label schema built around “person speaking / silent”. I chose it to give audio a reason to
  reach the labeller (model_2), which is a common audio-visual annotation task (active-speaker labelling).
