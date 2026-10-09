# NOTES — decisions the design did not determine

The design gives only four grammar expressions. It has no goal, no system or process descriptions, no representation descriptions, no references and no images. Everything below is my choice.

## Interpreting the domain
- I read `sl_graph` as a **synthetic-lethality** gene-pair graph and `protein_kg` as a biomedical knowledge graph. I read `metapath_strategy` as a strategy expressed over KG metapaths, and the whole system as an SL link predictor with path-based explanations. These readings come from the identifier names only.
- `disease_1` is one cancer type. A predicted pair gets the diseases both genes share; if they share none, it gets the union of their diseases.
- `primary_gene` and `partner_gene` are the two genes of a predicted SL pair.

## Data
- I wrote a demo dataset of 44 cancer-related genes (`server/data/dataset.ts`):
  - 40 SL pairs, 34 protein-protein interactions, 16 pathways, 10 biological processes, 9 diseases and 13 drugs.
  - The facts are simplified and illustrative.
- **Protein sequences are synthetic**: deterministic pseudo-random strings whose composition depends on the gene's first pathway.
- Train/test split: a hash of each gene pair holds out about 25% of SL pairs and of non-SL pairs. Held-out SL edges are left out of the KG that `[tool_1 compose]` builds, so evaluation has no leakage.

## Model steps
- **Provider:** model_1 calls the local Claude Code CLI behind `callLanguageModel()` (`server/model/provider.ts`). It spawns `claude -p <prompt> --output-format json --append-system-prompt <system>`, with `CLAUDECODE` deleted from the environment and the working directory set to the OS temp dir. The code reads the `result` field.
- **model_1 translate prompt:** the model scores each gene description from 0 to 1 on 12 fixed functional dimensions (DSB/HR repair, BER, MMR, replication stress, checkpoints, mitosis, chromatin, oncogenic signaling, tumor suppression, metabolism, transcription, drug target).
  - All 44 genes go in one batched call that returns JSON `{"features": {GENE: [12 numbers]}}`.
  - Validation: every gene must be present with exactly 12 finite numbers, clamped to [0, 1]. A failed call or invalid output gets one retry.
  - The result is cached on disk, keyed by a hash of the prompt.
  - Choosing a fixed-dimension scoring scheme was my decision. A language model cannot return a real text embedding through the CLI.
- **model_2 is not an LLM.** You asked for every model step to go through the Claude CLI. I did that for model_1 only. `[model_2 train]` and `[model_2 predict]` need a trainable graph predictor, and an LLM prompt cannot be trained or retrained on a modified KG. So model_2 is a local logistic-regression link predictor:
  - Features: per-metapath `log(1 + weighted path count)` over paths of up to 3 hops, plus the cosine similarity of the two genes' feature vectors.
  - Training: L2 penalty, class-balanced, 600 gradient steps.
  - Interpretive path importance = metapath weight × path weight / (1 + total for that metapath on the pair). The top 8 paths per pair are kept.
  - The direct SL edge between a pair is never counted as a path for that pair.
  - This is a deliberate deviation from your instruction. It's isolated in `server/model/predictor.ts`, so a GNN could replace it.
- Offline fallback (`MODEL_PROVIDER=offline`): a keyword scorer that goes through the same `callLanguageModel()`. Tests use it.
- Gene features: z-scored sequence features weighted ×0.5, concatenated with z-scored description features weighted ×2.
- Metrics in `performance`: AUROC, AUPR, Precision@10, Recall@50 and F1 at a 0.5 threshold, all on held-out pairs.

## Strategy format (`metapath_strategy`, instruction record)
- The record is `{metapath, action, relation?, factor?, pathId?}` with four actions:
  - `exclude_metapath`: the KG carries a mask, and the predictor ignores that metapath.
  - `downweight_relation` and `upweight_relation`: multiply the weight of every edge of one relation by a factor.
  - `remove_path_edges`: delete the edges along the suspect path.
- The server validates the strategy. The `operation_note` field is required free text and is stored with the version.
- `[tool_1 modify]` always produces a new KG version, even when the action is a metapath mask.

