# System X — embedding-space explorer and sentence generator

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 10 processes). Load a set of sentences, see them
as a 2-D map of sentence embeddings, cluster and filter them, learn concept directions, and create new
sentences by steering an embedding along concepts, interpolating between two sentences, or prompting
an LLM. New sentences are placed on the same map and curated before export.

## Run

```bash
npm install
npm run dev        # server on :3001, UI on http://localhost:5173
# or
npm start          # builds the UI and serves everything on http://localhost:3001
npm test           # unit tests (vector maths, k-means, SAE, filter, JSON validation)
npm run typecheck
```

Requirements: Node 20+, the `claude` CLI logged in (all generative/language model steps call
`claude -p --output-format json` with `CLAUDECODE` removed). The first run downloads the
`Xenova/all-MiniLM-L6-v2` embedding model (~90 MB) from Hugging Face; if that fails a hashed
bag-of-words embedding is used and shown in the header.

Environment: `SYSTEMX_CLAUDE_MODEL` (e.g. `sonnet`), `SYSTEMX_LLM_TIMEOUT_MS`, `SYSTEMX_EMBED_MODEL`, `PORT`.

## Workflow

1. **Data** — paste or upload sentences (or use the sample) → *Embed & map*.
2. Click a point to select a sentence.
3. **Clusters** — k-means + LLM cluster names (colours and legend on the map).
4. **Filter** — text / regex / cluster filter, matches highlighted on the map.
5. **Concepts** — *Learn concepts* (sparse autoencoder + LLM labels); then, for the selected sentence,
   click suggested concepts, set strengths, choose a count, *Generate*.
6. **Interpolate** — *Pick target on the map*, choose/edit the endpoint sentence, steps, *Interpolate*.
7. **LLM** — prompt ideas appear for the selected sentence; pick or write one, *Generate*.
8. Outputs from 5–7 appear as diamonds on the map and in **Results**, where you keep/discard/edit and export.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model_1 translate]` dataset → embeddings | `embed()` `server/embed.ts`, `POST /api/dataset` |
| 1 | `[tool_1 translate]` embeddings → positions | `Projector.fit()` `server/project.ts` (UMAP) |
| 1 | `[tool_2 translate]` positions → plot | `MapPlot` `web/src/MapPlot.tsx` |
| 1 | `[human select]` sentence + embedding | point click in `MapPlot` → `selected` in `web/src/App.tsx` |
| 2 | `[tool_3 assign]` cluster_ids | `kmeans()` `server/cluster.ts`, `POST /api/clusters` |
| 2 | `[model_2 generate]~` category_labels | `labelClusters()` `server/ops.ts` |
| 3 | `[human specify]` filter | `FilterPanel` `web/src/panels.tsx` |
| 3 | `[tool_2 select]` filtered_sentences | `applyFilter()` `web/src/filter.ts` + highlight in `MapPlot` |
| 4 | `[model_1 translate]` reference_embeddings | `embed()`, `POST /api/concepts/train` |
| 4 | `[model_3 train]` concept_vectors | `trainSAE()` / `conceptVectors()` `server/sae.ts` |
| 4 | `[tool_4 match]` concept_examples | `topActivating()` `server/sae.ts` |
| 4 | `[model_4 generate]~` concept_labels | `labelConcepts()` `server/ops.ts` |
| 5 | `[tool_4 match]` suggested_concepts | `activations()`, `POST /api/concepts/suggest` |
| 5 | `[human specify]` concept_settings + concept_count | `ConceptPanel` `web/src/panels.tsx` |
| 5 | `[tool_5 modify]` edited_embedding | `steer()` `server/ops.ts` |
| 5 | `[model_5 translate]` inverted_concept_sentence | `invert()` `server/ops.ts` |
| 5 | `[model_6 modify]~` concept_sentences | `polishVariants()` `server/ops.ts` |
| 6 | `[human select]` interpolation_target | map click in pick mode (`MapPlot` `onTarget`) |
| 6 | `[tool_4 match]` endpoint_suggestions | `POST /api/interpolate/suggest` `server/index.ts` |
| 6 | `[human specify]` endpoint_sentence + interpolation_count | `InterpolatePanel` `web/src/panels.tsx` |
| 6 | `[model_1 translate]` endpoint_embedding | `embed()`, `POST /api/interpolate/run` |
| 6 | `[tool_5 interpolate]` interpolated_embeddings | `slerpSteps()` `server/ops.ts` |
| 6 | `[model_5 translate]` inverted_interpolation_sentences | `invert()` |
| 6 | `[model_6 modify]~` interpolation_sentences | `polishEach()` `server/ops.ts` |
| 7 | `[model_6 generate]~` prompt_ideas | `promptIdeas()` `server/ops.ts`, `POST /api/llm/ideas` |
| 7 | `[human specify]` llm_prompt + llm_count | `LLMPanel` `web/src/panels.tsx` |
| 7 | `[model_6 generate]~` llm_sentences | `generateFromPrompt()`, `POST /api/llm/generate` |
| 8–10 | `[model_1 translate]` + `[tool_1 translate]` output positions | `POST /api/project` → `Projector.transform()` |
| 8–10 | `[tool_2 compose]` *_result_plot | `addRound()` `web/src/App.tsx` + overlay layer in `MapPlot` |
| 8–10 | `[human modify]` curated_*_sentences | `RoundView` / `ResultsPanel` `web/src/panels.tsx` |

All language-model calls go through `callLLM()` in `server/llm.ts` (swap the provider there).
