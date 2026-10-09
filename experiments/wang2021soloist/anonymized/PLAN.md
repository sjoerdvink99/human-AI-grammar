# PLAN — "System X" (inferred: sing-along practice from a music video)

The design has no goal, descriptions, representation descriptions, references or images. Everything below
is inferred from the typed expressions only. Inferred reading:

* `r1` (artifact multimodal) is an uploaded **music video**; `tool_1 extract` pulls its **audio** (`r2`).
* `model_1 decompose` splits audio into two audios: **vocals** (`r3`) and **accompaniment** (`r4`).
* `tool_1 extract` cuts the vocals into time regions: **phrase segments** (`r5*`, selection spatial on the timeline).
* `model_2 extract` extracts **pitch contours** (`r6*`); `tool_1 translate` turns them into **notes** (`r7*`, MIDI).
* `tool_2 compose` builds the **practice view** (`r8`): video + accompaniment + piano roll + segment timeline.
* P2: the human **edits segments** (drag/split/merge/delete) → `r5_2`, `r8_2`.
* P3: the human **brushes a region** of the piano roll (`r9`), `tool_1 match` finds **similar passages** (`r10*`), `tool_2 translate` draws a **match map** (`r11`).
* P4: the human **picks a phrase** (`r12`), `tool_1 select` gets its **reference notes** (`r13`), `tool_2 execute` plays the **phrase clip** (`r14`), the human **sings** (`r15`), `tool_2 execute` processes the take (`r16`), `model_2 extract` its pitch (`r17`), `tool_1 translate` to MIDI (`r18`), `tool_1 evaluate` gives a **score+tolerance** (`r19`) and **off‑pitch regions** (`r20*`), `tool_2 compose` builds the **feedback player** (`r21`), `tool_1 assign` gives **per‑note labels** (`r22*`), `tool_2 translate` draws a **feedback chart** (`r23`).
* P5: the human **changes the tolerance** in `r19` → labels and chart are recomputed.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 source | multimodal | uploaded video file | `server/store.js` (data/projects/<id>/source.*) |
| r2 mixture | audio | stereo 44.1 kHz WAV | `server/tools1.js` extractAudio |
| r3 vocals / r4 accompaniment | audio | WAV files | `server/model.js` decompose + `server/tools1.js` applySeparation |
| r5 segments* | selection spatial | `{id,start,end}` seconds | `server/tools1.js` extractSegments; edited in `public/js/segments.js` |
| r6 contours* | numeric | `{segmentId, hop, t0, hz[]}` | `server/model.js` extractPitch |
| r7 notes* | numeric | `{start,end,midi}` | `shared/analysis.js` contourToNotes |
| r8 practiceView | multimodal | composed client view (video, audio tracks, piano roll, timeline) | `public/js/compose.js` |
| r9 region | selection spatial | `{t0,t1,midiLo,midiHi}` | `public/js/pianoroll.js` brush |
| r10 matches* | selection spatial | `{start,end,distance,transpose}` | `shared/analysis.js` matchPassages |
| r11 matchMap | visual | canvas overview + list | `public/js/matches.js` |
| r12 practiceSegment | selection spatial | chosen segment | `public/js/practice.js` |
| r13 refNotes* | numeric | notes inside r12 | `shared/analysis.js` selectNotes |
| r14 clip | multimodal | video+accompaniment playback of the phrase | `public/js/media.js` playClip |
| r15 take | audio | mic recording (MediaRecorder blob) | `public/js/practice.js` |
| r16 processedTake | audio | 16 kHz mono WAV, latency‑trimmed | `public/js/media.js` processTake |
| r17 takeContour | numeric | Hz contour | `server/model.js` extractPitch |
| r18 takeMidi | numeric | frame MIDI values | `shared/analysis.js` hzToMidiFrames |
| r19 evaluation | numeric | `{score, toleranceCents}` | `shared/analysis.js` evaluateTake |
| r20 deviations* | spatial | `{start,end,meanCents}` off‑pitch regions | `shared/analysis.js` evaluateTake |
| r21 feedbackView | multimodal | take audio + clip + overlaid contours | `public/js/compose.js` composeFeedback |
| r22 labels* | categorical | per ref note: on‑pitch/sharp/flat/missed | `shared/analysis.js` assignLabels |
| r23 feedbackChart | visual | per‑note cents bar chart | `public/js/feedback.js` |

## Transformations

| process | step | code |
|---|---|---|
| P1 | tool_1 extract (r1→r2) | `server/tools1.js` extractAudio (ffmpeg-static) |
| P1 | model_1 decompose (r2→r3,r4) | `server/model.js` decompose → runModel (Claude CLI chooses separation plan from audio features) → `tools1.applySeparation` |
| P1 | tool_1 extract (→r5*) | `server/tools1.js` extractSegments (vocal energy VAD) |
| P1 | model_2 extract (→r6*) | `server/model.js` extractPitch (YIN candidates → Claude CLI corrects octave errors/voicing) |
| P1 | tool_1 translate (→r7*) | `shared/analysis.js` contourToNotes |
| P1 | tool_2 compose (→r8) | `public/js/compose.js` composePracticeView |
| P2 | human modify (r8,r5) | `public/js/segments.js` timeline editing |
| P3 | human select (r9) | `public/js/pianoroll.js` brush |
| P3 | tool_1 match (r10*) | `shared/analysis.js` matchPassages |
| P3 | tool_2 translate (r11) | `public/js/matches.js` |
| P4 | human select (r12) | `public/js/practice.js` |
| P4 | tool_1 select (r13*) | `shared/analysis.js` selectNotes |
| P4 | tool_2 execute (r14) | `public/js/media.js` playClip |
| P4 | human generate (r15) | `public/js/practice.js` record |
| P4 | tool_2 execute (r16) | `public/js/media.js` processTake |
| P4 | model_2 extract (r17) | `POST /api/projects/:id/takes` → `server/model.js` extractPitch |
| P4 | tool_1 translate / evaluate / assign | `shared/analysis.js` |
| P4 | tool_2 compose / translate | `public/js/compose.js`, `public/js/feedback.js` |
| P5 | human modify r19, tool_1 assign, tool_2 translate | tolerance slider in `public/js/feedback.js` |

## Choices left open (defaults taken)

* Stack: Node 20 + Express, vanilla ES-module frontend (no build), `ffmpeg-static` for decoding/separation filters, `multer` for upload.
* Model provider: one function `runModel()` in `server/provider.js` calling `claude -p --output-format json --json-schema` with `CLAUDECODE` removed; `MODEL_PROVIDER=local` swaps in deterministic defaults.
* Since a language model cannot process waveforms, audio model steps hand Claude compact numeric features and let it return a structured plan/corrections that deterministic DSP applies. Documented in NOTES.md.
* Persistence: per-project folder on disk under `data/` with `project.json`.
* Layout: single page; left = video + timeline + piano roll; right = tabbed panel (Segments / Find similar / Practice).
* tool_1 = analysis tools (server + shared module), tool_2 = browser media/render engine.
