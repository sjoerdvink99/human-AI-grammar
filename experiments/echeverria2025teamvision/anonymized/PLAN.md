# PLAN — System X

The design gives only expressions: no goal, no descriptions, no representation contents, no references, and no images.
Taken together, the steps describe a **multimodal session analytics** tool. The inputs are per-person audio recordings
(`r4*`), a position log (`r6`), a floor-plan image (`r9`) and a session video (`r17`). The tool derives charts from
them in coordinated views, and the analyst annotates the timeline, brushes it to filter every view, drills into
moments, and compares selections. I take this reading as my default: **analysing a recorded team session**, for
example a simulation or a group meeting, where each participant wears a microphone and a position tag.

Stack (the repository was empty): Node 20 + Express (TypeScript, run with `tsx`) for the backend, and React + Vite +
TypeScript for the frontend. Charts are hand-written SVG, and the tests use Vitest. State is kept on the server in
`data/session/state.json` and the uploaded files sit next to it.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | `EventCategory[]` (artifact categorical)* | codebook of annotation categories (e.g. "phase change", "critical event") | `src/shared/types.ts`, `src/client/panels/AnnotationPanel.tsx` |
| r2 | `LabelRecord[]` (label record)* | `{id, time, category, note}` timeline annotations | same |
| r3 | `EpisodeRecord[]` (artifact record)* | `{id, name, startLabelId, endLabelId, start, end, notes}` | same |
| r4 | `AudioTrack[]` (artifact audio)* | one WAV per participant, aligned to t=0; participant = file stem | `data/session/audio/` |
| r5 | `AudioFeatureRow[]` (tabular) | `{t, participant, rms, speaking}` per 0.5 s window | `src/server/tool1.ts` |
| r6 | `PositionRow[]` (tabular) | CSV `time,participant,x,y` (metres) | uploaded |
| r7 | `MovementRow[]` (tabular) | `{t, participant, speed}` per window | `src/shared/tool2.ts` |
| r8 | Movement chart (visual) | speed timeline per participant | `src/client/views/MovementView.tsx` |
| r9 | floor plan image (visual) + room size in metres | uploaded image | uploaded |
| r10 | Floor-plan map (visual) | trails on the floor plan, with the points where each person spoke emphasised | `src/client/views/MapView.tsx` |
| r11 | `ProximityEdge[]` (tabular) | `{a, b, closeSeconds, talkWhileCloseSeconds}` | `src/shared/tool2.ts` |
| r12 | Proximity network (visual) | node-link graph | `src/client/views/NetworkView.tsx` |
| r13 | `Utterance[]` (artifact language)* | `{id, participant, start, end, text}` | `src/server/models.ts` |
| r14 | `UtteranceLabel[]` (label categorical)* | one of `question, instruction, information, acknowledgement, social, other` per utterance | `src/server/models.ts` |
| r15 | `ActCountRow[]` (tabular) | `{participant, act, count, seconds}` | `src/shared/tool2.ts` |
| r16 | Dialogue-act chart (visual) | stacked bars per participant | `src/client/views/DialogueView.tsx` |
| r17 | session video (visual) | optional uploaded video, synced to the playhead | `src/client/views/VideoView.tsx` |
| r18 | `TimeSelection` (selection record) | `{start, end, participants[]}` brushed on the timeline or picked from a label | `src/client/App.tsx` |
| r8_2…r16_2 | the same views, filtered | the views recomputed on the selected window | `tool2.select` |
| r19 | Selection detail (visual) | zoomed multi-track timeline (speech, utterances, labels) of the window | `src/client/views/DetailView.tsx` |
| r20 / r22 | `CompareSelection[]` (selection record)* | `{kind: participant, id}` items picked in the views (r20 over the full session, r22 over the filtered views) | `src/client/App.tsx` |
| r21 / r23 | Compare cards (visual)* | one profile card per selected item | `src/client/views/CompareGallery.tsx` |
| r24 | `MomentSelection` (selection record) | `{time, utteranceId?}` clicked in r19 | `DetailView.tsx` |
| r25 | Moment snapshot (visual) | positions at that instant on the floor plan, with the speaker and the utterance | `src/client/views/MomentView.tsx` |

## Transformations

| process | step | function / component | file |
|---|---|---|---|
| P1 | human assign r1→r2 | pick a category, then click the timeline or press "Label at playhead" | `AnnotationPanel.tsx`, `Timeline.tsx` |
| P2 | human specify r2→r3 | episode form (start label, end label, name, notes) | `AnnotationPanel.tsx` |
| P3 | tool_1 extract r4→r5 | `extractAudioFeatures()` (WAV parse, RMS, energy VAD) | `src/server/tool1.ts` |
| P4 | tool_2 extract r6→r7, translate r7→r8 | `extractMovement()`, then `MovementView` | `src/shared/tool2.ts` |
| P5 | tool_2 compose r6+r5+r9→r10 | `composeMap()`, then `MapView` | `tool2.ts` |
| P6 | tool_2 extract r6+r5→r11, translate →r12 | `extractProximity()`, then `NetworkView` | `tool2.ts` |
| P7 | model_1 translate r4→r13 | `transcribe()` (swappable transcription provider) | `src/server/models.ts` |
| P7 | model_2 assign r13→r14 | `classifyUtterances()` via `callModel()` (Claude CLI) | `src/server/models.ts`, `src/server/llm.ts` |
| P7 | tool_2 extract →r15, translate →r16 | `extractActCounts()`, then `DialogueView` | `tool2.ts` |
| P8 | human select →r18 | brush the timeline, or click a label / episode | `Timeline.tsx` |
| P8 | tool_2 select →r*_2 + r19 | `selectWindow()`, then filtered views + `DetailView` | `tool2.ts` |
| P9 | human select →r20*; tool_2 execute →r21* | click participants in the full-session views; `executeCompare()` | `CompareGallery.tsx`, `tool2.ts` |
| P10 | human select →r22*; tool_2 execute →r23* | same, in the filtered views | same |
| P11 | human select in r19 →r24; tool_2 execute →r25 | click an utterance or time in the detail view; `executeMoment()` | `DetailView.tsx`, `MomentView.tsx` |

## Images
The design has none.

## Open choices and defaults taken
- **Model provider**: every language-model step goes through `callModel()` in `src/server/llm.ts`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- **Speech-to-text (model_1)**: the Claude CLI cannot take audio as input. `transcribe()` is a swappable provider: it uses
  the `whisper` / `whisper-cli` CLI when one is installed. Otherwise it reads a sidecar transcript (`<stem>.json` or `.srt`)
  uploaded with the audio. The sample data ships with sidecar transcripts. These are honest ground truth: the sample
  audio is synthesised with macOS `say` from the same script.
- **Dialogue-act categories (r14)**: a fixed set, enforced in code. Any label outside the set is retried once and then set to `other`.
- **Persistence**: one session, stored as JSON on disk.
- **Layout**: a left sidebar holds data and annotation; a timeline sits on top; below it is a 2×2 grid of coordinated views (r8, r10, r12, r16), then the detail view, the moment view and the comparison gallery.
- **Sample data**: `npm run sample` generates four participants with speech WAVs, positions and a floor-plan SVG.
