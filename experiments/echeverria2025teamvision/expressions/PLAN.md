# PLAN — System X

The design has 11 processes and no goal, descriptions, representation notes, references or images.
From the identifiers (ward_layout, priority_behaviours, sociogram, simulation_video, event_tags, observation_notes)
I read it as a **teacher-facing debrief tool for team-based simulation in a hospital ward**:

* during the simulation, the teacher tags events and writes observations (P1, P2);
* sensors collect each nurse's audio (lapel mic) and indoor position. Tools and models turn these into four
  visualisations (P3–P7);
* during the debrief, the teacher picks an interval, the visualisations are filtered to it, and the teacher projects
  overviews, filtered views or a video excerpt to the class (P8–P11).

Following the skill, I take the recommended defaults below without waiting for confirmation.

## Stack (empty repo → minimal)

* Node 20 + Express 5 backend (ESM, plain JS). Its only dependency is `express`.
* Vanilla HTML/CSS/JS frontend served statically, no build step. Visuals are rendered **server-side as SVG**, so the
  teacher console and the projector show the same artifact.
* Persistence: JSON + uploaded files under `data/sessions/<id>/`.
* Tests: `node --test`.
* Model provider: `server/model.js` → `callModel({role, prompt})` shells out to `claude -p --output-format json` with
  `CLAUDECODE` removed from the environment. This is the only place a text model is called.

## Representations

| id | type | contents | file |
|---|---|---|---|
| tag_options | `string[]` (categorical, collection) | tag buttons the teacher can press: default set plus custom tags | server/store.js `DEFAULT_TAG_OPTIONS`, session.tagOptions |
| event_tags | `{id,t,tag,author,createdAt}[]` | time-stamped labels on the session timeline | session.eventTags |
| observation_notes | `{id,t,tagId?,text}[]` | free-text observations, optionally attached to a tag | session.observationNotes |
| audio_streams | WAV files, one per nurse | 16-bit PCM mono, one lapel mic per nurse | data/sessions/<id>/audio/<nurse>.wav |
| speech_activity | table `{nurse,start,end}` | voice-activity segments | derived.speechActivity |
| position_data | table `{t,nurse,x,y}` (CSV) | indoor positions in metres, about 1 Hz | positions.csv |
| ward_layout | SVG/PNG image + `layout.json` (size in metres, zones with `priority` flag) | floor plan | ward_layout.* |
| priority_behaviours | table `{nurse,zone,seconds,share,priority}` | time each nurse spends in each zone | derived |
| priority_chart | SVG | stacked bars per nurse, priority zones highlighted | derived.visuals.v1 |
| ward_map | SVG | floor plan with each nurse's trail and the spots where they spoke | derived.visuals.v1 |
| speaking_interactions | table `{from,to,seconds}` | A speaks while within 2 m of B | derived |
| sociogram | SVG | directed weighted node-link graph of nurses | derived.visuals.v1 |
| transcripts | `{id,nurse,start,end,text}[]` | utterances | derived.transcripts |
| speech_codes | `{utteranceId,code}[]`, code ∈ fixed scheme | communication codes | derived.speechCodes |
| code_cooccurrences | table `{a,b,count}` + code frequencies | moving-window co-occurrence | derived |
| communication_network | SVG | code network (fixed circular layout) | derived.visuals.v1 |
| simulation_video | uploaded video file | session recording | video.* |
| interval | `{start,end,source}` | selected time window | client state → POST /filter |
| priority_chart_2 … communication_network_2 | SVG | same four visuals restricted to the interval | derived.visuals.v2 |
| video_excerpt | `{src,start,end}` | video bounded to the interval | derived.videoExcerpt |
| overview_visualisations / filtered_visualisations | `string[]` of visual ids | the teacher's projection picks | client state |
| projected_overview / projected_filtered_views / projected_video | projector state `{kind, items[]}` | what the projector window shows | server memory + SSE → /projector.html |
| chosen_video | `{excerpt}` | the video picked for projection | client |

## Transformations

| process | actor op | implementation | file |
|---|---|---|---|
| P1 | human assign | tag buttons in the Observe tab, stamped with the session clock | public/app.js `assignTag` → POST /tags |
| P2 | human specify | note field attached to the selected tag | public/app.js `specifyNote` → POST /notes |
| P3 | tool_1 extract | energy-based voice-activity detection on WAV | server/tools/speech.js `extractSpeechActivity` |
| P4 | tool_2 extract / translate | zone dwell times → stacked bar SVG | server/tools/analytics.js `extractPriorityBehaviours`, `translatePriorityChart` |
| P5 | tool_2 compose | layout + trails + speech points SVG | `composeWardMap` |
| P6 | tool_2 extract / translate | proximity × speech → sociogram SVG | `extractSpeakingInteractions`, `translateSociogram` |
| P7 | model_1 translate | speech-to-text (pluggable transcriber) | server/model.js `transcribe` |
| P7 | model_2 assign | Claude CLI codes utterances against a fixed scheme, validated | server/model.js `callModel`, server/pipeline.js `assignSpeechCodes` |
| P7 | tool_2 extract / translate | moving-window co-occurrence → network SVG | `extractCodeCooccurrences`, `translateCommunicationNetwork` |
| P8 | human select | brush on the timeline, or click a tag (interval runs to the next tag) | public/app.js |
| P8 | tool_2 select | recompute the four visuals on the interval, plus a video excerpt | server/pipeline.js `selectInterval` |
| P9 / P10 | human select → tool_2 execute | checkboxes on visuals → "Project" → projector via SSE | public/app.js, server/index.js `/project` |
| P11 | human select → tool_2 execute | "Project this video" → projector plays the excerpt | same |

## Open choices (defaults taken)

* **Speech-to-text (model_1).** No API key, no Whisper, and the Claude CLI does not accept audio. `transcribe()` has
  backends: a `whisper` CLI if one is installed, otherwise a sidecar transcript (`audio/<nurse>.json`) shipped with the
  demo data. The interface stays swappable.
* **Demo data.** `npm run sample` generates a 6-minute, four-nurse deterioration scenario: real synthesized speech
  (`say`) assembled into per-nurse WAVs with noise, synthetic positions, an SVG floor plan and a few seeded tags.
  It has no video, which the teacher can upload.
* **Layout.** Three tabs (Observe, Data & analysis, Debrief) plus a separate projector window.
