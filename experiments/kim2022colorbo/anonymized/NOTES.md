# NOTES — decisions the design did not determine

The design (`design.json`) gives four processes as typed expressions. It has an empty goal and empty process
descriptions, and it gives no representation descriptions, references or images. So it fixes the *shape* of the system:
which steps exist, which actor does each one, the role and medium of each value, the collections, the loop, and how the
processes connect. It fixes almost none of the *content*. Everything below is my choice.

## 1. What the system is (the biggest open decision)

| Design fact | My reading |
| --- | --- |
| `r1 tabular` → `[model train]` → `r2 numeric` | A labelled feature table trains a classifier whose parameters are numbers. |
| `r3 visual` + `r4 visual` carried through all of process 2 | Two image layers: **r3 = the user's drawing**, **r4 = a photo / background sketch**. |
| `[human specify]` → `r5 instruction categorical` → `[tool_1 translate]` → `r6 visual` | The user picks which layer(s) to recognize (`drawing` / `photo` / `both`), and a tool rasterizes that choice into one image. |
| `tool_2` doing modify → extract → compose → select → modify → decompose | One image-processing library, OpenCV-like: binarize, connected components plus features, group into elements, threshold, render, split. |
| `[model match]` using `r2` on `r10*` + `r9*` → `r11*` numeric | The trained model scores every element against every class. |
| `r13* visual` → `[tool_3 execute]` → `r14 visual` | Per-element component renderings, executed as a runnable prototype. |
| `[human modify]` back to `r3 + r4 + r2` | The user edits the sketch and runs it again (a loop). |
| Process 3: select (categorical) → select → execute | Change an element's component type, then re-run the prototype. |
| Process 4: select (record) → decompose → select → execute | Select a region of an element, split it into parts, keep the real parts, re-run. |

**Domain chosen:** hand-drawn UI wireframes turned into an interactive HTML prototype. The classes are
`button`, `text_input`, `checkbox`, `image` and `text`. I picked this domain myself. Nothing in the design names it.

## 2. Representation contents and data formats

- **r1**: a CSV with columns `aspect, fill, holes, children, relW, relH, label`. The features are an
  element's log aspect ratio, ink density, enclosed holes in its largest stroke, number of grouped extra strokes, and
  width and height relative to the canvas. Seed data is **synthetic**: `scripts/gen-training.ts` draws 16 jittered
  pencil examples per class and runs them through the app's own pipeline, which gives 80 rows. The table can be edited
  cell by cell in the UI, uploaded and downloaded.
- **r2**: Gaussian class prototypes (per-class mean and std for each feature, plus priors), stored in
  `data/model.json`. The UI shows them as mean ± std bars.
- **r5**: `drawing | photo | both`, with `both` as the default.
- **r6 / r7**: RGBA raster at a fixed **640×440** working resolution. r7 is a 0/1 mask (Otsu threshold capped
  at 180, plus a 1-px dilation).
- **r8 / r9**: 8-connected components of at least 15 px, with a 6-number feature vector per component.
- **r10**: elements built by (a) putting every component inside a holed component into that component's element and
  (b) merging hole-free strokes on the same line that are less than 4 % of the width apart (the words of a text line).
  The element-level feature vector sent to the model is an aggregate of its members (`elementFeatures`), and the
  training table uses the same function, so training and inference agree.
- **r11**: a probability per class per element, normalized in code.
- **r12**: the argmax class and its confidence. Elements under **0.30** are dropped and shown as grey dashed "?" boxes.
- **r13**: a tile holding the element box, class, confidence, a crop of r7, and an HTML widget rendering.
- **r14**: a self-contained HTML document with absolutely positioned widgets, run in a `sandbox="allow-scripts"`
  iframe. Buttons toggle when pressed, inputs are editable, and the document can be downloaded.
- **r15**: `{tileId, cls}`. **r16**: the same tile with the new class.
- **r17**: `{tileId, box}`, where the box is dragged on the tile's crop (default: the whole element).
- **r18**: top-level connected components inside the region. If there is only one, it splits on empty
  column or row gaps of at least 3 px (projection profile). Parts inherit the parent's class.
- **r19**: parts with ink of at least max(30 px, 15 % of the largest part) and at least 4×4 px. They replace the element.
  If nothing qualifies, the element is left as it was.

## 3. Model steps and prompts

- There is one provider function, `callModel(system, prompt, schema)` in `server/model.ts`. It spawns
  `claude -p --output-format json --json-schema <schema> --system-prompt … --tools ""` with `CLAUDECODE` deleted
  from the environment, and reads `structured_output` (falling back to parsing `result`). The timeout is 240 s.
- **[model train]**: the system prompt makes Claude the training procedure of a Gaussian prototype classifier. The
  prompt has a feature glossary and the full CSV, and asks for per-class mean, population std (minimum 0.05) and
  prior. The output is validated in code: every class is present, the vectors have length 6, values are finite, std
  is clamped to at least 0.05, and priors are positive. Training refuses to run unless every class has rows. In
  testing, the means Claude returned matched the locally computed means exactly. Using an LLM to "train" is what the
  brief required ("every model step through the CLI"); with a free choice I would fit this deterministically or with
  a small local model.
