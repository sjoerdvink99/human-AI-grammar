# NOTES: decisions the design did not determine

The design has six processes and nothing else: no goal, no descriptions, no representation
descriptions, no references, no images. Every point below is my own choice.

## Overall interpretation
- **Domain.** I read it as a visual ideation tool for designers. References are decomposed into
  keywords and a layout. Keywords are curated on a mood board. Merged keywords become composition ideas shown as sketches.
- **How the processes fit together.** All six live in one single-page app with three columns, in the order
  References → Mood board → Merge & sketch. Processes 2 and 3 are tools under the board. Processes 4 and 5
  share one "Generate sketches" button. Which one runs depends on the layout picker: a reference's
  arrangement runs process 4, "New layouts (model)" runs process 5. Process 6 is a "More like this" button. It appears only on ideas
  from process 4, because only process 4 produces `layout_variants`.
- **Triggers.** Process 1 starts automatically on upload. Every other process starts from an explicit
  button. Nothing repeats automatically. "Recommend again" regenerates `recommended_keywords`.

## Data formats
- `reference_image`: re-encoded to PNG, at most 1024 px on its longest side.
- `image_patches`: 5 crops, a 2×2 grid plus a centre crop. The patch count and shape are my choice.
- `captions`: one sentence each, at most 25 words, one per patch, in patch order.
- `keywords`: 6–15 lowercase strings of 1–3 words, deduplicated. `cleanKeyword` enforces the format in code.
- `segments`: `{label, x, y, w, h}` in normalised 0..1 coordinates. The label must be one of the keywords, and
  there are at most 6. Each segment is also cropped (`crop`) so that mood-board cards show a picture.
- `arrangement`: the segment boxes without labels, sorted by area, with numbered slots.
- `mood_board`: cards `{id, keyword, source, refId, crop, x, y}` in canvas pixels, plus a version
  counter. Older versions are not kept, because no step compares or reverts them.
- `selected_keywords`: `{text, source: reference|recommended|manual, refId}`. Removing a card also
  deselects its keyword.
- `recommended_keywords`: up to 8. Existing keywords are filtered out in code.
- `descriptions` / `object_lists`: 3 ideas per merge, each `{description, objects:[{name, detail}]}`.
  In process 4 the object count must match the number of arrangement slots.
- `layout_variants` (tool_3 expand): original, mirrored, tightened (scaled 0.8 about the centre), shifted (alternating offsets).
- `placed_objects` / `generated_layouts`: `[{name, x, y, w, h}]`. The validator drops names that are
  not in the object list and slots that are already used.
- `images`: there is no image-generation API, so **model_5 writes a full-colour SVG** (512×512) through the Claude CLI.
- `sketches`: **model_6 translates the SVG into a monochrome hand-drawn line-art SVG**, keeping the composition.
  All model SVG is sanitised: scripts, event handlers, foreignObject and external hrefs are removed. It is displayed through `<img>`.
- `alternate_layouts` (tool_3 select): the three variants the chosen idea did not use.

## Model steps
- **Provider.** `callModel()` in `server/llm.js` is the only provider boundary. It runs `claude -p` with `--output-format json`
  and `CLAUDECODE` removed. It uses `--model sonnet` by default (overridable per role with `CLAUDE_MODEL_<ROLE>`),
  `--allowedTools Read` only for steps that look at images (model_1, model_3), and other tools disabled otherwise.
  The output is parsed as JSON, validated per step, and retried once if invalid.
- **Model roles.** model_1 is the captioner. model_2 is the keyword extractor and recommender (two prompts, same role).
  model_3 is the object locator. model_4 is the idea, layout and matching planner (three prompts). model_5 is the SVG illustrator.
  model_6 is the SVG-to-sketch translator. The prompts are in `server/pipeline.js`, one function per operation.
- **Batching.** model_1 captions all patches in one call. model_4 match handles all ideas in one call.
  model_5 and model_6 run once per idea, in parallel.
- **Recommendation prompt.** It includes the board positions of the cards, because the step's state includes `mood_board_2`.

## Generative handling (`~`)
- Long steps run as background jobs. The header shows the transformation currently running (for example `model_4 match: …`),
  and each idea card shows a spinner while it is "rendering…" or "sketching…".
- If a single idea fails, its card shows the error and the other ideas continue.
- Recommended keywords are suggestions only. Nothing reaches the board until the user picks keywords and clicks "Add selected".
- Earlier generations stay in the results list, newest first. Process-6 results are indented under a "More like: …" heading.

## UI and styling
- Three columns (320 px / flexible / 420 px), light neutral background, blue accent.
- The reference card shows the image with orange segment boxes, a collapsible list of patches and captions,
  and keyword chips. Keywords already on the board are struck through.
- The mood board is a dotted canvas with absolutely positioned cards, dragged with pointer events. Each card has an image crop, or
  an icon for recommended or manual keywords. A checkbox marks the keyword for merging, and × removes the card.
- The layout picker shows the arrangement as a coloured box thumbnail.
- Idea cards show the sketch, the description, and an expandable object list with a labelled layout thumbnail.
- The "Reset project" button clears all state.

## Libraries and stack
- Node 20 and Express, Multer for uploads, Sharp for cropping, patching and resizing.
- Vanilla ES-module frontend with no build step.
- Persistence in a JSON file (`data/state.json`), single user, single project.
- Tests use `node --test`, for the deterministic tools and validators.

## Did the design remind me of a published system?
Yes. The design strongly resembles **CreativeConnect** (Choi et al., CHI 2024). In that system, graphic designers
recombine reference images: keywords are extracted from references, the system recommends related keywords, and
selected keywords are merged into descriptions and sketches, optionally reusing a reference's layout. As I remember it, the original used
BLIP-style captioning of patches, an LLM for keyword extraction and recommendation and for descriptions, GLIGEN-style
layout-conditioned image generation, and a photo-to-sketch model.

Choices that came from that recollection rather than from the design:
- Reading the domain as **graphic-design ideation** and calling the outputs "sketches" of composition ideas.
- Reading `layout_variants` / `alternate_layouts` as **perturbations of the reference layout**, and process 6 as a
  "more like this" request on one idea.
- Treating `model_5` as a **layout-conditioned image generator** (the prompt passes object boxes) and `model_6` as an
  **image-to-sketch** converter.
- Producing **3 ideas per merge** and showing the reference image with object boxes.

I did not use or recall the original's exact UI layout, prompts, patch scheme or parameters. Those choices are my own.
