# NOTES — decisions the design did not determine

The design gives only the three process expressions. Goal, descriptions, representation descriptions, references and images are all empty. Everything below was my choice.

## Interpretation of the system
- **Domain.** I read the identifiers (`music_patterns`, `symbolic_sketch`, `sketch_audio`, `music`) as a text-to-music tool. Generation goes through an intermediate symbolic sketch that the user previews and steers before the full piece is generated.
- **How the processes connect.** All three run in one single-page app. Process 1 starts from the intent box ("Sketch it"). Process 2 is the "Re-sketch with these attributes" button while a sketch is shown. Process 3 is "Confirm sketch → generate full music". After a library entry exists, the same re-sketch button runs the refine half of process 3: guidance is regenerated with the library in context, not the previous guidance, because guidance is not in that state.
- **Loops.** Processes 2 and 3 end in the sketch state. Every sketch round is kept in a "Sketch versions" list. Clicking a version restores its attributes, guidance, matched pattern, rules and sketch.
- **`attributes_1` at the end of the loops.** The design writes the closing state with `_1` identifiers. I treat that as "the current version" and increment the attributes version counter shown in the UI (attributes_2, attributes_3, …).

## Representations and data formats
- **music_patterns\* (formal).** I invented a small text DSL, "MSK" (`server/msk.js`). It has `@` header fields (name, tags, tempo, key, mode, meter) and `track <name> wave=<…> vel=<…>: tokens`, with tokens `PITCH:DUR`, `[chord]:DUR`, `r:DUR`, and drum hits `k`/`s`/`h`. Durations are in quarter-note beats, `|` is a bar line, and keys use sharps only. I wrote 12 four-bar seed patterns by hand: pop ballad, lofi, EDM, ambient, rock, waltz, cinematic, funk, folk, boom bap, sad piano, 6/8 lullaby.
- **attributes (record).** Fields: `{genre, mood, tempo_bpm 40–220, key (12 sharps), mode major|minor, energy low|medium|high, instruments[1–6], time_signature 4/4|3/4|6/8, bars 4–64}`. They are validated server-side every time they are produced or edited.
- **guidance\* (language).** 3–6 short composition hints, shown as a list.
- **matched_pattern (formal).** A pattern id from the library plus its source. The model's reason is shown next to it.
- **refinement_rules (record).** Fields: `{tempo_bpm, transpose_semitones, mode, instruments{track→waveform}, velocity_scale, density sparser|keep|denser, repeat 1–8, drop_tracks[], rationale}`. Validation clamps the values, ignores unknown tracks and waveforms, and never drops every track.
- **tool_1 modify.** Deterministic rules are applied in a fixed order: drop → mode change (raise or lower scale degrees 3, 6 and 7 around the tonic) → transpose → tempo → waveforms/velocity → density → repeat → clamp the pitch range.
- **sketch_audio / music (audio).** A deterministic additive/subtractive synthesizer in pure JS (`server/synth.js`). It renders 22.05 kHz mono 16-bit WAV, with drum sounds synthesized from a sine sweep plus noise. Sketch audio is returned as a data URL. Music audio is saved to `data/audio/<id>.wav`.
- **sketch_visual (visual).** A server-rendered SVG piano roll with colour per track, bar numbers, a drum lane and a legend.
- **confirmation (categorical).** `confirm` / `cancel`, collected by a confirm dialog after the "Confirm sketch" button. The server refuses to compose without `confirm`.
- **model_3 generate → music (audio).** No audio-generation model is available; only the Claude CLI is. So model_3 writes a full MSK score from the confirmed sketch, and the same synthesizer renders it to audio. If the MSK is invalid, the model is retried once with the parse error. A real audio model conditioned on the sketch audio would replace this.
- **tool_3 evaluate → alignment_report (evaluation language).** A deterministic analysis of the music's score and audio:
  - tempo, within ±6 BPM;
  - key and mode, using a Krumhansl–Kessler estimate with bass weighting (the relative major/minor counts as a soft match);
  - meter;
  - length, within 25% or 2 bars;
  - energy, from note density × tempo, drums and RMS loudness;
  - instruments, matched to track names with a synonym table.

  The output is a verdict sentence plus ✓/✗ lines and a score "n/6". Thresholds are hand-tuned on the seed patterns.
