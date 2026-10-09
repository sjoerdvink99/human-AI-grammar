# PLAN — System X (guitar video → interactive tutorial)

Design: `design.json` (5 processes, no references, no images).

## Stack (empty repo → proposed and taken as default)

| Layer | Choice |
| --- | --- |
| tool_1 "Python audio-processing and analysis server" | FastAPI + numpy/scipy, `imageio-ffmpeg` (bundled ffmpeg binary; no system ffmpeg on this machine) — `server/` |
| tool_2 "JavaScript web interface using waveform and charting libraries" | Vite + TypeScript (no UI framework), `wavesurfer.js@7` (+ regions plugin), `chart.js@4` — `web/` |
| model_1, model_2 | one function `run_model(task, payload)` in `server/models.py`; default provider = local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed). Alternative provider `dsp` (pure signal processing) selectable with `MODEL_PROVIDER=dsp`, also used as automatic fallback when the CLI fails; the UI shows which provider produced each result. |
| Persistence | one folder per tutorial in `data/tutorials/<id>/` (media files + `tutorial.json`) |

### How Claude realises the two audio models
Claude cannot ingest or emit raw audio, so tool_1 turns audio into compact numeric
descriptors and applies Claude's decisions back to the audio:

- **model_1 decompose** (source separation): tool_1 computes per-0.5 s window features
  (loudness, spectral flatness, centroid, harmonicity, pitch stability, zero-crossing rate);
  Claude labels each window `voice | guitar | both | silence`; tool_1 builds
  `voice_track` and `instrument_track` by time-frequency masking from those labels
  (voice: band-passed 120–3800 Hz in voice/both windows; guitar: full-band in guitar/both
  windows, attenuated voice band where `both`).
- **model_2 extract** (monophonic pitch estimation): tool_1 computes per-50 ms frame the
  strongest spectral peaks plus autocorrelation f0 candidates; Claude returns the f0 (Hz) of
  each voiced frame (resolving octave errors). Output validated: frame indices in range,
  f0 in guitar range 70–1400 Hz. Long audio is chunked (≤ 300 frames / call, 4 in parallel).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| video | uploaded file + `Tutorial.video_url` | original lesson video | server/pipeline.py, web/src/main.ts |
| audio | `audio.wav` (mono 22.05 kHz) | soundtrack extracted with ffmpeg | server/audio.py |
| voice_track | `voice.wav` | separated speech | server/pipeline.py |
| instrument_track | `instrument.wav` | separated guitar | server/pipeline.py |
| regions | `Region{id,start,end,label}[]` | demonstration spans | server/schemas.py, web/src/timeline.ts |
| pitch_estimates | `PitchFrame{t,hz}[]` | f0 over time | server/pitch.py |
| reference_notes | `Note{start,end,midi,name}[]` | notes over whole instrument track | server/notes.py |
| tutorial | `Tutorial` JSON + view | video, waveforms, regions, notes | server/schemas.py, web/src/main.ts |
| query_region | `state.queryRegionId` | region used as melody query | web/src/main.ts |
| matched_regions | `Match{region_id,similarity}[]` | regions ≥ threshold | server/matching.py |
| matched_regions_view | highlighted regions on waveform + list | | web/src/timeline.ts |
| selected_region | `state.practiceRegionId` | region to practice | web/src/practice.ts |
| target_notes | `Note[]` (times relative to region start) | | server/main.py `/target_notes` |
| reference_playback | video playing [start,end] | | web/src/practice.ts |
| performance_audio | live microphone stream | | web/src/practice.ts |
| recording | `attempts/<n>.wav` | recorded attempt | server/main.py |
| detected_pitches | `PitchFrame[]` | | server/pitch.py |
| performed_notes | `Note[]` | | server/notes.py |
| score | `Attempt.auto_score`, `Attempt.override_score` (0–100) | | server/evaluate.py |
| error_intervals | `Interval{start,end,kind}[]` | wrong / missed / extra | server/evaluate.py |
| feedback | melody overlay canvas + error highlights | | web/src/feedback.ts |
| region_stages | `stage ∈ {New, Learning, Practicing, Polishing, Aced}` per region | | server/evaluate.py `assign_stages` |
| progress_view | Chart.js chart: score per attempt + stage per region | | web/src/progress.ts |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | tool_1 extract (audio) | `audio.extract_audio` (ffmpeg) |
| 1 | model_1 decompose | `models.run_model("separate", …)` → `separation.apply_labels` |
| 1 | tool_1 extract (regions) | `segmentation.detect_regions` (loudness of instrument track) |
| 1 | model_2 extract | `models.run_model("pitch", …)` via `pitch.estimate_pitch` |
| 1 | tool_1 translate | `notes.pitches_to_notes` |
| 1 | tool_2 compose | `web/src/main.ts renderTutorial` (video + waveforms + regions + notes strip) |
| 2 | human modify | wavesurfer regions: drag to create, drag/resize, delete → `PUT /regions` |
| 3 | human select | "Find similar" button on a region |
| 3 | tool_1 match | `matching.find_similar` (normalized edit distance on note sequences) |
| 3 | tool_2 translate | `timeline.highlightMatches` |
| 4 | human select | "Practice" on a region |
| 4 | tool_1 select | `GET /target_notes/{region}` |
| 4 | tool_2 execute | `practice.playReference` (video loops region) |
| 4 | human generate | learner plays guitar |
| 4 | tool_2 execute | `practice.record` (MediaRecorder, synchronized with video) |
| 4 | model_2 extract | `pitch.estimate_pitch` on recording |
| 4 | tool_1 translate | `notes.pitches_to_notes` |
| 4 | tool_1 evaluate | `evaluate.evaluate_attempt` (score + error intervals) |
| 4 | tool_2 compose | `feedback.renderFeedback` |
| 4 | tool_1 assign | `evaluate.assign_stages` |
| 4 | tool_2 translate | `progress.renderProgress` |
| 5 | human modify | override score input on feedback panel → `PUT /attempts/{id}/score` |
| 5 | tool_1 assign | `evaluate.assign_stages` |
| 5 | tool_2 translate | `progress.renderProgress` |

## Open choices (defaults taken)
- Layout: left = video + track mixer + timeline; right = Regions / Practice panels.
- Stage thresholds on best score: New (no attempt) / Learning <50 / Practicing <80 / Polishing <100 / Aced =100.
- Matching threshold slider, default 70 %; optional transposition-invariant mode.
- During recording the lesson audio is muted by default (mic would hear the instructor); toggle to hear it with headphones.
- Demo content: `scripts/make_demo_video.py` synthesizes a small lesson video (speech-like + plucked-guitar sections) for testing.
