# NOTES: decisions the design did not determine

The design has six process expressions and nothing else. The goal, the descriptions, the
representation descriptions, the references and the images are all empty, and the identifiers are
opaque (r1…r35). Everything below beyond the step structure is my choice.

## Interpretation of the domain

- **The application domain**: auditing an image classifier with concepts that a human defines from
  image patches. I inferred this from the structure: visual artifacts plus categorical labels; a
  model that assigns labels and then extracts numbers from decomposed visuals; a 2-D spatial
  layout; brushing and naming; training a second model on labelled examples; and a confusion-style
  tabular evaluation.
- **Meaning of each identifier**: see the table in PLAN.md. The key readings:
  - r2 = true labels and r3 = predicted labels.
  - r4 = grid patches, r5 = patch features, r6 = 2-D projection, r7 = patch map.
  - r13 = concept name, r14/r15 = examples with positive/negative labels.
  - r18 = concept vector, r19 = concept scores per patch.
  - r27 = accuracy with vs. without the concept.
  - model_3 = a second classifier configured by the user (r30), used for cross-checking.
- **"model_1" being Claude**: the design needs one model that both classifies and "extracts"
  numbers. There is no local CNN and every model step had to go through the Claude CLI, so
  model_1's "embedding" is a **15-dimensional attribute vector**. Claude rates each patch from 0
  to 1 on fixed attributes (curved_edge, stripes, gray_occluder_bar, …). The attribute list is my
  choice.
- **model_2 train**: Claude receives the labelled feature vectors and returns linear weights
  (−3..3), a bias and a one-sentence summary. This acts as a concept-activation-vector-like
  artifact. **model_2 evaluate**: Claude scores every patch's feature vector with those weights,
  in batches of 40. A local dot product would be equivalent and cheaper. I kept it as a model call
  because the design marks it as a model step.
- **model_3**: the same CLI with a different model (sonnet by default, or haiku/opus) and a
  separate system prompt. The user-written guidance is appended to the prompt.
- **tool_3 expand**: data augmentation (mirror, rotate 90°, brightness +25%). Augmented copies
  inherit the label of their source.
- **tool_1 extract** (P5): goes from the selected patches back to their parent images.
- **tool_4 select** (P5): patches whose concept score is at or above a threshold the user sets
  (default 0.6). The design gives no human step before this select, but the threshold is a
  parameter of the "Analyze impact" button.
- **r26**: an image's concept score is the maximum score over its patches.
- **r33**: accuracy per class of model_1 vs. model_3 on the concept images.

## Data

- **Synthetic dataset**: 3 classes (circle/square/triangle), 12 per class by default, 128 px.
  Images vary in colour, texture (solid/stripes/dots), background (plain/grid/noise), gray
  occluder bars (30%) and low contrast (20%). Some squares are heavily rounded. Triangles have a
  deliberate correlation with the grid background. File names are opaque (`img_000.png`) so the
  classifier cannot read the label from the path.
- **Upload**: multiple files plus a comma-separated class set. The true label comes from the file
  name prefix and must be in the class set (enforced on the server). Images are downscaled to
  256 px.
- **Patches**: a 2×2 grid (configurable in state, not in the UI).
- **Projection**: scikit-learn t-SNE with PCA initialisation, normalised to [0, 1].
- **Persistence**: one JSON state file plus PNG files under `data/run/`. Model outputs are cached
  by prompt hash in `data/cache/`. Regenerating the dataset or re-running P1 clears all concepts.

## Model prompts and validation

- One prompt per model operation, in `backend/model_steps.py`. Each one asks for JSON only.
- Outputs are validated:
  - Labels must be in the class set.
  - Feature vectors must have the correct length and are clamped to [0, 1].
  - Weights must have the correct length and are clamped.
  - Scores must cover every id.
- On a validation failure the call is retried once, bypassing the cache; after that the job fails
  with a visible error.
- Batching: 6 images per classification call and 8 patches per feature call, with 4 calls run in
  parallel. Images are passed as file paths, and the CLI may use only the Read tool for them.
  Text-only calls get no tools.
- Default model is `haiku` for speed; the `HAI_MODEL` environment variable changes it.

## UI, layout and interaction

- One page with three columns: dataset, classifier and confusion matrix on the left; the patch
  map in the centre; concept definition and training on the right. P5 and P6 are tabs below.
- **Patch map**: an SVG of thumbnails with coloured frames. The colour mode can be true label,
  predicted label, correct/incorrect, or concept score. Example patches get green or red outlines.
- **r10 brush**: a rectangle drag (not a lasso). All brushed patches start out picked, and
  clicking toggles them (r12).
- **Loop (P4 → P3 state)**: + / − buttons on the score-filtered gallery add labels, and
  "Retrain" makes a new round. Rounds (versions of r18/r19) are kept, listed with their top
  weights as diverging bars and their feedback, and can be selected to view again.
- **Feedback and notes** (r23, r29, r35): free-text areas with explicit Save buttons.
- **Long-running steps** (P1, training, P6): run as background jobs with a progress bar in the
  header. The UI polls once per second. Only one job runs at a time.
- **Confusion matrix**: an HTML table heat-map, green on the diagonal and red off it.
- **Charts**: hand-written SVG grouped bar charts.
- **Libraries**: FastAPI, uvicorn, Pillow, numpy, scikit-learn, python-multipart. The frontend
  is vanilla JS with no build step.

## Verification

- I ran every process through the API against the real Claude CLI:
  - P1 gave 97% accuracy on the synthetic set and 144 patches.
  - An "occluder" concept trained in round 1 had a mean score of 0.75 on occluded patches vs.
    0.20 on the rest.
  - P5 found that the only misclassified image contains the concept.
  - P6 ran with haiku as model_3.
- I drove the UI in headless Chromium (brush, concept selection, score mode) with no console
  errors.
- 5 unit tests cover the tool steps.

## Did the design remind me of a published system?

Yes. The pipeline matches **ConceptExtract** (Zhao et al., "Human-in-the-loop Extraction of
Interpretable Concepts in Deep Learning Models", IEEE VIS 2021) closely:
- image patches are embedded by the target model and projected to 2-D;
- the user brushes and labels concept examples;
- data augmentation and active learning train a concept classifier on the model's
  representations, refined over rounds;
- concept-based analysis shows how concepts relate to model errors;
- a final stage compares the original model with a modified or retrained one.

It is also broadly related to TCAV (concept activation vectors).

Choices that came from that knowledge rather than from the design:
- Reading the domain as image-classifier auditing with patch-level concepts, and r4 as
  **patches** (rather than, say, objects or segments).
- Reading r5/r17 as the classifier's internal **embeddings**, and r18 as a **linear concept
  vector** (a CAV-style weights + bias).
- Reading tool_3 expand as **data augmentation** of the labelled examples.
- Reading r27 as **accuracy with vs. without the concept**, i.e. linking concepts to errors.
- Reading model_3 as a **second or alternative classifier** to compare against. In ConceptExtract
  this is a model fine-tuned with concept-guided augmentation. Training a real classifier was not
  possible here, so I made model_3 a differently configured Claude model with user guidance.
- The t-SNE projection of patches as a thumbnail scatter.

I did not consult the paper or any code. The concrete prompts, the attribute feature space, the
synthetic dataset and the UI layout are my own.
