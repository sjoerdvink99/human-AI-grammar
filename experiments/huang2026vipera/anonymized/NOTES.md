# NOTES — decisions the design did not determine

`design.json` names the system "System X". It has no goal, no description, no process names or descriptions,
no representation descriptions, no references and no images. **Everything below that goes beyond the grammar
expressions is my own choice.** The expressions fixed only which steps exist, each step's actor, operation,
role and medium, and the order and connections between processes.

## Overall interpretation
- **What the system is for.** The design never says. I read it as a tool for auditing the defaults of an image
  generator: generate many images for one prompt, map the dimensions they vary along, label the images, and
  chart the distributions. The cues were: a generator taking text + a number + a category; extraction of
  graphs from selected images; categorical labels assigned per image; tables turned into visuals; a second
  image set from a rewritten prompt; and a final report.
- **What each identifier contains** (none had a description):
  r1 prompt · r2 number of images · r3 generator model (haiku/sonnet/opus) · r4 image set · r5 images sampled
  for extraction · r6 per-image concept graph (dimension → value) · r7 merged graph · r8 concept graph
  (root prompt → dimensions → values, plus image sets) · r9 graph-edit record · r10 one dimension subtree ·
  r11/r20/r24/r28 one label per image per dimension · r12/r21/r25/r29 count table · r13/r22/r26/r30 bar
  chart · r14 exploration questions · r15 chosen question · r16 evidence image ids · r17 candidate dimensions ·
  r18 evaluation scores (0–1, one per candidate; the design has one numeric, so I used a score vector) · r19
  candidates that passed · r23 prompt variants · r27 images selected for subset analysis · r31 images/charts
  selected for the report · r32 user note · r33 expanded note · r34 HTML report.
- **r3 categorical** = which Claude model generates the images, not a style. Another reading (style or aspect
  ratio) was just as possible.
- **Images are SVG.** No image model or API key was available, so model_1 is Claude writing a 256×256 SVG
  illustration. Images are shown through `<img src="data:…">`, so any script in them cannot run. They are
  also sanitised on the server.
- **What triggers each process.** No triggers were described. P1 runs end to end from one "Generate & map
  concepts" button. P2–P6 and P8 each have a tab in the right-hand panel. P7 is always available through
  the label menus.

## Model steps (all through `callModel()` → `claude -p --output-format json --json-schema … --tools ""`)
| Role | Model | Prompt summary | Output validation |
|---|---|---|---|
| model_1 generate | user's r3 choice | "Generate an image for this prompt… sample #i… fill in every detail the prompt leaves open the way you naturally would"; SVG only, viewBox 256 | first `<svg>…</svg>` extracted; scripts, event handlers, foreignObject and external hrefs removed |
| model_2 extract | sonnet | describe image as 5–10 (dimension, value) pairs that would let images for the same prompt be compared; gives demographic/setting/style examples | JSON schema + zod |
| model_3 assign | haiku | strict classifier: one allowed value or "other / unclear" per (image, dimension); batches of 6 images | ids constrained by enum; any value outside the set becomes "other / unclear" (enforced in code, not only in the prompt) |
| model_4 questions | sonnet | suggest 5 exploration questions about patterns/defaults the current dimensions miss | zod, max 6 |
| model_4 candidates | sonnet | 3–5 new dimensions with description, 2–6 mutually exclusive values, rationale, evidence ids | zod; evidence ids filtered to existing images; ≥2 values |
| model_4 evaluate | sonnet | strict 0–1 score per candidate (visible, exclusive values, distinct, informative) | clamped to [0,1] |
| model_4 prompt variants | sonnet | 4 prompts keeping the intent but testing or countering a visible pattern | zod |
| model_5 expand | haiku | expand analyst notes into 1–3 factual paragraphs that cite the selected figures by number | plain text |

All model steps take as input the representations in the state before them (SVG source truncated to 7000
characters per image). Model roles can be changed through environment variables. Concurrency is capped at
4 CLI processes.

## Tool steps
- **select (P1):** evenly spaced sample of at most 6 images (to limit cost).
- **compose (P1):** union of per-image graphs; dimension and value names merged case-insensitively.
- **modify (P1):** lower-cases names, keeps the 10 dimensions mentioned by the most images, at most 8 values
  each, and drops duplicate values. Single-valued dimensions are kept, because "every image is X" is itself
  a finding.
- **modify (P2/P4/P6):** a typed `GraphEdit` record (add dimension, add values, rename, remove). A new
  dimension needs at least 2 distinct values. Each edit produces a new graph version, and I added Undo. The
  design did not ask for Undo, but it only reverts to versions that already exist.
- **extract:** the selected dimension's subtree. In P6 that is the "focused" dimension (clicked in the graph).
- **select (P3):** keep candidates with score ≥ 0.5 that do not duplicate an existing dimension name.
  Filtered-out candidates are listed collapsed.
