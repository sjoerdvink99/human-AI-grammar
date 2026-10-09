# NOTES — decisions the design did not determine

The design gives only the nine expressions. It has no goal, no descriptions (system or per-process), no
representation descriptions, no references and no images. Everything below was my choice.

## Overall interpretation

- **What the system is for.** From the identifiers (`robot_images`, `voice_configs`, `speaker_embeddings`,
  `slider_choices`, tags, `literature_labels`, ratings, `perceptual_factors`, voice candidates), I read it
  as a research tool that creates voices that fit robots' appearance and studies how robots and voices are
  perceived.
- **How the processes fit together.** One single-page app with one tab per process, numbered 1–9 in
  design order. Processes share state through one server-side store, so the connections listed by
  `design` (e.g. 2→4 via `image_tags_1`, 5→7 via `image_ratings_1`) are reads of the same stored data.
- **Triggers.** No process has a description, so every process starts when a person opens its tab.
  There is no automatic chaining, scheduling or completion criterion.
- **Users.** No accounts. A free-text "Participant ID" in the header (kept in localStorage) attributes
  slider choices, tags, feedback and ratings. Researcher and participant functions are not separated.

## Representations (contents inferred)

| identifier | what I made it |
| --- | --- |
| robot_images | 12 procedurally generated SVG robots (`server/robots.js`), ranging from machine-like to human-like, plus image upload. The design names no image source. |
| sentences | 3 default English test sentences, editable. The rounds of the slider loop cycle through them. |
| voice_configs | `{id, robot_id, params, round, history[], voice}`. `params` are 6 interpretable dimensions in [-1, 1]: pitch, intonation, speaking rate, vocal size, brightness, robotic quality. A robot can have several configs ("voices"). |
| speaker_embeddings | 8 numbers: f0, f0 range, tempo, vocal tract, spectral tilt, synthetic quality, arousal, expressivity. They are derived deterministically from the params, and each dimension has a documented meaning so the language model can read them. |
| speech | a WAV per embedding, rendered from a model-written utterance plan. |
| voices | speech after DSP. Within a round, the 7 slider candidates. Afterwards, the `voices` collection is the latest chosen voice of each config. Processes 3 and 6 use that collection. |
| slider_choices | `{robot_id, config_id, dimension, value, round, participant}`. |
| image_tags / voice_tags | a tag object holds text, its creator, endorsements (the same tag added again by others), 1–5 fit ratings, flags, and an active/removed status. `_1` vs `_2` is the tag set before and after the participant's step-3 additions. |
| tag_feedback | `{tag_id, participant, rating?, flag?}`. |
| literature_labels | an editable default list of 24 robot-perception adjectives (humanlike, machinelike, warm, competent, …). I chose them; there is no citation. |
| attributes | a list of at least 2 strings chosen from the three sources. |
| *_ratings_raw | a long table: participant, item, attribute, value 1–7. |
| *_ratings | an item × attribute table of means, with n and SD. Each participant's latest rating counts once. Exportable as CSV. |
| perceptual_factors | principal components of the attribute correlation matrix over robots, varimax-rotated. The number of factors defaults to the Kaiser criterion (eigenvalue > 1), capped at 3, and can be overridden. Output: loadings, eigenvalues, item scores, and auto-generated names (the top two loading attributes). |
| selected_robot | client-side selection of a gallery tile. |
| visual_similarities | cosine similarity of mean-centred image features: an 8×8 RGB thumbnail plus a 27-bin colour histogram, computed in the browser on a canvas and cached on the server. |
| target_profile | one slider per factor, spanning the observed score range. The slider ends are labelled with attributes loading above \|0.4\|. |
| profile_similarities | 1 / (1 + Euclidean distance) between the target and the factor scores of the robot each voice was made for. |

## The model step (`[model translate]~`)

- **Constraint.** No audio model is available, and every model step had to go through the Claude Code CLI.
  So the model is the TTS acoustic front-end: given the speaker embeddings, a legend of what each
  dimension means, the sentence and the list of installed timbres, it returns one JSON *utterance plan*
  per embedding. A plan has a base timbre (a macOS `say` voice), a base pitch, a speaking rate, and
  segments, each with a pitch offset (the intonation contour), emphasis and a pause. The plan is rendered
  by macOS `say` with embedded `[[pbas]]`, `[[rate]]`, `[[emph]]` and `[[slnc]]` commands, which acts as
  the vocoder inside the same step.
- **Pitch modulation.** I tested `say` and found that `[[pmod]]` is ignored by every installed voice, so
  intonation is expressed only through per-segment `pbas` offsets. With this, the model produced
  monotone-to-lively contours that track the slider.
- **Batching and caching.** One model call per slider round covers all 7 positions, to keep latency
  around 15–25 s. The prompt asks the model to keep the timbre constant across neighbouring positions so
  the slider sounds gradual. Speech and voice files are cached by content hash.
- **Validation.** The timbre must be in the installed set. Numeric fields are clamped. The segments must
  reproduce the sentence word for word, or the plan is rejected. The array must have exactly one plan per
  embedding. An invalid reply triggers one automatic retry, then a visible error with a "Try again"
  button. "↻ Regenerate voices" re-runs the step. The plan and embedding for each slider position are
  shown in a "Model output" disclosure.
- **Provider.** `callModel({system, prompt})` in `server/model.js` is the only provider boundary. It
  runs `claude -p --output-format json --tools "" [--system-prompt …]` with `CLAUDECODE` deleted from the
  environment and the prompt on stdin. `extractJson()` handles code fences and surrounding prose.

## Tool steps

