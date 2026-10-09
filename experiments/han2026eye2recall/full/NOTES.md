# NOTES — decisions the design did not determine

The design fixed the three processes, the actors (glasses eye tracker, Python gaze/dialogue program,
VLM, TTS, ASR), the representations and their order, and the two-turn limit per photograph.
Everything below was my choice.

## Stack and libraries
- **Backend**: Python + FastAPI + uvicorn, numpy, Pillow. I picked Python because tool_2 is described as
  "Python-based". **Frontend**: one static page in plain HTML/CSS/ES modules, with no framework and no build step.
- **State**: in-memory sessions on the server. Each session is also written to `sessions/<id>/session.json`
  along with its heatmaps, TTS WAVs and recorded speech. There is no database.
- **Tests**: pytest (gaze mapping, ROI extraction, and the full API loop with a mock model). There is also an optional
  Playwright browser walkthrough (`scripts/e2e_walkthrough.py`).

## Actors / providers
- **model_1 (VLM)** is the local `claude -p --output-format json` CLI, run with `CLAUDECODE` removed from the environment.
  Images go in as file paths: the CLI is given `--allowedTools Read --add-dir <dir>` and told to Read them. It sits behind
  `server/llm.py: complete(prompt, images)`, and `LLM_PROVIDER=mock` swaps in an offline provider.
- **model_2 (TTS)** is macOS `say` writing a 22 kHz WAV, at 165 wpm (a little slower than the default) for older
  listeners. If that is unavailable, the browser falls back to `speechSynthesis` at rate 0.9.
- **model_3 (ASR)** is the browser Web Speech API (continuous, with interim results). The raw audio is recorded separately
  with MediaRecorder and kept as `user_speech`. If there is no recognizer or no text comes back, the participant
  can type the answer instead. In Chrome, this ASR sends audio to the browser vendor's cloud service.
- **tool_1 (eye tracker)**: no hardware was available. I wrote a `SimulatedTracker` that turns the mouse pointer into
  *distorted, noisy raw eye coordinates*, using a fixed quadratic distortion plus noise at 60 Hz. Calibration therefore really
  has to recover the mapping. A real tracker plugs in through `start/stop/onRaw`.

## Gaze processing (tool_1 train, tool_2 extract/translate)
- **Calibration target**: a ringed amber dot. It pauses for 500 ms at each of 9 points (centre, 4 corners,
  4 edge midpoints) and moves between them over 1100 ms with ease-in-out, for about 16 s in total. The first 800 ms are discarded.
  Each eye sample is paired with the dot position 150 ms earlier to allow for pursuit lag.
- **Recalibration** happens before *every* photograph. Process 1 starts again from `calibration_target` after process 3,
  and I implemented that literally.
- **gaze_mapping**: a second-order polynomial least-squares regression (6 terms per axis) from raw eye coordinates
  to normalized screen coordinates. Its RMSE is stored and shown in the researcher view.
- **gaze_samples** are stored in coordinates normalized to the photo box (0–1). Samples off the photo are kept but
  ignored by the density step.
- **Viewing time** is 20 s by default (10/20/30/45 can be chosen on the start screen). A thin progress bar runs under the photo.
- **rois**: gaze density on a 64×64 grid with a Gaussian kernel (σ = 0.04 of the photo). The algorithm greedily picks up to 3 peaks
  (stopping below 15% of the maximum). Each ROI is the bounding box of the connected area above 50% of its peak, and
  the surrounding hill (down to 10%) is suppressed so the next pick is a new region. `weight` is the share of
  samples inside the box.
- **heatmap**: the photo overlaid with a blue→green→yellow→red colormap, with alpha proportional to density, plus white
  numbered ROI boxes (1 = most attention). The numbers are referred to in the prompts.

## Dialogue (tool_2 compose, model_1 generate)
- **Prompt records** (`PromptRecord`: task, instructions[], images[], dialogue?, max_words) are rendered to text
  together with a shared persona: a warm, patient partner who uses plain short sentences, no markdown or lists, and does not claim
  certainty about who or where the photo shows.
- **summary_prompt** (photo + heatmap): introduce the scene in 2–3 sentences and gently mention the most-looked-at
  part, without asking a question. Max 70 words.
