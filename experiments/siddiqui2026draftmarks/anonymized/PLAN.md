# PLAN — System X

The design (`design.json`) has five processes and no goal, descriptions, representation notes, references, or images. Every identifier is therefore inferred from its role/medium and from how the processes connect. Defaults below were taken without waiting for confirmation, as the experiment instructs.

## Interpretation

An **AI-assisted writing environment with a provenance view**. A writer drafts a document (r1), asks an assistant for text (r2 → r3), and edits the document using the suggestions (r1_1 → r1_2). A tool turns the document plus the logged prompts and suggestions into a provenance graph (r4). The writer picks an analysis lens (r5). A second model labels each sentence under that lens, and the result appears as an interactive node-link map (r10). On the map the writer can brush a region to see the prompts behind it (P3), see the AI text behind it (P4), or attach a note (P5).

## Stack

- Node 20 with no runtime dependencies. `server.mjs` is a plain `http` server that serves static files and two model endpoints.
- Frontend: vanilla ES modules with SVG rendering (`public/`).
- Deterministic tools live in `public/tools.js`, which both the browser and the `node --test` tests import.
- Models: `lib/model.mjs` has `callModel()`, the one swappable function. It spawns `claude -p --output-format json` with `CLAUDECODE` removed from the environment, and uses `--json-schema` when structured output is needed.
- Persistence: browser `localStorage`. The server keeps no state.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 | `doc: {text}` + `docHistory[]` | the writer's document; r1_1 is before the edit and r1_2 is the committed edit | public/app.js |
| r2 | `round.prompt: string` | the request to the writing assistant | public/app.js |
| r3 | `round.suggestion: string` | the assistant's generated text | public/app.js |
| r4 | `ProvenanceGraph {nodes, links}` | sentence, prompt, and suggestion nodes; links for produced, derived (with a similarity weight), and next | public/tools.js |
| r5 | `lens: 'role' \| 'reliance' \| 'tone'` | the categorical analysis lens, chosen with a segmented button | public/tools.js `LENSES` |
| r6 | `ProvenanceGraph` | the subgraph of sentences plus the rounds that feed the document | public/tools.js `selectSubgraph` |
| r7 | `{id,label}[]` | raw model labels, one per sentence | server.mjs `/api/assign` |
| r8 | `{id,label}[]` | final labels after validation against the lens set and deterministic overrides | public/tools.js `assignLabels` |
| r9 | `LabeledGraph` | r6 with a label on each sentence, plus notes (r9_2 after annotation) | public/tools.js `composeGraph` |
| r10 | SVG scene | node-link map: prompt and suggestion lanes above, sentence blocks below, coloured by label; versions _2, _3, and _4 add overlays | public/tools.js `translateScene` + app.js render |
| r11, r12, r13 | `{x,y,w,h}` | brushed rectangle on the map, one per mode | public/app.js |
| r14 | string | the writer's note | public/app.js |

## Transformations

| process | step | code |
|---|---|---|
| P1 | human specify (r2) | prompt textarea in the Assistant panel |
| P1 | model_1 generate~ (r3) | `POST /api/generate` → `generateSuggestion()` in server.mjs; loading state, Regenerate, Discard |
| P1 | human modify (r1_1→r1_2) | document textarea, with Insert-at-cursor/Append helpers; the **Commit revision** button closes the step |
| P1 | tool_1 extract (r4) | `extractProvenanceGraph()` |
| P2 | tool_2 select (r6) | `selectSubgraph()` |
| P2 | model_2 assign (r7) | `POST /api/assign` → `assignLabelsModel()` with an enum JSON schema |
| P2 | tool_2 assign (r8) | `assignLabels()` |
| P2 | tool_2 compose (r9) | `composeGraph()` |
| P2 | tool_3 translate (r10) | `translateScene()` + `renderScene()` |
| P3 | human select (r11) | brush on the map in "Prompts" mode |
| P3 | tool_3 extract (r2) | `extractPrompts()` |
| P3 | tool_3 translate (r10_2) | `translateScene(…, {overlay:'prompts'})` |
| P4 | human select / tool_3 extract (r3) / translate (r10_3) | "AI text" mode, `extractSuggestions()` |
| P5 | human select (r13) | brush in "Annotate" mode |
| P5 | human generate (r14) | inline note box |
| P5 | tool_2 modify (r9_2) | `addNote()` |
| P5 | tool_3 translate (r10_4) | re-render with note badges |

Triggers: P1 runs once per assistant round and can repeat. P2 runs automatically after each Commit revision and whenever the lens changes. P3, P4, and P5 are the three interaction modes of the map.

## Images

The design contains none.

## Open choices (defaults taken)

All recorded in NOTES.md.
