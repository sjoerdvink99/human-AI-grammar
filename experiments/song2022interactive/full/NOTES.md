# NOTES — decisions the design did not determine

## Stack and libraries
- **Frontend**: Vite + React 19 + TypeScript. No UI or chart library; graphs, scatter plot and bar charts are hand-written SVG. `d3-force` is used only to compute node positions.
- **Backend**: Express on Node, run with `tsx` (no separate compile step).
- **Tests**: Vitest for the deterministic tool steps; `puppeteer-core` with a locally cached headless Chrome for the UI walkthrough (`scripts/smoke.mjs`).
- **State**: plain React `useState` in `src/App.tsx`, one state variable per design identifier (`graphDatabase`, `queryRegion`, `matchingGraphs`, `alignmentScores`, `nodeCorrespondences`, `filteredMatches`, `approximateMatches`, …). Nothing persists across reloads apart from the embedding cache.

## Model provider and model steps
- **Provider**: the Claude Code CLI behind `callModel()` in `server/model.ts`. Options: `-p --output-format json --tools "" --no-session-persistence --system-prompt … --json-schema …`. The prompt goes in on stdin, and `CLAUDECODE` is removed from the environment. The function reads `structured_output` and falls back to pulling JSON out of `result`. It times out after 240 s.
- **No GNN.** The design describes model_1 and model_2 as GraphSAGE-based GNNs. As instructed, both are LLM calls. They are **two separate roles with separate system prompts** (`MODEL_1_SYSTEM`: subgraph matching with order embeddings; `MODEL_2_SYSTEM`: node alignment with cross-graph attention).
- **match_embeddings** (model_1 translate): one vector per graph over 12 named, interpretable dimensions (`count_C … count_Cl, edges_C_C, edges_C_N, edges_C_O, edges_other, rings, max_degree, branch_nodes`). I chose countable features so the order-embedding property ("a subgraph is ≤ its supergraph in every dimension") holds. The design only says "vectors of each graph's neighborhoods". I used one vector per graph, not one per neighbourhood.
- **alignment_embeddings** (model_2 translate): one 8-dimensional vector per node (`degree, in_ring, nbr_C…nbr_Cl, two_hop_size`).
- **Batching**: model_1 translate uses 8 graphs per call, model_2 translate 5, model_1 match 10 candidates, and model_2 match 4 targets per query. Up to 4 calls run in parallel (`MODEL_CONCURRENCY`).
- **Validation of model outputs**:
  - Embedding vectors must have the right length and contain only finite, non-negative numbers. Missing or invalid graphs are retried once; if they still fail, preparation fails visibly in the header.
  - model_1 match results are kept only for known graph ids and only when a cheap necessary condition holds (`canContain`: enough nodes, edges and labels). This guards against hallucinated matches. Confidence is clamped to [0,1].
  - model_2 scores are kept only for node ids that exist in the query and the target.
- **model_1 match prompt**: contains the query graph, the feature definitions, and each candidate graph with its precomputed embedding. It asks the model to embed the query, use dominance as a filter, then verify on the graph. The model's query embedding is requested but not shown.
- **model_2 match prompt**: contains the query with its nodes' embeddings, taken from the source graph's precomputed alignment embeddings (query node ids are source node ids), and each target with its node embeddings. It asks for up to 3 candidates per query node, scored 0–1.
- **Graph text format in prompts**: `G03 [category=aliphatic] nodes: 0:C 1:C … | edges: 0-1 1-2 …`.
- **Spot check**: the model_1 embeddings matched exact counts for 40 of 40 graphs. One model_1 match query (methyl-benzene) had no false positives or false negatives against brute-force subgraph isomorphism.

## Data
- **Database**: 40 synthetic molecule-like graphs from a seeded generator (`server/data.ts`), in 4 categories: aromatic, heterocyclic, fused, aliphatic. Each node has one attribute (`label`, an element C/N/O/S/Cl). Edges are undirected and have no attributes. The design did not specify a domain.
- **File format**: `data/database.json`, an array of `{id, category, nodes:[{id,label}], edges:[{source,target}]}`.
- **Cache**: `data/cache/prepared.json`, keyed by a SHA-1 of the database.

## Process triggers and interaction details
- **Process 1** starts automatically when the server starts if no valid cache exists. The header shows the current stage and progress. A "recompute" link forces it to run again.
- **database_overview**:
  - a 2-D PCA scatter of the match embeddings (structural similarity), coloured by category and sized by node count
  - bars for graphs per category, the graph-size histogram, and node-label counts
  - a thumbnail grid of every graph
  - Clicking a scatter point or a thumbnail selects the source graph.
