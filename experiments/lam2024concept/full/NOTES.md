# NOTES — decisions the design did not determine

`design.json` gave 12 processes and a system description, but **no representation descriptions,
no references, and no images**. Everything below was my own choice.

## Architecture and libraries

| Topic | Choice |
| --- | --- |
| Stack | Python FastAPI backend (tool_1 described as a "Python library", so the induction logic is a plain Python package `backend/concept_induction/`), React 18 + TypeScript + Vite frontend. No UI or state library; plain `useState`. |
| tool_3 "interactive Jupyter visualization widget" | Re-interpreted as a web front end, since the task was a web app. The aggregation half of tool_3 (slicing, prevalence, detail extraction) is deterministic Python in `workbench.py`. Normalisation (process 5) runs on the client in `prevalence.ts`. |
| Language-model provider | Local `claude` CLI via one function `call_model()` (`llm.py`), using `--json-schema` structured output, `--tools ""`, `--no-session-persistence`, a role-specific `--system-prompt`, and `CLAUDECODE` removed from the env. One retry on failure. |
| Model per role | model_1 (extract, bullets, scoring) = `haiku`, because it makes most of the calls. model_2 (synthesis) = `sonnet`. model_4 ("unspecified language model" for merge/split) = `sonnet`. All are editable in Advanced settings. |
| model_3 embedding | `fastembed` with `BAAI/bge-small-en-v1.5` (local ONNX, no API key), falling back to TF-IDF + truncated SVD when the model can't be downloaded. Vectors are L2-normalised. |
| tool_2 | `sklearn.cluster.HDBSCAN`, Euclidean distance on normalised vectors, `min_cluster_size` default 3. If everything is noise, all bullets form one cluster. Noise bullets are grouped into extra chunks of up to 12 so they still reach synthesis. |
| Long-running steps | A single background job at a time (409 if busy), with a polled `/api/job` that shows stage messages in a status bar. Parallelism uses a thread pool (default 6 concurrent CLI calls) and batches of 8 texts per call. |
| Persistence | One analysis session in memory, written to `backend/data/session.json` after every change. No multi-user or multi-session support. |
| Tests | pytest end-to-end test of all 12 processes with a fake provider and TF-IDF embeddings. Vitest for normalisation. |

## Data formats

- **dataset**: CSV upload. The text column is auto-detected by name (text/comment/review/…) or else by the longest average length. The ID column is detected if it's named `id`/`doc_id`, otherwise the row number is used. Every other column becomes slice-able metadata. Empty texts are dropped.
- **settings**: the record in `types.py::Settings`: seed term, quotes per text (3), bullets per text (2), max texts per round (60), min cluster size (3), max new concepts per round (8), score threshold (0.75), generic-concept share (0.5), batch size, parallelism, and model names.
- **concept**: `id, name, criteria, examples[], subconcepts[], origin, round, history[]`. I chose "contributing subconcepts" (named in process 6) to mean the bullets of the concept's source cluster, each with its doc id and quotes. That is the provenance. "Representative examples" are the source quotes of the bullets that model_2 cited.
- **judgment**: `{doc_id, concept_id, score ∈ {0, .25, .5, .75, 1}, rationale, quote}`. Out-of-range scores are snapped to the nearest level. Texts the model skipped are retried once, then recorded as 0 with an explicit "(model returned no judgment)" rationale.
- **scores / matches**: nested dicts `concept_id → doc_id → value`. A match is `score ≥ threshold`.
- **slice**: `{id, name, filters[{field, op, value}]}`, where all filters must hold (AND). A field is a metadata column, `text`, or `concept:<id>`. Ops: `= ≠ contains > <` for metadata, `matches / does not match` for concepts. The initial slice is "All examples" (`s_all`), which can't be removed.
- **Iteration loop (process 2)**: a concept is *generic* if it matches ≥ 50 % of all texts. The next round's induction examples are the texts matched by no non-generic concept, sampled down to the per-round maximum. The loop stops when the analyst stops clicking **Run another iteration**, or the button disables when nothing is left uncovered.
- **Concept de-duplication** (tool_1 compose): by normalised name. model_2 is also told the existing concept names and asked not to repeat them.
- **Quotes validation**: quotes must appear verbatim in the text (whitespace- and case-insensitive). Others are discarded.
- **Normalisation (process 5)**: "Counts" scales circles to the largest cell. "By concept" = count ÷ the concept's total matches. "By slice" = count ÷ slice size. Circle *area* is proportional to the value, and the label shows the count or a percentage.

