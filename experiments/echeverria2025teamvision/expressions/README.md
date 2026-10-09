# Simulation Debrief (System X)

![Screenshot of the rebuilt app](screenshot.webp)

This web app is built from the Human-AI grammar design in `design.json`. It supports a teacher who runs and debriefs
team-based nursing simulations. During the simulation the teacher tags events and writes notes. Afterwards, audio
and position sensor data become four visualisations: priority behaviours, ward map, sociogram and communication
network. In the debrief, the teacher picks an interval and projects whole-session views, filtered views or a video
excerpt to the class.

## Run

```bash
npm install
npm run sample     # optional: generates a 6-minute demo session (needs macOS `say` for real speech audio)
npm start          # http://localhost:5173  — open /projector.html on the classroom screen
npm test
```

You need Node 20 or later. Process 7 calls the model through the locally installed Claude Code CLI
(`claude -p --output-format json`, run with `CLAUDECODE` unset). To change provider, edit `server/model.js`.

Speech-to-text (model_1) uses `whisper` if it is on the PATH. Otherwise it reads a sidecar transcript
`audio/<nurse>.json` (`[{start,end,text}]`); the demo data includes these files.

Input formats: positions as CSV with `t,nurse,x,y` (seconds, metres); audio as one WAV per nurse, where the file name
is the nurse id; ward layout as an SVG, PNG or JPG plus zone JSON
(`{width,height,zones:[{id,name,x,y,w,h,priority}]}`); video as MP4 or WebM, with an offset for session time 0.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| P1 | `tag_options_1* → [human assign] → event_tags_1*` | tag buttons, `public/app.js` `assignTag` → `POST /api/sessions/:id/tags` (`server/index.js`) |
| P2 | `event_tags_1* → [human specify] → + observation_notes_1*` | `public/app.js` `specifyNote` → `POST /notes` |
| P3 | `audio_streams_1* → [tool_1 extract] → speech_activity_1` | `server/tools/speech.js` `extractSpeechActivity` (energy VAD); `pipeline.runP3` |
| P4 | `position_data_1 → [tool_2 extract] → priority_behaviours_1 → [tool_2 translate] → priority_chart_1` | `server/tools/analytics.js` `extractPriorityBehaviours`, `translatePriorityChart`; `runP4` |
| P5 | `position_data_1 + speech_activity_1 + ward_layout_1 → [tool_2 compose] → ward_map_1` | `composeWardMap`; `runP5` |
| P6 | `… → [tool_2 extract] → speaking_interactions_1 → [tool_2 translate] → sociogram_1` | `extractSpeakingInteractions`, `translateSociogram`; `runP6` |
| P7 | `audio_streams_1* → [model_1 translate] → transcripts_1*` | `server/model.js` `transcribe` |
| P7 | `transcripts_1* → [model_2 assign] → + speech_codes_1*` | `server/pipeline.js` `assignSpeechCodes` / `buildCodingPrompt` / `validateCodes` → `model.callModel` |
| P7 | `→ [tool_2 extract] → code_cooccurrences_1 → [tool_2 translate] → communication_network_1` | `extractCodeCooccurrences`, `translateCommunicationNetwork` |
| P8 | `… + event_tags_1* + simulation_video_1 → [human select] → interval_1` | timeline brush / tag click, `public/app.js` `renderTimeline` |
| P8 | `interval_1 → [tool_2 select] → *_2 visuals + video_excerpt_1` | `server/pipeline.js` `selectInterval` → `POST /interval` |
| P9 | `*_1 visuals → [human select] → overview_visualisations_1* → [tool_2 execute] → projected_overview_1*` | "Whole session" mode, checkboxes + "Project selected" → `POST /api/projector {kind:'overview'}` → `public/projector.html` |
| P10 | `*_2 visuals → [human select] → filtered_visualisations_1* → [tool_2 execute] → projected_filtered_views_1*` | "Selected interval" mode → `{kind:'filtered'}` |
| P11 | `video_excerpt_1 → [human select] → chosen_video_1 → [tool_2 execute] → projected_video_1` | "Project this video" → `{kind:'video'}` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
