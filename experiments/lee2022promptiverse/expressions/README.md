# System X

![Screenshot of the rebuilt app](screenshot.webp)

Turns a transcript into a curated concept knowledge graph, then derives question prompts from it
(single prompts, prompt dyads, scaffolding prompt sequences). Built from `design.json` (Human-AI grammar).

## Run

```bash
npm install
npm run dev        # Express API on :3001 + Vite on :5173 → open http://localhost:5173
npm test           # vitest for the deterministic tools
npm run build      # typecheck + production build;  npm start serves dist/ on :3001
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed
from the environment). The only provider boundary is `callModel()` in `server/model.ts`.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model_1 extract]` transcript → candidate_entities*, candidate_relations | `server/model1.ts` `extractCandidates()`, `POST /api/extract` |
| 1 | `[human select]` initial_entities* | `src/components/ExtractPanel.tsx` (checklist) |
| 1 | `[tool_1 compose]` → knowledge_graph | `src/tools/tool1.ts` `composeGraph()` |
| 2 | `[tool_1 match]` → entity_suggestions* | `tool1.ts` `matchEntitySuggestions()` |
| 2 | `[human select]` selected_entity | `src/components/EntityPanel.tsx` |
| 2 | `[tool_1 modify]` → knowledge_graph (loop) | `tool1.ts` `addEntity()` |
| 3 | `[human select]` source_entity | click a node in `GraphView.tsx` (mode 3) |
| 3 | `[tool_1 match]` → related_entities* | `tool1.ts` `matchRelatedEntities()` |
| 3 | `[human select]` entity_pair | `RelationPanel.tsx` list, or click a second node |
| 3 | `[model_2 assign]` → recommended_classes* | `server/model2.ts` `recommendClasses()`, `POST /api/recommend-classes` |
| 3 | `[human assign]` relation_class | class buttons in `RelationPanel.tsx` |
| 3 | `[tool_2 generate]` → prompt_preview | `src/tools/tool2.ts` `generatePrompt()` |
| 3 | `[tool_1 modify]` → knowledge_graph (loop) | `tool1.ts` `addRelation()` |
| 4 | `[human select]` annotation | click node/edge in `GraphView.tsx` (mode 4) |
| 4 | `[human modify]` → knowledge_graph (loop) | `AnnotatePanel.tsx` + `updateNode/updateEdge/deleteNode/deleteEdge/reverseEdge` |
| 5 | `[tool_2 select]` → traversal_paths* | `tool2.ts` `selectTraversalPaths()` |
| 5 | `[tool_2 generate]` → single_prompts* | `tool2.ts` `generateSinglePrompts()` |
| 5 | `[tool_2 compose]` → prompt_dyads* | `tool2.ts` `composeDyads()` |
| 5 | `[tool_2 compose]` → scaffolding_prompts* | `tool2.ts` `composeScaffolding()` |

Representation types are in `src/types.ts`, named after the design identifiers.