- **[model match]**: the system prompt makes Claude the inference step. The prompt has the feature glossary, r2, and one
  JSON line per element (`id, box, features`), and asks for a per-class probability that sums to 1, using std-scaled
  distance times the prior. Validation: one entry per element id, non-negative values, renormalized, and an error if
  all values are zero.
- The `~` marker never appears in the design, so no step is treated as generative. Model steps still show
  loading states ("Training…", "Matching N elements…") and surface errors.

## 4. Process wiring and interaction

- **Two tabs**: *Studio* (processes 2–4) and *Model* (process 1). Recognizing is disabled until a model exists.
- **Process 2 trigger**: the "Recognize ▶" button. Afterwards the sketch is **locked**, with a coloured box and label
  overlay per element. "✎ Edit sketch again" unlocks it. That button is the loop's `[human modify]`, and each new
  round adds to the history.
- **r14 versions are all kept** in a clickable history list (v1, v2, …) with labels such as "Round 2", "#3 → checkbox"
  or "#1 split into 3", because processes 3 and 4 create r14_2 and r14_3.
- **Processes 3 and 4 accumulate.** Edits are stored per tile, and each execute runs r13 with *all* current edits
  applied (retype or split), not just the latest one. A "reset" link removes a tile's edit. The design does not say
  whether edits stack; stacking seemed the only usable choice.
- A split after a retype uses the retyped class.
- Hovering a tile highlights its element on the sketch.
- The intermediate tool outputs (r6, r7, r8 boxes, r10 boxes, and an r9 table that can be expanded) are shown in a
  "Pipeline" card. The design does not require showing them. I did it so every transformation can be seen and
  traced.

## 5. Layout and styling

- A two-column grid: sketch on the left, prototype and history on the right. Below them are full-width "Pipeline" and
  "Components" cards. The Model tab has the table on the left and the parameter chart on the right.
- Light neutral theme with system fonts and one accent blue. Each class has a fixed colour (button blue,
  text_input green, checkbox orange, image purple, text gold), used in tile borders, overlays, score bars and the r2 chart.
- Drawing tools: a 3 px pen, a 18 px eraser, clear drawing, upload photo (fitted "contain" on white), a generated
  sample photo (the default r4), and remove photo.
- Widget look: rounded blue buttons, bordered inputs with a "Type here…" placeholder, a native checkbox, an image
  placeholder (mountain/sun SVG), and lorem-ipsum text sized from the squiggle height.

## 6. Libraries and stack

Vite, React 18 and TypeScript for the front end. Express run with `tsx` for the back end. Vitest for unit tests,
Playwright for the browser walkthrough (`scripts/e2e.mjs`). I wrote the image processing myself in TypeScript
(`shared/pipeline.ts`) with no OpenCV dependency, so the same code runs in the browser, in tests and in the data
generator. The training table and model are persisted as files under `data/`.

## 7. Verification

- `tsc --noEmit` passes, `vite build` passes, and `vitest` passes 5/5. The tests cover translate respecting r5, the
  sample composing into 9 elements, the seed table separating the sample, tiles/retype/split/execute, and match
  validation.
- Real CLI calls: `/api/train` took about 71 s and returned correct means. `/api/match` on the sample took about 13 s
  and classified all 9 elements correctly.
- Playwright walkthrough: I drew an extra button on the drawing layer, then Recognize gave 10 of 10 elements and v1.
  Retyping #0 gave v2, splitting a text line into 3 words gave v3, and "Edit sketch again" re-enabled Recognize.
  The Model tab rendered r2. Every transformation in all four processes was reached. Dragging a sub-region for
  process 4 was implemented but only exercised with the whole-element default.

## 8. Did the design remind me of a published system?

Not clearly. The design is abstract, with no goal, descriptions or names, and I could not pin it to one paper with
confidence. The part that made me choose the domain is the sequence of deterministic image tools after a trained
classifier: binarize, extract contours and features, group, match with a trained model, threshold, render
components, execute. That is the classic **sketch-to-UI pipeline**. Systems I know in that family:
**Microsoft's Sketch2Code** (2018, hand-drawn wireframe photo to HTML), **pix2code** (Beltramelli, 2017), and
earlier interactive sketching tools such as **SILK** (Landay & Myers). Contour-plus-classifier systems that turn
photographed wireframes into HTML (for example Robinson's *Sketch2code* thesis, 2019) are the closest structural match.

These choices came from that background knowledge, not from the design:
- the whole domain (UI wireframes → HTML prototype) and the class set (button, text input, checkbox, image, text);
- the wireframe conventions: a box with an X means an image, a squiggle means text, a box with a squiggle means a button;
- reading `tool_2` as an OpenCV-style library (threshold, contours, grouping) and `tool_3 execute` as rendering
  generated HTML;
- reading process 3 as "fix a misclassified element" and process 4 as "split an element that was merged by mistake",
  which are typical correction steps in such tools.

The other choices (the specific features, the Gaussian prototype model, the UI layout, the stacking edits, the
versioned history) are my own. They are not taken from any of these systems.
