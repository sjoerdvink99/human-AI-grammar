# System X — nursing simulation debrief

![Screenshot of the rebuilt app](screenshot.webp)

Educators tag phases and actions live during a clinical team simulation, the system analyses the students' microphone and positioning data, and in the debrief the educator filters the analytics by phase, tagged action or timeframe and shares chosen views or a video clip on a projector. The app was built from the Human-AI grammar design in [`design.json`](design.json).

## Run

Requirements: Node 20+, Python 3 with `numpy` and `Pillow`, macOS (`say`, `afconvert`, `swiftc` for the synthetic demo), and the Claude Code CLI (`claude`) on PATH.

```bash
npm install
npm run build && npm start          # http://localhost:3001
# or, for development: npm run dev  # web on http://localhost:5173, API on :3001
npm run typecheck && npm test
```

1. **Create demo simulation** on the home page. This takes about a minute and generates a synthetic 4-minute, 4-student simulation, then analyses it.
2. **Tag (observer)**: open it on a phone. Use *Live clock* during a real simulation, or *Recorded feed* to tag while watching the video.
3. **Debrief**: pick a phase, action marker or dragged timeframe on the timeline, choose up to 3 visualisations, and press *Share on projector*. Use *Show clip on projector* to play the 20-second excerpt.
4. **Projector ↗**: open it on the shared screen. It updates live over server-sent events.

For real sessions: **New live simulation** → tag → *Sensor data…* to upload `positions.csv` (`t,student,x,y,orientation`), one WAV per student (file name = student id), an MP4 and an optional layout JSON. Analysis then runs.

Environment variables: `DEBRIEF_MODEL` (Claude model alias, default `sonnet`), `DEBRIEF_ASR` (`auto`|`whisper`|`sidecar`), `WHISPER_MODEL`, `CLAUDE_BIN`, `PORT`.

## Design → code

| Process | Transformation | Implementation |
|---|---|---|
| 1 Tag simulation observations | `[human assign]` tag_options → event_tags | `web/src/pages/Tag.tsx` (tag buttons) → `POST /api/sessions/:id/tags` in `server/index.ts` |
| 2 Annotate tagged actions | `[human specify]` → observation_notes | note sheet in `Tag.tsx` → `POST /api/sessions/:id/notes` |
| 3 Detect speech activity | `[tool_1 extract]` audio_streams → speech_activity | `server/vad.ts` `detectSpeechActivity()` (run by `server/pipeline.ts`) |
| 4 Generate priority chart | `[tool_2 extract]` position_data → priority_behaviours | `server/analytics.ts` `extractPriorityBehaviours()` |
| | `[tool_2 translate]` → priority_chart | `web/src/viz/PriorityChart.tsx` |
| 5 Ward map | `[tool_2 compose]` position_data + speech_activity + ward_layout → ward_map | `server/analytics.ts` `composeWardMap()` + `web/src/viz/WardMap.tsx` / `WardPlan.tsx` |
| 6 Speech sociogram | `[tool_2 extract]` → speaking_interactions | `server/analytics.ts` `extractSpeakingInteractions()` |
| | `[tool_2 translate]` → sociogram | `web/src/viz/Sociogram.tsx` |
| 7 Communication network | `[model_1 translate]` audio → transcripts | `server/asr.ts` `transcribe()` (whisper CLI, or the reference-transcript fallback) |
| | `[model_2 assign]` → speech_codes | `server/codes.ts` `assignSpeechCodes()` → `server/llm.ts` `callModel()` (Claude CLI) |
| | `[tool_2 extract]` → code_cooccurrences | `server/analytics.ts` `extractCodeCooccurrences()` |
| | `[tool_2 translate]` → communication_network | `web/src/viz/CommNetwork.tsx` |
| 8 Filter debriefing analytics | `[human select]` → interval | `web/src/components/Timeline.tsx` |
| | `[tool_2 select]` → *_2 visualisations + video_excerpt | `GET /api/sessions/:id/analytics` → `buildAnalytics()`, `videoExcerptFor()` |
| 9 Share overview | `[human select]` → overview_visualisations (≤3) | "Project" checkboxes in `web/src/pages/Debrief.tsx` (whole-simulation scope) |
| | `[tool_2 execute]` → projected_overview | `POST /api/sessions/:id/share` → `web/src/pages/Projector.tsx` |
| 10 Share filtered | `[human select]` → filtered_visualisations (≤3) | the same checkboxes when an interval is selected (a separate selection) |
| | `[tool_2 execute]` → projected_filtered_views | `POST /api/sessions/:id/share` → `Projector.tsx` |
| 11 Share video excerpt | `[human select]` → chosen_video | "Show clip on projector" in `Debrief.tsx` |
| | `[tool_2 execute]` → projected_video | `Projector.tsx` + `web/src/components/VideoExcerpt.tsx` |

All model calls go through `server/llm.ts` `callModel()` (text) and `server/asr.ts` `transcribe()` (speech), so either provider can be swapped in one place. The synthetic demo data comes from `scripts/demo/generate_demo.py` and `scripts/demo/encode_video.swift`.
