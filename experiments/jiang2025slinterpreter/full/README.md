# System X — synthetic lethality explorer

![Screenshot of the rebuilt app](screenshot.webp)

An interactive visual analytics app in which a biologist inspects GNN predictions of synthetic lethal (SL) gene pairs and the knowledge-graph paths that explain them. The biologist can prune the knowledge graph with metapath rules, retrain the GNN, compare versions, and compare groups of genes. It is built from `design.json`, a Human-AI grammar design.

## Run

```bash
npm install
npm run dev        # API on :3001 + Vite on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Open the app and press **Run data preparation & initial training** in tab 1. On the first run, model_1 calls the local Claude Code CLI four times (about 20 s). Its results are cached in `data/cache/`.

Other commands: `npm test` runs the tests (gradient check plus an end-to-end backend test), `npm run typecheck`, and `npm run data` regenerates the synthetic inputs in `data/raw/`.

**Data note:** the inputs (99 genes, 185 SL pairs, a 159-node protein KG, sequences and descriptions) are a **seeded synthetic stand-in** made by `server/data/generate.ts`. To use real data, replace the JSON files in `data/raw/` with files of the same shape (`shared/types.ts`).

## Model providers

- **model_1** (biomedical language representation model) runs through `callModel()` in `server/model/provider.ts`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. To use a different provider, change that one function.
- **model_2** (graph neural network) is a relational GCN written in TypeScript (`server/gnn/`). It is trained in-process, not through an LLM.

## Design → code

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 Prepare | `[tool_1 compose]` sl_graph + protein_kg → knowledge_graph | `server/pipeline/compose.ts` `composeKnowledgeGraph` |
| 1 | `[tool_1 extract]` gene_sequences → sequence_features | `server/pipeline/kmer.ts` `extractSequenceFeatures` |
| 1 | `[model_1 translate]` gene_descriptions → description_features | `server/model/describe.ts` `translateDescriptions` → `callModel` |
| 1 | `[tool_1 compose]` → gene_features | `compose.ts` `composeGeneFeatures` |
| 1, 3 | `[model_2 train]` → trained_model | `server/gnn/rgcn.ts` `trainModel` |
| 1, 3 | `[model_2 predict]` → predictions + interpretive_paths | `server/pipeline/predict.ts` `predict`, `paths.ts` `PathExplainer` |
| 1, 3 | `[tool_1 evaluate]` → performance | `server/pipeline/evaluate.ts` |
| 2 Explore | `[tool_2 translate]` → overview | `web/src/views/Explore.tsx` `Overview` |
| 2 | `[human select]` disease → `[tool_2 select]` disease_overview | `Overview` click → `GeneList` |
| 2 | `[human select]` primary_gene → `[tool_2 select]` partner_table | `GeneList` click → `PartnerTable` |
| 2 | `[human select]` partner_gene → `[tool_2 translate]` selected_paths + interpretation_view | `PartnerTable` click → `Interpretation` / `PathGraph.tsx` |
| 3 Refine | `[tool_2 translate]` → modifier_view | `web/src/views/Refine.tsx` `ModifierView` |
| 3 | `[human select]` suspect_path → `[tool_2 translate]` metapath_summary | `ModifierView` → `SummaryView` (`/api/metapath-summary`) |
| 3 | `[human specify]` metapath_strategy + operation_note | `StrategyForm` |
| 3 | `[tool_1 modify]` → knowledge_graph_2 | `server/pipeline/modify.ts` `applyStrategy` (via `Store.retrain`) |
| 3 | `[model_2 train]`, `[model_2 predict]`, `[tool_1 evaluate]` | `Store.trainPredictEvaluate` in `server/pipeline/run.ts` |
| 3 | `[tool_2 translate]` → model_comparison | `Refine.tsx` `Comparison` |
| 3 | `[human select]` → loop to the next round | “Adopt vN and continue refining” / “Keep vM”, plus `History` |
| 4 Compare | `[tool_2 translate]` → embedding_view | `web/src/views/Compare.tsx` `EmbeddingView` |
| 4 | `[human select]` group_genes (lasso) | `EmbeddingView` lasso |
| 4 | `[tool_2 select]` → group_paths + group_interpretation | `/api/group-paths` → `GroupInterpretation` |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