- **tool_1 modify (DSP, pure JS).** Vocal size is a resample (it changes formants, pitch and duration
  together). Brightness is a one-pole low-pass or a first-difference high boost. Robotic quality is
  ring modulation (55–125 Hz carrier) mixed with a short comb filter. The result is peak-normalised.
- **tool_2 compose (slider).** The chosen value replaces the round's dimension in the config. The round
  counter advances. The previous params and voice are pushed to history, and any earlier round can be
  reverted to from the UI. The dimension explored is `round mod 6`, and slider positions are 7 evenly
  spaced values in [-1, 1]. The loop has no stopping rule; the person stops when satisfied.
- **tool_2 modify (tags).** Tags are normalised (lower case, punctuation removed). A duplicate tag counts
  as an endorsement. Participants cannot rate or flag their own tags. A tag is removed when 2
  participants flag it, or when its mean rating is below 2 after 3 or more ratings.
- **tool_3.** Hand-written Jacobi eigendecomposition, varimax rotation, and regression-style factor
  scores (Z·L·(LᵀL)⁻¹). Factors with negative loading direction are flipped so the largest loading is
  positive. Process 7 uses image ratings only, exactly as the design states. Voice ratings
  (process 6) feed nothing downstream because the design connects them to nothing.

## Interaction and layout

- Header with the app name and the participant ID. Tabs numbered by process.
- **P1:** robot gallery on the left with a voice-count badge. On the right: the large robot image, chips
  for its voices, "+ New voice", parameter bars with the current round's dimension highlighted, the
  "Generate" button (with a spinner and an expected-time hint), and a discrete range slider. Releasing
  the slider auto-plays that position's voice. Then "Choose this position", regenerate, and a history
  table with play and revert buttons for each round. Sentences and image upload sit in collapsible
  panels.
- **P2/P3:** a three-step wizard. Step 1: your tags, entered as chips (Enter or comma). Step 2: rate
  others' active tags with 1–5 stars or "doesn't fit". This step is skipped if there are none. Step 3:
  add more tags. Then the merged tag table and "Next item". Others' tags are hidden before step 1 to
  avoid priming. A tag summary is available in a collapsed "researcher view". Voices are tagged without
  showing their robot.
- **P4:** three columns of toggle chips (robot tags with support counts, voice tags, literature labels
  with an inline editor) and a "Selected" tray.
- **P5/P6:** one item at a time. Items are shuffled per participant and attributes per item. Each
  attribute has a 7-point button row ("not at all ↔ extremely"), and "Submit & next" is enabled only
  when every attribute is answered. A progress bar is shown. Below is the aggregated table as a blue
  heat map with n and SD in the tooltip, plus a CSV link.
- **P7:** a scree bar chart, a loadings table (blue for positive, red for negative), and a scatter plot
  of robot thumbnails in F1 × F2 (hand-rolled SVG, no chart library).
- **P8/P9:** a candidate table with the robot the voice was made for, a similarity bar and value, an
  audio player and the settings. The top 6 candidates are shown.
- **Styling:** system font, neutral greys, one blue accent, cards with 10 px radius, no CSS framework.

## Stack and data

- Node 20 + Express 4 (the only dependency). Plain ES-module frontend with no build step and a tiny
  `h()` DOM helper. Persistence is a single JSON file with debounced atomic writes, plus files for audio
  and images. Tests use `node:test`.
- `scripts/walkthrough.mjs` drives all nine processes through the HTTP API with simulated participants.
  It is a dev tool, not part of the design.
- **Verified:** `npm test` passes all 9 tests. The walkthrough ran every process end to end with real
  model calls (about 15–25 s per slider round). Every tab renders in headless Chromium.
  **Not verified:** playback by ear in a real browser, and uploads of non-SVG robot images.

## Did the design remind me of a published system?

Yes. The combination of robot images, slider-based voice creation over speaker embeddings, open-ended
tagging with peer evaluation of tags, attributes chosen from crowd tags plus literature labels, ratings,
factor analysis, and matching voices to new robots by appearance or by a perceptual profile strongly
reminded me of **"Giving Robots a Voice: Human-in-the-Loop Voice Creation and Open-Ended Labeling"
(van Rijn et al., CHI 2024)**. As I recall it, that work combines Gibbs Sampling with People (GSP) for
slider-based voice creation per robot image with STEP-Tag for open-ended labelling, building on a robot
image database (ABOT). I did not look it up; this comes from memory and may be inaccurate.

Choices that came from that recollection rather than from the design:

- Reading the whole system as robot-voice creation for robot pictures. The identifiers suggest it, but
  my confidence came from recognising the system.
- Process 1 as a **GSP-style chain**: each round varies one dimension along a slider, holding the others
  fixed, and the chosen value is written back. Dimensions cycle across rounds, and the loop continues
  across participants on the same config.
- Processes 2/3 as a **STEP-Tag-style** sequence (tag → rate/flag others' tags → add more), and the
  rule that flagged or badly rated tags drop out.
- Treating `literature_labels` as established perception adjectives, and having the researcher pick
  attributes from tags plus that list.
- Using factor analysis (rather than, say, clustering) for `perceptual_factors`, and matching voices
  for new robots through the robots they were made for (by visual similarity, or by position in factor
  space).

Choices that are mine and, as far as I know, differ from that work:

- Interpretable slider parameters instead of sliders over a learned speaker-embedding space.
- An LLM-planned utterance rendered by macOS `say` plus DSP, instead of a neural multi-speaker TTS.
- Procedural SVG robots instead of a photo database.
- Pixel and colour-histogram image features for visual similarity.
