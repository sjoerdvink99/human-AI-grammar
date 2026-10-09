# NOTES — decisions the design did not determine

The design has seven processes and nothing else: no goal, no descriptions, no representation
descriptions, no references, no images. Everything below was my choice.

## Interpretation
- **What the system is for.** I read it as discovering novel object classes in images and teaching them
  to a detector: detect → recognise against a known vocabulary → isolate unknowns → name new classes →
  describe → curate positives → tune prompts → evaluate.
- **Several classes.** `class_name` is kept per class in a `classes` dictionary, with one "active class" chosen
  in the header. Processes 4–7 run on the active class. Assigning the same name again (for example from
  process 2 and then process 3) merges the images.
- **Triggers.** The design gives none. Processes 1, 4, 5 and 6 start from buttons, and process 2's clustering runs
  automatically after process 1 (with a Re-cluster button). Process 3 starts from "Sample images" and process 7
  from "Evaluate".

## Model steps (all through `backend/llm.py::run_model`, using the Claude Code CLI)
- **model_1 extract**: one vision call per source image, which returns normalised boxes as JSON. Up to 4 calls run in parallel.
  Boxes are clamped, ordered and size-filtered; crops are padded by 4%.
- **model_2** is one role with four prompts: assign, translate (images), evaluate, and translate (text).
  - To batch the work, crops are tiled into numbered **contact sheets** of up to 16 per call (a tool step that is not in the design).
  - **assign**: the label must come from the known vocabulary or be `unknown`. Anything else is forced to `unknown` in
    code, so the categorical constraint is enforced and not only requested in the prompt.
  - **translate / embeddings**: a CLI LLM cannot produce CLIP-style embeddings. Instead model_2 rates **32 named
    visual attributes** from 0 to 1 (`pipeline.ATTRIBUTES`). Images and phrases go into the same space, so text–image
    cosine similarity makes sense. Vectors are mean-centred over the unknown images before any cosine is computed.
  - **evaluate**: model_2 directly scores each crop's match to the class name from 0 to 1. It does not compute cosine
    similarity on the attribute vectors.
- **model_3 generate**: a plain-text prompt asking for 10 visual feature phrases, one per line. Regenerate keeps
  earlier rounds under "Earlier generations".
- Validation: replies are parsed as JSON, accepting fenced or embedded JSON, with one retry. Missing tiles cause an error
  for embeddings and default to 0 for scores. All numbers are clipped to [0, 1].
- Per-role model override through the env vars `MODEL_1`, `MODEL_2` and `MODEL_3`.

## Tool steps
- tool_1 assign: k-means with k-means++ initialisation. The default k is round(√(n/2)) and can be changed in the UI.
- tool_1 translate: a PCA projection to 2-D, drawn as an SVG scatter of thumbnails with borders coloured by cluster.
- tool_2 select (lasso): point-in-polygon in PCA coordinates.
- tool_2 select (sample): 12–16 random unknown images.
- tool_2 match: cosine k-nearest neighbours (default k = 10) on the centred attribute vectors.
- tool_2 decompose: splits lines, strips bullets and numbering, removes duplicates, and drops header lines.
- tool_2 select (filter): simple and hard score ranges, defaulting to [0.7, 1] and [0.35, 0.7]. When the ranges overlap,
  an image goes to "simple". After filtering, **all simple candidates start kept and no hard candidates start picked**.
- tool_3 compose: `text_prompt_init` is the mean of the phrase embeddings.
- tool_3 expand: each curated simple crop is kept as the original (target 1.0) plus four augmentations: horizontal flip,
  random crop, colour/brightness jitter and rotation, each with soft target 0.9. Augmented crops reuse their source's
  attribute vector but get their own pixel features.
- tool_3 train: a small NumPy model with Adam for 300 steps.
  `score = σ(w_t·cos(t, attr(x)) + w_v·cos(v, pix(x)) + b)`.
  - The **text prompt** `t` lives in attribute space, starts at text_prompt_init, and has an anchor penalty that keeps it near that start.
  - The **visual prompt** `v` lives in a deterministic 25-D pixel-feature space (a saturation-weighted hue histogram,
    a gradient-orientation histogram and HSV statistics). It starts at the mean of the positives.
  - Hard examples get loss weight 2.
  - Negatives are unknown images assigned to other classes, plus images scoring below both filter ranges. Every third
    negative is held out of training.
