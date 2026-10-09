# System X: concept-based audit of an image classifier

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json`. See `PLAN.md` for how the
design was interpreted and `NOTES.md` for the decisions the design left open.

## Run

```bash
./run.sh            # creates .venv on first run, serves http://localhost:8000
.venv/bin/python -m unittest discover tests
```

Requirements: Python 3.11+ and a logged-in `claude` CLI on the PATH. Every model step goes
through `backend/provider.py::call_model`, which runs `claude -p --output-format json` with
`CLAUDECODE` removed from the environment. Environment variables: `HAI_MODEL` sets the model for
model_1 and model_2 (default `haiku`), and `HAI_TIMEOUT` sets the timeout per call in seconds.
Model outputs are cached in `data/cache/`, and app state is saved in `data/run/state.json`.

## Using it

1. **Dataset & classifier**: generate the synthetic shapes set, or upload your own labelled images.
   Then click **Run classifier & build patch map**.
2. **Confusion matrix**: shown as soon as predictions exist.
3. **Define a concept**: drag a rectangle on the patch map, click patches to pick them, type a
   concept name, and add the picked patches as positive or negative examples.
4. **Train & refine**: click **Train concept**. The map recolours by concept score. Use the score
   range to list patches, add more labels with + / −, write feedback, and **Retrain**. Every round
   is kept; click a round to view it again.
5. **Concept impact**: set a threshold and click **Analyze impact**. This shows accuracy with and
   without the concept, the images that contain it, and a field for your insights.
6. **Second-model comparison**: pick a model and optional guidance, run it on the concept images,
   compare the two classifiers, and write your conclusions.

## Design → code map

| Process | Step | Code |
|---|---|---|
| P1 | `[model_1 assign]` r1 → r3 | `backend/model_steps.py::assign_labels` |
| P1 | `[tool_1 decompose]` r1 → r4 | `backend/tools.py::decompose` |
| P1 | `[model_1 extract]` r4 → r5 | `backend/model_steps.py::extract_features` |
| P1 | `[tool_2 translate]` r5 → r6 | `backend/tools.py::project` (t-SNE) |
| P1 | `[tool_2 compose]` r6 → r7 | `frontend/app.js::renderMap` |
| P2 | `[tool_4 evaluate]` r2,r3 → r8 | `backend/tools.py::confusion_matrix` (`GET /api/confusion`) |
| P2 | `[tool_2 translate]` r8 → r9 | `frontend/app.js::renderConfusion` |
| P3 | `[human specify]` → r10 | brush on `#map` (`frontend/app.js`, `brush`) |
| P3 | `[tool_2 select]` r10 → r11 | `backend/tools.py::select_in_region` (`POST /api/select_region`) |
| P3 | `[human select]` r11 → r12 | click tiles in `#brushed` (`renderBrushed`) |
| P3 | `[human specify]` → r13 | `#conceptName`, `#conceptDesc` |
| P3 | `[human assign]` → r14 + r15 | `assign()` → `POST /api/concepts/{c}/examples` |
| P4 | `[tool_3 expand]` r14 → r16 | `backend/tools.py::expand` |
| P4 | `[model_1 extract]` r16 → r17 | `backend/model_steps.py::extract_features` (in `app.py::run_train`) |
| P4 | `[model_2 train]` r17,r15 → r18 | `backend/model_steps.py::train_concept` |
| P4 | `[model_2 evaluate]` r18,r5 → r19 | `backend/model_steps.py::evaluate_concept` |
| P4 | `[tool_2 compose]` → r20 | `renderMap` in "Concept score" mode + `renderRounds` |
| P4 | `[human specify]` → r21 | score range sliders `#sMin`/`#sMax` |
| P4 | `[tool_2 select]` r21 → r22 | `backend/tools.py::select_by_score` |
| P4 | `[human evaluate]` → r23 | `#feedback` → `POST /api/concepts/{c}/feedback` |
| P4 | `[human assign]` → loop to r13+r14+r15 | + / − on filtered tiles, then **Retrain** (new round) |
| P5 | `[tool_4 select]` r19 → r24 | `backend/tools.py::select_concept_patches` |
| P5 | `[tool_1 extract]` r24 → r25 | `backend/tools.py::extract_images` |
| P5 | `[tool_4 evaluate]` → r26 + r27 | `backend/tools.py::evaluate_concept_impact` |
| P5 | `[tool_2 compose]` → r28 | `frontend/app.js::renderImpact` / `barChart` |
| P5 | `[human evaluate]` → r29 | `#impactNotes` → `POST /api/concepts/{c}/impact_notes` |
| P6 | `[human specify]` → r30 | `#m3model`, `#m3guidance` |
| P6 | `[model_3 assign]` r25,r30 → r31 | `backend/model_steps.py::assign_labels_model3` |
| P6 | `[tool_4 evaluate]` → r32 | `backend/tools.py::compare_models` |
| P6 | `[tool_4 evaluate]` → r33 | `backend/tools.py::summarize_comparison` |
| P6 | `[tool_2 translate]` → r34 | `frontend/app.js::renderComparison` / `barChart` |
| P6 | `[human evaluate]` → r35 | `#cmpNotes` → `POST /api/concepts/{c}/comparison_notes` |
