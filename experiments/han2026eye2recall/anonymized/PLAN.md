# PLAN — implementing "System X" from design.json

The design has structure only: no goal, no descriptions, no representation texts, no references, no images.
Every representation's contents are therefore inferred from its role/medium and its position in the flow.
Default taken for every open choice (the experiment says: do not wait for confirmation).

## Interpretation

An image collection with spatial annotations trains a lightweight region detector (process 1).
For one selected image the detector highlights regions of interest and renders an overlay.
A voice tutor (process 2) then talks to the learner about the image + overlay: it introduces the image,
asks a question, listens to the spoken answer, transcribes it, keeps a dialogue transcript, and loops
(feedback + next question) until the learner ends the round. Process 3 summarises the session from the
transcript, speaks the summary, and selects the next image to study from the collection, which feeds
back into process 1 (re-run detection on that image).

Demo content: a procedurally generated "leaf spot" dataset (synthetic leaves with lesion spots; first
half annotated with boxes). Users can also upload their own images and draw boxes.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | `CollectionImage[]` (artifact visual)* | image collection (name, dataURL, size) | `src/state/types.ts`, `src/App.tsx` |
| r2 | `Annotation[]` (artifact spatial) | rectangles drawn on images marking regions of interest | `types.ts`, `AnnotationCanvas.tsx` |
| r3 | `PatchFeature[]` (artifact record)* | per-patch feature vectors + label (inside annotation or not) for annotated images | `src/tools/features.ts` |
| r4 | `DetectorModel` (artifact record) | logistic-regression weights, normalisation, train accuracy | `src/tools/train.ts` |
| r5 | `CollectionImage` (artifact visual) | the image currently studied | `App.tsx` |
| r6 | `PatchFeature[]` (artifact record)* | patch features of r5 | `features.ts` |
| r7 | `RegionSelection[]` (selection spatial)* | detected regions: bbox, mean score, area | `src/tools/detect.ts` |
| r8 | overlay (artifact visual) | PNG of r5 with heat map + numbered boxes | `src/tools/overlay.ts` |
| r9, r12, r18, r21 | `PromptRecord` (instruction record) | task + image record + regions (+ transcript) | `src/tools/compose.ts` |
| r10 | text | spoken introduction of image and regions | `TutorPanel.tsx` |
| r11, r14, r20, r23 | audio | synthesized speech (WAV) | `server/tts.ts` |
| r13 | text | first question to learner | |
| r15 | audio | learner's recorded spoken answer (versions r15_1, r15_2, … kept) | `useRecorder.ts` |
| r16 | text | transcript of r15 (versions kept) | `useSpeechRecognition.ts` |
| r17 | `Turn[]` text | dialogue transcript (tutor & learner turns) | `compose.ts` |
| r19 | text | feedback on the answer + next question | |
| r22 | text (+ JSON pick) | session summary and recommended next image | |
| r24 | `CollectionImage` | next image selected from r1 | `compose.ts:selectNextImage` |

## Transformations

| process | step | implementation |
|---|---|---|
| 1 | tool_1 extract (r1+r2→r3*) | `extractTrainingFeatures` in `src/tools/features.ts` |
| 1 | tool_1 train (r3*→r4) | `trainDetector` in `src/tools/train.ts` |
| 1 | tool_2 select (r1→r5) | `selectStudyImage` in `src/tools/select.ts` (r24 if present, else first unstudied unannotated image) |
| 1 | tool_1 extract (r5+r4→r6*) | `extractImageFeatures` (scored with r4) |
| 1 | tool_2 extract (r6*→r7*) | `extractRegions` in `src/tools/detect.ts` (threshold + connected components) |
| 1 | tool_2 translate (r7*+r5→r8) | `renderOverlay` in `src/tools/overlay.ts` |
| 2 | tool_2 compose →r9 | `composeIntroPrompt` |
| 2 | model_1 generate~ →r10 | `POST /api/generate` → `callModel` (Claude CLI) in `server/model.ts`, role `tutor` |
| 2 | model_2 translate →r11 | `POST /api/tts` → `synthesizeSpeech` (`say`+`afconvert`) in `server/tts.ts` |
| 2 | tool_2 compose →r12 | `composeQuestionPrompt` |
| 2 | model_1 generate~ →r13 | `/api/generate` |
| 2 | model_2 translate →r14 | `/api/tts` |
| 2 | human generate →r15 | record button (MediaRecorder) |
| 2 | model_3 translate →r16 | browser speech recognition (Web Speech API), editable before sending |
| 2 | tool_2 compose →r17 | `appendTurns` |
| 2 | tool_2 compose →r18 | `composeFollowUpPrompt` |
| 2 | model_1 generate~ →r19, model_2 →r20, human →r15_2, model_3 →r16_2, compose →r17 | loop controls; ends when the learner presses "End round" |
| 3 | tool_2 compose →r21 | `composeSummaryPrompt` |
| 3 | model_1 generate~ →r22 | `/api/generate` (JSON: summary + nextImageId) |
| 3 | model_2 translate →r23 | `/api/tts` |
| 3 | tool_2 select →r24 | `selectNextImage` (validates id against r1, fallback deterministic) |
| 3→1 | | "Study next image" re-runs process 1 with r24 as the selection |

## Open choices (defaults taken)

- Stack: Vite + React + TypeScript frontend, Express backend (tsx). No database; state in memory.
- Model provider: Claude Code CLI (`claude -p --output-format json`, CLAUDECODE removed) behind `callModel`.
- TTS (model_2): macOS `say` → WAV; browser `speechSynthesis` fallback if the server cannot synthesize.
- STT (model_3): browser Web Speech API; transcript always editable / typeable as fallback.
- Detector: patch features (colour/texture) + logistic regression, all in browser.
- Layout: three columns — collection & annotation | image + overlay | tutor conversation.
