# NOTES — decisions the design did not determine

## Platform and physical parts
- **Web simulation of a physical system.** The design has paper, a camera, a projector and a keypad. I kept all of them as
  separate parts of a browser app: the "paper" is a 600×600 canvas stack (paper base, colouring layer with multiply blend,
  printed outline, projection layer); the camera (tool_1) renders the sheet slightly rotated and shifted on a brown desk
  with a lamp-falloff gradient and ±7 grey-level noise; the projector (tool_3) is a canvas over the paper (multiply blend, 80 % opacity,
  slight blur) plus a "projector output" monitor showing the raw frame (black = no light); the keypad is an on-screen
  8-key pad with keyboard shortcuts.
- **Real photos.** A photo of a real paper mandala can be uploaded; it is run through the same processing (paper detection +
  rectification) and becomes the paper base. Colouring on it is then digital. No live webcam.
- **The camera sees the paper without the projection** (as if the projector blanks while capturing).
- **Mandala printouts** are procedurally generated (seeded): a centre disc and 6–7 rings of six motif kinds (cells, pointed
  petals, round petals, double petals, dots, zigzag) with 6–16-fold symmetry; "New mandala" gives a new seed.
- **Colouring tools**: fill bucket (default, bounded by the printed lines), pencil (round brush, 90 % alpha, adjustable size),
  eraser; 20 pencil colours plus a free colour picker.

## Stack and libraries
- Vite + TypeScript, vanilla DOM (no UI framework); Express API (run with tsx); Vitest; Playwright only for the walkthrough script.
- All image processing is hand-written TypeScript over a plain `RGBAImage` type, so it runs in the browser and in unit tests.
- No database. The drawing is in memory; the trained embedding is `data/color_embedding.json`.

## Model steps (both through `callModel()` in `server/model.ts`)
- Provider: `claude -p --output-format json --tools "" --system-prompt …`, prompt on stdin, `CLAUDECODE` removed from the environment;
  `MODEL_PROVIDER` selects the provider, `CLAUDE_MODEL` optionally the model. The reply text is parsed as JSON (code fences tolerated).
- **`[model train]`**: an LLM cannot be trained by gradient descent here, so "training" means the model reads the whole palette table
  in context and outputs the vector space. To make that feasible, colours are quantised to a fixed **64-colour vocabulary**
  (12 hues × 5 tones pastel/light/vivid/deep/dark + cream/silver/gray/charcoal), and the model returns a **6-dimensional vector per vocabulary colour**.
  Validation: every id present, 6 finite numbers, vectors unit-normalised. A quality check is stored and shown: mean cosine
  similarity of colour pairs that share a training palette vs all pairs (first run: 0.68 vs 0.37).
  Training runs offline (`npm run train`) or from a "Train/Retrain" button; the embedding is shown as a 2-D PCA scatter of the vocabulary colours.
- **Training palettes**: the design says "a large collection from an online palette site". No downloading was allowed, so
  `data/training_palettes.csv` holds 90 five-colour palettes I wrote by hand in the style of such sites (name,c1..c5). This is far smaller than "large".
- **`[model match]`** prompt: the embedding (id, hex, vector), the used colours (hex, nearest vocabulary id, area in px) and the
  number of uncoloured segment groups; it asks for 10 ranked colours with a short reason, any hex allowed.
  Enforcement of "colours that go well with the colours already used" happens in code: invalid hex dropped, colours within ΔE 10
  of a used colour or ΔE 8 of another suggestion dropped, each suggestion scored by mean cosine similarity in the embedding to the used
  colours, re-ranked by that score and anything below −0.2 dropped (unless that leaves fewer than 3). Fewer than 3 valid → error with Retry.
  With no used colours the model's own order is kept.

## Image processing (tool_2) parameters
- Paper detection: Otsu threshold on luma, largest bright 4-connected component, corners = extremes of x+y and x−y; homography to a
  600×600 square (2 px inset), bilinear sampling. Illumination: 40 px blocks, 90th-percentile luma as local paper white, scale to 250.
  Denoise: 3×3 median.
- Line pixels: luma < 140 and chroma < 45 (so very dark or grey pencil colours are read as lines — a known limitation), dilated by 1 px.
- Pieces: 4-connected non-line components not touching the image border, ≥ 25 px. A piece counts as coloured when > 40 % of its pixels
  are coloured (min channel < 217 or chroma > 24); its colour is the per-channel median of those pixels.
- Used colours: pieces' colours merged greedily at ΔE < 12, area-weighted.
- Segments: pieces whose centroid distance to the mandala centre (area-weighted centroid of all pieces) differs by < 2.5 % of the max radius
  and whose area ratio is within 0.7–1.43 form one group (rotational symmetry). A segment inherits the majority user colour of its coloured pieces.
- AI palettes: 4 distinct palettes of up to 4 colours (capped by the number of segments to fill) from strategies Best match, Alternating,
  Light to dark, High contrast (greedy max-min ΔE), Second choice.
- Colorisation: segments ordered from the centre outwards get palette colours cyclically (never the same as the previous ring);
  user-coloured segments are completed in the user's colour; the user's own pencil pixels are never overwritten; seams under the dilated
  line mask are filled from neighbours. The "added" mask records what is new, and only that is projected (projecting onto already
  coloured areas would just darken them).
- Layers: five equal-width radial bands of the mandala radius; the layer view projects the added colours within the chosen band only.
  Layers are computed once per chosen version and cached.

## Interaction details
- Keypad: Suggest (S/Enter), ◀ ▶ versions (wrap around), Full (F), Layer (L), ▲ out / ▼ in (↑/↓; pressing them in full mode switches to layer mode),
  Projector on/off (H). Version and layer thumbnails can also be clicked (same human select).
- A new Suggest starts from version 1 and keeps the current layer index. The projection remains while the user keeps colouring (loop) until the next Suggest.
- Pipeline panel lists the nine process-2 steps with running/done/error state and shows intermediate representations (capture, processed image,
  pieces and segments as false-colour maps, used colours, suggested colours with harmony bars and the model's reason as tooltip, palettes).
  Only the latest round is kept (the design doesn't compare rounds); the round counter shows how many rounds ran.
- Layout: paper on the left, keypad / projector monitor / pipeline / embedding cards on the right; warm paper-and-desk colour scheme.

## Did the design remind me of a published system?
Not of one specific system I can name with confidence. The combination — paper colouring, a camera, a projector previewing
completions on the paper, a keypad, and a colour embedding learned from an online palette site — reads like a CHI/UIST-style
research prototype on AI-supported mandala/colouring-book colouring, but I do not recall its name or details, and nothing in my
implementation is copied from a known system's specifics.

General knowledge that did shape choices (not stated in the design):
- "An online palette site" made me think of community palette sites such as COLOURlovers / Adobe Color; my hand-written CSV imitates
  their 5-colour palette format.
- Treating palettes like sentences and colours like words (a word2vec-style colour embedding, where co-occurrence means harmony) comes from
  general knowledge of palette/colour embedding research; it led to the quantised colour vocabulary, the co-occurrence framing of the
  training prompt, and the co-occurring-vs-random similarity check.
- Grouping regions by distance from the centre and area to exploit rotational symmetry, and defining layers as concentric rings, are my own
  readings of "groups regions" and "five concentric layers" for mandalas.
