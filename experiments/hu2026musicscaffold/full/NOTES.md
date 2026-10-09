# NOTES — decisions the design did not determine

The design fixed the three processes, their steps, actors, and the short description of each representation.
Everything below was my choice. The plan is in `PLAN.md`. Per the experiment instructions, I took the defaults without
waiting for confirmation.

## Stack and infrastructure

| Topic | Choice |
| --- | --- |
| Stack | Node 20 with ES modules and the built-in `http` module. No npm dependencies. Plain HTML/CSS/JS frontend with no framework or build step. |
| Model provider | One function, `callModel({system, prompt, schema})` in `server/llm.js`. It spawns `claude -p <prompt> --output-format json --system-prompt … --json-schema … --tools ""` with `CLAUDECODE` deleted from the env and `cwd` set to the OS temp dir. It reads `structured_output`, falls back to the first JSON object in `result`, and has a 240 s timeout. `SYSTEMX_MODEL` is optional and passed to `--model`. |
| Fake model | `SYSTEMX_FAKE_MODEL=1` swaps in deterministic canned answers (`server/fake-model.js`) for tests and offline demos. |
| Orchestration | The client runs each process as a chain of HTTP calls, one endpoint per transformation, so the UI can show which step is running. |
| Persistence | Rendered WAV/MIDI files go in `data/media/`. The library is `data/library.json`. Generated `music_1` is held in server memory by id (the client never sends the full score back), so it is lost when the server restarts. Library entries keep it. |
| Tests | `node --test`: one HTTP end-to-end test of processes 1→2→3 with the fake model, plus unit tests for validation, roman numerals, every pattern × meter × mode, tempo/key recovery, and the MIDI header. `npm run check` is a syntax check only. There is no TypeScript toolchain because there are no dependencies, and the `// @ts-check` comments are documentation only. |

## Representations and data formats

| Identifier | Choice |
| --- | --- |
| intent | Free text up to 1200 characters, plus six starter templates: race, rainy afternoon, video game, space, missing a friend, skate park. |
| attributes | `{title, genre, mood, tempo, key, mode, timeSignature, rhythm, instruments, energy, bars}`. Fixed sets: 12 genres, 12 keys, major/minor, 4/4, 3/4 and 6/8, 5 rhythm feels, 8 instruments, energy 1–5, 4 or 8 bars, tempo 60–180. Mood and title are free text. `normalizeAttributes` enforces these on the server for both model output and human edits. |
| guidance | A list of `{attribute, explanation, question}`. `attribute` can also be `overall`. |
| music_patterns | 14 hand-written patterns in a small JSON DSL. Chords are roman numerals per bar of a 4-bar phrase. Melody is `[scaleDegree, startBeat, duration]`. The bass is a style name. Drums are 16th-step grids. Each pattern carries feature tags used for retrieval. |
| matched_pattern | The top pattern plus a top-5 ranking with cosine scores, shown as bars. |
| refinement_rules | `{transposeTo, mode, tempo, swing, voicing, melodyDensity, melodyOctave, drumIntensity, bars, trackInstruments, rationale[]}`. **Learner control is enforced in code.** Key, mode, tempo and bars always equal the learner's attributes. Parts may only use instruments the learner picked. Drums play only if the learner picked drums. |
| symbolic_sketch | A `Score`: tracks of `{pitch, start (beats), dur, vel}`, plus `chordsPerBar` and meter info. It is also exported as a Standard MIDI File (format 1, PPQ 480, GM programs). Chosen instruments that no part uses get a sustained "Layer" track so every chosen instrument is heard. |
| sketch_audio | A mono 22.05 kHz 16-bit WAV from a small additive synthesizer: per-instrument harmonics and envelopes, plus synthesized kick, snare, hat and crash. |
| sketch_visual | A server-rendered SVG piano roll with bar numbers, chord labels, a drum lane, section labels, and a playhead synced to the audio. Clicking it seeks. |
| confirmation | The literal `"confirm"` from a confirm dialog. `generateMusic` refuses to run without it. |
| music | `{id, audioUrl, midiUrl, sections, seconds, visual}`. See model_3 below. |
| alignment_report | `{score %, summary prose, rows[{attribute, wanted, measured, status, note}]}`. Status is one of match, close, off, or listen. |
| music_library | Entries `{id, createdAt, title, status: draft|accepted, attributes, plan{sketch, sketchAudioUrl}, music, alignmentReport}`. |

## Actors

- **model_1 (language model)** has three prompts, one per operation: expand, guidance, and rules. They share a persona of a "friendly music mentor for ages 12–18": short sentences, no lyrics, no copyrighted songs or artists. Each prompt uses only the representations in its preceding state.
  - **Expand** gets the intent plus a catalog of the pattern styles.
  - **Guidance in process 2** gets attributes_2 plus guidance_1, and starts with an `overall` item that names what changed.
  - **Guidance in process 3** gets attributes_2 only, because guidance is absent from that state.
  - **Rules** get the attributes, the guidance, and the matched pattern's DSL.