- **query_region**:
  - Rectangle brush on a 320 px view of the source graph; shift-drag adds to the selection.
  - Clicking a node toggles it.
  - The query must have at least 2 nodes and be connected before Search is enabled. I added this so the approximate loop's "disconnected" stop condition makes sense.
- **tool extract** produces the induced subgraph. It runs live as the region changes, with a preview. The query id is `query(<sourceId>)`.
- **Process 3** runs when the user presses "Search database". Each stage (model_1 match → model_2 match → tool assign) is shown as it runs. Starting a new search clears filtered, approximate and selection state. Stale async results are ignored using a token.
- **tool assign**: the Hungarian algorithm per graph, maximising total score. Pairs the model did not score count as 0, and assignments with score 0 are dropped.
- **results_view**:
  - Cards show each match with corresponding nodes ringed in their query node's colour (each query node gets a fixed colour from a 12-colour palette). Other nodes are faded.
  - A purple bar under each card shows model_1 confidence, and hovering shows the rationale.
- **result_distribution**: the overview scatter with matches highlighted, bars of matches per category and per size bin over the database totals, and a histogram of model confidence.
- **Process 4**:
  - Clicking a card opens a comparison panel above the grid. The query is drawn with its source-graph layout, next to the match, with colour-coded correspondences.
  - The panel includes a table of query node → matched node, a label-agreement check, the score, and the model_1 rationale.
- **Process 5**:
  - The constraint form has category chips, a minimum count per node label, and a min/max graph size. "Apply filter" runs the tool select and switches to a "Filtered" tab; "Clear filter" returns to all matches.
  - Constraints filter exact matches only. The design's process 5 starts from matching_graphs.
- **Process 6**:
  - Checking "Enable approximate search" starts the loop immediately if results exist. If the mode is already on, the loop also runs after every new search.
  - "max steps" defaults to 3, range 1–8.
  - The removed node is the lowest-degree node, with ties going to the last node in order.
  - The loop stops when it reaches max steps, when the perturbed query is disconnected (that query is not searched), or when the query is down to 2 nodes.
  - Each step's model_1 match excludes exact matches and graphs already accumulated. The step log lists the removed node and how many graphs each step added.
- **Process 7** runs automatically when the loop finishes. Each approximate match is aligned against the **perturbed query that retrieved it**; the design's expression names only `perturbed_query_1`. Cards show a "−k nodes" badge. The comparison view shows the perturbed query and lists the removed nodes.
- A collapsible "alignment scores & node correspondences" table shows the raw tabular representations, with assigned pairs ticked.

## Layout and styling
- **Layout**: three columns: (1) database overview, (2) query construction plus the constraint and approximate panels, (3) results with comparison, tabs, grid and distribution. The header is a dark bar with the preparation status.
- **Colours**: elements (C grey, N blue, O red, S yellow, Cl green) fill nodes. Query-node colours appear as rings. Category colours are used for scatter points and tags. The look is a neutral light UI in the system font.

## Things not implemented or simplified
- No embedding-based nearest-neighbour search in code. Retrieval is done entirely by model_1 calls over all candidates, which takes about 10–20 s per search.
- No upload UI for databases; to use other data, replace the JSON file.

## Did the design remind me of a published system?
Yes. The design (example-based subgraph query by brushing, a GraphSAGE matching GNN plus a GraphSAGE node-alignment GNN with cross-graph attention, conflict resolution of assignments, constraint filtering, and approximate search by removing low-degree nodes) strongly reminded me of **GraphQ** from Bosch Research (Song et al., "Interactive Visual Pattern Search on Graph Data via Graph Representation Learning", IEEE VIS 2021 / TVCG). It builds on **NeuroMatch** for subgraph matching and proposes **NeuroAlign** for node alignment. I did not look the paper up. The following choices came from that recollection rather than from the design:
- **Order embeddings.** The model_1 prompt's "order-respecting embeddings / dominance filter" framing and the choice of countable features come from my memory of NeuroMatch.
- **Hungarian algorithm** for the tool assign step. The design only says "resolves conflicting assignments", and I believe the paper used a similar combinatorial assignment.
- **Molecule-like example data.** I recall chemistry or molecule-style datasets among GraphQ's use cases, though I'm not sure of the exact datasets.
- **Similarity scatter as the database overview** (a 2-D projection of graph embeddings plus statistic charts). This is partly from my memory of that system's overview panel.
- **Side-by-side comparison with colour-coded corresponding nodes.** The design already implies this; my recollection reinforced it.

Everything else (three-column layout, constraint form fields, step log, tabs, prompts, validation rules, batching, synthetic data generator) is my own choice.
