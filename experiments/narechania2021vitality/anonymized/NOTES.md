# NOTES — decisions the design did not determine

The design gives only structure: six processes over opaque identifiers `r1`…`r33`, with no name, goal,
descriptions, representation descriptions, references or images. Everything below is my choice.

## Purpose and domain
- **Inferred purpose:** an explorer for comparing two embedding spaces of a text dataset. Reasoning: a table
  is selected/extracted/cleaned, then two distinct models "translate" it into numeric collections, which a
  tool turns into spatial collections — that is embedding + dimensionality reduction. Later processes do
  filtering, nearest-neighbour matching, query matching and brushing over those spaces.
- **Input data:** a CSV with a header row; a bundled sample (`data/sample.csv`, 45 short texts written by me,
  9 categories × 5 sources) so the app works out of the box.

## Representations (contents chosen by me)
- r1: the uploaded/pasted CSV. r2: rows with any content, deterministically down-sampled (every n-th row) to `MAX_ROWS=60` to bound model cost.
- r3: `id` (an `id`/`_id`/`key` column if present, else row number), `text` = column with the longest average value, up to 3 other columns as metadata; the first metadata column with 2–12 distinct values becomes the "group" used for colour and summaries.
- r4: whitespace normalised, truncated to 500 chars, empty and case-insensitive duplicate texts removed.
- r5 / r6: **"embeddings" produced by an LLM scoring each text on 10 named axes (0–1)**. Because only the Claude CLI is available (no embedding endpoint), the model is used as an interpretable embedding function. model_1 = style/stance axes (sentiment, formality, technical depth, …) on `sonnet`; model_2 = topic axes (science, technology, health, …) on `haiku`. Distinct prompts, axis sets and models make them distinct model roles.
- r7 / r8: 2-D PCA (power iteration, own implementation), scaled to [-1, 1], sign-normalised for stable layouts.
- r9/r14: points table (id, text, metadata, coordinates in A and B). r10/r15: two side-by-side SVG scatter plots coloured by group. r11/r16: group summary (count, centroid and mean spread in each space).
- r12: filter record `{text contains, group value}`; r13: set of matching ids. Filtering replaces the overview in place; tags in the UI switch from r9/r10/r11 to r14/r15/r16.
- r17: seed rows, picked by row checkboxes or clicking points. r18: `{k (1–20, default 5), metric: cosine}`.
- r19/r20: for each seed, the union of top-k neighbours in A and in B, with rank and cosine similarity in both spaces and flags "in A", "in B". r21: comparison table with "both / A only / B only" badges and per-seed overlap count. r22: scatter pair with seeds ringed and lines to neighbours (teal = shared, orange = only in this space).
- r23: `{query, k}`; r24: the query scored by model_1 with the same prompt as r5 (shown as bars per axis); r25/r26: top-k rows by cosine similarity; r27: results table with similarity bars. The query is matched only against Space A because the design pairs r24 only with r5.
- r28: one or more rectangles (shift-drag adds) in either projection; r29: visible rows inside any rectangle; r30: table of those rows; r31: the overview scatter re-rendered with those rows highlighted in **both** spaces (linked brushing), rather than a third separate chart.
- r32: checked rows of the neighbour table; r33: JSON records `{seed row, neighbor row, spaceA {rank, similarity, isNeighbor}, spaceB {…}, k}`, shown on screen and downloadable as `records.json`.

## Model prompts and validation
- One prompt template per model role (`server/embed.js` `buildPrompt`): lists the axes in order, numbers the texts, asks for `{"vectors": [[…], …]}` JSON only.
- Batches of 15 texts per call, batches run in parallel. Replies are parsed (fenced or bare JSON), validated for count and dimension, values clamped to [0, 1]; up to 3 attempts per batch.
- Vectors are cached on disk per model role and text hash, so reruns and identical texts are not recomputed.
- Provider boundary: `server/llm.js` `callModel({prompt, system, model})` spawns `claude -p --output-format json [--model …]` with `CLAUDECODE` removed and reads `.result`.

## Interaction, layout, styling
- Single page: load card at top with a live step list for process 1 (polled job status, spinner per stage); then three tabs — Overview (processes 2, 5 and the start of 3), Neighbours (end of 3 and 6), Query (4).
- Running "Find neighbours" switches to the Neighbours tab automatically.
- Hover tooltip shows full text; clicking empty plot space clears the brush.
- Neutral light styling, system font, blue accent, 12-colour categorical palette, small monospace tags showing which design identifier each panel realises.
- No transformation in the design is marked `~`, so there is no regenerate control; model steps still show loading states and errors.

## Libraries and stack
- Node 20, Express 4, PapaParse 5; vanilla ES-module frontend with hand-written SVG (no build step, no chart library).
- State: in-memory datasets and jobs on the server (lost on restart), UI state in a single `state` object named after design identifiers.
- Tests: `node --test` for tool steps, matching and model-output validation. End-to-end walk-through done with Playwright (not a project dependency).

## Verification
- `npm test`: 4/4 pass.
- Full run with the real CLI on the sample: process 1 completed (45 rows, 3 batches per model); in a headless browser, filter (26/45 rows), brush (15 rows), neighbours (17 rows for 2 seeds), export, and query (8 rows) all worked with no console errors.

## Did the design remind me of a published system?
Yes, loosely. Two models producing two embeddings of the same data, side-by-side projections, and per-point
nearest-neighbour comparison across the two spaces reminded me of the **Embedding Comparator** (Boggust,
Carter, Satyanarayan; IUI 2022), and the projection + brushing + query parts also resemble **TensorFlow
Embedding Projector** and similar embedding explorers (e.g. **Emblaze**, which compares embedding spaces).
Choices that came from that knowledge rather than from the design:
- Interpreting r5/r6 as embeddings and r7/r8 as 2-D projections of them (the design only says numeric → spatial).
- Interpreting process 3 as k-nearest-neighbour comparison in both spaces, with the shared/only-in-one-space overlap as the key output (badges, overlap count, coloured links) — this is the core idea of Embedding Comparator.
- Linked brushing that highlights the brushed points in the *other* projection too.
- Interpreting r18 as `k` and r24 as a query embedding matched by cosine similarity.
The LLM-as-axis-scorer embedding, PCA, group summary table, filter fields and export format are my own choices driven by the constraints (CLI-only model access), not by those systems.
