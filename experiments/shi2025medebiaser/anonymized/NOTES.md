# NOTES — decisions the design did not determine

The design has a name ("System X") and three process expressions. It has no goal, no
descriptions, no representation descriptions, no references and no images. Identifiers are opaque
(r1…r23), so **what each representation contains was inferred from its role, its medium and the
operations around it.** Everything below is my choice.

## Overall interpretation
- **Domain:** image classification with explanation-guided refinement. Evidence: image collection + table
  → profile → pick a categorical target → config → *decompose* into three image sets (train/val/test) →
  *train* a numeric artifact. Then: model *assign*s labels → visual translation → two categorical
  selections (true × predicted = a confusion-matrix cell) → *rank* → select images → *spatial
  instructions* → retrain → evaluate. Process 3 turns selected visuals into spatial instructions
  automatically, which reads as "accept the model's explanation as an annotation".
- r1 images, r2 metadata CSV (must have a `filename` column), r3 per-column profile, r4 bar charts,
  r5 label column, r6 config, r7/r8/r9 train/validation/test images, r10 model, r11/r18 label tables
  (label, confidence, evidence cells), r12/r20 saliency overlays (+ metric chart in r20), r13/r14 true/
  predicted class, r15 ranked cell table, r16 picked images, r17 drawn rectangles, r19 metrics,
  r21 reviewer text, r22 approved saliency maps, r23 masks made from them.
- **human_2** is a separate reviewer with its own page (`/review.html`). The builder's Accept/Revert
  is disabled until a review exists, so the design's order (human_2 then human_1) is enforced.
- **Loop end state** of Process 2 contains `r10_1` and `r6_1`. I read human_1's evaluate as a choice:
  *Accept* makes r10_2 the starting model of the next round, *Revert* keeps r10_1. Either way a new
  round starts at the beginning of Process 2. All rounds and model versions are kept and shown in
  "Earlier rounds".
- **Process 3 trigger:** an "approve correct explanations…" mode on the r12 gallery. Training on
  approvals starts a new Process-2 round with the new model, following the connection "process 2
  continues from process 3".
- **Process 1 from 2/3 (via r2):** "change setup" re-runs Process 1 on the same dataset. This resets
  models and rounds.
- The **test set r9** is carried along but never labelled, because no step uses it. It is shown as held out.
- The model labels the **validation set** (r8) in both assign steps, so before and after can be compared on the same images.

## The model step vs. "tool train" (main technical decision)
The brief requires every model step to call the Claude Code CLI. The design also has a *tool* train
whose numeric output r10 must change what the *model* does. To make both true:
- **r10 (numeric)** = class priors + one G×G "evidence-attention" grid per class (values 0..1).
  `tools.train_model` estimates the grids from where content appears in each class's training images.
  Retraining blends the previous grid toward the annotated masks with weight `annotation_weight`
  (r17 rectangles → cell coverage; r23 → evidence cells of approved maps).
- **[model assign]** = Claude (CLI, with the Read tool, sees the image files). The prompt holds the task
  description from r6, the allowed labels, and r10's priors and grids written as numbers. It tells
  Claude to base its decision on high-attention regions. Output per image: label, confidence, evidence cells.
  So retraining changes the model's input, and with it the model's behaviour.
- Prompt: see `backend/model_assign.py::build_prompt`. Batches of 6 images, 4 parallel CLI calls,
  one retry for missing or invalid items.
- **Validation of generative output:** the label must be one of the class strings (matched case-insensitively), the id must be known, cells
  must lie inside the grid (de-duplicated, max 12), confidence is clipped to 0..1. Items that stay
  invalid get the label `?`, are flagged, and count as errors in the metrics.
- Images are given to the model as anonymised copies (`data/blind/x00001.png`) so filenames can't leak labels.
- Provider swap: `backend/model_provider.py::call_model` (`MODEL_PROVIDER=claude|mock`).

