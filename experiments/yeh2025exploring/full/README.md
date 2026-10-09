# System X — text dataset explorer & augmenter

An interactive visualization tool for exploring an unstructured text dataset and generating
diverse new sentences by three methods: **semantic concepts** (sparse-autoencoder directions),
**embedding interpolation**, and **LLM prompting**. Built from the Human-AI grammar design in
[`design.json`](design.json); the plan is in [`PLAN.md`](PLAN.md) and open decisions in [`NOTES.md`](NOTES.md).

![augment](docs/screenshot-augment.png)

## Run

Requirements: Node 20+, the `claude` CLI logged in (all language-model steps call `claude -p`).

```bash
npm install
npm run dev        # server on :3001 + Vite on http://localhost:5173
# or
npm start          # build, then serve everything on http://localhost:3001
```

On first start the sentence-transformer (`Xenova/all-MiniLM-L6-v2`, ~25 MB) is downloaded into
`.cache/models`. If it cannot be downloaded the server falls back to hashed n-gram embeddings and the
header shows "fallback embeddings".

Environment: `CLAUDE_MODEL` (default `sonnet`), `CLAUDE_CONCURRENCY` (default 4),
`CLAUDE_TIMEOUT_MS`, `EMBED_MODEL`, `PORT`.

Click **Load sample dataset** (160 uncategorised food-delivery feedback sentences) or upload a CSV
(`text` column, optional `category`/`label` column) or a TXT file (one sentence per line).

## Checks

```bash
npm run check   # svelte-check + tsc for the server
npm test        # unit tests for clustering, vector arithmetic, SAE, parsing
CHROME_PATH=... node scripts/ui-walkthrough.mjs   # headless walk through every process (server must run)
```

## Design → code

The model-provider boundary is a single function, `callModel()` in [`server/llm.ts`](server/llm.ts);
it spawns `claude -p --output-format json` with `CLAUDECODE` removed, and validates JSON with zod.

| Process | Step | Code |
|---|---|---|
| 1 Explore and select | `[model_1 translate]` sentences → embeddings | `embed()` in `server/embed.ts`, called by `loadDataset()` in `server/index.ts` |
| | `[tool_1 translate]` embeddings → positions | `Projection.fit()` (UMAP) in `server/project.ts` |
| | `[tool_2 translate]` → plot | `web/src/components/Scatter.svelte` (deck.gl) |
| | `[human select]` sentence | click a point (`Scatter.svelte` `onClick`) or a row (`DataTable.svelte`) → `app.select()` |
| 2 Assign categories | `[tool_3 assign]` | `assignClusters()` k-means++ in `server/cluster.ts` (only when the upload has no categories) |
| | `[model_2 generate]~` | `nameClusters()` in `server/categorize.ts` |
| 3 Filter | `[human specify]` filter | `web/src/components/Filters.svelte` (+ search in `DataTable.svelte`) |
| | `[tool_2 select]` | `app.filtered` derived in `web/src/lib/store.svelte.ts`; plot fades filtered-out points |
| 4 Prepare concepts | `[model_1 translate]` reference → embeddings | `prepareConcepts()` in `server/concepts.ts` |
| | `[model_3 train]` | `trainGatedSAE()` in `server/sae.ts` |
| | `[tool_4 match]` concept examples | top-activating sentences in `prepareConcepts()` |
| | `[model_4 generate]~` | `labelConcepts()` in `server/concepts.ts` |
| 5 Augment with Concepts | `[tool_4 match]` suggested concepts | `suggestConcepts()` in `server/concepts.ts` |
| | `[human specify]` weights + count | `web/src/components/ConceptPanel.svelte` |
| | `[tool_5 modify]` | `steer()` in `server/augment.ts` |
| | `[model_5 translate]` | `invertEmbedding()` in `server/invert.ts` |
| | `[model_6 modify]~` | `fixAndVary()` in `server/augment.ts` |
| 6 Augment by Interpolation | `[human select]` target | draw mode in `Scatter.svelte` (`onDrag*`) |
| | `[tool_4 match]` endpoint suggestions | `nearbyEndpoints()` in `server/augment.ts` |
| | `[human specify]` endpoint + count | `web/src/components/InterpolationPanel.svelte` |
| | `[model_1 translate]` endpoint | `embed()` in `/api/augment/interpolate` |
| | `[tool_5 interpolate]` | `interpolate()` (slerp) in `server/augment.ts` |
| | `[model_5 translate]` | `invertEmbedding()` per vector |
| | `[model_6 modify]~` | `fixGrammar()` in `server/augment.ts` |
| 7 Augment with LLM | `[model_6 generate]~` prompt ideas | `promptIdeas()` (fires when a sentence is selected with the LLM tab open) |
| | `[human specify]` instruction + count | `web/src/components/LLMPanel.svelte` |
| | `[model_6 generate]~` | `llmGenerate()` in `server/augment.ts` |
| 8/9/10 Inspect and curate | `[model_1 translate]` + `[tool_1 translate]` | `/api/project` (`embed()` + `Projection.transform()`), called from `app.addRun()` / `app.reproject()` |
| | `[tool_2 compose]` | generated-points + link layers in `Scatter.svelte` (colour per method) |
| | `[human modify]` edit/delete | `web/src/components/GeneratedTable.svelte` (Results and History tabs) → `app.editGenerated()` / `app.setDeleted()` |
