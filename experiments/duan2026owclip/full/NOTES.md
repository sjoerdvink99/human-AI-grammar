# NOTES — decisions the design did not determine

The design fixed the processes, actors, representations, and triggers. Everything below is my own choice.

## Stack and libraries

| Decision | Choice | Why |
| --- | --- | --- |
| Backend | Python 3.12, FastAPI, uvicorn, in `backend/app/` | The model steps need PyTorch |
| Frontend | Vite + React 19 + TypeScript, d3 for the scatter plot, histogram, and axes; no UI kit | Small footprint, and d3 handles lasso and brush-style interactions |
| State management (frontend) | Local React state; a 1 s poll of `/api/state` only while a background job runs | Few shared states; the server is the source of truth |
| Persistence | `data/state.json` (crops, labels, classes, prompts, metrics) + `data/embeddings.npy`, crops as JPEG thumbnails in `data/crops/` | No database needed for one user |
| Background work | One job slot (process images / fetch sample / train) with progress messages; phrase generation in its own thread per class | Matches the "loading state" requirement for `~` steps without a task queue |
| Packaging | `run.sh` builds the frontend and serves it from FastAPI on port 8000 | One command to start |

## Models

| Actor | Choice |
| --- | --- |
| model_1 (proposal generator) | torchvision Faster R-CNN ResNet50-FPN v2 (COCO). Used class-agnostically: score ≥ 0.3, NMS across classes at IoU 0.6, at most 20 boxes per image, minimum side 24 px; crops padded by 5 %. Its COCO class labels are thrown away. |
| model_2 (vision-language model) | CLIP ViT-B/32 (`openai/clip-vit-base-patch32`), frozen, on MPS when available. The same model encodes crops, class names, and phrases. |
| model_3 (language model) | Claude Code CLI: `claude -p <prompt> --output-format json`, run with `CLAUDECODE` removed and the system temp dir as cwd, through the single function `backend/app/llm.py::complete()`. `LLM_PROVIDER` chooses the provider (`claude_cli` or `fake`), and `LLM_MODEL` / `CLAUDE_BIN` are optional. |
| tool_1 | scikit-learn `KMeans` (k = 8 by default and user-adjustable, n_init = 10) and `TSNE` (cosine metric, perplexity min(30, n/3), PCA init, coordinates normalised to [0, 1]) |
| tool_3 | My own PyTorch prompt-tuning code over cached CLIP features (described below) |

## Data formats and representations

- **Known classes**: the design does not say what the detector already knows. Default: 10 COCO classes (person, car, bicycle, motorcycle, bus, truck, chair, dining table, bottle, cup). You can change them under *Detector settings*. The other 70 COCO categories in the sample images become the "unknown" objects you can discover.
- **Unknown rule** (`model_2 assign`): softmax over `100·cos(image, "a photo of a {c}.")` for the known classes. A crop is known only if the best cosine is ≥ 0.23 **and** the softmax confidence is ≥ 0.5. I calibrated 0.23 on the sample data; 0.25 rejected half of the people. Both thresholds can be adjusted.
- **Tuned classes become known**: after training, the detector covers the base classes plus every tuned class. Re-processing (or evaluation) relabels every crop, so the unknown pool shrinks between rounds. A tuned class wins over a base class only when its sigmoid score is higher than the base softmax confidence.
- **Identifiers**: a crop's id is its row in the embedding matrix. Images are identified by file name.
- **Sample data**: `backend/scripts/fetch_sample.py` takes about 200 COCO-2017 image ids from the Hugging Face datasets-server `first-rows` listing and downloads the images from `images.cocodataset.org`. Uploading your own images also works.
- **Class names**: lower-cased, whitespace collapsed, at most 40 characters of `[a-z0-9 -']`, and must not duplicate a known class or the word "unknown". Discarding is allowed until the class is trained. After training a class is read-only.

## Model prompts

- **Phrase prompt** (`tools.PHRASE_TEMPLATE`, the `tool_2 compose` step) contains:
  - instructions to write exactly ten visual phrases of 2–8 words, with no class name and no non-visual facts;
  - two few-shot examples (zebra, fire hydrant), which I wrote;
  - a request to "return only a JSON array of ten strings".
- **Decompose / validation**:
  - Take the first JSON array in the reply, or fall back to splitting lines and stripping bullets and numbering.
  - Keep only phrases of 1–10 words and ≤ 80 characters, de-duplicated, without the class name itself, and at most 10.
  - If fewer than 3 survive, the step fails and the UI shows the error with a Regenerate button.
  - Earlier generations are kept and shown under "Prompt and earlier generations". On regeneration, checks are kept for phrases that appear again.
- **Image–class similarity** (`model_2 evaluate`): cosine between each crop and `"a photo of a {name}."`.
- **Phrase encoding** (`model_2 translate` in process 6): each selected phrase is encoded as `"a photo of a {name}, {phrase}."`, not as the bare phrase, so the averaged embedding stays anchored on the class.

## Training and evaluation (tool_3)

- **Classifier for a new class**: `sigmoid(30·(½·cos(x, t) + ½·cos(x, v)) + b)`.
  - `t` is the text prompt, initialised from the normalised mean phrase embedding (`text_prompt_init`).
  - `v` is the visual prompt, a learnable vector in CLIP image space, initialised from the mean embedding of the kept training images.
  - `b` is a learnable bias.
  - Only `t`, `v`, and `b` are trained. CLIP, Faster R-CNN, base-class prompts, and earlier tuned classes stay frozen. This is how I implemented "without changing previously trained parameters".
