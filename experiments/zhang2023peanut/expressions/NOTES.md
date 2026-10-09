# NOTES — decisions the design did not determine

The design gives only seven expressions: no goal, no description, no process names or descriptions, no
representation descriptions, no references, no images. Everything below was my choice.

## Interpretation

- **What the system is for.** From identifiers (`sounding_boxes`, `sound_predictions`, `sound_scores`,
  `grounding_parameters`, `keyframe_annotations`) I read it as a tool for annotating the visible source of the sound
  in each video frame: a box plus a sound class per frame.
- **How the processes connect.** Processes 1 and 2 are the two ways to annotate a keyframe (accept a model proposal or
  draw by hand). Process 3 runs after every keyframe save. Process 4 is a step-through mode. Processes 5 and 6 are two
  review/editing views. Process 7 is a training button. All of them are tabs or panels of one page and share one
  annotation state.
- **Process triggers** (no descriptions given): P1 runs on the "Detect sound sources" button, with "Regenerate" after
  it. P2 runs from the "Annotate manually" panel at any time. P3 runs automatically after every keyframe save and when a
  saved project loads. P4 runs from "Track to next frame", and "Confirm & continue" proposes the frame after that, so it
  loops until the user rejects, stops, or reaches the last frame. P7 runs only on the "Train" button.
- **Representation contents** (none were described):
  - `frame_annotation`: `{frame, time, box|null, sound, object_type, source, candidates?}`. Boxes are normalised
    `{x,y,w,h}`. `source` is one of model / manual / interpolated / tracked / confirmed / edited.
  - `object_types`: a fixed 37-value list (`OBJECT_TYPES`). `sound_predictions`, `chosen_sound` and `manual_sound` use
    a fixed 35-value list (`SOUND_CLASSES`), including `none`. Both lists are enforced in code after every model call:
    unknown values map to `other`.
  - `audio_clip`: a 1 s mono window centred on each frame's time.
  - `annotation_consistency`: `consistent | inconsistent`, plus a list of the disagreeing keyframes.
  - `next_keyframe`, `selected_frame`: frame indices.
  - `confirmation`: confirmed / rejected (buttons). A rejection adds nothing.
  - `grounding_parameters`: weights and bias of a logistic calibration over 4 features, plus training statistics.
- **`chosen_sound` options** are limited to the values in `sound_predictions` (the design selects it from that
  collection). The default is the chosen box's own prediction. `manual_sound` offers the full vocabulary.
- **P3 `tool expand` (first)**: leave-one-out interpolation. Each inner keyframe is predicted from the other keyframes.
  **`tool evaluate`**: a keyframe is inconsistent if the predicted sound differs or IoU < 0.5. **`tool select`**: the
  midpoint of the largest unannotated gap. Gaps whose ends disagree count ×2, and gaps next to inconsistent keyframes
  count ×1.5. **Second `tool expand`**: linear box interpolation between keyframes that share a sound, otherwise the
  nearest keyframe; frames before the first or after the last keyframe repeat the nearest keyframe. Frames whose audio
  clip is silent (RMS < 0.008) get sound `none`. Frames a human confirmed or edited are never overwritten.
- **P4 `tool expand`**: block-matching (sum of absolute differences) tracking of the box on 160-px grayscale frames.
  The box keeps its size and sound, and becomes `none` if the next clip is silent.
- **P6 "annotated video"**: the original video plays with a canvas overlay drawn from the annotation of the frame
  currently playing. No video file is rendered (no ffmpeg on the machine).
- **Versions of `frame_annotations`**: a counter and an undo stack (last 50 states). Earlier rounds are not
  compared side by side.

## Models

- **Provider:** `callModel()` in `lib/llm.mjs` spawns `claude -p <prompt> --output-format json --json-schema <schema>
  --append-system-prompt <role> --tools Read` with `CLAUDECODE` removed from the environment, in a temporary directory
  holding the images. It reads `structured_output`, or falls back to the first JSON object in `result`. `CLAUDE_MODEL`
  sets the model, and the timeout is 240 s by default.
- **Audio for the model:** Claude cannot listen to audio, so model_2 and model_3 get a rendered spectrogram (0–8 kHz,
  magma-like colours, PNG) plus numeric features (loudness, spectral centroid, band energy ratios, zero-crossing rate,
  silent flag). This is the biggest compromise. A real system would use an audio classifier or an audio-visual network.
