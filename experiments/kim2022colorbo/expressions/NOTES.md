# NOTES — decisions the design did not determine

The design gives only four expressions. It has no goal, no description, no representation
descriptions, no references and no images. Everything below was my choice.

## Interpretation
- **Domain**: from the identifiers (sketch, mandala, pieces, segments, used_colors, ai_palettes,
  completed_mandalas, projected_view, layers) I took this to be a colouring aid for mandalas, where
  completions are projected onto physical paper. `tool_1` is the camera/capture, `tool_2` is image
  processing, and `tool_3` is the projector.
- **sketch vs mandala**: sketch = the line drawing; mandala = the coloured work, a paint layer under
  the lines. In camera mode both are the physical paper.
- **request (instruction categorical)**: one of four modes: `harmonious`, `contrasting`, `calm`,
  `vivid`. Each mode is a button, and pressing it starts the round. The mode is passed to the match
  prompt. The capture source (paper or camera) is a separate toggle.
- **pieces vs segments**: pieces = connected regions between lines. Segments = pieces grouped as
  rotational copies: similar mean radius from the centre, similar area, and the same colour state or
  colour cluster.
- **used_colors**: colours of the pieces already painted, clustered by RGB distance < 40.
- **model match** (not generative, no `~`): the model only *chooses* from candidate colours drawn
  from the colour embedding. The backend enforces this by dropping any hex that is not a candidate, and
  tops up from the embedding ranking if too few valid colours come back.
- **tool_2 select (palettes)**: deterministic search over about 300 seeded random assignments of
  suggested colours to the open segments. Each is scored by mean pairwise embedding similarity, plus
  luminance contrast between neighbouring rings, plus a variety bonus. It keeps up to 4 palettes that
  differ visibly.
- **completed_mandalas**: open segments are filled with the palette colours. Segments that were
  already painted stay as they are.
- **projected_view_1** = all completions in a grid. **projected_view_2** = only the new fills of the
  chosen completion, on black (black = no light on the paper). **projected_view_3** = a single
  segment layer.
- **layer_choice (selection record)**: `{completion_index, x, y}`. You switch on “Layer mode” and
  click a region of a completion. The backend decomposes the completion into one layer per newly
  filled segment and selects the layer that contains the click.
- **Loop**: the process-2 loop closes when you keep colouring and ask again. Every round
  (capture, segments, suggestions, completions) is kept and can be reopened from “Earlier rounds”.
  Rounds are not merged.

## Model / provider
- **Deviation from the brief**: `[model train]` does **not** call Claude. It is a real learned
  embedding trained locally. Colours are quantised into 77 HSV tokens, co-occurrence within each
  palette is counted (neighbours get extra weight), converted to PPMI and reduced with SVD to
  12 dimensions, with a PCA 2-D map for display. An LLM cannot return trained vectors in a usable way,
  and the match and select steps need real vectors. Every other model step (only `[model match]`)
  goes through `call_model()`, which uses the Claude CLI.
- Match prompt: see `match_prompt()` in `backend/pipeline.py`. It contains the mode definitions, the
  used colours, a segment summary (ring position, piece count, colour), and 28 candidates with
  embedding similarity and HSV values (22 nearest plus 6 random far ones for contrast). The reply is
  JSON only: `{suggested_colors:[{hex, matches, reason}]}`. It asks for N = clamp(open segments + 1,
  3, 8) colours.
- If the model call fails, the app falls back to the embedding ranking and shows a visible note.
- CLI model: the CLI default; `CLAUDE_MODEL` can override it.

## Data
- **Training palettes**: I wrote an 84-row seed CSV of 5-colour palettes (`data/training_palettes.csv`).
  You can upload your own CSV (`name,c1,…`) and retrain in the UI. The trained embedding is cached in
  `data/color_embedding.json`.
- State is kept in memory per server process. No database.

## Image processing
- The working image is 512×512, a centre square crop. In camera mode, lighting is flattened with a
  max-filter and Gaussian blur. White balance uses the brightest 10% of pixels. Lines are pixels that
  are dark (< 110) and low in saturation (< 0.4). Regions touching the image border are treated as
  background. Pieces smaller than 40 px are dropped.
- Not done: perspective correction or marker-based registration for the camera. Projector alignment
  is manual (arrow keys, scale, rotate, saved in localStorage).

## UI / stack
- Stack: FastAPI + numpy/scipy/Pillow backend; Vite + React + TypeScript frontend with no UI
  library. The production build is served by FastAPI (`./run.sh`).
- Layout: two columns. On the left: the paper (or camera) and the request buttons. On the right:
  the projected-view preview, the round pipeline strip (capture → processed → pieces → segments),
  used and suggested colours with the model's reasons, the gallery of completions (Project buttons,
  Layer mode, layer strip), and earlier rounds. At the bottom is a full-width “Colour embedding” panel
  with the training table, upload/retrain, and a 2-D scatter of tokens; current suggestions are
  outlined.
- Digital paper: tools for Fill (flood fill bounded by the lines, bleeding 2 px under them), Brush,
  Erase, symmetric line drawing (N-fold, optional mirror), and Circle around the centre. It also has
  undo (30 steps), a random symmetric template generator, and suggested-colour swatches that set the
  fill colour.
- Projector: a separate `projector.html` window fed through `BroadcastChannel`, on a black background.
- Styling: a warm off-white neutral theme with one blue accent and system fonts.

## Did the design remind me of a published system?
Yes, loosely. Projecting colour suggestions onto a hand-drawn mandala on paper reminded me of
research prototypes for **projection-based / augmented-paper colouring assistance**, such as
camera–projector “smart desk” colouring systems. I cannot name one paper with confidence. The colour
embedding trained on palettes reminded me of palette-learning work such as **Colorgorical** and
**palette2vec**-style colour embeddings, and of Adobe Color/COLOURlovers palette datasets.

Choices that came from that background knowledge rather than from the design:
- reading `tool_3 execute` as a physical projector and `tool_1 translate` as a camera capture;
- projecting on a black background (no light where nothing should show);
- training the embedding word2vec/PMI-style on palette co-occurrence, with HSV token quantisation;
- the manual projector calibration controls;
- treating segments as rotationally symmetric groups of pieces, which is what mandalas usually are.