- **Crop augmentation** (`tool_3 expand`):
  - Each kept Simple crop contributes its full box (target 1.0) plus 4 random partial crops that keep a fraction `a ∈ [0.25, 0.95]` of the box area, with aspect jitter.
  - "Completeness-dependent target confidence" = `min(1, a / 0.8)`.
  - Hard crops are kept unchanged with target 1.0.
- **Negatives**: up to 1,500 crops, made up of:
  - crops with a known (or other tuned) label;
  - unknown crops whose similarity is below the lower edge of the Hard range and that were not curated.
- **Optimisation**: Adam, lr 5e-3, 300 full-batch steps, soft-target BCE, with positives re-weighted to balance the negatives. This takes well under a second on CPU.
- **Hold-out**: 20 % of curated Simple and Hard crops, plus 20 % of negatives, when a class has ≥ 5 curated crops of that kind. If nothing can be held out, metrics are computed on the training positives and marked with `*` in the table.
- **Metrics** (`performance_metrics`):
  - Per new class: precision, recall, F1 (using the label the full detector assigns), AP of the class score, held-out counts, and the number of detections on the whole collection.
  - Per known class: *retention*, the share of its zero-shot labels that the updated detector keeps.
  - Overall: macro F1, mean AP, weighted retention, newly recognised crops, and crops still unknown.
  - Every training round is stored, and you can choose a round in the Results panel.
  - Note: with the small sample set, held-out sets are small (3–4 positives) and scores are often 100 %. Treat them as a sanity check, not a benchmark.

## Layout, styling, interaction

- **Layout**: a four-panel dashboard — *Data & classes* (left, 250 px), *Class discovery* (centre), *Annotation* (right), and a full-width *Results display* along the bottom. A dark header shows a four-step progress strip. A banner shows job progress and errors.
- **Discovery**: processes 2 and 3 are two tabs, *Clusters* and *Related images*, each keeping its own selection. Both end in the same "Name the potential new class" field, which is enabled only when the selection is not empty.
- **Cluster view**: an SVG scatter coloured with Tableau10 by cluster. A freehand lasso is drawn with pointer events. The polygon is sent to the server, which does the point-in-polygon test (`tool_2 select`). Hovering shows a thumbnail. A legend lists cluster sizes.
- **Related view**: a sample of 48 unknown crops with a "Show another sample" button. Clicking a crop retrieves the 100 nearest crops, shown with their cosine scores.
- **Processes 4 and 5 start automatically** when a class is named. The new class becomes the active class in the Annotation panel.
- **Phrase selection**: checkboxes in two columns. Each toggle is saved straight away.
- **Filtering**:
  - A 40-bin histogram with two coloured bands (Simple in green, Hard in orange). You drag a band's edges or type thresholds.
  - Default ranges: Simple = [max(85th percentile, 0.26), max], Hard = the 0.03-wide band below it.
  - Candidates refresh 150 ms after you stop dragging.
  - Simple candidates are all kept by default; clicking one marks it *removed*. Hard candidates are excluded by default; clicking one *reserves* it.
  - The curation saves itself 300 ms after the last change.
- **Training**: the Train button is enabled only when there is ≥ 1 selected phrase and ≥ 1 kept image. Process 7 runs right after training, and the Results panel refreshes.
- **Results**: stat tiles; a per-class table with inline bars; a small history line chart when there are several rounds; a detection gallery per label (defaults to the most recently trained class). Clicking a detection opens the full image with all boxes, coloured by new / known / unknown.
- **Visual style**: neutral grey background with white cards. Accent blue for actions and known classes, purple for unknown, green for Simple / new classes, orange for Hard. System font at 13 px.

## Not implemented / deviations

- No step was added to the design. Two small additions support the design's steps without changing them: "Recompute similarity" (API only) and discarding an untrained class.
- The design's `object_crops_1` uses the detector's box crops; images are not segmented.
- "Detector" is interpreted as proposals + CLIP classification, not an end-to-end trained detection head. Prompt tuning acts on the classification of the proposals.

## Did the design remind me of a published system?

Yes, partly. The overall workflow reminded me of the line of visual analytics papers on open-world / incremental object detection and data curation from Shixia Liu's group at Tsinghua. These combine t-SNE overviews, lasso selection, and model-assisted annotation of new classes. I could not name the exact paper with confidence, and I did not look it up. The model side — learning text prompts initialised from class or phrase embeddings with a frozen vision-language backbone, plus visual prompts — reminded me of CLIP prompt learning (CoOp/CoCoOp). It also reminded me of multimodal-query detectors such as MQ-Det and of LLM-description-based classification ("Visual Classification via Description from Large Language Models", Menon & Vondrick).

Choices that came from that background knowledge rather than from the design:

- Using **CLIP** as model_2, and the template `"a photo of a {c}."` for zero-shot recognition and similarity (CLIP convention).
- Embedding phrases as `"a photo of a {class}, {phrase}"` (from the description-based classification idea).
- Making the tuned text prompt a **single learnable embedding vector** initialised from averaged phrase embeddings (CoOp-like), rather than learnable context tokens.
- Making the visual prompt an **image-space prototype vector** (loosely from visual-query detectors). The design only said "visual prompts".
- Having the language-model prompt ask for short visual attribute phrases in a JSON list (from the description-based classification literature).
- Choosing Faster R-CNN as a class-agnostic proposal generator. This is a common practice, not something the design said.

The completeness-target formula, the Simple/Hard default thresholds, the evaluation protocol (hold-out split + retention), the layout, and all interaction details are my own inventions to fill gaps in the design.