- **model_1 extract:** the prompt asks for up to 8 objects that could produce sound, each with an `object_type` enum
  and a normalised box. Boxes are clamped, degenerate ones are dropped, and the vocabulary is enforced.
- **model_2 assign:** sees the frame with numbered coloured boxes drawn on it, the spectrogram, the features and the
  candidate list. It returns one sound class per id; missing ids map to `other`.
- **model_3 evaluate:** same inputs plus the sound predictions. It returns a raw probability per id. The final score is
  `sigmoid(w · [logit(raw), box_area, centeredness, loudness] + b)`. The defaults `w=[1,0,0,0], b=0` leave the raw
  score unchanged.
- **model_3 train:** model_3 is "Claude scorer + learned calibration". A CLI model cannot be fine-tuned, so training
  fits the logistic calibration by gradient descent with L2 regularisation. In each keyframe, the candidate with
  IoU ≥ 0.5 against the chosen box is a positive example and the other candidates are negatives. The candidates'
  features are stored on the keyframe annotation when it is saved, so training needs no new model call. This is the one
  model step not implemented as a Claude call.
- **Validation of generative outputs:** JSON schema on the CLI call, then the code checks again (enums, box clamping,
  one output per candidate). The human reviews before anything is committed: model output only enters
  `keyframe_annotations` when the user clicks a box and saves.
- **Sounding threshold:** 0.5 by default, adjustable with a slider. Showing an empty list (pointing to manual mode) was
  preferred to forcing a top-1 box.

## Stack, data, layout

- No-dependency Node `http` server and plain ES modules in the browser (empty repo, no ffmpeg, nothing to install).
  Video frames are decoded with `<video>` + canvas, and audio with `AudioContext.decodeAudioData`. The default sampling
  is 2 fps (options 1/2/4/8), at most 300 frames, 640 px JPEGs.
- Persistence: annotations are saved per video (name + size + fps) to `data/projects/*.json` 400 ms after each change
  (debounced), and restored when the same video is reloaded. Frames are re-extracted on reload. There is a JSON export
  button. Grounding parameters are stored globally in `data/grounding_parameters.json`.
- Layout: a header with the load button and status. Four tabs: Annotate keyframes / Frame grid / Annotated video /
  Grounding model. A colour-coded timeline (keyframe, propagated, confirmed/edited, no sound, plus an orange marker for
  the suggested next keyframe) sits above all tabs. The Annotate tab has a large frame canvas with spectrogram and
  features below it, and a right column with numbered panels 1–4 matching processes 1–4. The Grid and Player tabs share
  one editor (drag to redraw, sound menu, "Mark as no sound", Undo).
- Styling: a light neutral theme with system fonts and blue/green/orange status colours. Candidate boxes use an
  8-colour palette with numbered labels.
- Tests: `node --test` unit tests for every tool step and the training. `test/e2e.mjs` is a Playwright walkthrough that
  generates a video with a moving dog emoji, a car emoji, bark bursts and engine hum. In that walkthrough every process
  ran with real model calls (model_1 found 2 objects, model_2/3 returned predictions and scores, and training produced
  version 1 of the parameters).

## Did the design remind me of a published system?

Yes, in general. The pipeline is object proposals → per-object sound tagging → audio-visual grounding score →
annotator picks the sounding box, with keyframe propagation, a next-keyframe suggestion and retraining the grounding
model on the annotations. That is the pattern of **audio-visual sound-source localisation and annotation work**: models
in the line of "Objects that Sound" / Sound-of-Pixels / AVSBench-style sounding-object segmentation, and interactive
video-annotation tools such as VATIC/CVAT-style keyframe interpolation with active selection of the next keyframe. I do
not recognise the exact published system and did not look it up.

Choices that came from this background knowledge rather than from the design:
- reading the whole design as sounding-object box annotation, and the `model_3` name as an "audio-visual grounding"
  model;
- linear box interpolation between keyframes and choosing the next keyframe from the largest or most uncertain gap
  (standard in video-annotation tools);
- block-matching tracking for the step-through mode;
- treating training as learning from chosen vs. non-chosen candidate boxes (positive and negative regions, as in
  sound-source localisation training);
- the sound vocabulary, a hand-picked AudioSet-like list, and the spectrogram as the way to show audio.
