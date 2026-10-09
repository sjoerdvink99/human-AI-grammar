# PLAN — System X (implementation of design.json)

The design has no goal, description, representation descriptions, references or images.
From the identifiers, I read it as a **singing-practice tutor built from a music video**:
a video's audio is split into a voice track and an instrument track, the voice is cut
into phrase regions, its pitch is turned into reference notes, and everything is
composed into an interactive tutorial. A learner can edit regions (P2), find similar
phrases (P3), practise a phrase by singing and getting pitch feedback with per-region
learning stages (P4), and override the score by self-assessment (P5).

## Stack (repository was empty)

- Frontend: Vite + React + TypeScript (`web/`). All audio DSP runs in the browser
  (Web Audio decodes the video's audio track, no ffmpeg on this machine).
- Backend: dependency-free Node HTTP server (`server/server.mjs`) that serves the built
  app, stores project JSON, and exposes `POST /api/model` — the one place that calls
  the model provider (`claude -p --output-format json` with `CLAUDECODE` removed).
- Frontend model calls go through one function `callModel()` (`web/src/model/provider.ts`).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| video | `Video` | uploaded File + object URL + duration | `web/src/types.ts` |
| audio | `StereoAudio` | decoded L/R Float32 PCM @ 22.05 kHz | `types.ts` |
| voice_track / instrument_track | `Track` (Float32 + sampleRate) | separated stems | `types.ts` |
| regions (`*`) | `Region[]` `{id,start,end,name}` — time intervals | `types.ts` |
| pitch_estimates (`*`) | `PitchFrame[]` `{t,f0,conf}` | `types.ts` |
| reference_notes (`*`) | `Note[]` `{start,end,midi}` | `types.ts` |
| tutorial | `Tutorial` = video + stems + regions + notes, versioned (`version`) | `types.ts` |
| query_region / selected_region | region id selected on the timeline | `App.tsx` state |
| matched_regions (`*`) | `Match[]` `{regionId, similarity, transpose}` | `types.ts` |
| matched_regions_view | SVG view of matches (timeline + mini piano-rolls) | `components/MatchView.tsx` |
| target_notes (`*`) | `Note[]` inside the selected region | `types.ts` |
| reference_playback | accompaniment (+ optional guide voice) + video synced over the region | `audio/player.ts` |
| performance_audio / recording | mic stream / captured Float32 PCM aligned to region start | `audio/recorder.ts` |
| detected_pitches (`*`) | `PitchFrame[]` | `types.ts` |
| performed_notes (`*`) | `Note[]` | `types.ts` |
| score | number 0–100 (versioned: `score` + `selfScore`) | `types.ts` |
| error_intervals (`*`) | `ErrorInterval[]` `{start,end,kind,cents}` | `types.ts` |
| feedback | target vs performed piano roll with error bands + recording playback | `components/FeedbackView.tsx` |
| region_stages (`*`) | `Stage` per region: new / learning / practicing / mastered | `types.ts` |
| progress_view | SVG strip of regions coloured by stage | `components/ProgressView.tsx` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| P1 | tool_1 extract (audio from video) | `extractAudio()` via `decodeAudioData` | `pipeline/extract.ts` |
| P1 | model_1 decompose | `callModel('decompose')` → STFT centre-channel soft mask | `model/provider.ts`, `dsp/separate.ts` |
| P1 | tool_1 extract (regions) | `extractRegions()` energy/silence segmentation of voice | `pipeline/regions.ts` |
| P1 | model_2 extract (pitch) | `callModel('extractPitch')` | `model/provider.ts` |
| P1 | tool_1 translate | `pitchToNotes()` | `pipeline/notes.ts` |
| P1 | tool_2 compose | `composeTutorial()` | `pipeline/compose.ts` |
| P2 | human modify | region editor: drag edges, split, merge, delete, rename | `components/Timeline.tsx`, `RegionEditor.tsx` |
| P3 | human select | “Find similar” on a region | `App.tsx` |
| P3 | tool_1 match | `matchRegions()` transposition-invariant DTW over notes | `pipeline/match.ts` |
| P3 | tool_2 translate | `MatchView` | `components/MatchView.tsx` |
| P4 | human select | click region → Practice | `Timeline.tsx` |
| P4 | tool_1 select | `selectTargetNotes()` | `pipeline/practice.ts` |
| P4 | tool_2 execute (playback) | `Player.playRegion()` | `audio/player.ts` |
| P4 | human generate | sing into mic | `PracticePanel.tsx` |
| P4 | tool_2 execute (record) | `Recorder` | `audio/recorder.ts` |
| P4 | model_2 extract | `callModel('extractPitch')` (same model role as P1) | `model/provider.ts` |
| P4 | tool_1 translate | `pitchToNotes()` | `pipeline/notes.ts` |
| P4 | tool_1 evaluate | `evaluatePerformance()` | `pipeline/evaluate.ts` |
| P4 | tool_2 compose | `FeedbackView` | `components/FeedbackView.tsx` |
| P4 | tool_1 assign | `assignStages()` | `pipeline/stages.ts` |
| P4 | tool_2 translate | `ProgressView` | `components/ProgressView.tsx` |
| P5 | human modify | self-assessment slider on the feedback | `FeedbackView.tsx` |
| P5 | tool_1 assign / tool_2 translate | same functions, re-run on `score_2` | `stages.ts`, `ProgressView.tsx` |

## Open choices and defaults taken

- **Model provider.** Claude Code CLI is text-only; it cannot hear audio. model_1
  (source separation) therefore runs as a local DSP stand-in behind `callModel`.
  model_2 (pitch extraction) uses Claude: local code computes per-frame pitch
  *candidates* (tool work), and Claude picks the sung f0 contour (resolving octave
  errors / unvoiced frames) as validated JSON. Local YIN tracking is the fallback and a
  selectable provider in Settings.
- **Persistence.** Per-video project JSON (regions, notes, attempts, stages) saved on the
  backend under `data/`, keyed by file name+size; audio is recomputed on re-upload.
- **Layout.** Top: video + progress strip; middle: timeline with regions and piano roll;
  right side panel switches between Edit / Similar / Practice.
- Stage thresholds: new (no attempt), learning (<50), practicing (50–79), mastered (≥80).
