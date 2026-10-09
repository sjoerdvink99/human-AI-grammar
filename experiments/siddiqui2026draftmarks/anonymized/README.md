# System X

![Screenshot of the rebuilt app](screenshot.webp)

An AI-assisted writing environment with a provenance map, implemented from `design.json` (Human-AI grammar). Its five processes are:

1. Write and use an assistant.
2. Build a labeled provenance map.
3. Brush the map to see the prompts behind a region.
4. Brush the map to see the AI text behind a region.
5. Brush the map to annotate.

## Run

```bash
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # deterministic tool tests (node:test)
npm run check        # syntax check of every module
```

Requirements: Node 20 or later and a logged-in `claude` CLI on the PATH. There are no npm dependencies. Optional environment variables: `CLAUDE_MODEL` (for example `haiku`, for speed), `CLAUDE_BIN`, and `MODEL_TIMEOUT_MS`.

Every model step goes through `callModel()` in `lib/model.mjs`. It spawns `claude -p --output-format json --tools ""` with `CLAUDECODE` removed from the environment. To use a different provider, replace that one function.

## Design → code

| Process | Grammar step | Code |
|---|---|---|
| P1 | `(r1_1)` document | `#doc` textarea, `state.doc` (public/app.js) |
| P1 | `[human specify]` → r2 | `#prompt` + Generate, `generate()` |
| P1 | `[model_1 generate]~` → r3 | `POST /api/generate` → `generateSuggestion()` (server.mjs); suggestion card with loading, Regenerate, Discard |
| P1 | `[human modify]` r1_1 → r1_2 | direct editing plus Insert/Append; **Commit revision** → `commitRevision()` |
| P1 | `[tool_1 extract]` → r4 | `extractProvenanceGraph()` (public/tools.js) |
| P2 | r5 lens | `LENSES`, lens segmented control (`renderLens`) |
| P2 | `[tool_2 select]` → r6 | `selectSubgraph()` |
| P2 | `[model_2 assign]` → r7* | `POST /api/assign` → `assignLabelsModel()` (JSON schema with an enum) |
| P2 | `[tool_2 assign]` → r8* | `assignLabels()` |
| P2 | `[tool_2 compose]` → r9 | `composeGraph()` |
| P2 | `[tool_3 translate]` → r10 | `translateScene()` + `renderMap()` |
| P3 | `[human select]` → r11 | brush in "Show prompts" mode (`onBrushEnd`) |
| P3 | `[tool_3 extract]` → r2 | `hitTest()` + `extractPrompts()` |
| P3 | `[tool_3 translate]` → r10_2 | `translateScene(…, {overlay})` with prompt callouts |
| P4 | `[human select]` → r12, `[tool_3 extract]` → r3, `[tool_3 translate]` → r10_3 | "Show AI text" mode, `extractSuggestions()` |
| P5 | `[human select]` → r13 | brush in "Annotate" mode |
| P5 | `[human generate]` → r14 | inline note form |
| P5 | `[tool_2 modify]` → r9_2 | `addNote()` |
| P5 | `[tool_3 translate]` → r10_4 | re-render with note badges |

See PLAN.md for the representation table and NOTES.md for the decisions the design left open.