- tool_3 evaluate: AP, AUC and R-precision for four variants: the initial text prompt, the tuned text prompt, the tuned
  visual prompt, and tuned text + visual.
  - Ground truth comes from the user's own labels. Positives are the assigned and curated images; negatives are as above.
  - Results are reported on "all labelled" and, when it has both classes, on "held out".
  - A top-24 ranking gallery comes with the metrics.

## UI / layout / styling
- A single page with a left stepper (1–7, with a ✓ when a step has output), the active-class picker in the header,
  and a floating job indicator showing progress for model steps. Errors appear as a red toast.
- Process 1 view: source images with SVG box overlays (green for known, orange for unknown), then galleries of
  known crops (with their labels) and unknown crops.
- Process 2 view: a 520 px scatter with freehand lasso on pointer drag. The selected gallery and the class-name field sit to the right.
  Thumbnails already assigned to a class are faded.
- Process 5 view: a 20-bin histogram with green (simple) and orange (hard) range bands, plus number inputs for the ranges.
  Galleries of candidates are toggled by clicking.
- Process 6 view: a table of inputs, bars comparing the initial and tuned text prompt on its top 12 attributes, a loss curve,
  and a gallery of the expanded training crops.
- Process 7 view: grouped bar charts per metric and per split.
- Neutral light theme, system font, plain CSS, no framework.

## Data, stack, persistence
- Python FastAPI + Pillow + NumPy, and a vanilla-JS frontend with SVG and no build step.
- State is stored in `data/project.json`, with images in `data/{sources,crops,sheets,augmented}`. Long model steps run as
  background threads polled through `/api/jobs/{id}`.
- Demo data: 14 programmatically drawn scenes. Known classes: house, tree, car, sun, cloud. Novel classes: fish, umbrella,
  mushroom, star, kite. About 25% of novel objects are drawn as "hard" variants (grey or rotated fish, closed umbrella,
  brown cap without spots, pale 6-point star). Uploading your own images is supported.
- Tests: `tests/test_pipeline.py` runs all seven processes against a fake provider.

## Verification done
- pytest: 3 passed.
- A real end-to-end run over HTTP with the Claude CLI on the demo data:
  - Process 1 took about 74 s and found 62 objects, of which 34 were unknown; all 34 were novel-class objects.
  - k = 5 clusters were almost pure: closed umbrellas grouped with kites.
  - The lasso selected exactly the mushroom cluster, and seed search on a star returned stars.
  - model_3 produced 10 sensible phrases.
  - Scores were about 0.95 for mushrooms and at most 0.3 for everything else.
  - Training loss went from 0.47 to 0.22.
- On this easy demo every evaluation variant scores 1.0. There was no "held out" split because every positive was
  curated, so the demo does not show an improvement from tuning.
- All seven views were rendered in jsdom against the live server without errors. The lasso drag itself was not
  exercised in a real browser.

## Did the design remind me of a published system?
Yes. The overall shape reminded me of interactive visual-analytics work on **open-vocabulary / open-world object
detection with prompt tuning**:
- A detector plus a CLIP-like model that tags objects as known or unknown.
- Clustering unknowns in an embedding projection and lassoing them to define new classes.
- LLM-generated descriptive phrases, similarity-based selection of simple and hard examples, and joint text and visual
  prompt tuning followed by evaluation.

This is close to systems built on detectors like **DetPro / Grounding DINO / GLIP-style prompt tuning**. Some of those systems have
visual-analytics front ends for "discovering unknown classes", and I can't name with confidence one specific paper whose
design this matches.

Choices that came from that background knowledge rather than from the design:
- Reading `model_2` as a CLIP-like shared image–text encoder, which led to one attribute space for both images and phrases.
- Treating "text prompts" and "visual prompts" as learned vectors in that space, with initialisation from averaged phrase
  embeddings (as in DetPro-style prompt ensembles).
- Reading "simple" and "hard" as typical vs. atypical positives chosen by similarity-score ranges on a histogram.
- Using image augmentations with soft targets for `expand`, and weighting hard samples higher in training.
- Using a 2-D projection with lasso selection for the cluster overview.
- Using AP as the headline evaluation metric.
