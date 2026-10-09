# NOTES — decisions the design did not determine

The design gives only the 11 expressions. It has no goal, process descriptions, representation descriptions,
references or images. Everything below is my choice.

## Domain and overall shape
- **Domain.** Team-based nursing simulation in a hospital ward, debriefed by a teacher. I inferred this from
  `ward_layout`, `priority_behaviours`, `sociogram`, `simulation_video`, `event_tags` and `observation_notes`.
- **How the processes fit together.** There are three tabs in one teacher console:
  - *Observe* (P1, P2), used live during the simulation.
  - *Data & analysis* (P3–P7), where sensor data is uploaded and processed.
  - *Debrief* (P8–P11).
  
  A separate projector window (`/projector.html`) realises the "projected" representations.
- **Triggers.** No process descriptions exist, so I set the triggers myself:
  - The tool processes P3–P6 re-run automatically after any upload, and also have Run buttons.
  - P7 runs only when the teacher presses Run, because it calls the model and is slow.
  - P8 fires when an interval is selected.
  - P9–P11 fire when "Project" is pressed.
- **Actors.** "Human" is always the teacher; nurses are only data subjects.

## Representations and data formats
- `tag_options` is a default list of 8 tags (Handover, Patient deteriorates, Call for help / MET, Task allocation,
  Medication, Communication breakdown, Good teamwork, Safety issue). Teachers can add custom options per session.
  Tags not in the option list are rejected, which enforces the categorical medium.
- `event_tags` is a record `{id, t (s on the session clock), tag, author, createdAt}`. Timestamps come from a
  session clock with Start / Pause / Reset / Set.
- `observation_notes` is a record `{id, t, tagId|null, text}`. P2 attaches a note to the selected tag; a note can
  also stand alone. Since P2 keeps `event_tags_1` at version 1, notes never change the tags.
- `audio_streams` are one 16-bit PCM WAV per nurse (lapel-mic assumption), named `<nurse>.wav`.
- `speech_activity` is a table `{nurse, start, end}`. It comes from energy-based VAD: 30 ms frames, threshold
  4× the 10th-percentile noise floor (minimum RMS 0.01), 400 ms hangover, segments under 250 ms dropped.
- `position_data` is a CSV with `t, nurse, x, y` (seconds, metres). The parser accepts some alias column names.
- `ward_layout` is an image (SVG/PNG/JPG) plus a zones JSON in metres. The JSON is needed because "priority" has
  no meaning without zones, and the zones carry a `priority` flag.
- `priority_behaviours` is a table `{nurse, zone, seconds, share, priority}`: dwell time per zone. Samples are
  weighted by the gap to the next sample, capped at 2 s.
- `speaking_interactions` is a table `{from, to, seconds}`: A is speaking and B is within **2 m**, sampled every
  0.5 s using the nearest position within 2 s.
- `transcripts` are records `{id, nurse, start, end, text}`.
- `speech_codes` holds one code per utterance from a fixed 8-code scheme: Task allocation, Information sharing,
  Escalation, Clinical decision, Patient communication, Closed-loop confirmation, Question, Other.
- `code_cooccurrences` is a moving-window (stanza) co-occurrence with a window of 3 utterances across the whole
  team, plus a frequency for each code.
- `interval` is `{start, end, source: brush|tag, label}`.
- `video_excerpt` is `{src, start, end}`, implemented as a media-fragment URL plus a `timeupdate` stop. The video is
  not re-encoded.
- **Video/session alignment.** A single `videoOffset` gives the video time at session 0:00.
- **Versions.** The `_1` visuals are kept unchanged. `_2` holds the current interval only; a new interval replaces it.
- **Projection state.** It lives in server memory (lost on restart) and is pushed to projector windows by
  Server-Sent Events.

## Visual design (all visuals are SVG generated on the server, so console and projector show the same artifact)
- **Priority chart.** Horizontal stacked 100% bars per nurse. Priority zones are red, others are blue/grey tints,
  and each bar ends with a "% priority" label.
- **Ward map.** The floor-plan image (or drawn zone rectangles if there is no image), translucent trails per nurse,
  dots where the nurse was speaking, and a square at the final position.
- **Sociogram.** Nurses on a circle, sized by talk time. Directed arrows are offset so A→B and B→A both show; width
  and labels show seconds.
- **Communication network.** A fixed circular layout over the full code scheme, so whole-session and interval
  networks are comparable. Node size shows frequency; edge width and opacity show co-occurrence count.
- **Nurse colours.** A fixed 8-colour palette in sorted nurse-id order.

## Interaction details
- **Interval selection (P8).** Drag on a timeline strip that shows event tags (red flags) and per-nurse speech
  lanes. Clicking a tag selects from that tag to the next tag, or to the end. The teacher's notes inside the
  interval are listed under the timeline.
- **Choosing what to project (P9 / P10).** A "Whole session / Selected interval" toggle switches between the `_1`
  and `_2` visuals. Each visual has a checkbox, and clicking a visual also toggles it. One "Project selected" button
  sends `overview` (P9) or `filtered` (P10).
- **Projector layout.** 1 view → full screen, 2 → side by side, 3–4 → a 2×2 grid. Video autoplays the excerpt. A
  "Blank projector" button is included.
