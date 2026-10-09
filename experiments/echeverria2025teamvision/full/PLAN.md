# PLAN — System X (simulation debrief analytics)

The design has no references or images. Plan defaults were taken without waiting for confirmation, as instructed.

## Stack (empty repo → minimal stack)
- **Backend**: Node 20 + Express + TypeScript (run with `tsx`). Sessions persisted as JSON + files under `data/sessions/<id>/`.
- **Frontend**: Vite + React + TypeScript, hand-written SVG visualisations (no chart library).
- **Model provider**: one function `callModel()` in `server/llm.ts` that shells out to `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- **Speech recognition (model_1)**: one function `transcribe()` in `server/asr.ts`. Claude cannot take audio and no ASR is installed, so it uses the `whisper` CLI when one is on PATH, or otherwise a *reference-transcript sidecar* written by the demo generator. The UI labels this fallback clearly.
- **Demo data**: there are no real sensors, so `scripts/demo/generate_demo.py` builds a synthetic simulation. It writes per-student microphone WAVs (macOS `say` + `afconvert`), positions with body orientation (CSV), a ward layout, and a top-down simulation video (PIL frames encoded to MP4 by a small Swift AVFoundation encoder).
- **Tests**: vitest for VAD and the analytics functions; `tsc --noEmit` for type checking.

## Representations
| id | type | contents | file |
|---|---|---|---|
| tag_options | `TagOption[]` {id,label,kind:'phase'\|'action'} | predefined phases/actions | server/types.ts, server/defaults.ts |
| event_tags | `EventTag[]` {id,optionId,label,kind,t,createdAt} | time-stamped tags | server/types.ts |
| observation_notes | `ObservationNote[]` {id,tagId,text,createdAt} | notes linked to tags | server/types.ts |
| audio_streams | WAV file per student (`audio/<student>.wav`) | individual mic recordings | session dir |
| speech_activity | `SpeechSegment[]` {student,start,end} | VAD intervals | server/vad.ts |
| position_data | `PositionRow[]` {t,student,x,y,orientation} | tracked positions | server/positions.ts |
| priority_behaviours | `PriorityRow[]` {task,mode,seconds} | individual/together time per task | server/analytics.ts |
| priority_chart | SVG `PriorityChart` | stacked bar chart | web/src/viz/PriorityChart.tsx |
| ward_layout | `WardLayout` {width,height,zones[]} rendered as SVG floor plan | floor plan | server/defaults.ts, web/src/viz/WardPlan.tsx |
| ward_map | SVG `WardMap` | positions + speaking positions on floor plan | web/src/viz/WardMap.tsx |
| speaking_interactions | `InteractionRow[]` {from,to,seconds} | inferred who→whom | server/analytics.ts |
| sociogram | SVG `Sociogram` | node-link diagram | web/src/viz/Sociogram.tsx |
| transcripts | `Utterance[]` {id,student,start,end,text} | ASR output | server/asr.ts |
| speech_codes | `SpeechCode` (one of 6) per utterance | classification | server/codes.ts |
| code_cooccurrences | `CooccurrenceRow[]` {a,b,count} + code counts | co-occurrence table | server/analytics.ts |
| communication_network | SVG `CommNetwork` | code network | web/src/viz/CommNetwork.tsx |
| simulation_video | `video.mp4` | full recording | session dir |
| interval | `Interval` {kind:'phase'\|'timeframe'\|'action',start,end,label,tagId?} | educator selection | web/src/types.ts |
| video_excerpt | `{start,end}` (20 s) over simulation_video | indexed clip | server/analytics.ts `videoExcerptFor` |
| overview_visualisations / filtered_visualisations | `VizKey[]` (≤3) | selection | web/src/pages/Debrief.tsx |
| projected_overview / projected_filtered_views / projected_video | `ShareState` pushed over SSE to /projector | projector display | server/share.ts, web/src/pages/Projector.tsx |
| chosen_video | `{kind:'video', excerpt}` share request | choice to show the clip | web/src/pages/Debrief.tsx |

## Transformations
| process | step | implementation |
|---|---|---|
| 1 | [human assign] tag_options → event_tags | `web/src/pages/Tag.tsx` big buttons → `POST /api/sessions/:id/tags` |
| 2 | [human specify] note on tag | note sheet in `Tag.tsx` → `POST /api/sessions/:id/notes` |
| 3 | [tool_1 extract] VAD | `server/vad.ts` `detectSpeechActivity()` |
| 4 | [tool_2 extract] priority behaviours | `server/analytics.ts` `extractPriorityBehaviours()` |
| 4 | [tool_2 translate] chart | `web/src/viz/PriorityChart.tsx` |
| 5 | [tool_2 compose] ward map | `server/analytics.ts` `composeWardMap()` + `web/src/viz/WardMap.tsx` |
| 6 | [tool_2 extract] interactions | `server/analytics.ts` `extractSpeakingInteractions()` |
| 6 | [tool_2 translate] sociogram | `web/src/viz/Sociogram.tsx` |
| 7 | [model_1 translate] ASR | `server/asr.ts` `transcribe()` |
| 7 | [model_2 assign] codes | `server/codes.ts` `assignSpeechCodes()` → `callModel()` |
| 7 | [tool_2 extract] co-occurrences | `server/analytics.ts` `extractCodeCooccurrences()` |
| 7 | [tool_2 translate] network | `web/src/viz/CommNetwork.tsx` |
| 8 | [human select] interval | `web/src/components/Timeline.tsx` (phase band / action marker / brushed range) |
| 8 | [tool_2 select] filter + excerpt | `GET /api/sessions/:id/analytics?start&end` → `server/analytics.ts` `buildAnalytics()`, `videoExcerptFor()` |
| 9/10 | [human select] ≤3 viz | checkboxes on viz cards in `Debrief.tsx` (cap enforced) |
| 9/10 | [tool_2 execute] project | `POST /api/sessions/:id/share` → SSE → `Projector.tsx` |
| 11 | [human select] video | "Show clip on projector" in `VideoExcerpt.tsx` |
| 11 | [tool_2 execute] play | `Projector.tsx` plays clip start→end |

## Open choices (defaults taken)
- Six speech codes: information_sharing, task_allocation, questioning, acknowledgement, escalation, patient_communication.
- Co-occurrence: codes co-occur when they are assigned inside the same 30-second window.
- Interaction inference: speaker → listener when listener is within 2.5 m and within ±60° of speaker's facing direction.
- Video excerpt: action → tag t−10 s…t+10 s; phase/timeframe → first 20 s of the interval.
- Projector: separate browser window `/projector/:sessionId`, updated by server-sent events.
- Model: `claude -p` with `--model sonnet` (env `DEBRIEF_MODEL` overrides), utterances coded in batches of 40 with validation and one retry.
