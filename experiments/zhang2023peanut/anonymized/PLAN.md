# PLAN — System X (AI-assisted multimodal video annotation)

The design has no goal, descriptions, representation descriptions, references or images.
Everything below about *what* each identifier contains is inferred from the structure of the
seven processes. Defaults were taken without waiting for confirmation (controlled experiment).

## Interpretation

A video (`r1`, multimodal) is split into sampled frames (`r2*`) and the audio clip around each
frame (`r3*`). On a chosen keyframe, a detector model proposes regions with generic classes, a
second model maps each region into the project's label schema using the picture **and** the audio,
and a third (trainable) model scores the proposals. Confident proposals are shown to the human,
who accepts one (or draws a box manually), producing keyframe annotations (`r14*`). Annotations
are then propagated over time into labelled segments (`r20*`), either in bulk (process 3) or for a
single annotation with human acceptance (process 4). Segments are edited on a timeline (process 5)
or during playback (process 6). Human annotations retrain the scorer (process 7).

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | artifact multimodal | uploaded video file | `client/src/tools/decompose.ts` (File) |
| r2* | artifact visual | sampled frames: `{index, time, url}` JPEGs | `server/src/types.ts` `Frame` |
| r3* | artifact audio | audio clip per frame window: WAV + features (rms, zcr, centroid) | `types.ts` `AudioClip` |
| r4 | artifact visual | the selected keyframe | `currentFrame` in `App.tsx` |
| r5 | artifact audio | the audio clip of that keyframe | `currentClip` |
| r6* | selection spatial | proposed boxes `{x,y,w,h}` normalised 0–1 | `Proposal.box` |
| r7* | label categorical | detector class per box (person, face, vehicle, animal, object, text) | `Proposal.detectorClass` |
| r8* | label categorical | schema label per box (from project label schema) | `Proposal.label` |
| r9* | evaluation numeric | calibrated confidence 0–1 per box | `Proposal.score` |
| r10* | selection spatial | proposals with score ≥ threshold | `suggestions` |
| r11 | selection spatial | the box the human picked | `pick.box` |
| r12 | label categorical | label the human confirmed (from r8 list) | `pick.label` |
| r13 | artifact record | one annotation `{id, trackId, frameIndex, time, box, label, source}` | `Annotation` |
| r14* | artifact record | the keyframe annotation set | `project.annotations` |
| r15 | label categorical | label specified manually | `ManualPanel` |
| r16 | selection spatial | box drawn manually on the frame | `FrameCanvas` draw mode |
| r17* | artifact record | per-frame interpolated annotations per track | `expandTracks()` |
| r18 | evaluation categorical | consistency verdict `ok | warning | conflict` (+ issues) | `checkConsistency()` |
| r19 | selection numeric | time intervals that passed the check | `selectValidIntervals()` |
| r20* | artifact record | segments `{id, trackId, label, start, end, keyframes}` | `project.segments` |
| r21 | artifact record | one proposed segment propagated from r13 (shot/audio boundaries) | `propagateAnnotation()` |
| r22 | evaluation categorical | human verdict `accept | reject` | `ProposalReview` |
| r23 | visual | timeline rendering (thumbnails + segment bars) | `Timeline.tsx` |
| r24 | selection numeric | a time on the timeline / playhead | `selectedTime` |
| r25 | artifact multimodal | playback composed from frames + audio clips with overlays | `Player.tsx` |
| r26 | artifact numeric | model_3 calibration weights per label `{a, b}` | `project.scorer` |

## Transformations

| process | step | actor op | implementation | file |
|---|---|---|---|---|
| 1 | r1→r2*,r3* | tool decompose | browser `<video>`+canvas frames, WebAudio clips | `client/src/tools/decompose.ts` |
| 1 | →r4,r5 | tool select | pick keyframe (current frame index) — frame strip click / next unannotated | `App.tsx` `selectKeyframe` |
| 1 | →r6*,r7* | model_1 extract | `detectRegions()` Claude vision prompt | `server/src/models.ts` |
| 1 | →r8* | model_2 assign | `assignLabels()` Claude prompt with image + audio features | `server/src/models.ts` |
| 1 | →r9* | model_3 evaluate | `scoreProposals()` Claude raw score × learned calibration r26 | `server/src/models.ts` |
| 1 | →r10* | tool select | `filterByThreshold()` | `shared/tools.ts` |
| 1 | →r11,r12 | human select | click a suggested box on the frame, pick label chip | `FrameCanvas.tsx`, `SuggestionPanel.tsx` |
| 1 | →r13 | human compose | "Accept as annotation" (track assignment) | `SuggestionPanel.tsx` |
| 1 | →r14* | tool compose | `addAnnotation()` | `server/src/index.ts` |
| 2 | →r15 | human specify | label menu | `ManualPanel.tsx` |
| 2 | →r16 | human select | drag a box on the frame | `FrameCanvas.tsx` |
| 2 | →r13→r14* | human compose / tool compose | "Add annotation" | same as above |
| 3 | →r17* | tool expand | `expandTracks()` linear interpolation | `shared/tools.ts` |
| 3 | →r18 | tool evaluate | `checkConsistency()` | `shared/tools.ts` |
| 3 | →r19 | tool select | `selectValidIntervals()` | `shared/tools.ts` |
| 3 | →r20* | tool expand | `intervalsToSegments()` | `shared/tools.ts` |
| 4 | →r21 | tool expand | `propagateAnnotation()` frame-diff + audio boundaries | `shared/tools.ts` |
| 4 | →r22 | human evaluate | Accept / Reject buttons | `PropagatePanel.tsx` |
| 4 | →r20* | tool compose | `addSegment()` | server |
| 5 | →r23 | tool translate | timeline render | `Timeline.tsx` |
| 5 | →r24 | human select | click timeline | `Timeline.tsx` |
| 5 | →r20_2 | human modify | segment editor (start/end/label, set edge to time, delete) | `SegmentEditor.tsx` |
| 6 | →r25 | tool compose | frame+audio playback with overlays | `Player.tsx` |
| 6 | →r24_2 | human select | pause at playhead | `Player.tsx` |
| 6 | →r20_3 | human modify | "Set start/end here", "Split here" | `SegmentEditor.tsx` |
| 7 | →r26 | model_3 train | `trainScorer()` logistic calibration on accepted vs rejected proposals | `shared/tools.ts` + server |

## Open choices and defaults taken

- Stack: Vite + React + TypeScript client; Express (tsx) server; vitest for tool functions.
- Model provider: Claude Code CLI (`claude -p --output-format json --json-schema`), env `CLAUDECODE` removed, behind `callModel()` in `server/src/llm.ts`.
- Vision: the frame JPEG is written to disk and Claude is allowed only the `Read` tool to view it.
- Audio to models: Claude cannot hear audio, so r5 enters prompts as deterministic features (loudness, zero-crossing rate, spectral centroid, speech-likelihood heuristic).
- model_3 = Claude raw plausibility score + learned per-label logistic calibration (r26), so `train` produces real numeric weights.
- Persistence: one JSON file + frame/audio files per project under `data/`.
- Label schema: project setting with editable default list (not a design step; configuration).
- Layout: single workspace — left frame strip, centre frame canvas/player, right panels (Suggest / Manual / Propagate / Train), timeline across the bottom.
