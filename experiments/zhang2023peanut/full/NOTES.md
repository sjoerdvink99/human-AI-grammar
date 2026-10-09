# NOTES — decisions the design did not determine

## Stack and infrastructure
- **Stack**: Vite + React 19 + TypeScript frontend, and an Express 5 + TypeScript backend run with `tsx`. The only state management is a single custom hook (`useProjectState`); there is no state library.
- **Model provider**: Claude Code CLI behind one function, `callModel()` (`server/model/provider.ts`). It runs `claude -p … --output-format json --model haiku --allowedTools Read --max-turns 4 --append-system-prompt <role prompt>` with `CLAUDECODE` deleted from the environment. Images reach the model as absolute file paths that it opens with the Read tool. Replies are parsed by taking the first `{…}` block and are then validated in code. Haiku was chosen for latency, about 6–10 s per call. It can be overridden with `MODEL`.
- **Video decoding (tool decompose)** runs in the browser (`<video>` + canvas, WebAudio `decodeAudioData` at 16 kHz), because ffmpeg was not installed. This limits input formats to what the browser can decode. WebM files without a duration header are handled with a seek-to-end trick.
- **Sampling**: 4 fps by default (user-adjustable), at most 240 frames, JPEGs at most 640 px wide. Frame *i* sits at time (i+0.5)/fps.
- **audio_clip**: a 1 s window centred on the frame, not just the frame's own 1/fps slice, because the tagger needs context. Descriptors: RMS, zero-crossing rate, spectral centroid, energy fractions in three bands (<500 Hz, 500–4000 Hz, >4000 Hz), autocorrelation pitch, and onset (energy flux of the frame's own slice). A spectrogram PNG (0–8 kHz, linear, heat colour map) is also rendered.
- **Persistence**: one JSON file per video in `data/<id>/project.json`, with frame JPEGs, spectrogram PNGs, the original video, and `cache.json` holding model outputs per frame (so revisiting a frame does not re-run the models; grounding results are keyed by the grounding-parameter version).
- **Versioning**: `frame_annotations` is stored as a history of versions (the last 50 are kept). That is how `frame_annotations_1 → _2 / _3` is realised, and "Undo" pops a version.

## Model steps (prompts and output formats)
- **model_1 extract**: the system prompt makes the model an object detector that "does not reason about sound". Output: `{"objects":[{"objectType","box":{x,y,w,h} as fractions,"confidence"}]}`, at most 8. Validation clamps boxes, accepts arrays or percentages, and drops degenerate boxes and empty labels.
- **model_2 assign**: Claude cannot hear audio, so the "audio" model gets the spectrogram image plus the numeric descriptors. It also receives the detected object types, because they are in the preceding state; the prompt marks them as context only. Output `{"predictions":[{"sound","probability"}]}`, up to 5. **The vocabulary is enforced in code** (`matchVocabulary`): labels outside the vocabulary are dropped. This is the step with the weakest real-world validity. On the synthetic sample it sometimes ranked "car horn" above "dog barking".
- **model_3 evaluate**: the prompt gets the frame image, the detection list with ids and boxes, the sound predictions, the audio descriptors, and the current grounding parameters. Output `{"scores":[{"id","score","likelySound"}]}`. The final score blends model and parameters: 0.6·model + 0.4·max(pairWeight·p(sound)). That blend is what makes the "training" measurably change scoring.
- **model_3 train**: Claude cannot be fine-tuned. "Training" fits explicit parameters: the model is prompted as a training procedure and returns `pairWeights` (object type → sound → weight in [0,1]) plus a one-sentence domain note. Code guarantees a weight ≥ 0.8 for every labelled pair, drops `unknown` object types, and computes the mean box per sound (`soundRegions`). The result is versioned (`grounding_parameters` v1, v2, …).
- **Training trigger**: the server schedules training 1.5 s after any change to confirmed keyframes. Runs are single-flight: a change during a run queues one more run. The header pill shows the version, the number of keyframes trained on, and "adapting…"; clicking it shows the weights as bars.
- **Generative handling (`~`)**: the design marks no step with `~`, but the models are still LLM calls. They get per-step spinners, a "Regenerate" button (bypasses the cache), error display, and human confirmation before anything is saved. The top suggestion is pre-selected, but nothing is committed without "Save".

