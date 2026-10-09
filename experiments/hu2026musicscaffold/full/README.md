# System X — Music Studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app that helps adolescents make music: describe an idea in words → get editable musical attributes with
explanations and reflective questions → listen to a playable MIDI sketch with a piano roll → refine → generate a full
song → see how well it matches the plan → keep it in a music library. Built from `design.json` (Human-AI grammar design).

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) logged in. No `npm install` is needed (no dependencies).

```bash
npm start            # http://localhost:5173 — model steps call `claude -p` (CLAUDECODE removed from its env)
npm run demo         # same app with a deterministic fake model (offline, instant)
npm test             # API end-to-end test of all three processes + music-theory/analysis tests (fake model)
npm run check        # syntax check of all sources
```

Environment variables: `PORT`, `SYSTEMX_MODEL` (e.g. `sonnet`, passed to `--model`), `SYSTEMX_MODEL_TIMEOUT_MS`,
`SYSTEMX_DATA_DIR` (default `./data`: rendered audio/MIDI and `library.json`), `SYSTEMX_FAKE_MODEL=1`.

All model calls go through one function, `callModel()` in `server/llm.js`; swap its body to change provider.

## Design → code

Actors: model_1 = language model (`server/model1.js`), model_2 = lightweight retrieval model (`server/model2.js`),
model_3 = music model (`server/model3.js`), tool_1 = symbolic refinement (`server/tool1-refine.js`),
tool_2 = MIDI preview & visualization (`server/tool2-preview.js` + `server/synth.js`), tool_3 = alignment analysis
(`server/tool3-alignment.js`), tool_4 = music library (`server/tool4-library.js`).

### Representations

| Identifier | Where |
| --- | --- |
| intent | textarea + starter templates, `public/app.js` (`state.intent`) |
| music_patterns | `server/patterns.js` (`MUSIC_PATTERNS`, JSON DSL) |
| attributes | `server/schema.js` (`normalizeAttributes`, fixed sets) · editor in `public/app.js` (`attributeField`) |
| guidance | `server/schema.js` (`normalizeGuidance`) · shown under each attribute field |
| matched_pattern | `server/model2.js` (`matchPattern` → `matched`, `ranking`) |
| refinement_rules | `server/schema.js` (`normalizeRules`) |
| symbolic_sketch | `Score` in `server/tool1-refine.js`; downloadable `.mid` |
| sketch_audio / sketch_visual | WAV + piano-roll SVG from `server/tool2-preview.js` |
| confirmation | confirm dialog in `public/app.js` (`state.confirmation = 'confirm'`), required by `generateMusic` |
| music | `server/model3.js` (`generateMusic`) |
| alignment_report | `server/tool3-alignment.js` (`analyzeAlignment`) |
| music_library | `data/library.json` via `server/tool4-library.js`; drawer in `public/app.js` |

### Transformations

| Process | Step | Endpoint | Code |
| --- | --- | --- | --- |
| 1 | `[model_1 expand]~` intent + patterns → attributes + guidance | `POST /api/expand` | `expandIntent` (`server/model1.js`) |
| 1, 2, 3 | `[model_2 match]` | `POST /api/match` | `matchPattern` (`server/model2.js`) |
| 1, 2, 3 | `[model_1 generate]~` → refinement_rules | `POST /api/rules` | `generateRefinementRules` (`server/model1.js`) |
| 1, 2, 3 | `[tool_1 modify]` → symbolic_sketch | `POST /api/refine` | `refinePattern` (`server/tool1-refine.js`) |
| 1, 2, 3 | `[tool_2 translate]` → sketch_audio + sketch_visual | `POST /api/preview` | `renderPreview` (`server/tool2-preview.js`) |
| 2 | `[human modify]` attributes_1 → attributes_2 | — | attribute editor + "Rebuild sketch" (`rebuildFromDraft`, `public/app.js`) |
| 2 | `[model_1 generate]~` attributes_2 + guidance_1 → guidance_2 | `POST /api/guidance` (with `previousGuidance`) | `generateGuidance` |
| 3 | `[human specify]` → confirmation_1 | — | "I'm happy — make the full song" + dialog (`makeFullSong`) |
| 3 | `[model_3 generate]~` → music_1 | `POST /api/music` | `generateMusic` (`server/model3.js`) |
| 3 | `[tool_3 evaluate]` → alignment_report_1 | `POST /api/align` | `analyzeAlignment` (`server/tool3-alignment.js`) |
| 3 | `[tool_4 compose]` → music_library_1 | `POST /api/library` | `archiveSong` (`server/tool4-library.js`) |
| 3 | `[human modify]` (revise after the song) | — | "Revise the plan" (`startRevise`) |
| 3 | `[model_1 generate]~` attributes_2 → guidance_2 | `POST /api/guidance` (no previous guidance) | `generateGuidance` |

Loops: process 2 ends back at the sketch (every round is kept in "Earlier versions" to compare or go back);
process 3 ends back at the sketch, from which the learner confirms again. "I love it — accept" marks the
library entry as accepted and ends the process-3 loop.

## Note on model_3

No music-generation model is available here. `generateMusic` asks the language model (through `callModel`) to
compose a full-song arrangement from the sketch, validates it, and renders it with the built-in synthesizer. Replace its
body with a call to a text-to-music model to use a real one; the rest of the app only uses its return value.
