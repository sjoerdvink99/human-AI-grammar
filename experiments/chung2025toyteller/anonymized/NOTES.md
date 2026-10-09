# NOTES — decisions the design did not determine

The design gives only process structure. Its name ("System X"), goal, descriptions, representation
notes, references and images are all empty, and identifiers are opaque (`r1`…`r20`). Nearly every
semantic decision was therefore mine. Below is everything I chose.

## Domain interpretation (the largest decision)
- **Domain:** residential floor-plan co-design. I chose it because the design has many `spatial` artifacts composed by a tool,
  `numeric` features with a `categorical` label, a language model that writes prose about the spatial result,
  and a text → numeric → match → compose path (retrieval of precedents).
- **Meaning of each identifier:**
  r1 design brief · r2 mood images · r3 human-drawn footprint · r4 feature vector · r5 layout typology ·
  r6 rooms (zoning) · r7 furniture/doors/windows · r8 composed floor plan · r9 numeric typology targets ·
  r10 description prompt (plan SVG + text) · r11 plan description · r12 user's idea · r13 program prompt ·
  r14 narrative spatial program · r15 program feature vector · r16 matched precedents · r17 plan from program ·
  r18 plan from program + sketch · r19 regenerated description · r20 exported HTML report.
- **Feature space (r4/r15/r16):** 7 fixed features (area, aspectRatio, compactness, corners, openness, privacy, roomCount), with ranges
  enforced in code. I made r15 the same space as r4 so that `[tool match]` can compare them directly and `[tool compose]` can blend
  the matches into r4_2.
- **Typology set (r5):** linear, L-shaped, courtyard, compact, open-plan, split-wing. Validated in code and rejected/retried otherwise.
- **Typology → targets (r9):** a hand-written lookup table (circulation %, public/private ratio, daylight %, max depth).
- **Precedent library:** 12 hand-made generic precedents with feature vectors. Matching uses normalised Euclidean distance with top-3,
  and composition is an inverse-distance weighted mean.
- **"multimodal" r10:** the plan drawn as SVG markup, plus structured text (brief, typology, targets, measured metrics, rooms) in one prompt.
  There is no raster image, because the CLI call has tools disabled and gets text only.
- **"multimodal" r20:** a self-contained HTML report (plan SVG, description, room schedule), downloaded and opened in a new tab.
- **Visual r2*:** the model writes SVG illustrations (3 images), which are sanitised (scripts, handlers and foreignObject stripped) and shown via `<img>` data URLs.
  The only available model is a text LLM, so there is no image-generation model.

## Process semantics
- P1 output r1_2 is a **proposal** shown as a field table with changes highlighted. Accept / Regenerate / Discard. Accepted versions are kept.
- P3 starts with `[human generate]`, implemented as sketching a polygon on a 0.5 m snapped grid. Closing it is done by clicking the first point.
- P6 has no footprint in its state, so model_3 zones rooms inside the brief's site bounds, and the composed plan uses the rooms' bounding box
  as a dashed "envelope" footprint.
- P7 starts from r14 + r4_2 + r5_2, so it needs P6 first. The brief is deliberately **not** sent to model_3/model_4 in P7 because r1 is not in its state.
- P10 is "Discard & regenerate": the current description is cleared (kept in history), and the P4 pipeline reruns **without the brief**,
  since r1 is absent from P10's state.
- P8 commits a new description version on blur (`change` event). P9 commits a new plan version per drag/resize. Earlier versions stay
  selectable (plan version chips, description history menu).
- A description records which plan version it describes, and the UI says so when the current plan differs.
- model_6 `assign` (P6) and model_2 `assign` (P3/P4/P10) are separate prompts and model configs, as the design distinguishes them.
- Intermediate results (features, typology, room zoning before furnishing) are shown while pipelines run, with a step-by-step
  pipeline log named after the grammar ops and identifiers.

## Models and prompts
- One provider function, `callModel(role, prompt, opts)`, in `server/model.js`. It runs `claude -p --output-format json --tools "" --strict-mcp-config
  --no-session-persistence [--model] [--effort]`, with the prompt on stdin and `CLAUDECODE` removed.
- Role configs: model_1/2/5 → `haiku`; model_3/4/6/7 → `sonnet` with `--effort low` (latency). All can be overridden by env vars.
- JSON steps: the first JSON value is extracted from the reply, validated/clamped in code, and retried once with the error message appended.
  A stalled call is retried once after 120 s.
- The prompts are written by me and live in `server/processes.js` (model steps) and `server/tools.js` (composed prompts r10, r13).

## Stack, layout, styling
- Node 20 + Express 4. Plain ES modules in the browser with no build step and no frontend framework. SVG for all spatial/visual views. `node --test` for tests.
- Three-column layout: brief / mood board / idea→program on the left, the canvas with plan versions and the pipeline log in the centre,
  analysis (typology, feature bars with program-feature markers, targets) and the description editor on the right.
- Muted warm palette, green accent, room colours by type, ✨ marks AI buttons, and a "working…" state on the running button. Only one pipeline runs at a time.
- Persistence: in-memory client state, with Save/Load session as JSON. No database.
- Coordinates in metres, origin top-left, y down. Rooms are axis-aligned rectangles. Items are rectangles of a fixed kind set.

## Verification done
- `npm test`: 7 passing tests for the tool steps, validators, SVG sanitising and JSON extraction.
- Every server endpoint was exercised against the real CLI (P1, P2, P3, P4/P10 pipeline, P5, P6, P7 room zoning with footprint + program, P11).
- The bundled client was driven in jsdom: footprint sketching and closing, P3 via the button, P9 drag, P4, P8. It was not tested in a real browser
  (none is available headless here).
- Observed: some CLI calls took minutes of wall-clock time while the CLI reported ~15 s of API time. This coincided with the host machine
  suspending. When the machine is awake, calls take 2–25 s.

## Did the design remind me of a specific published system?
Not confidently. The structure (sketch → feature extraction → classification → two generation stages → composition,
a text → embedding → database-match path, an LLM writing about the result, and an "execute" step producing a multimodal output)
also strongly resembles **sketch/text-driven motion or choreography generation systems** (sketch a trajectory, extract motion features,
assign a style or emotion, generate poses then motion, retrieve clips by text embedding, render an animation). It also resembles
layout-generation tools in the line of graph/sketch-to-floor-plan research (e.g. House-GAN-style pipelines). I could not tie it
to one specific paper, and I did not consult any.

Choices that came from general background knowledge rather than from the design:
- Reading the domain as floor plans, with typology classes like "courtyard"/"L-shaped" and metrics like circulation % (architectural knowledge).
- Precedent-based retrieval as the meaning of `[tool match]` (common in case-based architectural design tools).
- Treating r15 as an "embedding" of the text into the same space as r4 (the usual text-to-feature retrieval pattern in motion/layout systems).
None of the UI layout, prompts or data formats was copied from a known system.