- **question_prompt** (photo + heatmap): name the detail in box 1 and ask one open, personal question. Max 40 words.
- **followup_prompt** (dialogue + photo + heatmap): acknowledge something specific the participant said. If the
  answer was thin, reassure them and offer an easier angle, possibly another looked-at region. Then ask one question. Max 50 words.
- **closing_prompt** (dialogue + photo): summarize what was shared in the participant's own terms, thank them,
  and announce the next photo, with no question. Max 60 words. Following the design's state, the heatmap is not sent here.
- **Validation of `~` outputs**: markdown and speaker prefixes are stripped. Output must be non-empty and ≤1.5× the word
  limit. Questions must end with "?", and summary and closing must not contain "?". If validation fails, the step is retried once
  with the rejection reason. If it still fails, the UI shows the error with a "Try again" button that regenerates.
- **dialogue contents**: in the design, the `dialogue` compose step's preceding state holds only `user_text`, but
  `dialogue` is described as "the conversation so far". So the server remembers the last facilitator utterance
  (question or reply) and adds it to the dialogue together with the participant's transcript.
  The result is {speaker: Facilitator|Participant, text, audio?}.
- **Two-turn limit**: `MAX_TURNS = 2` participant answers per photo, enforced on the server (a third answer returns 409).
- **Turn-taking**: listening starts automatically after the question or reply has been spoken. It ends with a large "I'm finished"
  button or after 4 s of silence once speech has been recognized. A "Repeat the question" button re-speaks the prompt.
- **Advance**: after the closing has been spoken, there is a 1.2 s pause, then the next photo comes up automatically (starting with calibration).
  After the last photo, a thank-you screen is shown.

## Layout and styling
- Full screen with a dark, warm-neutral surround so the sepia photos stand out. The base font is serif at 22 px, larger than usual
  for older adults, and the main action button is large and amber.
- The photo is centered and takes up to 66% of the viewport height. The caption area below it shows status, the spoken text (as subtitles), the
  live transcript, and the controls. The photo shrinks when the controls need space; this fixed a bug found in the
  browser walkthrough.
- The heatmap is shown to the participant as a small inset in the top-right corner labelled "Where you looked", which enlarges on click.
  I chose this because the design keeps `heatmap` in every state of process 2.
- A researcher panel (toggled with the **D** key) shows a live gaze dot, the mapping RMSE, ROIs, the heatmap, prompt records and the dialogue.
- The start screen lets the user choose the speech language (en/nl/de) and the viewing time.

## Content
- No real historical photographs could be bundled, so `scripts/make_sample_photos.py` draws 4 sepia placeholder
  scenes: a street with a tram and bakery, a beach with beach chairs, a 1950s kitchen, and a school class photo. They are listed in
  `photos/manifest.json` in a fixed order.

## Verification performed
- `pytest`: 3 tests pass (mapping recovers the simulated distortion with RMSE < 0.01, ROIs find fixation clusters,
  and the full API loop over all 4 photos ends with `finished`).
- One real run used the Claude CLI and `say` on the street photo, from calibration through closing and advance. The VLM correctly
  named the tram windows inside ROI 1 and referred back to the participant's answers.
- A headless Chromium walkthrough (mock model) covered two photos: calibration → viewing → heatmap → summary → question →
  answer → follow-up → answer → closing → next calibration. In headless mode speech recognition returned nothing, so the
  typed-answer fallback was exercised. Real spoken input was **not** tested.

## Did the design remind me of a specific published system?
I did not recognize this design as any specific published system I know. It sits in a familiar research area,
LLM- or robot-supported reminiscence for older adults using photographs, and eye tracking for attention.
But I cannot name a paper that combines glasses-based eye tracking, gaze heatmaps fed to a VLM, and a fixed two-turn
spoken dialogue per photo, so none of my choices came from knowledge of a particular system. These choices come from general domain
knowledge rather than from the design:
- 9-point calibration with a second-order polynomial gaze mapping and allowance for smooth-pursuit lag (standard practice for
  video-based eye trackers).
- Gaussian-kernel gaze density for heatmaps and ROIs (standard eye-tracking analysis).
- Reminiscence-therapy conventions in the prompts: open, person-centred questions; reassurance when the participant cannot
  remember; not asserting facts about the photo's people or places; slower speech rate and large text for older adults.