## Process flow and triggers
- Process 1 runs automatically when the server starts. It can be re-run from tab 1, which resets all rounds.
- The app shows the four processes as four tabs.
- Processes 2 and 3 always use the **current** model version. Process 4 uses `predictions_2`, read as the latest refined version, so its tab is disabled until one refinement round has run.
- Process 3's loop: after the comparison, the user chooses **Adopt modified model** (current = v_new) or **Keep previous model** (current = v_old). Both return to the modifier view.
  - A new round cannot start until the pending one is decided.
  - All versions, KGs and rounds stay in memory, and the round history is shown.
- Versioning: model and KG versions share one counter (v1, v2, …), while the design's `_1` and `_2` only mark before and after within a round.
- State is kept in memory; nothing persists except the model_1 cache.

## Layout, views and interaction
- Header: current model version and its top 3 metrics, plus the provider name. Below it, a tab bar.
- **Tab 1:** the step list with live status and details, a performance table, and a heatmap of the model_1 output (genes × dimensions).
- **Tab 2:** three columns and a full-width card below.
  - Columns: overview bars per disease among the top-N novel pairs (N defaults to 100 and can be edited), the genes ranked within the chosen disease, and the partner table (score bar, rank, known or held-out tags; pairs from other diseases are dimmed).
  - Below: the interpretation view, a force-directed node-link graph with both endpoints pinned left and right, edge width = summed importance, colors by node type and relation. Under it, a path table with chips and metapaths.
  - The overview stays visible after a disease is chosen, so the user can switch diseases. In the design, `overview` is no longer in the state after the selection.
- **Tab 3:** three columns.
  - Left: performance, learned metapath weights and round history.
  - Middle: the important paths behind the top-25 novel predictions; clicking one selects the suspect path.
  - Right: the metapath summary (weight rank, path count, top-50 coverage, frequent intermediate nodes, top pairs, a mini graph) and the strategy form.
  - After retraining, the comparison view shows a metrics table with deltas, the top-20 rank shifts and the pairs that dropped out.
- **Tab 4:** a PCA scatter of gene features, with point color and size showing how many top-100 pairs each gene is in.
  - Select genes with a d3 brush or by clicking.
  - The group interpretation shows metapath importance bars, shared intermediate nodes, pair chips, and a merged force graph of the 20 most important group paths.
- Styling: a light, neutral card UI written in plain CSS. Colors: genes blue, pathways green, processes purple, diseases red, drugs amber; SL edges are red.

## Libraries
- Node 20, Express, TypeScript run with `tsx`, React 18, Vite and D3. Tests use `node:test`.

## Did the design remind me of a published system?
Yes. The combination of SL prediction on a knowledge graph, interpretive paths and metapaths, a "modifier" view where users mark suspect paths and set metapath strategies before retraining, model comparison, and a gene-embedding view reminded me strongly of **SLInterpreter** (a visual-analytics system for interpreting and iteratively refining GNN-based synthetic-lethality prediction, IEEE VIS 2024). It in turn builds on KG-based SL predictors such as KR4SL / PiLSL-style models. I did not look it up.

Choices that came from that recollection rather than from the design:
- Reading the domain as SL prediction for cancer genes, with diseases as cancer types, and naming the app around SL.
- Treating `metapath_strategy` as edits that exclude or reweight metapaths and relations, then retraining. I remembered a "metapath strategy" being used to steer the model. The specific action set is my own.
- Framing process 3 as suspect-path inspection → metapath summary → strategy plus operation note → retrain → compare, and labeling the views "modifier view" and "model comparison". The identifiers came from the design; the expectation that a suspect path is a spurious explanation came from memory.
- In process 2, the drill-down order disease → primary gene → partner gene → paths, and using held-out and known SL labels in the tables.
- Using DNA-repair and cell-cycle genes (BRCA–PARP and similar) for the demo data.

Not taken from it: the original used a GNN with path-based attention. Mine is a logistic-regression metapath model, its importance scores and layouts are my own, and none of its actual UI was reproduced (I don't remember it in detail).
