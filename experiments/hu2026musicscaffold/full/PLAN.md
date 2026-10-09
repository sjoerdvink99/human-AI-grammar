# PLAN — System X (music creation for adolescents)

Design: `design.json` (3 processes, no references, no images).
Plan confirmation was not awaited (controlled experiment); the recommended defaults below were taken.

## Stack (repository was empty)

- **Backend**: Node 20, ES modules, built-in `http` only — no npm dependencies, so `npm start` works with no install.
- **Frontend**: one static page (`public/`) in plain JavaScript/CSS, served by the backend.
- **Models**: every model step goes through `callModel()` in `server/llm.js`, which runs
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment.
  Swapping provider = replacing that one function.
- **Persistence**: rendered audio/MIDI files in `data/media/`, music library in `data/library.json`.
- **Tests**: `node --test` (built-in runner); type checking via `// @ts-check` + JSDoc, checked with `tsc` only if available (optional).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| intent | `string` | learner's description of the music (textarea + starter templates) | `public/app.js` |
| music_patterns | `Pattern[]` | 14 symbolic patterns in a small JSON DSL (chords as roman numerals, melody as scale degrees, bass and drum grids, feature tags) | `server/patterns.js` |
| attributes | `Attributes` record | title, genre, mood, tempo, key, mode, timeSignature, rhythm, instruments, energy, bars — enums enforced by `normalizeAttributes` | `server/schema.js` |
| guidance | `Guidance[]` | per attribute: explanation + reflective question | `server/model1.js` |
| matched_pattern | `Pattern` + ranking | best-fitting pattern with similarity scores | `server/model2.js` |
| refinement_rules | `RefinementRules` record | transposition, mode change, tempo, swing, chord voicing, melody density, octave, drum intensity, instrument→track mapping, rationale | `server/model1.js`, validated in `server/schema.js` |
| symbolic_sketch | `Score` (tracks of notes) | multi-track note list (pitch, start beat, duration, velocity) — downloadable as .mid | `server/tool1-refine.js` |
| sketch_audio | WAV URL | synthesized playback | `server/tool2-preview.js` |
| sketch_visual | SVG | piano roll | `server/tool2-preview.js` |
| confirmation | `"confirm"` | the learner's go-ahead (confirm dialog) | `public/app.js` |
| music | `{audioUrl, score, sections, duration}` | full song | `server/model3.js` |
| alignment_report | prose + per-attribute rows | how well the song matches the attributes | `server/tool3-alignment.js` |
| music_library | `LibraryEntry[]` | saved songs with their plans | `server/tool4-library.js` |

Versions: the client keeps every round (`attributes_n`, `guidance_n`, `symbolic_sketch_n`, preview) in a history strip so the learner can compare and revert.

## Transformations

| Process | Actor op | Function / component | File |
| --- | --- | --- | --- |
| 1 | model_1 expand ~ | `expandIntent(intent, patterns)` → `/api/expand` | `server/model1.js` |
| 1,2,3 | model_2 match | `matchPattern(attributes, patterns)` → `/api/match` (feature-vector cosine retrieval) | `server/model2.js` |
| 1,2,3 | model_1 generate ~ (rules) | `generateRefinementRules(...)` → `/api/rules` | `server/model1.js` |
| 1,2,3 | tool_1 modify | `refinePattern(pattern, rules, attributes)` → `/api/refine` | `server/tool1-refine.js` |
| 1,2,3 | tool_2 translate | `renderPreview(sketch)` → `/api/preview` | `server/tool2-preview.js` |
| 2,3 | human modify | attribute editor panel ("Rebuild sketch") | `public/app.js` |
| 2,3 | model_1 generate ~ (guidance) | `generateGuidance(attributes, previousGuidance?)` → `/api/guidance` | `server/model1.js` |
| 3 | human specify | "Make the full song" + confirm dialog | `public/app.js` |
| 3 | model_3 generate ~ | `generateMusic(attributes, sketch)` → `/api/music` | `server/model3.js` |
| 3 | tool_3 evaluate | `analyzeAlignment(attributes, music)` → `/api/align` | `server/tool3-alignment.js` |
| 3 | tool_4 compose | `archiveSong(...)` → `/api/library` | `server/tool4-library.js` |

## Open choices and defaults taken

- **model_3 (large music model)**: no audio model is available. Default: `generateMusic` asks the language model (through `callModel`) to compose a full song arrangement (sections, chord progressions, melody variations) from the sketch, then renders it to audio with the same synthesizer. Isolated behind one function so a real text-to-music model can be dropped in.
- **model_2 (lightweight retrieval)**: hand-built feature embeddings + cosine similarity (no external model).
- **Layout**: three-step stepper (Describe → Shape the sketch → Full song) with a library drawer.
- **Persistence**: JSON file + media folder.
