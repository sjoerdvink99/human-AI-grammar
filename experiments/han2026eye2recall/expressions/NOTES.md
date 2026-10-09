# NOTES — decisions the design left open

`design.json` gives only the three process expressions. It has no goal, description, representation
descriptions, references or images. Everything below is my own choice.

## Interpretation and application structure

- **What the system is for.** I read it as a gaze-driven photo conversation. The webcam tracks where the
  user looks at a photo, and a voice assistant then talks with them about it. The design never says
  this; I inferred it from `calibration_target`, `gaze_mapping`, `rois`, `heatmap` and the speech steps.
- **How the processes connect.** One app runs them in a cycle: setup → calibration → viewing (process 1)
  → conversation (process 2) → closing (process 3) → next photo (process 1 again) → … → end screen.
- **Re-entering process 1.** Process 1 starts again after process 3 but keeps the existing `gaze_mapping`,
  so there is no new calibration for each photo. A "Recalibrate first" button is offered before each
  viewing.
- **Where `photos_1` comes from.** The user uploads photos (file picker or drag-and-drop) on a setup
  screen. Photos are downscaled to 1600 px JPEG and kept in browser memory only. Nothing is persisted.
- **When the loop stops.** Process 2 ends after a set number of user answers (default 3, configurable),
  or earlier when the user presses "Finish this photo →".
- **What triggers viewing.** Viewing starts on its own after a 3-second get-ready countdown and lasts a
  fixed time (default 10 s, configurable).
- **End of the session.** When every photo has been discussed, an end screen shows each photo's heatmap
  and its transcript. This keeps earlier rounds available.
- **Prompts built only from the preceding state.** I followed the design strictly here:
  - The question prompt gets photo + heatmap only. It does not see the summary.
  - The follow-up prompt gets dialogue + photo + heatmap.
  - The closing prompt gets dialogue + photo, with no heatmap.
- **Two model calls at once.** Because the question prompt does not depend on the summary, the two
  generations run in parallel to cut waiting time. They are still spoken in design order.
- **What `dialogue_1` contains.** It holds the whole spoken transcript: the summary, question, replies
  and the user's answers. A strict reading would have it composed from `user_text` alone. I included
  the assistant turns because a dialogue without them is meaningless to the follow-up prompt.
- **`rois_1` has no consumer.** Nothing later in the design uses it. It is shown as numbered boxes over
  the photo (with share of looking time), and the overlay can be toggled.

## Models and tools

- **model_1 (generate).** Runs on the Claude Code CLI:
  - Command: `claude -p --output-format json --allowedTools Read --add-dir <tmpdir>`, with `CLAUDECODE`
    removed from the environment and the prompt sent on stdin.
  - Images: the photo and heatmap are written to a temporary directory, and the prompt tells the model
    to Read them.
  - Swapping providers: `callModel()` in `server/model.ts` is the only place to change. A `mock`
    provider is included.
- **model_2 (TTS) and model_3 (STT).** These use the browser's Web Speech API (`speechSynthesis` and
  `SpeechRecognition`), because the Claude CLI cannot produce or understand audio. Each sits behind
  one function in `src/speech.ts`.
  - `user_speech` is also recorded with MediaRecorder and can be replayed in the transcript.
  - If speech recognition is unavailable or returns nothing, the user can type the answer instead.
  - Speech has a safety timeout in case an engine never fires `onend`.
- **Different instance suffixes.** `model_1`, `model_2` and `model_3` are three different components.
  `tool_1` is the gaze tracker and `tool_2` is the app's deterministic logic (selection, ROI extraction,
  heatmap rendering, prompt and dialogue composition).
- **tool_1 (gaze tracker).**
  - Face and iris landmarks come from MediaPipe Face Landmarker (`@mediapipe/tasks-vision`). The wasm
    is served from `node_modules`; the model is fetched from Google's CDN.
  - Feature vector (11 values): iris position along each eye's axis, iris height between the lids
    (plus lid opening), averages of both eyes, nose position, face width, and rough yaw and pitch.
  - `gaze_mapping` is a standardized linear ridge regression (λ = 1e-3), one for x and one for y. It
    is solved in closed form, and the training error is reported back to the user.
  - Calibration uses 9 points (3×3 grid, 10% margin) in a fixed shuffled order. The user clicks each
    dot while looking at it. Features are collected for 1 s after the click, skipping the first 150 ms.
  - Quality labels: good below 6% error, fair below 12%, poor otherwise.
  - Gaze is smoothed with exponential smoothing (α = 0.35), mapped to viewport coordinates, then to
    photo coordinates. Points off the photo are kept but ignored downstream. If fewer than 10 samples
    land on the photo, the user is asked to look again or recalibrate.
  - A mouse fallback feeds pointer coordinates into the same pipeline, so the app works without a camera.
- **ROI extraction.**
  - Fixations are found with a dispersion-threshold method (I-DT): dispersion ≤ 0.06, duration ≥ 100 ms.
  - Fixations are then grouped greedily into clusters within a 0.12 radius, ranked by dwell time.
  - At most 5 regions are kept, each with at least 5% of looking time.
  - Each region's box is padded by 0.03.
