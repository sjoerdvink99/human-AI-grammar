# Sketch Graph — node-based creative coding with a language model

An implementation of the "System X" design in [`design.json`](design.json): artists create p5.js sketches, modify them
with natural-language prompts (with autocomplete and optional *semantic sliders*), tune global variables with
sliders, edit code directly, branch/duplicate, merge, extract properties, compare sketches, regenerate, and prune —
all inside an exploration graph that keeps the history.

![screenshot](docs/screenshot.png)

## Run

Requirements: Node 20+, and the [Claude Code CLI](https://docs.claude.com/claude-code) installed and logged in
(`claude` on the PATH). No API key is needed.

```bash
npm install
npm run build && npm start        # http://localhost:3000
# or, for development (Vite on :5173, API on :3001):
npm run dev
```

Environment variables: `SKETCH_MODEL` (model for code steps, default = CLI default), `SKETCH_MODEL_FAST`
(autocomplete, default `haiku`), `CLAUDE_BIN`, `PORT`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Using it

- **Start**: *+ Blank sketch*, *+ Example…*, or *Import .js* creates a root sketch node.
- **Click a sketch** → the right panel shows a large live view, the prompt box (Modify / Modify + semantic sliders /
  Extract property; suggestions appear as you type, Tab accepts the first), semantic and global-variable sliders,
  the code editor, and Duplicate / Branch / Delete.
- **Shift/⌘-click a second sketch** → *Merge* or *Compare*. The comparison panel lets you reuse its text to modify a
  target sketch.
- **Click an operator box** (on the edges) → its prompt (or the model's merge instruction) and *Regenerate output*.
- The graph is saved in `localStorage`; *Export graph* / *Import graph* save it as JSON.

## Design → code map

Actors: `model` = `callModel()` in [`server/model.ts`](server/model.ts) (the only provider function; uses
`claude -p --output-format json` with `CLAUDECODE` removed); `tool_1` = the Express backend + React/React Flow
interface; `tool_2` = p5.js running in sandboxed iframes ([`SketchFrame`](src/components/SketchFrame.tsx)).

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Initialize sketch | `[tool_2 execute]` | `SketchFrame` (`src/components/SketchFrame.tsx`) |
|  | `[tool_1 compose]` → history | `addRoot` (`src/history.ts`), `initSketch` (`src/App.tsx`) |
| 2 Modify through NL | `[human select]` | `onNodeClick` (`src/App.tsx`) |
|  | `[tool_1 extract]` | `executeOperator` reads source sketch (`src/App.tsx`) |
|  | `[human specify]` | `PromptBox` mode *Modify* (`src/components/PromptBox.tsx`) |
|  | `[tool_1 compose]` → modification_request | `modificationRequest` (`server/prompts.ts`) |
|  | `[model modify]~` | `POST /api/modify` → `generateCode` (`server/index.ts`) |
|  | `[tool_2 execute]`, `[tool_1 compose]` | `addDerived` (`src/history.ts`) + `SketchNodeView` (`src/components/GraphNodes.tsx`) |
| 3 Prompt autocomplete | `[tool_1 compose]` → autocomplete_request | debounced effect in `PromptBox`; `autocompleteRequest` (few-shot) |
|  | `[model generate]~` → prompt_suggestions* | `POST /api/autocomplete`, `parseSuggestions` (`server/parse.ts`) |
|  | `[human select]`, `[tool_1 compose]` | suggestion chips / Tab → `accept` in `PromptBox` |
| 4 Semantic mapping | `[model generate]~` → semantic_map | `semanticMapRequest`, `parseSemanticMap` in `POST /api/semantic` |
|  | `[tool_1 compose]` → semantic_generation_request | `semanticGenerationRequest` |
|  | `[model generate]~` → parameterized_code | `generateCode` with a check that all mapped globals exist |
|  | `[tool_2 execute]`, `[tool_1 translate]` → semantic_controls, `[tool_1 compose]` | `SketchFrame`; semantic sliders in `Controls` (`src/components/Controls.tsx`); `addDerived` |
| 5 Adjust semantic params | `[human specify]` → `[tool_1 modify]` → `[tool_2 execute]` (loop) | slider → `setGlobalValue` (`src/globals.ts`) → iframe reload |
| 6 Global variable controls | `[tool_1 extract]` → global_variables | `extractGlobals` (`src/globals.ts`) |
|  | `[tool_1 translate]` → global_controls | *Global variables* sliders in `Controls` |
| 7 Adjust global variables | specify → modify → execute (loop) | slider → `setGlobalValue` |
| 8 Duplicate and branch | select, `[human specify]` branch_operation, extract, execute, compose | *Duplicate* / *Branch* buttons (`Inspector.tsx`) → `duplicateSketch` (`src/history.ts`) |
| 9 Direct code editing | `[human modify]` → `[tool_2 execute]` (loop) | `CodeEditor` (CodeMirror) in `Inspector.tsx`, debounced reload |
| 10 Semantic merging | select 2, extract, compose | multi-select + *Merge* → `onMerge` |
|  | `[model generate]~` → merge_prompt | `mergeInstructionRequest` in `POST /api/merge` |
|  | `[model generate]~` → merged_code | `mergeCodeRequest` in `POST /api/merge` |
|  | execute, compose | `addDerived` (merge operator shows the merge prompt) |
| 11 Extract property | select, extract, specify, compose | `PromptBox` mode *Extract property*; `extractionRequest` |
|  | `[model extract]~` | `POST /api/extract` |
|  | execute, compose | `addDerived` |
| 12 Compare sketches | select 2, extract, compose | *Compare* → `runCompare` (`App.tsx`); `comparisonRequest` |
|  | `[model extract]~` → comparison_summary | `POST /api/compare`, `parseComparison`; shown in `ComparePanel` |
| 13 Reuse comparison | select target, extract, specify, compose | `ComparePanel` target radio + prompt (“use ↓” inserts summary text) |
|  | `[model modify]~`, execute, compose | `onApplyComparison` → `POST /api/modify` (operator kind `compare-modify`) |
| 14 Regenerate sketch | select operator, extract, compose, `[model modify]~`, execute | operator node → *Regenerate output* → `executeOperator` |
|  | `[tool_1 modify]` → history | `updateSketch` replaces only the result node's code |
| 15 Prune history | select, `[tool_1 modify]` | *Delete* → `deleteSketch` (reconnects children to parents) |

See [PLAN.md](PLAN.md) for the representation table and [NOTES.md](NOTES.md) for decisions not fixed by the design.
