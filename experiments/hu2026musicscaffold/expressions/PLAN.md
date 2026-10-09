# PLAN — System X (text-to-music sketching)

The design has no goal, descriptions, references or images. From the expressions I infer the system works like this. A user writes a musical intent. A model expands it into structured musical attributes and guidance. A second model matches it to a library of symbolic music patterns. The first model then writes refinement rules, and deterministic code applies them to the matched pattern to produce a symbolic *sketch*. That sketch is rendered as audio and as a piano roll. The user can edit attributes and re-sketch (process 2), or confirm the sketch to generate the full music (process 3). The full music is evaluated against the attributes, stored in a library, and the user can keep iterating.

## Stack (empty repo → minimal stack, default taken)
- Node 20 + Express backend (`server/`), plain ES-module HTML/CSS/JS frontend (`public/`), so there is no build step.
- Model provider: the local `claude` CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from env), behind one function `callModel()` in `server/model.js`.
- Persistence: the music library lives in `data/library.json` and `data/audio/*.wav`. Session state lives in the browser.
- Tests use `node --test`.

## Representations
| id | type | contents | file |
|---|---|---|---|
| intent | language (instruction) | free-text description of desired music | `public/app.js` (textarea) |
| music_patterns* | formal (artifact) | seed library of patterns in a small text DSL ("MSK") | `server/patterns/*.msk`, `server/patterns.js` |
| attributes | record (instruction) | `{genre, mood, tempo_bpm, key, mode, energy, instruments[], time_signature, bars}` validated | `server/schemas.js` |
| guidance* | language (artifact) | 3–6 short natural-language composition hints | `server/schemas.js` |
| matched_pattern | formal (artifact) | the id + MSK source of one library pattern | `server/pipeline.js` |
| refinement_rules | record (instruction) | `{tempo_bpm, transpose_semitones, mode, instruments{track:wave}, velocity_scale, density, repeat, drop_tracks[]}` validated | `server/schemas.js` |
| symbolic_sketch | formal (artifact) | MSK source after rules applied | `server/msk.js` |
| sketch_audio | audio | WAV rendered by deterministic synth | `server/synth.js` |
| sketch_visual | visual | SVG piano roll | `server/pianoroll.js` |
| confirmation | categorical (instruction) | `confirm` button (values: confirm / cancel) | `public/app.js` |
| music | audio (artifact) | full piece: model_3 writes extended MSK, synthesized to WAV | `server/pipeline.js` |
| alignment_report | language (evaluation) | deterministic comparison of music features vs attributes | `server/evaluate.js` |
| music_library* | record (artifact) | entries `{id, created, intent, attributes, sketch, music_msk, audio_url, report}` | `server/library.js` |

## Transformations
| process | actor op | function | file |
|---|---|---|---|
| 1 | model_1 expand~ | `expandIntent` → POST /api/expand | server/pipeline.js |
| 1,2,3 | model_2 match | `matchPattern` → POST /api/match | server/pipeline.js |
| 1,2,3 | model_1 generate~ (rules) | `generateRules` → POST /api/rules | server/pipeline.js |
| 1,2,3 | tool_1 modify | `applyRules` → POST /api/apply | server/msk.js |
| 1,2,3 | tool_2 translate | `renderSketch` (synth + piano roll) → POST /api/render | server/synth.js, server/pianoroll.js |
| 2,3 | human modify | attributes form, "Re-sketch" button | public/app.js |
| 2,3 | model_1 generate~ (guidance) | `generateGuidance` → POST /api/guidance | server/pipeline.js |
| 3 | human specify | "Confirm sketch & generate music" button | public/app.js |
| 3 | model_3 generate~ | `generateMusic` → POST /api/compose | server/pipeline.js |
| 3 | tool_3 evaluate | `evaluateAlignment` → POST /api/evaluate | server/evaluate.js |
| 3 | tool_4 compose | `addToLibrary` → POST /api/library | server/library.js |

Loops: processes 2 and 3 end in the sketch state, so the app keeps a sketch version history in the UI for comparison and restoring.

## Open choices (defaults taken)
- Model roles: model_1 = `sonnet` (expand/guidance/rules), model_2 = `haiku` (match, constrained to library ids), model_3 = `sonnet` with a composer prompt. Each is a distinct config in `server/model.js`.
- No audio-generation model is available, so model_3 writes a full symbolic piece and the deterministic synth renders it to audio.
- Layout: three columns. Left: intent + attributes + guidance. Centre: sketch (piano roll, audio, MSK code, version history). Right: full music + alignment report + library.
