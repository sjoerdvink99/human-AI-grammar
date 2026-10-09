# System X — knowledge graph authoring and scaffolding prompt generation

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the design in `design.json`. Lecture designers turn a lecture transcript into a knowledge graph
with AI help (tool_1), then generate multi-turn scaffolding prompts by traversing the graph (tool_2).

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) on the PATH. No API key is needed.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
npm test           # unit tests for tool_1, tool_2, and model-output validation
npm run typecheck
```

Optional environment: `CLAUDE_BIN` (path to the CLI), `CLAUDE_MODEL` (passed as `--model`), `PORT`.

The model provider sits behind one function, `callModel()` in `server/llm.ts`; it runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. Replace it to switch providers.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 Initialize | `[model_1 extract]` | `server/model1Extract.ts` `extractKnowledge()` + `validateExtraction()`, `POST /api/extract` |
| 1 | `[human select]` (5 initial entities) | `src/components/TranscriptView.tsx` (click candidate / select text), `src/panels/InitializePanel.tsx` |
| 1 | `[tool_1 compose]` | `shared/tool1.ts` `composeInitialGraph()` |
| 2 Expand entities | `[tool_1 match]` | `shared/tool1.ts` `matchEntitySuggestions()` (recomputed on every graph change) |
| 2 | `[human select]` | `src/panels/EntitiesPanel.tsx`, or click a recommended span in the transcript |
| 2 | `[tool_1 modify]` | `shared/tool1.ts` `addEntity()` |
| 3 Relations | `[human select]` source | click a node in `src/components/GraphView.tsx` or a concept in the transcript |
| 3 | `[tool_1 match]` | `shared/tool1.ts` `matchRelatedEntities()` |
| 3 | `[human select]` pair | `src/panels/RelationsPanel.tsx` related list, or click a second node |
| 3 | `[model_2 assign]` | `server/model2Classify.ts` `classifyRelation()` + `validateClasses()`, `POST /api/classify` |
| 3 | `[human assign]` | class buttons in `RelationsPanel.tsx` |
| 3 | `[tool_2 generate]` preview | `shared/tool2.ts` `generatePromptPreview()` |
| 3 | `[tool_1 modify]` | `shared/tool1.ts` `addRelation()` ("Confirm relation") |
| 4 Revise | `[human select]` | click node/edge in graph or concept in transcript (`App.tsx` → `annotation`) |
| 4 | `[human modify]` | `src/panels/RevisePanel.tsx` + `renameNode/removeNode/setEdgeRelation/reverseEdge/removeEdge` in `shared/tool1.ts` |
| 5 Generate | `[tool_2 select]` | `shared/tool2.ts` `traverseGraph()` |
| 5 | `[tool_2 generate]` | `shared/tool2.ts` `generateSinglePrompts()` |
| 5 | `[tool_2 compose]` dyads | `shared/tool2.ts` `composeDyads()` |
| 5 | `[tool_2 compose]` scaffolds | `shared/tool2.ts` `composeScaffolds()`; UI `src/panels/GeneratePanel.tsx` |

Representation types are in `shared/types.ts`; the fixed relation classes and learning patterns in `shared/relations.ts`.
See `PLAN.md` for the full representation table and `NOTES.md` for decisions the design left open.
