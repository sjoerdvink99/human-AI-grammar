# PLAN — System X

The design has four processes with no goal, no descriptions, no representations, no references and no images.
From the identifiers it is a **synthetic-lethality (SL) prediction** system: a knowledge graph (KG) built from an SL graph
plus a protein KG, gene features from sequences and descriptions, a learned link predictor that outputs SL predictions
with interpretive KG paths, and three interactive views: exploring predictions, refining the KG through metapath
strategies, and exploring gene groups in an embedding.

I'm taking my recommended defaults without waiting for confirmation, as instructed.

## Stack (empty repo → minimal stack)

- One npm package. **Backend**: Node 20 + Express, TypeScript run with `tsx`. **Frontend**: React 18 + Vite + TypeScript, D3 for charts/graphs.
- Persistence: in-memory session state on the server, with the model_1 output cached to `server/cache/` (JSON).
- Model provider: the `claude` CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env), behind `callLanguageModel()` in `server/model/provider.ts`.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| sl_graph | graph | known SL gene pairs (gene–gene edges, cancer context) | `server/data/dataset.ts` |
| protein_kg | graph | entities gene/pathway/GO process/disease/drug + typed relations | `server/data/dataset.ts` |
| gene_sequences* | formal | protein sequence string per gene (synthetic, deterministic) | `server/data/dataset.ts` |
| gene_descriptions* | language | one-paragraph function summary per gene | `server/data/dataset.ts` |
| knowledge_graph (v1, v2…) | graph | `{nodes, edges, version}` merged SL graph + protein KG | `server/pipeline/compose.ts` |
| sequence_features* | numeric | 20 amino-acid composition + length + hydrophobicity per gene | `server/pipeline/sequenceFeatures.ts` |
| description_features* | numeric | 12 functional-dimension scores (0–1) per gene, from model_1 | `server/model/descriptionFeatures.ts` |
| gene_features* | numeric | concatenated, z-normalized vector per gene | `server/pipeline/compose.ts` |
| trained_model (v1, v2…) | numeric | logistic-regression weights over metapath counts + feature similarity | `server/model/predictor.ts` |
| predictions (v1, v2…) | tabular | rows gene_a, gene_b, score, rank, known, diseases | `server/model/predictor.ts` |
| interpretive_paths* | graph | per predicted pair, KG paths (≤3 hops) with metapath and importance | `server/model/predictor.ts` |
| performance (v1, v2…) | evaluation tabular | AUROC, AUPR, precision@k, F1 on held-out SL pairs | `server/pipeline/evaluate.ts` |
| overview | visual | per-disease bar chart of predicted pairs + score distribution | `client/src/views/Overview.tsx` |
| disease | selection categorical | one disease | client state |
| disease_overview | visual | ranked primary-gene list for the disease | `client/src/views/Explore.tsx` |
| primary_gene | selection categorical | one gene | client state |
| partner_table | tabular | predicted partners for primary gene in disease | `client/src/views/Explore.tsx` |
| partner_gene | selection categorical | one gene | client state |
| selected_paths* | graph | interpretive paths for (primary, partner) | client |
| interpretation_view | visual | node-link view of selected paths | `client/src/components/PathGraph.tsx` |
| modifier_view | visual | performance + metapath importance + top paths list | `client/src/views/Refine.tsx` |
| suspect_path | selection graph | one path clicked in the modifier view | client state |
| metapath_summary | visual | stats for the suspect path's metapath across all paths | `client/src/views/Refine.tsx` |
| metapath_strategy | instruction record | `{metapath, action: remove_edges/downweight/upweight/exclude_metapath, relation, weight}` | `shared/types.ts` |
| operation_note | evaluation language | user's free-text reason | `shared/types.ts` |
| model_comparison | visual | before/after metrics + rank shifts | `client/src/views/Refine.tsx` |
| embedding_view | visual | 2D PCA scatter of gene_features, colored by predicted-pair count | `client/src/views/Groups.tsx` |
| group_genes* | selection categorical | brushed genes | client state |
| group_paths* | graph | interpretive paths touching the group | server `/api/groups` |
| group_interpretation | visual | metapath frequency bars + merged path graph | `client/src/views/Groups.tsx` |

## Transformations

| process | actor op | implementation |
|---|---|---|
| 1 | tool_1 compose (sl_graph + protein_kg → knowledge_graph) | `composeKnowledgeGraph()` server/pipeline/compose.ts |
| 1 | tool_1 extract (sequences → sequence_features) | `extractSequenceFeatures()` |
| 1 | model_1 translate (descriptions → description_features) | `translateDescriptions()` → `callLanguageModel()` (Claude CLI) |
| 1 | tool_1 compose (→ gene_features) | `composeGeneFeatures()` |
| 1 | model_2 train | `trainPredictor()` server/model/predictor.ts |
| 1 | model_2 predict | `predict()` → predictions + interpretive_paths |
| 1 | tool_1 evaluate | `evaluatePredictions()` server/pipeline/evaluate.ts |
| 2 | tool_2 translate → overview | `Overview` component |
| 2 | human select disease | click a bar |
| 2 | tool_2 select → disease_overview | `selectDisease()` filter |
| 2 | human select primary gene | click a gene row |
| 2 | tool_2 select → partner_table | `partnersFor()` |
| 2 | human select partner | click a partner row |
| 2 | tool_2 translate → selected_paths + interpretation_view | `PathGraph` |
| 3 | tool_2 translate → modifier_view | `Refine` component |
| 3 | human select suspect_path | click a path |
| 3 | tool_2 translate → metapath_summary | `metapathSummary()` |
| 3 | human specify strategy + note | strategy form |
| 3 | tool_1 modify KG | `applyStrategy()` server/pipeline/modify.ts |
| 3 | model_2 train / predict, tool_1 evaluate | same functions, on KG v2 |
| 3 | tool_2 translate → model_comparison | comparison panel |
| 3 | human select (loop) | “Adopt modified model” / “Keep previous model” → back to modifier view; all rounds kept |
| 4 | tool_2 translate → embedding_view | PCA scatter |
| 4 | human select group | brush on scatter |
| 4 | tool_2 select → group_paths + group_interpretation | `/api/groups` |

## Open choices and defaults

- **model_2 is not an LLM**: it's a learned link predictor (logistic regression on metapath counts), trained locally. Calling an LLM to "train" a graph model makes no sense, and model_1 is the only language-model step. See NOTES.md.
- Data: a small hand-made demo dataset (~40 DNA-repair / cell-cycle cancer genes); sequences are synthetic.
- Layout: four tabs, one per process, plus a header showing the current model version and its metrics.
- Process 1 runs automatically when the server starts (and can be re-run from the Pipeline tab).
- Process 4 needs predictions_2, so it's enabled after at least one refinement round in process 3.