- **Heatmap.** Each sample adds a Gaussian (σ = 4% of width), weighted by its time step, on a quarter-
  resolution grid. The colour map runs transparent → blue → green → yellow → red. It is drawn over the
  slightly dimmed photo and exported as a PNG data URL, up to 1024 px. This combined image is
  `heatmap_1`: the user sees it and model_1 receives it.

## Data formats

- **Instruction records** (`PromptRecord`): `{kind, role, task, constraints[], images[{label, description}], dialogue?, output}`.
  The latest record is shown under "Last instruction record" in the chat panel.
- **Dialogue turns**: `{speaker: 'assistant' | 'user', kind, text}`.
- **API**: `POST /api/generate {kind, photo, heatmap?, dialogue?}` returns `{prompt, text, model, ms}`.

## Model prompts

- **Shared role.** "A warm, curious conversation partner… read aloud by a speech synthesizer."
- **Shared rules.** Plain spoken sentences with no markdown. Address the user as "you". Never mention
  eye tracking or heatmaps.
- **Prompt by prompt:**
  - Summary: what the user seemed most drawn to, in 2–3 sentences, at most 60 words, with no question.
  - Question: one open question about the most-looked-at part, inviting a memory, feeling or opinion.
    At most 30 words, ending with "?".
  - Follow-up: acknowledge the latest answer, then ask one new question. At most 50 words, with no
    repeated questions.
  - Closing: thank the user, reflect one thing they shared, say we are moving to the next photo. Two
    sentences, at most 40 words.
- **Output validation.** The server removes wrapping quotes and markdown and checks:
  - the text is not empty;
  - the word count is under a limit for each kind (80, 40, 70 or 60 words);
  - question and follow-up outputs contain a "?".

  If a check fails, the model is called once more with the reason. If it fails again, the UI shows the
  error and a Retry button.

## Layout, styling and interaction

- **Overall look.** Dark, calm theme with a single amber accent. Calibration and viewing are full screen
  with nothing else visible.
- **Conversation view.** The photo sits on the left. It can be toggled between "Where you looked"
  (heatmap) and "Photo", and the region boxes can be switched on and off. The chat panel on the right
  (400 px) contains:
  - speech bubbles, with "▶ replay" on assistant turns and an audio player on spoken answers;
  - a status line (thinking / speaking / listening / transcribing / your turn);
  - a microphone button that is clicked to start and clicked again to stop;
  - a text field as an alternative to speaking;
  - the "Finish this photo →" button.
- **Answering.** Answering is disabled while the assistant speaks, so turns cannot overlap. The
  transcript scrolls to the newest turn automatically.
- **Setup screen.** Photo dropzone with thumbnails, a gaze source switch (webcam or mouse), viewing time,
  answers per photo, and an option to show a gaze dot while viewing (off by default).

## Libraries

React 19, Vite, TypeScript, Express 5, tsx, `@mediapipe/tasks-vision`, vitest and concurrently.

## Verification

- **Automated checks.** `npm run typecheck`, `npm test` (13 tests) and `npm run build` all pass.
- **Headless Chromium walkthrough in mouse mode, using the real Claude CLI.** It covered calibration
  → viewing → ROIs and heatmap → summary → question → typed answer → follow-up reply → second answer →
  closing → next photo → second conversation. The generated summary correctly described the region
  the simulated gaze dwelt on.
- **Webcam mode.** I only checked it with Chrome's fake camera: MediaPipe loads and runs, and correctly
  reports "no face detected". Real eye-tracking accuracy was not tested.
- **Spoken input.** Not tested. The headless browser has no microphone or speech recognition, so only
  the typed fallback was exercised.

## Did the design remind me of a published system?

Not of one specific system I could name with confidence. As a whole it reminded me of research
prototypes that combine eye tracking with an LLM conversation partner. Two kinds came to mind:
gaze-aware reminiscence or photo-talk systems for older adults, and gaze-contingent assistants such as
GazeGPT, which uses where you look to decide what an LLM talks about. The calibration and gaze-mapping
steps also strongly resemble WebGazer (Papoutsaki et al., 2016): click-to-calibrate on a webcam, with
ridge regression from eye features to screen coordinates.

These choices came from that background knowledge rather than from the design:

- **Reminiscence framing** (from the photo-reminiscence associations). This covers:
  - the warm conversation-partner role;
  - questions that invite "a memory, a feeling or an opinion";
  - the closing that thanks the user and reflects what they shared;
  - the slow speech rate (0.95);
  - the calm, low-distraction full-screen viewing.
- **Gaze mapping** (from WebGazer). This covers click-to-calibrate on a 9-point grid with ridge
  regression. I implemented it myself on MediaPipe iris landmarks instead of using WebGazer.
- **ROIs from fixations** (from standard eye-tracking analysis practice). This covers I-DT fixation
  detection followed by clustering, and the usual blue-to-red gaze heatmap colour map.