- **tool_4 compose → music_library\* (record).** Each entry is `{id, created, title, intent, attributes, matched_pattern_id, symbolic_sketch, music_msk, audio_url, alignment{text, score, total}}`, persisted newest-first in `data/library.json`.

## Model steps and prompts
- **Provider.** There is a single `callModel(role, prompt, schema)` in `server/model.js`. It spawns `claude -p --output-format json --model <m> --tools "" --system-prompt <role prompt> --json-schema <schema>` with `CLAUDECODE` removed. It reads `structured_output` and falls back to parsing `result`. Every output is validated again in code.
- **Model roles.** model_1 = `sonnet` ("music producer's assistant"); it does expand, guidance and rules, using one system prompt with a separate user prompt per operation. model_2 = `haiku` ("music retrieval model"); its match output is constrained to an enum of the library's pattern ids, so it is a selection, not a generation. model_3 = `sonnet` ("composer who writes complete pieces in MSK"). All three can be overridden with environment variables.
- **What each prompt contains.** Each prompt is built only from the preceding state:
  - expand: intent + pattern summaries;
  - guidance in process 2: edited attributes + previous guidance;
  - guidance in process 3: edited attributes + the last 5 library entries with their alignment;
  - match: attributes + guidance + pattern summaries;
  - rules: attributes + guidance + the matched pattern source + how the rules are applied;
  - compose: attributes + sketch MSK + pattern names + the MSK grammar.

  model_3 does not receive the sketch audio or the visual because the CLI is text-only. It gets the symbolic sketch they were rendered from.
- **Timeouts and errors.** 240 s timeout per call. Errors appear as a toast, and the failed step turns red in the header progress bar.

## Stack, layout, styling, interaction
- **Stack.** Node 20 + Express 4. No-build vanilla ES-module frontend. `node --test` for tests. No database: the library is a JSON file, and the session state lives in the browser.
- **Layout.** A three-column grid: (1) intent, attributes form, guidance; (2) matched pattern, rules table, piano roll, audio player, collapsible highlighted MSK, confirm button, version history; (3) music player and piano roll, alignment report, library. It collapses to one column below 1100 px.
- **Header.** A sticky bar lists each transformation of the running process in grammar notation (e.g. `[model_1 expand]~`), with pending, running (pulsing), done and error states. This is how generative steps show loading.
- **Attributes form.** Text inputs for genre and mood, number inputs for tempo and bars, menus for key and meter, segmented toggles for mode and energy, and a comma-separated instruments field. Fields edited since the last sketch get an orange outline.
- **Styling.** A warm off-white background, navy accent, coral/teal highlights and a system font.
- **Offline mode.** A mock model (`MOCK_MODEL=1`) supports offline development and tests.
- **Verification.** Tests cover MSK parsing and round-tripping of every pattern, key estimation, the rules engine, rendering, the evaluator, validation, and an end-to-end API walk-through of all three processes. I also ran one manual real-model run through processes 1 and 3, and a headless-browser UI walk-through with the mock model. The screenshot is `docs/screenshot.png`.

## Did the design remind me of a published system?
Partly. The front half (free text → structured musical attributes such as tempo, key, meter, instruments, genre, mood and length → symbolic music) reminded me of **MuseCoco** (Lu et al., 2023). MuseCoco splits text-to-music into text-to-attribute understanding followed by attribute-to-symbolic-music generation, and measures how well the output respects the attributes. The back half (generating audio conditioned on a symbolic or melodic sketch) reminded me of melody-conditioned text-to-audio models such as **MusicGen** with melody conditioning. I don't know of a single published system with this exact pipeline: pattern library matching, LLM-written refinement rules applied by a tool, sketch preview, confirmation, alignment report, and library.

Choices that came from that background knowledge rather than from the design:
- **Attribute fields.** The fields (tempo, key, mode, meter, instruments, genre, mood, length/bars, energy) follow MuseCoco-style musical attributes. The design gave no fields.
- **Alignment report.** I made tool_3 an attribute-by-attribute check of the generated music against the attributes, in the spirit of MuseCoco's attribute-control accuracy. Key estimation uses Krumhansl–Kessler profiles, a standard MIR technique.
- **model_3.** I treated it as "full audio generation conditioned on the sketch", like melody-conditioned MusicGen. I then had to substitute symbolic composition + synthesis because only the Claude CLI was available.
- **Not from that knowledge.** The MSK format, the seed patterns, the refinement-rule vocabulary, and the UI are my own inventions.