## Interaction and layout

- Three columns: left = dataset, settings, induction controls, threshold slider. Centre = concept × slice circle matrix with a toolbar (normalisation toggle, + Slice, + Concept, Merge, Split). Right = context panel (concept detail, slice detail, forms, merge/split proposals).
- Concept rows have checkboxes. Merge needs ≥ 2 checked rows and Split exactly 1. Clicking a concept name selects it (process 6), and clicking a slice header selects that slice (process 7).
- The concept detail panel shows: criteria, origin/round, match count, a score histogram over the 5 levels, prevalence per slice, representative examples, collapsible contributing subconcepts with quotes, and texts with scores and rationales, filterable to matching only or all. The quote model_1 cited is highlighted in each text.
- Edit (process 9) is inline in the concept panel. "Save & rescore" replaces the concept's judgments. The previous name/criteria and match count are kept in `history`, shown as "Earlier versions", and the origin becomes `edited`.
- **Merge/split outputs (processes 10, 11)**: the design ends these processes at the proposal. Because they are generative (`~`) and are followed by human use, I show them in a review panel where they can be edited, with **Regenerate**. **Add & score** sends an item through process 8 (add custom concept) with origin `merged`/`split`. Source concepts are **not** deleted automatically, since the design doesn't say they are replaced. The analyst can delete them from the concept panel. Concept deletion is a small addition that isn't in the design.
- The threshold slider (process 12) moves in 0.25 steps to match the score levels. It applies on release with no model calls, and it also recomputes which texts are uncovered for the next iteration.
- Other things I added that the design didn't mention: Reset (re-runs process 1's select with empty concepts), Export JSON, and removing slices.
- Styling: neutral light theme with one blue accent and system font. Circles are blue with 75 % opacity.

## Model prompts

All of them are in `backend/concept_induction/prompts.py`, with one system prompt + template + JSON schema per operation:
extract (verbatim quotes ≤ 40 words, seed-focused if a seed is set), bullets (5–15 words, general enough to recur),
synthesis (name of 2–6 words + one yes/no criterion beginning "Does the text …" + example bullet ids; 1 concept per cluster, 2 if the cluster has ≥ 8 bullets; avoid generic concepts and existing names),
scoring (5-level score + one-sentence rationale + supporting quote), merge (one combined name + criterion), and split (3 non-overlapping subconcepts, given the contributing bullets).

## Did the design remind me of a published system?

Yes. Without looking anything up, the design closely matches **LLooM** (Lam et al., *"Concept Induction: Analyzing Unstructured Text with High-Level Concepts Using LLooM"*, CHI 2024). It is a Python library with an interactive Jupyter workbench, and it uses a Distill (filter quotes → summarise into bullets) → Cluster (embeddings + HDBSCAN) → Synthesize (concepts with inclusion criteria) → Score pipeline. It also has seed terms, iterative rounds on uncovered or generic-covered examples, a concept × slice matrix of circles, and merge/split/add/edit operations.

Choices that came from that memory rather than from the design:
- The **5-level score scale (0, .25, .5, .75, 1)** and the **default threshold 0.75**. I recall LLooM scoring with a multiple-choice scale mapped to these values; the design only says "numerical scores and thresholded labels".
- **The model split**: a cheaper model for distill/score and a stronger one for synthesis (haiku vs. sonnet). The design only says these are distinct language models. I recall LLooM using GPT-3.5 for distill/score and GPT-4 for synthesis.
- **Inclusion criteria phrased as a yes/no question** about the text.
- Treating "representative examples" as quotes from the cited bullets. Defaulting to **quotes → bullets per document** in batches.
- The detail panel contents largely follow the design's own list. The specific layout (histogram of score levels, highlighted quote, rationale under each text) is my recollection of LLooM's workbench, used loosely.

Choices that are **not** from LLooM as far as I know: the web/FastAPI architecture instead of a Jupyter widget, the Claude CLI provider, the local bge-small embeddings (I recall LLooM using OpenAI embeddings), the 50 % generic-concept threshold value, de-duplication by name, the slice filter language, the review panel that sends merge/split proposals through "add concept", and the edit-history list.