- **model_2 (lightweight retrieval)** uses hand-built feature embeddings: genre one-hot with partial weight for related genres, mode, rhythm, meter, scaled tempo and energy. It ranks patterns by cosine similarity. It is not a learned model.
- **model_3 (large music model)**: no audio-generation model was available. The stand-in calls `callModel` to compose a full arrangement of 5–7 sections and 28–48 bars, with chords, melodies, energy, bass style, voicing and drum intensity per section. The arrangement is checked by `validateArrangement`, which repairs invalid numerals and notes and rejects songs that are too short or too long. It is then rendered with the same synthesizer, reusing the sketch's instruments, drum groove and layers. **This is the largest deviation from the design's intent.** It is isolated behind `generateMusic` so a real text-to-music model can replace it.
- **tool_1** applies the rules to the pattern. It covers:
  - transposition, with diatonic re-harmonization when the mode changes and chord labels rewritten in the new mode
  - re-metering between 4/4 and 3/4 or 6/8
  - swing, chord voicings (triads, sevenths, power, open) and chord rhythm by feel
  - melody density (sparse or busy) and bass styles
  - drum intensity
  - ending the melody on the tonic
- **tool_3** measures tempo from the rendered audio: onset envelope, a comb autocorrelation, and a log-normal prior around 105 BPM. Half-, double- and dotted-time readings count as "close". It measures key and mode from the score with Krumhansl–Kessler profiles, where a relative key counts as "close". Swing comes from off-beat onset timing. Energy comes from note-event density, with thresholds calibrated on the pattern library. It also checks meter and instrument presence. Genre and mood are explicitly marked "you decide" because they can't be measured deterministically.
- **tool_4** archives the song automatically right after the evaluation, as the design's step order says. "I love it — accept" marks the entry as accepted. That button is my way of ending the process-3 loop ("until they accept it"). It is not a new transformation.

## Layout, styling and interaction

- **Overall layout**: a three-step stepper (Describe → Shape the sketch → Full song) and a slide-in library drawer. Dark theme with a purple-to-pink gradient accent and emoji cues, aimed at teenagers.
- **Long steps**: while a generative step runs, a progress checklist names each transformation and its actor.
- **Errors**: failures show a dismissable banner, and the learner can retry the action.
- **Sketch view**: an attribute editor on the left, using buttons and toggles for the fixed sets, a slider for tempo and selects for genre and key. Guidance appears directly under the attribute it explains, so it sits next to what it judges. The `overall` guidance goes at the top.
- **Sketch view, right side**: the player and piano roll, a MIDI download, "How the sketch was made" (matched pattern, ranking bars, rules rationale, collapsible syntax-highlighted pattern code), and "Earlier versions".
- **Versioning**: every round keeps its attributes, guidance and sketch. Earlier versions can be played and restored ("Go back"), and chips show what changed in each round.
- **Rebuilding**: "Rebuild sketch" is enabled only when attributes changed, or always while revising after a song. "Make the full song" is disabled while there are unrebuilt edits.
- **Revise after a song**: the old guidance is hidden, because process 3's modified state has no guidance, and a note explains that the song is already saved.
- **Song view**: the player and section-labeled piano roll, then the alignment table with status badges and an explanation per row.

## Did the design remind me of a published system?

I did not recognize it as a specific paper I could name with confidence. The target audience (adolescents), reflective questions, and an attributes → MIDI sketch → full song pipeline with alignment review together don't match any one system I can recall reliably. Parts of it reminded me of systems I know:

- **MuseCoco** (Lu et al., 2023) also turns text into explicit musical attributes before generating symbolic music.
  - My attribute vocabulary (tempo, key, meter, instruments, genre, mood/emotion, an energy-like level, length) was influenced by that kind of attribute set, as well as by general music knowledge. The design only said "tempo, key, genre and rhythm, such as".
- **Text-to-audio music models** (MusicLM, MusicGen, and commercial song generators) are what I assume "large music model" refers to.
  - I treated model_3 as a black-box text/symbolic-conditioned audio generator and built a stand-in with the same interface.
  - The full song's section structure (intro, verse, chorus, bridge, outro) comes from general song-form knowledge.
- **Music-education tools** such as block- or loop-based composition tools for young learners influenced the friendly tone, the starter templates and the "explain + ask a reflective question" format of guidance items. The design asks for explanations and reflective questions but not their form.

No choice was copied from a specific system's interface; layout, styling and prompts are my own. The Krumhansl–Kessler key profiles and autocorrelation tempo estimation are standard MIR techniques I used for tool_3, not taken from any one system.
