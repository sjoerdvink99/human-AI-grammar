# NOTES — decisions the design did not determine

The design fixed the steps, actors, representations, and the frontend stack (Svelte, TypeScript, deck.gl).
Everything below is my own choice.

## Stack and libraries
- **Backend:** Node 20 + Express + TypeScript, run with `tsx`. All state is in memory: dataset, embeddings, UMAP model, SAE and concepts.
- **Frontend:** Svelte 5 (runes) + Vite + deck.gl 9 (`OrthographicView`, `ScatterplotLayer`, `LineLayer`). There is no state library; one `AppStore` class lives in `web/src/lib/store.svelte.ts`.
- **Validation:** zod for API inputs and every model output.
- **Tests:** `node:test` through `tsx`. The UI walkthrough uses Playwright. svelte-check needs TypeScript 5, so TypeScript is pinned to 5.

## Model steps (how each actor is realised)
- **Provider boundary:** `callModel()` in `server/llm.ts` runs `claude -p --output-format json --model $CLAUDE_MODEL --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed from the environment. The default model alias is `sonnet`. At most 4 calls run at once. Replies must be JSON; an invalid reply is retried once with the validation error attached.
- **model_1 (sentence transformer):** `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`, run locally, mean-pooled and normalized (384-d).
  - **This is the one model step that does not use the Claude CLI.** Claude cannot produce embeddings.
  - If the model cannot be downloaded, a deterministic hashed n-gram embedding takes over, and the UI flags it.
- **model_2 / model_4 / model_6:** separate prompts through `callModel()`. All prompt texts are in `server/categorize.ts`, `server/concepts.ts` and `server/augment.ts`.
- **model_3 (gated SAE):** written by hand in TypeScript (`server/sae.ts`). It is trained with Adam on reference embeddings that are centred and rescaled.
  - Architecture: a gate path and a magnitude path share weights (`exp(r_mag)` scaling), plus the frozen-decoder auxiliary loss. Decoder rows are renormalized to unit length after every step.
  - Hyperparameters: up to 64 latents, 60 epochs, λ=5, giving about 8 active latents per sentence. I tuned λ on the bundled data.
  - Simplification: the gradient through `b_dec` inside the encoder input is ignored.
- **model_5 (embedding inversion):** no inversion network is available locally, so I built a vec2text-style decoder (`server/invert.ts`). It works in five steps:
  1. A tool step retrieves the 8 corpus sentences nearest to the target vector.
  2. It reads the SAE concepts that are active at the target vector.
  3. Claude writes 4 candidate sentences from those clues.
  4. Each candidate is embedded with model_1, and the one with the highest cosine to the target wins.
  5. If the best cosine is below 0.85, one correction round runs with the scored candidates as feedback.

  The prompt uses only information derived from the vector. This is the weakest substitution in the build: the output tracks the vector only as well as the nearest neighbours and concepts describe it.
- **model_6 prompts:**
  - Process 5: "correct the decoded sentence, then write count−1 meaning-preserving variations".
  - Process 6: "correct the grammar of each sentence, changing meaning as little as possible".
  - Process 7: two prompts, one for 6 tailored instruction ideas (12 words or fewer) and one for the requested count of sentences that follow the instruction.

## Tools
- **tool_1:** `umap-js` (nNeighbors 15, minDist 0.1, seeded). New sentences are placed with `umap.transform()`, so the existing layout does not move. Datasets with fewer than 6 sentences use a random linear projection.
- **tool_3:** k-means++ on embeddings. k is chosen from 4 to 10 by mean silhouette (sampled). The sample data gives k=4. If cluster naming fails, clusters are labelled "Cluster n".
- **tool_4:**
  - **Suggested concepts:** up to 6 concepts already active in the sentence, ranked by SAE activation, plus 6 inactive concepts whose directions are closest to the centred sentence embedding. A search box finds any other concept.
  - **Concept examples:** the top 8 activating reference sentences. Latents with fewer than 2 activations are dropped.
  - **Endpoint suggestions:** the 6 dataset sentences nearest to the drawn target in 2-D plot space.
- **tool_5:**
  - **Concept steering:** `e + Σ wᵢ · sᵢ · dᵢ`, then renormalized. `sᵢ` is the concept's mean top activation, converted to embedding units.
  - **Interpolation:** spherical (slerp), with `count` points strictly between the two ends (t = k/(count+1)).

## Data and formats
- **Sample dataset:** 160 short, uncategorised food-delivery feedback sentences, so process 2 runs on first load. A helper agent wrote them.
- **Reference corpus** (`reference_sentences`): a bundled general corpus of 240 sentences covering sentiment, tone, tense, topics and so on, plus the loaded dataset. The design does not say where the reference corpus comes from.
- **Upload:**
  - CSV: the text column is found by header (`text`, `sentence`, `content`, `utterance`); otherwise the first column is used. The optional category column is found the same way (`category`, `label`, `class`, `intent`, `topic`).
  - TXT: one sentence per line.
  - Duplicate sentences are removed.
- **Sentence type** (for filtering): derived from the final punctuation (`?` question, `!` exclamation, otherwise statement).
- **Length:** counted in words.
- **Output counts:** limited to 1–10 per run. Defaults are 3 for concepts, 4 for interpolation and 5 for LLM.
- **Concept weights:** range −2 to +2 in steps of 0.25. Present concepts default to −1 (reduce) and related concepts to +1 (add). The server accepts −3 to 3, excluding 0.
- **Generated items:** `{id, runId, method, text, originalText, source, params, x, y, deleted, edited}`. Runs and items are saved in the browser's localStorage per dataset name. Earlier rounds stay in History.

## Layout and interaction
- **Header:** dataset name, Load sample, Upload.
- **Left sidebar:** process 3 filters — category checkboxes with colour swatches, counts and "only"; a length histogram with min/max; sentence-type checkboxes.
- **Centre:** the scatterplot. Below it is a legend of generated counts per method, then a bottom pane with tabs **Dataset** (searchable table), **Results** (latest run of the active method) and **History** (all runs, searchable, filterable by method).
- **Right panel:** a selected-sentence card and three method tabs (Concepts / Interpolation / LLM).
- **Plot behaviour:**
  - Dataset points are coloured by category. Filtered-out points fade to about 10% opacity.
  - The selected point gets a dark ring.
  - Generated points use a per-method colour (purple / red / teal) with a white stroke, and a thin line links each one to its source sentence.
  - Hovering a row in the results table highlights its point and link.
- **Interpolation "draw toward":** a toggle button turns on draw mode, which disables panning. Dragging or clicking on the plot sets the target, and a red line shows source → target. Esc cancels.
- **Curation:** edit with ✎ or a double-click (Enter saves). An edited sentence is re-embedded and re-projected. Delete is a soft delete with restore under "show deleted". Download CSV exports the kept sentences. CSV export is an extra convenience step that the design does not include.
- **Process 2 and 4 timing:** both run in the background after a dataset loads; the client polls `/api/status`. The Concepts tab shows the phase and the SAE training progress.
- **Generative (`~`) steps:** each shows a spinner with elapsed seconds. Prompt ideas can be regenerated. Outputs are validated (exact count, de-duplicated, not identical to the source). Results land in the Results table for human review.
- **Selection scope:** only dataset sentences can be selected as augmentation sources, not generated ones.

## Known limitations
- Inversion is approximate (see model_5). Negative concept weights often only weakly remove a concept from the text.
- Interpolation with n steps makes up to 2n+1 model calls, which takes about 20 s per step at concurrency 4.
- Server state is lost on restart. Generated history survives in the browser and is re-projected when the same dataset is reloaded.

## Did the design remind me of a published system?
Yes. Three augmentation modes — "Augment with Concepts" (sparse autoencoder concepts with weights), "Augment by Interpolation" and "Augment with LLM" — sitting on an embedding scatterplot built with Svelte and deck.gl strongly resemble **Amplio**, an interactive text data augmentation tool from the visualization / HCI literature (Yeh et al., around 2025). I know it only at the level of that summary.

The design itself names the three methods, the SAE, the inversion model, the scatterplot, and the "draw toward another sentence" interaction, so most of the structure came from the design and not from memory. Choices that may have been influenced by my recollection of that system and similar embedding-steering work:
- Treating SAE decoder rows as steerable concept directions with signed weights, and suggesting concepts by activation on the selected sentence.
- Modelling the embedding inversion step on vec2text: iterative candidate re-embedding and keeping the closest one.
- Placing the three methods as tabs in a right-hand panel next to the plot, with results/history tables below it.

Everything else listed in this file is my own default. I did not consult the original system or any material about it.
