# NOTES — decisions the design did not determine

The design gives only typed expressions: no name beyond "System X", no goal, no descriptions (system,
process or representation), no references, no images. Everything below is my choice.

## Meaning of the representations

- **Domain.** Graphs are small molecule-like graphs (atom labels C, N, O, S, Cl; bonds as undirected
  edges). I picked this because node-labelled graphs make subgraph matching easy to check by eye.
- **Dataset.** 27 synthetic graphs in five families (benzene, pyridine, thiophene, chain, bicyclic),
  built from a fixed seed in `server/collection.ts`. You can replace them through `data/collection.json`
  or `POST /api/collection`.
- **r2 / r3 ("artifact numeric")** are embeddings. Graph vectors have 8 named dimensions and node vectors
  have 6, all in [0,1]. Named dimensions keep LLM-produced "embeddings" consistent across calls.
- **r4** is a 2-D PCA scatterplot of r2, coloured by family, with a hover preview.
- **r5** is the graph clicked in r4. **r6** is a rectangular brush drawn on r5's node-link drawing. I chose
  a rectangle over a lasso.
- **r7** is the subgraph induced by the nodes inside the rectangle. Each node keeps its source node so its
  r3 embedding can go into model_2's prompt.
- **r8** is the set of graphs that model_1 judges to contain r7 under label-preserving subgraph
  isomorphism. They are sorted by model confidence.
- **r9** is a table of (graph, query node, target node, score), up to 3 candidates per query node.
- **r10** is a one-to-one assignment that maximises total score. Small queries use exact search;
  queries with more than 8 nodes use a greedy fallback. Query nodes with no candidate stay unassigned.
- **r11** is a gallery of small multiples. Aligned nodes are ringed in the query node's colour and all
  other nodes are dimmed.
- **r12** is an alignment matrix with graphs as rows and query nodes as columns. Each cell shows the
  target node coloured by its label, opacity follows the score, and a red outline marks a label mismatch.
  The design lists two visuals in P3, so I made one gallery and one matrix.
- **r13** is a gallery card clicked by the user. **r14** shows the pattern and the match side by side,
  plus a correspondence table with score bars.
- **r15** is a filter record with fields minNodes, maxNodes, mustContainLabel and nameContains. It only
  uses graph properties because r10 is not in P5's state. **r16** is the filtered list. **r17** is a plain
  gallery of r16 with no alignment rings, again because r10 is not in that state.
- **r18** is the atom label to attach. **r19** is the query grown by one node per round: the new node
  attaches to the lowest-degree original pattern node. Every round is kept and shown.
- **r20 / r22** are model_1 matches of the grown query. The candidates are the current results, because r1
  is not in P6's state.
- **r21** is the result after compose: the intersection with the previous results, plus the last round
  each graph survived.
- **Loop stop rule (P6)** is checked in code. The loop stops when a round matches nothing (the result
  reverts to the previous round) or after 4 rounds.
- **r23–r25** repeat the P3 alignment for the final grown pattern and its results.

## Triggers and flow

- Process 1 runs when the server starts and again after a collection upload. The client polls
  `/api/process1`.
- Process 2 is plain interaction. Process 3 runs on a "Search collection" button. Process 4 runs on a
  gallery click.
- Process 5 runs on "Apply filter". Process 6 runs on "Grow & match". Process 7 runs automatically when the
  process 6 loop finishes, if at least one round succeeded.
- If the pattern changes after a search, the app shows a "stale" warning instead of searching again
  automatically.

## Models and prompts

- **Provider.** The Claude Code CLI: `claude -p --output-format json --json-schema <schema>
  --system-prompt … --tools "" --no-session-persistence`, run with `CLAUDECODE` removed. The prompt is sent
  on stdin. Everything goes through `server/llm.ts:callModel`, so the provider can be swapped there.
- **Model.** The CLI default, with optional `CLAUDE_MODEL`.
- **model_1 and model_2** have separate system prompts:
  - model_1 is a "graph-level encoder and subgraph matcher".
  - model_2 is a "node-level encoder and node aligner".
  - Each operation (translate, match) has its own user prompt and JSON schema. The full text is in
    `server/models.ts`.
- **Graph serialisation in prompts:** `g03 "name": nodes n0:C n1:O … | edges n0-n1 …`. Embeddings are
  added as hints in rounded `[0.12,…]` form.
- **Batching.** Graph embeddings are sent 14 graphs per call, node embeddings 8 graphs per call, graph
  matching 16 candidates per call and node matching 6 graphs per call. Batches run in parallel.
- **Validation.** Each call checks that every expected graph or node id is present and that vectors have
  the right length. An invalid output is retried once. Unknown ids are dropped and values are clamped to
  [0,1].
- **Caching.** Results are cached on disk, keyed by a hash of the prompt. The design marks no model step
  as generative (`~`), so identical inputs may reuse results. `MODEL_CACHE=off` disables this.
- **No ground-truth check of model_1's answers.** A deterministic subgraph-isomorphism check would be an
  extra step that the design does not have. In one test with an N–C–C pattern, model_1's 12 matches were
  exactly the 12 that a brute-force check found.

## Stack, layout and styling

- **Stack.** Node 20, Express 5 run with tsx, React 18 + Vite + TypeScript, d3 (force layout and scales),
  and node:test for unit tests of the tool steps. There is no database and app state lives in React.
- **Layout.** One page with three columns:
  1. collection overview (r4) and pattern selection (r5/r6)
  2. query and matches (r7, r11, r12, and r9 in a collapsible table)
  3. tabs for "Inspect match" (P4), "Filter matches" (P5) and "Grow pattern" (P6+P7)
- **Styling.** Atoms use fixed colours (C grey, N blue, O red, S yellow, Cl green). Query nodes use a
  10-colour categorical palette for correspondence rings. The header is dark, the panels are white, and
  loading spinners show which model is working.

## Verification

- `npm run typecheck`, `npm test` (6 tests) and `npm run build` all pass.
- A Playwright walkthrough of the production build reached every transformation in P1 through P7 (see
  `docs/`). The walkthrough was:
  1. select g01
  2. brush a 5-node pattern
  3. 4 matches, aligned
  4. inspect g17
  5. filter
  6. grow with O: round 1 kept 1 graph and round 2 matched none, so the result reverted to round 1
  7. alignment of the grown pattern

## Did the design remind me of a published system?

Yes. The structure strongly reminded me of **GraphQ** (Song et al., "Interactive Visual Pattern Search on
Graph Data via Graph Representation Learning", IEEE VIS 2021). The pattern that matched:

- a graph collection
- two learned models, one for graph-level subgraph matching (NeuroMatch) and one for node alignment
  (NeuroAlign)
- an embedding overview
- a query pattern made by selecting a region of one graph
- an assignment step after node matching
- a results gallery plus a second summary visual
- filtering and query refinement

Choices that came from that recollection rather than from the design:

- reading model_1 as a graph-level "does this graph contain the pattern" matcher and model_2 as a node
  aligner, and reading r9 → r10 as turning node scores into a one-to-one correspondence
- reading r6 as a brushed region on a node-link view, and r7 as the induced subgraph
- reading r11 as a small-multiples gallery with the matched nodes highlighted
- reading r12 as an alignment overview (my matrix is my own design; I don't remember GraphQ's second view
  exactly)

My recollection does not cover the details of GraphQ's query-refinement loop. The "grow the pattern by an
atom label, then intersect" reading of P6 is my own guess from the types. In GraphQ the models are trained
GNNs. Here they are Claude prompted to act as encoders and matchers, because the task required the local
CLI. I did not look up GraphQ or any other source while building this.
