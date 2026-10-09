# Concept Workbench

![Screenshot of the rebuilt app](screenshot.webp)

A web application implementing the Human-AI grammar design in `design.json` ("System X"):
language models distill unstructured text into quotes and bullets, an embedding model plus HDBSCAN
group related bullets, a model synthesises concepts with explicit inclusion criteria, and a model
scores every text against every concept. An interactive workbench shows concept prevalence across
data slices, provenance, and lets the analyst add, edit, merge, split and re-threshold concepts.

## Run

Requirements: Python ≥ 3.11 with `uv` (or pip), Node ≥ 18, and the `claude` CLI logged in.

```bash
# backend
cd backend
uv venv .venv && uv pip install -p .venv/bin/python -r requirements.txt
.venv/bin/uvicorn server:app --port 8000

# frontend (second terminal)
cd frontend
npm install
npm run dev          # http://localhost:5173  (proxies /api to :8000)
# or: npm run build  -> then the backend serves the UI at http://localhost:8000
```

Click **Load sample** (40 app reviews in `backend/data/sample_reviews.csv`) or upload a CSV, then
**Run concept induction** (about 2–3 minutes for 40 texts with the default settings).

Tests: `cd backend && .venv/bin/python -m pytest -q` (all 12 processes against a fake model provider) and
`cd frontend && npm test && npm run build` (type check + build).

### Model provider

All language-model steps go through **one function**, `call_model()` in
`backend/concept_induction/llm.py`. It runs `claude -p … --output-format json --json-schema … --tools ""`
with `CLAUDECODE` removed from the environment. To swap providers, replace `_claude_cli` or call
`set_provider(fn)`. Model names per role (`model_1`, `model_2`, `model_4`) are in Settings.
The embedding model (model_3) is `embed()` in `embed.py` (fastembed `BAAI/bge-small-en-v1.5`,
TF-IDF+SVD fallback).

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 Configure | `[human specify]` dataset + settings | `SetupPanel.tsx` → `POST /api/dataset`, `PUT /api/settings` → `Session.load_csv / update_settings` |
| 1 | `[tool_1 select]` induction_examples, empty concepts | `Session.prepare` → `induction.select_induction_examples` |
| 2 Induction | `[model_1 extract]` quotes | `induction.extract_quotes` (verbatim check enforced) |
| 2 | `[model_1 generate]~` bullets | `induction.summarize_bullets` |
| 2 | `[tool_1 compose]` pooled_bullets | `induction.pool_bullets` |
| 2 | `[model_3 translate]` embeddings | `embed.embed` |
| 2 | `[tool_2 assign]` cluster_memberships | `cluster.cluster_bullets` (sklearn HDBSCAN) |
| 2 | `[model_2 generate]~` proposed_concepts | `induction.synthesize_concepts` |
| 2 | `[tool_1 compose]` concepts_2 | `induction.merge_concepts` |
| 2 | `[model_1 evaluate]~` concept_judgments | `scoring.score_concepts` |
| 2 | `[tool_1 translate]` concept_scores | `scoring.judgments_to_scores` |
| 2 | `[tool_1 assign]` concept_matches | `scoring.assign_matches` |
| 2 | `[tool_1 select]` loop | `select_induction_examples` (uncovered / generic-only texts); **Run another iteration** button |
| 3 Visualize | `[tool_3 compose]` slices + prevalence | `workbench.compute_prevalence` (initial slice `s_all`) |
| 3 | `[tool_3 translate]` matrix_view | `MatrixView.tsx` |
| 4 Slices | `[human specify]` slice_filter | `SliceForm.tsx` |
| 4 | `[tool_3 select]` / `compose` / `modify` | `workbench.apply_slice`, `compute_prevalence`, matrix re-render |
| 5 Normalize | `[human specify]` normalization | toggle in `MatrixView.tsx` |
| 5 | `[tool_3 modify]` / `translate` | `prevalence.ts normalize` → `MatrixView` |
| 6 Concept detail | `[human select]` | click concept row (`App.openConcept`) |
| 6 | `[tool_3 extract]` / `compose` | `workbench.concept_detail` → `ConceptDetail.tsx` |
| 7 Slice detail | `[human select]` | click slice column (`App.openSlice`) |
| 7 | `[tool_3 extract]` / `compose` | `workbench.slice_detail` → `SliceDetail.tsx` |
| 8 Add concept | `[human specify]` | `+ Concept` → `ConceptForm.tsx` |
| 8 | `[model_1 evaluate]~`, `[tool_1 translate]`, `[tool_1 assign]`, `[tool_3 compose]` | `Session.add_concept` → matrix |
| 9 Edit + rescore | `[tool_3 extract]`, `[human modify]` | **Edit & rescore** in `ConceptDetail.tsx` |
| 9 | `[model_1 evaluate]~` … `[tool_3 compose]` | `Session.edit_concept` (old version kept in `history`) |
| 10 Merge | `[human select]` | row checkboxes + **Merge** in `MatrixView.tsx` |
| 10 | `[model_4 compose]~` | `refine.merge_concepts_llm` → reviewed in `RefinePanel.tsx` |
| 11 Split | `[human select]` | one checkbox + **Split** |
| 11 | `[model_4 decompose]~` | `refine.split_concept_llm` → `RefinePanel.tsx` |
| 12 Threshold | `[human modify]` settings_2 | threshold slider in `SetupPanel.tsx` |
| 12 | `[tool_1 assign]` concept_matches_2 | `Session.set_threshold` → `scoring.assign_matches` (no model calls) |

See `PLAN.md` for the representation table and `NOTES.md` for decisions the design left open.