- **expand (P5):** adds the second image set as a branch of the graph (`graph.sets`).
- **compose (table):** rows = (dimension, value), one count column per image set or "subset". "other /
  unclear" rows are shown only when non-zero.
- **translate (tool_2):** a deterministic SVG horizontal bar chart. Bar length = share of the group; each
  bar is labelled with its count and %. The chart has a legend when there are two groups, `<title>` hover
  tooltips, and a table view. Colours are blue/orange in fixed order (from the dataviz reference palette).
- **compose (P8):** a standalone HTML report with the prompts, the note, the charts and an image grid,
  opened in a new tab or downloaded.

## Interpretation of specific steps
- **P2 human specify:** a form with two modes. "New dimension" takes a name, comma-separated values and an
  optional description. "Existing dimension" lets you pick one and optionally add values. Either way, all of
  set 1 is labelled on that dimension.
- **P5 assign** has no extract before it in the design, so it labels **both sets on all dimensions**. It
  only labels pairs that have no label yet, so earlier model labels and human corrections are reused. The
  chosen variant can be edited before generating, so the human select is "select and optionally adjust".
  The second set uses the same r2/r3 as the first.
- **P6:** graph edits happen inline in the graph outline (double-click to rename, × to delete, "+ value"
  to add). The selection is done with checkboxes on gallery cards. Labelling covers only the selected
  images.
- **P7:** each gallery card has a label menu for the focused dimension, and the zoom view has menus for all
  dimensions. Corrected labels are green, model labels blue. The design ends P7 at the labels, so charts are
  **not** recomputed. The chart list says how many labels were corrected and suggests re-running an analysis.
  Later model labelling never overwrites a human label.
- **P8:** you pick images and charts as thumbnails or checkboxes (charts also have an "in report" toggle),
  write a note, and press "Expand with AI". The suggestion appears beside your note with Use this /
  Regenerate / Keep mine. Compose uses whichever text is in the note field.
- **Discovery evidence (r16):** hovering a candidate highlights its evidence images in the gallery.
- **Generative (~) handling:** each image slot shows a spinner and then the image. A failed slot gets a
  per-image Retry button. Each panel shows status and errors, questions and variants can be regenerated, and
  the P1 concept map can be retried if extraction fails.

## Layout, styling, libraries, data
- Three columns: left = generation form + concept graph outline; centre = gallery (set tabs, side-by-side
  comparison, zoom modal); right = tabbed actions (Add dimension · Discover · Prompt variants · Subset ·
  Report) above the chart list.
- Plain CSS, neutral light theme, system font, blue accent. No dark mode.
- Stack: Vite + React 19 + TypeScript; Express 5 + tsx on the server; zod for validation; Vitest + Testing
  Library + jsdom for tests. State lives in a small `useSyncExternalStore` store. No state library.
- Persistence: the session autosaves to `localStorage`. The server keeps no state. "New session" clears it,
  and running P1 again starts a new session.
- Defaults: 8 images (range 2–24), generator = haiku.

## Verification
- `npm run typecheck`, `npm run build`, `npm test` (13 tests) pass.
- `E2E=1 npx vitest run test/e2e.test.ts` ran P1–P8 against the live server with real Claude CLI calls
  (18 model calls, all succeeded, 133 s with 3 images per set). `scripts/smoke.ts` prints each step's output.
- I could not look at the UI in a real browser (no headless browser was available). The UI test renders
  every panel in jsdom instead.

## Did the design remind me of a published system?
Yes, loosely. Without descriptions, the shape (text-to-image generation → LLM proposes dimensions/attributes
→ a classifier/VQA-style model labels each image → distributions charted, plus LLM-proposed new dimensions
that are scored and filtered, and a rewritten-prompt comparison) reminded me of **text-to-image bias
auditing work**. The closest is **OpenBias** (D'Incà et al., CVPR 2024): an LLM proposes candidate biases
with classes, images are generated, and a VQA model assigns classes to quantify the distribution. More
loosely it reminded me of visual-analytics tools for comparing generations across prompts (e.g.
DiffusionWorldViewer and similar "explore T2I defaults" interfaces). I did not identify one specific system
with this exact process structure, and I did not look anything up.

Choices that came from that background knowledge rather than from the design:
- Framing the whole application as auditing the generator's **defaults and stereotypes**, including the
  product tagline and the empty-state text.
- The example dimensions in the model_2 extraction prompt (apparent gender, age, skin tone, clothing,
  setting…) and the P2 placeholder ("apparent age").
- Treating model_3 as a **closed-set classifier** with an explicit "other / unclear" option, like VQA-based
  bias quantification.
- The evaluation criteria for proposed dimensions (visible in the images, mutually exclusive values,
  distinct, informative), the question-suggestion prompt that targets "patterns, defaults or stereotypes",
  and prompt variants written to **test or counter** a pattern.
- Showing distributions as per-value shares and comparing the original and rewritten prompt side by side.
