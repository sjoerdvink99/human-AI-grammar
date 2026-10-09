# NOTES — decisions the design did not determine

The design has 7 process expressions and nothing else. Its goal, description, process names and
descriptions, representation descriptions, references and images are all empty. So every content
decision below is mine.

## Domain and data
- **What the graphs are:** synthetic image scene graphs. Nodes are image regions with a semantic `label` and an `area` fraction; edges link regions that touch. Each graph also has a `scene` attribute. The design never says what the graphs contain.
- **Dataset:** 40 graphs (8 each of countryside, beach, city, forest, lake), built from a seeded generator (`server/dataset.ts`). The generator fills a 6×6 label grid, and connected cells with the same label become one node. Graphs have 4–13 nodes.
- **Query matching semantics:** subgraph containment. Each query node maps one-to-one to a target node with the same label, query edges must map to target edges, and extra nodes and edges are allowed. `*` is a wildcard label.

## Model steps (all via `callModel()` in `server/llm.ts` → `claude -p --output-format json`, `CLAUDECODE` unset)
- **model_1 translate (match_embeddings):** each graph gets a 10-d vector over named axes (natural, urban, water, animals, vegetation, people, vehicles, open_sky, structural_complexity, connectivity), each in [0,1]. Batches of 10 graphs. An LLM can't produce real learned dense embeddings, so I used named axes to keep the vectors meaningful.
- **model_2 translate (alignment_embeddings):** each node gets an 8-d vector over named axes (background, foreground_object, natural, man_made, animate, vertical_position_top, centrality, relative_size). Batches of 8 graphs.
- **model_1 match:** one prompt holds the query and up to 20 candidates (compact text plus their match embeddings). It returns `{matches:[{graphId, confidence}]}` and runs in parallel batches over the whole database. Unknown ids are dropped and confidence is clamped. The prompt tells the model the structural rule decides and the embeddings are only supporting evidence.
- **model_2 match:** one prompt holds the query (with its source-node embeddings) and up to 8 matching graphs (with node embeddings). It returns `{alignments:[{graphId, pairs:[[q,t,score]]}]}` with at most 4 candidates per query node. Pairs with invalid ids are dropped.
- **Validation:** embeddings must have the right length (otherwise Process 1 fails with an error and the header shows a Retry button). Values are clamped to [0,1]. JSON is extracted even when the model wraps it in a code fence.
- **Model choice:** the CLI default, which can be overridden with `CLAUDE_MODEL`. Up to 4 model calls run at once (`MODEL_CONCURRENCY`).
- **Caps:** alignment runs on the top 30 exact matches and on up to 40 approximate matches, to bound cost.

## Tool steps
- **database_overview:** a PCA (power iteration) of the match embeddings, shown as a 2-D scatter coloured by scene. Current matches get a red ring.
- **tool extract:** the induced subgraph of the nodes whose force-layout positions fall inside the lasso polygon (point-in-polygon test).
- **tool assign:** the Hungarian algorithm per graph, maximising the total alignment score. Pairs the model did not propose (score 0) are left unassigned.
- **results_view:** a grid of thumbnails. Each corresponded node gets a ring in its query node's colour and the other nodes are dimmed. Each card shows confidence and the percentage of query nodes aligned.
- **result_distribution:** three bar charts: scene, graph size buckets, and model confidence buckets.
- **comparison_view:** the query (laid out at its positions in the source graph) next to the match. Colours link the corresponding nodes, and a table below lists each correspondence with its score.
- **attribute_constraints record:** `{scenes[], minNodes, maxNodes, requiredLabels[], minMatchedArea, minConfidence}`. Filtering runs in the client.
- **approximate_mode:** one of `drop_edge | drop_node | relax_label`, chosen with toggle chips.
- **tool modify:** applies one seeded random relaxation per round. `drop_node` prefers nodes whose removal keeps the query connected and never goes below 2 nodes. `relax_label` keeps at least one concrete label.
- **Loop interpretation (Process 6):** relaxations are cumulative: perturbed_query_2 is derived from perturbed_query_1, then becomes the current query. Every version is kept and shown as a small thumbnail. The loop stops after 3 rounds, once at least 8 new graphs are found, or when the query can't be relaxed further. Each round searches only graphs not already matched. `compose` is a union in which the earliest round wins.
- **Process 7 query:** alignment uses the final (most relaxed) perturbed query. Because the relaxations are cumulative, every approximate match contains it.
- **Process 6 → 7 trigger:** Process 7 starts automatically when Process 6 finishes, since no human step sits between them.
- **Process 1 trigger:** runs once when the server starts and caches to `server/cache/*.json`.

## UI / stack
- **Stack:** TypeScript, an Express 5 backend run with tsx, Vite + React frontend, `d3-force` only for node layouts, SVG rendering, Vitest for the tool functions. No database; state lives in memory plus a JSON cache.
- **Layout:** one page. The left column holds the overview scatter (plus a dropdown fallback for picking a graph), the source graph with a lasso, and the query preview with a Search button. The right column has tabs for Matches, Filtered and Approximate, the result distribution, and the comparison panel, with a sidebar holding the filter and approximate panels.
- **Interaction details:** selecting a new source graph or drawing a new lasso clears earlier results. Comparison is offered only for exact or filtered matches, because Process 4 selects from matching_graphs. Long model calls show spinners and progress text; nothing streams.
- **Styling:** neutral light theme, a fixed colour per region label, and a categorical palette for query-node colours.

## Did the design remind me of a published system?
Yes. It closely matches **GraphQ** (Song et al., IEEE VIS 2022 / TVCG 2023, "GraphQ: Interactive Exploration of Large-Scale Graphs with Neural Subgraph Matching"), as far as I remember it. GraphQ uses NeuroMatch to find graphs containing a query subgraph (model_1, with precomputed neighbourhood embeddings) and NeuroAlign to align nodes (model_2, with node embeddings). Correspondences come from a Hungarian assignment. Queries are built by lassoing a region of a graph picked from an embedding-projection overview. It offers attribute filtering, side-by-side comparison, and an approximate query mode that perturbs the query. One of its demo datasets is MSRC-21 image scene graphs.

Choices that came from that memory rather than from the design:
- reading model_1 as a *subgraph-containment* matcher and model_2 as a *node-alignment* model
- using the Hungarian algorithm for `[tool assign]`
- making the overview a 2-D projection of the graph embeddings
- realising query_region as a lasso over a node-link view of the source graph
- reading approximate mode as query perturbation (dropping edges or nodes) followed by re-matching
- using image scene graphs (regions with labels and areas, adjacency edges) as the data domain, which echoes GraphQ's MSRC-21 use case
- adding the `relax_label` mode and the cumulative-relaxation loop; these are my own extensions, not something I recall from GraphQ

Unlike GraphQ, this build uses an LLM through the Claude CLI in place of trained GNNs. The embeddings are LLM-scored interpretable axes, not learned vectors.
