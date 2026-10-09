# NOTES: decisions the design did not determine

The design gives processes, representations and actors. It has no references and no images. Everything below is my own choice.

## Stack and libraries
- **Single npm package**: Node 20 + TypeScript (run with `tsx`) and an Express API. The frontend is React 19 + Vite. d3 is used only for scales, colour interpolators and `polygonContains`. SVG is rendered by React. Python was not used because no Python ML libraries were installed.
- **Persistence**: JSON files under `data/` (`raw/` inputs, `cache/` model_1 output, `versions/vN.json`, `state.json`). There is no database.
- **Tests**: `node:test` via `tsx`. They cover k-mer features, a finite-difference gradient check of the autodiff, and an end-to-end backend run (train → explain → prune).

## Data
- **No real data was available offline.** `server/data/generate.ts` builds a seeded synthetic dataset:
  - 99 real cancer-related gene symbols grouped into 13 functional modules (HR, BER, MMR, NHEJ, checkpoint, cell cycle, RAS, PI3K, SWI/SNF, Fanconi, apoptosis, metabolism, oxidative stress).
  - 9 cancer types as "diseases".
  - SL pairs drawn from a module-compensation matrix, plus 17 curated well-known pairs (BRCA1–PARP1, ARID1A–ARID1B, MTAP–PRMT5, …).
  - A protein KG with 6 node types (Gene, Pathway, BiologicalProcess, CellularComponent, MolecularFunction, Drug) and 6 relations, plus deliberate hub nodes ("Pathways in cancer", "protein binding", "nucleus") that produce uninformative explanations to prune.
  - Random nucleotide sequences with module-specific composition bias, 400–900 nt.
  - Templated text descriptions.