## Deterministic tools
- **Tracking (process 3 and 4 tool expand)**: sum-of-absolute-differences template matching on 64×36 grayscale thumbnails, ±6 px search, with a small motion penalty. The box keeps its size. This is a simple tracker; real footage with scale change will drift.
- **Consistency (tool evaluate)**: track from keyframe A to keyframe B and compare with B's label: consistent iff the sound is equal and IoU ≥ 0.5 (silence ↔ silence is consistent).
- **Next keyframe (tool select)**: first frame 0 and the last frame, so every frame lies between keyframes. Then, inside the first inconsistent interval, the frame with the largest audio-visual change (visual mean absolute difference plus band-distribution change plus onset), if that change exceeds 0.03 and 2.5× the interval mean. Otherwise the midpoint (binary search). `null` means every interval is consistent.
- **Interpolation**: linear box interpolation between consistent keyframes; the sound comes from the earlier keyframe. Inconsistent intervals stay unannotated, but their tracked predictions are shown as "predicted (unconfirmed)" on the timeline.
- **Composition priority for frame_annotations**: review edits > keyframes > confirmed next-frame predictions > interpolations. Human work is never overwritten by propagation.
- **Process 4 chaining**: after Accept, the next frame is predicted automatically, until the annotator rejects. Reject switches that frame to keyframe mode for manual annotation. A warning appears when the next clip is near-silent or the audio-visual change is large.
- **Sounding threshold** for tool select: 0.4. Objects below it are hidden behind a "show silent objects" checkbox (dashed, faint).

## Data model
- **One annotation per frame** (one sound ↔ one box), following the representation description. Multiple simultaneous sounding objects per frame are not supported.
- **"silence"** is an extra category with `box: null`, saved with the "Silence" button. It lets the propagation logic tell "the sound stopped" apart from "no label".
- **Sound vocabulary**: 24 everyday types (speech, dog barking, car engine, guitar, …). Sounds typed in manually or in review are appended to the project vocabulary and offered to the tagger from then on.
- **Manual annotations** can carry an optional object type (free text). It is used in training when present.

## Layout and interaction
- Dark UI. The home page has upload and "continue" lists. The workspace header has three tabs: Annotate, Review: thumbnails, Review: playback.
- **Annotate**: a frame slider on top. The frame with box overlays is on the left, with clip playback, the spectrogram, and descriptors below it. The right panel holds, in order: saved annotation, model pipeline status, sound chips, sounding-object list with score bars, the "link sound → source" composer, and the manual-entry drawer. Mode toggle: Keyframe / Next-frame. A purple "Go to suggested keyframe #n" button sits in the toolbar.
- **Timeline** under the annotator: one cell per frame, coloured by annotation source. A thick top edge marks keyframes, a purple ring marks the suggested keyframe, and a green or red bar below marks consistent or inconsistent intervals. A legend is included.
- **Thumbnails**: filter (all / annotated / unannotated / propagated), size slider, Undo, version counter, and an editor panel above the grid.
- **Playback**: native `<video>` with controls (with sound) and the annotation overlay drawn for the frame at `currentTime`, plus frame-step buttons, an "Edit this frame" button, and a coloured frame strip for navigation.
- Keyboard: ←/→ change frame; a / Enter accept and r reject in next-frame mode.
- The user selects an object by clicking its box on the image or in the list. The user specifies a sound by typing with autocomplete, and modifies an annotation by redrawing the box (drag) and editing the sound.

## Libraries
express, multer, react, react-dom, vite, @vitejs/plugin-react, typescript, tsx, vitest, concurrently, playwright (for generating the sample video and the e2e walkthrough only).

## Verification performed
- `npm run typecheck`, `npm run build`, and `npm test` (17 unit tests) all pass.
- `scripts/e2e.mjs` ran all seven processes against the production server with real Claude CLI calls. Every transformation was reached:
  - The models proposed `dog barking` ↔ dog on frame 0.
  - A manual `car engine` box was saved on the last frame.
  - The interval was judged inconsistent and frame 15 was suggested by bisection.
  - Next-frame: two predictions accepted and one rejected.
  - Thumbnail and playback edits each created new versions.
  - The grounding model adapted to v1 with learned weights dog→dog barking 0.9 and dog→car engine 0.05.
- Outputs varied between runs: in one run no detection passed the 0.4 threshold on frame 0, so the e2e script falls back to "show silent objects".

## Did the design remind me of a published system?
Not of one specific system I can name with confidence. The design describes a mixed-initiative tool for annotating sounding objects. It combines detector and audio-tagger suggestions, a grounding model that filters silent objects, keyframe recommendation by change detection plus binary search, interpolation, thumbnail and playback review, and incremental learning. That reads like an HCI paper on audio-visual dataset annotation, but I cannot recall its title or authors, so I did not build from a remembered system. I did not look anything up.

It does remind me of well-known building blocks:
- **Keyframe + interpolation video annotators** such as VATIC and CVAT, which interpolate boxes linearly between user keyframes. My linear interpolation and the coloured frame timeline marking keyframes against interpolated frames come from that general familiarity, not from the design.
- **Audio-visual sound-source localisation research** (for example "The Sound of Pixels" and related grounding models) and AudioSet-style audio taggers. This shaped how I read model_3 as a per-box "is it sounding" score and the everyday AudioSet-like sound vocabulary.
- Recommending the first and last frames before bisecting is my own reading of "binary search" and does not come from a specific system.

Everything else is my own choice, driven by the design text and by the constraint that every model is the Claude CLI: the template-matching tracker, the consistency rule and thresholds, spectrograms as images for audio tagging, prompt-fitted parameters standing in for fine-tuning, the "silence" category, and the versioned history with undo.