- **Video (P11).** The video panel shows the excerpt; "Project this video" counts as the human select step.
- **Sessions.** A drop-down of sessions plus "+ New session". The last-used session is remembered in localStorage.
- **Tag and note management.** Delete buttons exist (not in the design; a practical necessity). There is no
  editing of times.

## Model steps
- **Provider boundary.** `server/model.js`. `callModel({role, prompt})` spawns
  `claude -p --output-format json [--model $MODEL_2_MODEL] --append-system-prompt …`, with `CLAUDECODE` deleted from
  the environment, the prompt on stdin, and a 180 s timeout. It parses `result` and pulls out the JSON
  (tolerating code fences).
- **model_1 translate (speech-to-text).** The Claude CLI cannot take audio and no other model is installed, so
  `transcribe()` uses the `whisper` CLI if present, otherwise a **sidecar transcript**. **This is the main
  deviation:** in the demo, the "transcription" is the known script, not real speech recognition. The interface
  is ready for a real speech-to-text backend.
- **model_2 assign (coding).** The prompt is built only from `transcripts` (id, speaker, time, text) and the
  scheme with definitions. It asks for `{"codes":[{id, code}]}`. Utterances go in batches of 40. Output is
  validated against batch ids and the fixed code set. Missing or invalid items are retried once; items still
  invalid stay uncoded and are reported in the status ("N could not be coded"). I added no human review step,
  because the design has none after `model_2 assign`. The codes are shown in a read-only table.
- The two model roles are separate: model_1 is the speech-to-text backend, model_2 is a Claude configuration with
  its own system prompt.

## Libraries and stack
- Node 20 + Express 5 is the only runtime dependency. The frontend is vanilla JS with no build step, plus
  hand-written SVG and CSS. Tests use `node:test` (7 tests covering VAD, every extract/translate step, interval
  clipping, model output validation and CSV parsing). There is no type checker (plain JS).
- Persistence is JSON files under `data/sessions/<id>/`, with per-session serialized writes.
- **Demo generator** (`npm run sample`): a 6-minute scenario with 4 nurses (RN1–RN4) and a deteriorating
  post-operative patient in Bed 1 (the priority zone), with a MET call. It produces:
  - 45 utterances synthesized with macOS `say` in different voices, placed on per-nurse tracks with 3% crosstalk
    and noise;
  - 1 Hz positions;
  - an SVG floor plan;
  - 6 seeded teacher tags and 2 notes.
  
  It has **no video**, so P11 needs a video uploaded by the teacher.

## Verification
- `npm test`: 7/7 pass.
- Walked through with the running server:
  - P3–P6 auto-ran on the demo data (45 speech segments, 16 zone rows, 12 ties).
  - P7 transcribed 45 utterances and the Claude CLI coded all 45, with sensible codes.
  - P8 produced all four `_2` visuals.
  - P9/P10 projection returned the selected views; P1/P2 endpoints worked, and invalid tags were rejected.
  - P11 was checked with a dummy uploaded file: the excerpt was created, range requests returned 206, and the video
    projected. The dummy was removed afterwards.
- The SVG visuals were rendered to PNG and inspected; this led to a fix of oversized arrowheads.
- I could **not** drive the browser UI itself (no headless browser on this machine). Front-end code was
  syntax-checked and the API paths each button calls were exercised directly.

## Did the design remind me of a published system?
Yes. Even without the name, the combination of a *ward layout*, *priority behaviours* from positions, a *sociogram*
from proximity plus speech, a *communication network* from coded transcripts, *teacher event tags* and
*projected views* for debrief strongly suggests the Monash University line of work on multimodal teamwork analytics
in nursing simulation. That work is by Roberto Martinez-Maldonado, Vanessa Echeverria, Gloria Fernandez-Nieto,
Linxuan Zhao, Dragan Gašević and colleagues. The closest match I know is **TeamSlides**, a multimodal teamwork
analytics tool for teacher-guided reflection, projected in the classroom (Fernandez-Nieto et al., around LAK 2024).
Related work includes their epistemic-network analyses of nurses' spatial and communication behaviours, and Zhao et
al.'s work on coding team communication with GPT (around 2023). I am not certain of exact titles or venues, and
I did not look anything up.

Choices that came from that background knowledge rather than from the design:
- the nursing ward / deteriorating-patient scenario, a MET call, nurse ids like RN1–RN4, and a single "priority
  patient" bed defining priority behaviours;
- one lapel microphone per nurse and indoor positioning sensors as the data sources;
- defining sociogram ties as "A speaks while physically close to B" (proximity plus speech);
- an ENA-style moving-window co-occurrence network for the communication network;
- the teacher tagging events live on a tablet-style button grid, and selecting debrief intervals by those tags;
- the "project selected visualisations to the class screen" interpretation of `[tool_2 execute]`;
- the teamwork coding scheme (task allocation, escalation, information sharing, closed-loop communication), which
  is inspired by clinical teamwork frameworks used in that research.

The concrete UI layout, visual encodings, thresholds (2 m, window 3, VAD parameters), prompts and stack are my
own and do not reproduce any specific published interface.
