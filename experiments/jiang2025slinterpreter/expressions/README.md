# System X — synthetic-lethality prediction with knowledge-graph explanations

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (four processes in the Human-AI grammar). A predictor scores gene pairs for synthetic lethality (SL) on a knowledge graph. Each prediction comes with the KG paths that support it. Users can explore predictions, refine the KG through metapath strategies and retrain, and inspect groups of genes in an embedding.

## Run

```bash
npm install
npm run build          # typecheck + build the client into dist/
npm start              # http://localhost:3001  (process 1 runs on startup)
# development: npm run dev  → client on http://localhost:5173, API on :3001
npm test               # pipeline + refinement loop + validation tests (offline model provider)
```

**Model provider:** model_1 calls the local Claude Code CLI (`claude -p … --output-format json`, with `CLAUDECODE` removed from the environment) through `callLanguageModel()` in `server/model/provider.ts`. Its output is cached in `server/cache/`. Settings:

- `MODEL_PROVIDER=offline` switches to a deterministic keyword fallback.
- `CLAUDE_MODEL` picks the model.
- `CLAUDE_BIN` points to a different `claude` executable.

**Data:** `server/data/dataset.ts` is a small illustrative dataset of 44 cancer genes. The protein sequences are synthetic. It is not a curated biomedical resource.

## Design → code

### Process 1 — build & train (tab “1 · Build & train”, runs on server start)
| step | code |
|---|---|
| `[tool_1 compose]` sl_graph + protein_kg → knowledge_graph | `composeKnowledgeGraph()` `server/pipeline/compose.ts` |
| `[tool_1 extract]` gene_sequences → sequence_features | `extractSequenceFeatures()` `server/pipeline/sequenceFeatures.ts` |
| `[model_1 translate]` gene_descriptions → description_features | `translateDescriptions()` `server/model/descriptionFeatures.ts` → `callLanguageModel()` |
| `[tool_1 compose]` → gene_features | `composeGeneFeatures()` `server/pipeline/compose.ts` |
| `[model_2 train]` → trained_model | `trainPredictor()` `server/model/predictor.ts` |
| `[model_2 predict]` → predictions + interpretive_paths | `predict()` `server/model/predictor.ts` |
| `[tool_1 evaluate]` → performance | `evaluatePredictions()` `server/pipeline/evaluate.ts` |
Orchestration: `AppState.runProcess1()` in `server/state.ts`.

### Process 2 — explore predictions (tab “2 · Explore predictions”, `client/src/views/Explore.tsx`)
| step | code |
|---|---|
| `[tool_2 translate]` → overview | `overviewByDisease()` `client/src/tool2.ts` + Overview card |
| `[human select]` disease | click a disease row |
| `[tool_2 select]` → disease_overview | `selectDisease()` |
| `[human select]` primary_gene | click a gene row |
| `[tool_2 select]` → partner_table | `partnersFor()` |
| `[human select]` partner_gene | click a partner row |
| `[tool_2 translate]` → selected_paths + interpretation_view | `GET /api/versions/:v/paths` + `GraphView` (`client/src/components/GraphView.tsx`) |

### Process 3 — refine model (tab “3 · Refine model”, `client/src/views/Refine.tsx`)
| step | code |
|---|---|
| `[tool_2 translate]` → modifier_view | performance, metapath weights, top-path list |
| `[human select]` suspect_path | click a path |
| `[tool_2 translate]` → metapath_summary | `metapathSummary()` `server/views.ts` |
| `[human specify]` metapath_strategy + operation_note | strategy form (action, relation, factor, note) |
| `[tool_1 modify]` → knowledge_graph_2 | `applyStrategy()` `server/pipeline/modify.ts` (validated by `validateStrategy()`) |
| `[model_2 train]` / `[model_2 predict]` / `[tool_1 evaluate]` | `AppState.refine()` → same functions as process 1 |
| `[tool_2 translate]` → model_comparison | `Comparison` component |
| `[human select]` (loop back) | “Adopt modified model” / “Keep previous model” → `AppState.decide()`; all versions and rounds are kept |

### Process 4 — gene groups (tab “4 · Gene groups”, `client/src/views/Groups.tsx`; enabled once predictions_2 exists)
| step | code |
|---|---|
| `[tool_2 translate]` gene_features → embedding_view | `embedding()` `server/views.ts` (PCA) + scatter |
| `[human select]` group_genes | brush or click on the scatter |
| `[tool_2 select]` → group_paths + group_interpretation | `groupInterpretation()` `server/views.ts` + panels and `GraphView` |

Screenshots of each process are in `docs/screenshots/`.