## Other choices
- **Stack:** FastAPI + numpy + Pillow backend; vanilla ES-module JS frontend with no build step; pytest.
- **Persistence:** one project; `data/state.json` plus image and overlay files. Uploading a new dataset replaces the old one.
- **Sample dataset:** 48 synthetic 128×128 images, 3 shapes, each with a central main shape and a
  distractor shape of another class in a corner, plus noise. Columns: shape, color, background,
  distractor, size_px. In my live run Claude got the validation set 100% right, so the sample shows
  the mechanics more than real error correction. The diagonal cells can still be ranked and annotated.
- **r3 profile:** type (numeric/categorical), unique count, missing count, top-12 value counts, or an
  8-bin histogram for numeric columns with more than 12 values. Also matched/unmatched rows.
- **r4:** horizontal SVG bar chart per column.
- **Label column:** 2–20 distinct values; enforced on the server.
- **r6 fields:** task description, train fraction (0.6), validation fraction (0.2; the rest is test), seed (42),
  grid size (6), annotation weight (0.6). Split is stratified per class, with at least 1 val and 1 test image per class.
- **r12 overlays:** red cells whose opacity grows with confidence, faint grid lines, 192 px PNG.
- **r15 ranking:** errors show the most confident first; correct cells show the least confident first.
- **r17 interaction:** drag rectangles on a 192 px canvas; clear/remove per image. Annotations can
  build up across several matrix cells before retraining.
- **r19 metrics:** accuracy, macro-F1, mean confidence, *evidence alignment* (the mean attention of the
  true class's grid at the cells the model cited), invalid outputs, and per-class precision/recall/F1.
  Shown next to the r11 baseline of the same round.
- **r20:** before/after metric bars, per-class table, and before→after overlay pairs. Pairs whose prediction changed are highlighted.
- **Layout:** one page with numbered sections (Data, Setup & train, Diagnose, Annotate, Evaluate),
  a step indicator, a busy toast during long calls, and an error banner. The main page polls every 4 s to pick up reviewer feedback.
- Loading state: buttons are disabled and a spinner shows "The model is labelling N images…". No streaming.

## Verification
- `pytest`: full mock walkthrough of Processes 1→2→(review, revert)→3, output validation, and mask conversion. 3 passed.
- Live run with the Claude CLI: sample → setup → assign (≈15 s for 9 images) → rank → annotate →
  refine → review → accept all succeeded through the API. Frontend JS passes `node --check`. No
  headless browser was available, so the UI was not driven end-to-end in a browser.

## Did the design remind me of a published system?
Yes, in general terms. The structure (train an image classifier, inspect saliency per confusion-matrix
cell, annotate the regions that *should* matter, retrain with that spatial guidance, compare) recalls
**explanation-guided / "right for the right reasons" learning**: Ross et al. 2017 (input-gradient
penalties from annotation masks), Schramowski et al. 2020 ("Making deep neural networks right for the
right scientific reasons", explanatory interactive learning), and visual-analytics tools around it
such as Shared Interest (Boggust et al. 2022) for comparing saliency against human regions. It also
recalls RES / "robust visual explanation" work that treats human-approved saliency maps as
supervision, which is what Process 3 looks like. I cannot name one specific system that matches this
exact three-process structure with a second reviewer.

Choices that came from that knowledge rather than from the design:
- Reading r12/r20 as **saliency maps** and r17/r23 as **"right-reason" region masks** used for retraining.
- Reading r13 + r14 as a **confusion-matrix cell** (true × predicted).
- Reading Process 3 as **approving the model's own explanations** as supervision.
- The **evidence alignment** metric, inspired by saliency-vs-annotation agreement (Shared Interest).
- Ranking errors by confidence ("most confident mistakes first").

These published systems train CNNs with gradient-based saliency. Mine has Claude as the model
(required by the brief) and a numeric attention-prior model, so the "training" mechanism is my own.
