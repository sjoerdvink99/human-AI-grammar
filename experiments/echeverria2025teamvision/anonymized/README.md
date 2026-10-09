# System X — Multimodal Session Analytics

![Screenshot of the rebuilt app](screenshot.webp)

This app is built from `design.json`, a Human-AI grammar design. It analyses a recorded team session from four inputs:

- per-participant audio
- an indoor position log
- a floor plan
- an optional video

The app derives four coordinated views from these inputs. On top of them you can annotate the timeline, brush a time window to filter every view, drill into single moments, and compare participants.

## Run

```bash
npm install
npm run sample      # macOS: synthesises a 3-minute, 4-person sample session with `say`
npm run dev         # server on :3001, UI on http://localhost:5173
# or: npm run build && npm start   (serves everything on http://localhost:3001)
npm test            # vitest
npm run typecheck
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, started without `CLAUDECODE`). Set `CLAUDE_MODEL` to choose a model and `CLAUDE_BIN` to point at a different binary.

Speech-to-text works differently, because the Claude CLI cannot take audio. It uses a local `whisper` CLI when one is installed. Otherwise it uses a sidecar transcript uploaded with the audio: `<participant>.json` (`[{start,end,text}]`), `.srt` or `.vtt`.

### Input formats
- **Audio (r4)**: one file per participant, all starting at t = 0. The file stem is the participant id. Non-WAV files are converted to WAV in the browser.
- **Positions (r6)**: a CSV with columns `time,participant,x,y`, in seconds and metres.
- **Floor plan (r9)**: any image, stretched to the room size you enter (default 12 × 8 m).
- **Video (r17)**: any format the browser can play, aligned to t = 0.

## Design → code

| Process | Transformation | Implementation |
|---|---|---|
| P1 | `(r1)* -[human assign]-> (r2)*` | `src/client/panels/AnnotationPanel.tsx`: arm a category, then click the timeline (`Timeline.tsx` `onAssign`) or press "Label at playhead" |
| P2 | `(r2)* -[human specify]-> (r2)* + (r3)*` | `AnnotationPanel.tsx`, episode form |
| P3 | `(r4)* -[tool_1 extract]-> (r5)` | `src/server/tool1.ts` `parseWav`, `extractAudioFeatures`; runs on every audio upload (`src/server/index.ts` `runTool1`) |
| P4 | `(r6) -[tool_2 extract]-> (r7) -[tool_2 translate]-> (r8)` | `src/shared/tool2.ts` `extractMovement`, then `src/client/views/MovementView.tsx` |
| P5 | `(r6)+(r5)+(r9) -[tool_2 compose]-> (r10)` | `tool2.ts` `composeMap`, then `views/MapView.tsx` |
| P6 | `(r6)+(r5) -[tool_2 extract]-> (r11) -[tool_2 translate]-> (r12)` | `tool2.ts` `extractProximity`, then `views/NetworkView.tsx` |
| P7 | `(r4)* -[model_1 translate]-> (r13)*` | `src/server/models.ts` `transcribe` (whisper CLI or sidecar transcript) |
| P7 | `(r13)* -[model_2 assign]-> (r13)*+(r14)*` | `models.ts` `classifyUtterances`, which calls `src/server/llm.ts` `callModel` (Claude CLI); the fixed act set is enforced in code |
| P7 | `-[tool_2 extract]-> (r15) -[tool_2 translate]-> (r16)` | `tool2.ts` `extractActCounts`, then `views/DialogueView.tsx` |
| P8 | `r8…r16 + (r2)* + (r17) -[human select]-> (r18)` | `views/Timeline.tsx`: brush, or click a label marker, label or episode |
| P8 | `-[tool_2 select]-> r8_2…r16_2 + (r19)` | `tool2.ts` `selectWindow`; the "Selected window" tab shows the filtered views, and `views/DetailView.tsx` shows r19 |
| P9 | `r8…r16 -[human select]-> (r20)* -[tool_2 execute]-> (r21)*` | click participants in the "Whole session" views; `tool2.ts` `executeCompare`, then `views/CompareGallery.tsx` |
| P10 | `r8_2…r16_2 -[human select]-> (r22)* -[tool_2 execute]-> (r23)*` | the same, in the "Selected window" tab |
| P11 | `(r19) -[human select]-> (r24)+(r19) -[tool_2 execute]-> (r25)` | click an utterance or a time in `DetailView.tsx`; `tool2.ts` `executeMoment`, then `views/MomentView.tsx` |

Representation types are in `src/shared/types.ts` and are named after the design identifiers.