- **Disease of a pair** = the diseases the two genes share. If they share none, it is the union of both genes' diseases.
- **Train/test split**: 80/20 of the SL pairs with a fixed seed. Training pairs become `synthetic_lethal_with` edges in knowledge_graph_1 (the design's "compose" of sl_graph and protein_kg). Held-out pairs are used only by tool_1 evaluate. The split stays fixed across versions so comparisons are fair.

## Models
- **model_1 (biomedical language representation model)**: the brief required the Claude Code CLI. A text-embedding model cannot be emulated by an LLM, so I made model_1 an *interpretable embedding*. The LLM scores each description in [0,1] on 16 fixed biological axes (`DESCRIPTION_AXES` in `server/model/describe.ts`).
  - Each call sends a batch of 25 genes, and 4 batches run in parallel.
  - Replies are validated: every gene must have exactly 16 finite numbers, clamped to [0,1]. A failed batch is retried once.
  - Results are cached by a hash of the inputs.
  - If the CLI is unreachable, a keyword fallback runs and the UI shows a warning banner.
  - Prompt: system = "You are a biomedical language representation model… output a score between 0 and 1 for every axis… JSON only". The user prompt lists the axes and the genes.
- **model_2 (graph neural network)**: **deliberate deviation from the brief's "every model step through `claude -p`"**. Training and running a GNN is numeric optimisation. An LLM call cannot do it or stand in for it in any meaningful way, so model_2 is a real model trained in-process.
  - Architecture: a 2-layer relational GCN. Each node gets a self transform plus a neighbour transform shared across relations, with one learnable softplus weight per relation type. Neighbours are mean-normalised by total degree. Hidden size is 32.
  - Decoder: DistMult.
  - Training: BCE loss on training SL pairs against 2× random negatives that are not known SL pairs; Adam with lr 0.01; 160 epochs; fixed seeds.
  - A small reverse-mode autodiff (`server/gnn/autodiff.ts`) replaces PyTorch.
  - Gene input features are the 80-d gene_features: the 64 3-mer features are z-scored and down-weighted ×0.5, then joined with the 16 z-scored description axes. Non-gene nodes get a node-type one-hot.
- **The swappable LLM function** is `callModel()` in `server/model/provider.ts`. It runs `claude -p --output-format json --append-system-prompt … --max-turns 1 --tools ""`, sends the prompt on stdin, removes `CLAUDECODE` from the environment, and has a 240 s timeout.

## Predictions, paths, evaluation
- **predictions_n**: every gene is scored against every other gene. The top 20 partners per gene are kept (1,980 rows), each with rank, score, diseases, status (`train` = known and in the KG, `test` = known but held out, `novel`), and number of paths.
- **interpretive_paths_n**: simple KG paths of at most 3 hops between the two genes. The direct SL edge between them is excluded, because the label cannot explain itself.
  - Path score = geometric mean over edges of (normalised learned relation weight × (0.5 + 0.5·cosine of the endpoint embeddings)), × 0.85^(hops−1).
  - The top 6 paths per pair are kept. This is my heuristic. The design does not say how paths are produced. Real systems use GNN explainers or attention.
- **Metapath** = node-type/relation sequence with direction ignored. It is put in canonical form by comparing the forward and reversed strings.
- **performance_n**: AUROC, AUPRC, F1/precision/recall at 0.5, Hits@10, and MRR. These are measured on held-out SL pairs against 5× fixed sampled non-SL pairs. Hits@10 and MRR rank a held-out partner among all non-training partners.

## Process 3 details
- **metapath_strategy record**: `{scope, metapath, relation?, nodeId?, edgeIds?}` with four scopes:
  - remove a relation at a node (default; e.g. all "has_function → protein binding" edges)
  - remove a metapath through a node
  - remove every KG edge used by explanation paths of the metapath
  - remove ticked edges of the suspect path
- Before submitting, a live preview shows the number of edges removed and the number of affected pairs.
- **operation_note** is required and stored with the version.
- **Loop / human select**: each retrain creates a new version (v1, v2, …) with a parent pointer. The comparison view offers "Adopt vN and continue refining", which makes it the active version and closes the loop, or "Keep vM". All versions remain in a history table, where any of them can be made active again or compared with its parent.
- **model_comparison**: a metrics table with Δ, the count of novel pairs with score ≥0.5, the change in the targeted metapath's share of explanations, and a before/after slope chart of partner ranks for a chosen gene.
- **Retraining always starts from the active version's KG.** Gene features are reused (gene_features_1 is never recomputed, as in the design).

## Process 4 details
- **embedding_view**: 2D PCA (power iteration) of the GNN's final-layer gene embeddings. Points are coloured and sized by score with the primary gene. Selection is a freehand lasso.
- **Process 4 uses the active version.** The design says it works on predictions_2, the retrained model. When the initial model is active, the view still works but shows a banner suggesting a refinement round first.
- **group_interpretation**:
  - a metapath × gene heatmap of summed path scores
  - chips for intermediate nodes shared by the explanations of ≥2 genes
  - a combined path graph of the top 2 paths per gene, with shared nodes outlined

## Layout, styling, interaction
- One page with four tabs, one per process, sharing selection state. Breadcrumbs show disease / primary gene / partner, and a model-version selector sits in the header.
- **Explore**: three columns: (overview + gene list) | partner table | interpretation.
  - The overview is a stacked horizontal bar per disease (known vs novel pairs with score ≥0.5) plus a score histogram.
  - The gene list shows each gene's top novel partner.
  - The partner table has status badges and filters ("hide training pairs", "only this disease").
- **Interpretation**: a layered node-link graph. Source gene on the left, partner on the right, intermediates in columns by average path position. Edge width = path score, and colours follow node type. A path list sits underneath; hover or click a path to highlight it. A button "Flag selected path as implausible → Refine" carries the path into process 3 as the suspect path. This is how processes 2 and 3 connect in the UI.
- **Refine**: three columns: path patterns (the current pair's paths and an expandable metapath table) | metapath summary (stats tiles, intermediate nodes with KG degree, top-metapath bars) | strategy form with pipeline progress. The comparison and history appear below.
- **Gene inspector modal** (ⓘ): description, diseases, known partners, model_1 axis scores, sequence excerpt.
- Visual style: light dashboard, white cards, dark header, Tableau-like categorical colours for node types, plain CSS.
- The pipeline runs as a background job with step-level status polled every 0.5 s. Re-running process 1 discards all versions.

## Did the design remind me of a published system?
Yes. The design (GNN-predicted synthetic lethal partners, interpretive KG paths, metapath-based KG refinement with memos, retraining and comparison, embedding lasso of partner genes) closely matches **SLInterpreter** (Jiang et al., IEEE VIS / TVCG 2024, "SLInterpreter: an exploratory and iterative human-AI collaborative system for GNN-based synthetic lethal prediction"). It builds on KR4SL-style GNN SL predictors and the SynLethDB / SynLethKG data.

Choices that came from that recollection rather than from the design:
- **Data vocabulary**: I chose synthetic-lethality-style gene modules, cancer types as "diseases", and KG node types modelled on SynLethKG (gene, pathway, GO terms, drug). The design only says "protein knowledge graph" and "disease". My memory of SynLethDB/SynLethKG and KR4SL shaped these. The concrete genes come from general biology knowledge.
- **Metapath-based removal strategies at node/relation granularity, plus a memo**: the design names "removal strategy and memo", but my framing (metapath summary with statistics about intermediate nodes, scope options) is informed by my vague memory of SLInterpreter's "metapath modifier". I do not recall its exact UI, so the layouts here are my own.
- **Calling the 2D projection "embedding view" and comparing a lassoed group's paths**: the design specifies this. I added the metapath × gene heatmap myself.
- **Version history with parent links and before/after rank comparison**: partly inspired by the paper's iterative "retrain and compare" loop; the slope chart is my own choice.
- Not from the paper: the R-GCN/DistMult architecture (KR4SL is different; I used a simpler model I could implement without a deep-learning library), the path-scoring heuristic, the LLM-based interpretable description embedding (the original used a biomedical language model such as BioBERT-style embeddings, as the design's "biomedical language representation model" also suggests), and all visual styling.
