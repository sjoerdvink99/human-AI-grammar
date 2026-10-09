# NOTES — decisions the design did not determine

The design gives 14 grammar expressions and nothing else. The name is "System X", and the goal, descriptions,
representation descriptions, references and images are all empty. So every meaning beyond the types and the order
of steps is my interpretation. The plan is in `PLAN.md`. Below is each open decision and what I chose.

## Overall interpretation
- **What the system is:** a single sketch **canvas** (`canvas`, artifact multimodal) holding human strokes,
  generated sketches and pinned **local tags**, plus a list of **global tags**. I read "tags" as short concept words,
  global = whole canvas and local = pinned to a spot, because `local_tags` must be spatially meaningful for the
  path, stamp and lens steps that follow.
- **One canvas, many versions:** `sketch_canvas`, `semantic_canvas`, `transformed_canvas`, `variation_canvas`,
  `style_canvas`, `stamp_canvas`, `lens_canvas`, `remixed_canvas` and `branch_canvas` are all versions of the same
  board. Each one is the board after a tool step places model output on it, and each is committed as a history snapshot.
  Processes that "start from semantic_canvas" (P4, P5, P6, P9, P11, P12) are available whenever the board has
  sketches. They are not locked until P3 has run.
- **Processes are tools/modes** of one app: Draw, Local tag, Select, Region → sketch (P2), Semantic path (P3), Stamp (P7),
  Transform path (P4), Variation path (P5), Style path (P6), Lens (P8), Remix parts (P9). Redraw (P10), Analyze (P14),
  Provenance (P12) and Expand tags (P13) are actions in the side panel. The history timeline (P11) sits at the bottom.
- **Triggers:** none were specified. Path tools run as soon as the path is released, because no human step sits
  between the path and the model in the design. P2 waits for an explicit "Generate" because the style must be
  specified after the region is selected. The stamp runs on click and the lens on release of the rectangle.
  P13 and P14 run on button press.

## Model / visual medium
- **Images are SVG.** Only a text model (Claude via the CLI) is available, so every `artifact visual` produced by
  `model_1` is an SVG drawing. Model inputs that are visual (sources, regions, collages, edited sketches) are sent as
  SVG code too. Lens regions and collages are built by nesting the source SVGs into one SVG.
- **Model roles:** `model_1` = sketcher (default `sonnet`), `model_2` = tag expander (`haiku`), `model_3` = sketch analyst
  (`haiku`). They are separate system prompts and separately configurable models. Everything goes through `callModel()`
  in `server/model.ts`. It spawns `claude -p --output-format json --system-prompt … --tools "" --no-session-persistence
  --setting-sources ""`, with `CLAUDECODE` unset and running in an empty temporary directory. Concurrency is capped at 4
  and each call times out after 180 s.
- **Prompts:** one per operation in `server/prompts.ts`, built only from the request record composed by the
  preceding tool step. The shared sketcher system prompt asks for one `<svg>`, a hand-sketch look, a transparent
  background, no text/images/scripts and under about 6 KB. The default viewBox is 256×256, and the region and lens
  prompts ask for one with the region's aspect ratio.
- **Validation of `~` outputs:** `extractSvg` pulls the first `<svg>…</svg>` out of the reply and strips scripts,
  `on*` handlers, `foreignObject`, `<image>` and external links/`url()`. It also enforces a size limit, requires
  at least one drawable element, normalises the root and wraps the content in a default-ink group. On failure it
  retries once, telling the model what was wrong. Sketches are shown as `<image>` data URIs, which never run scripts.
- **Use of `augmented_prompt` (P13):** the design does not feed it into any other step, so it is only shown (and can
  be cleared). I did not add it to generation prompts, because that would be a step not in the design.
- **P14 scope:** "Analyze" is offered only on `generated_sketch` (sketches from P2 and their P10 redraws), as in the
  design. A redraw clears the old analysis because it described the previous version.

## Tool-step formulas (my choices)
- **tag_weights (P3, also P4/P7):** a Gaussian of the distance to each local tag (σ = 220 canvas px). Weights are
  normalised, tags with the same text are merged, weights under 5% are dropped and at most 4 are kept. If every tag is
  far away, the nearest tag gets weight 1. The weights are drawn as bars next to each sample point on the path.
- **Sampling:** each path is resampled at N evenly spaced arc-length points. N defaults to 4 and is set with the
  "Path samples" slider (2–6). P3 includes both path ends. P4, P5 and P6 skip t = 0 because the path starts at the source.
- **stroke_prompts:** "Weighted concepts at this point: cat 70%, robot 30%. Global concepts: … Position along the path: …%".
- **Transform (P4):** each sample's request carries the local-tag weights at that point as targets, plus the global tags
  and progress t as the transformation strength. Multiple selected sketches are merged into one source SVG,
  keeping their layout.
- **Variation (P5):** degree = distance of the sample from the source sketch's centre / 600 px, clamped to 5–100%.
  The request also carries the variation index so variations differ.
- **Style (P6):** the style is read from the path's shape. Angularity is the local turning of the path (zig-zag =
  angular, smooth = flowing). Density is the vertical offset from the path start (down = denser/heavier, up =
  sparser), at ±300 px for full effect. Intensity = t along the path.
- **Stamp (P7):** the prompt holds the proximity-weighted local tags at the click plus the global tags. Stamping is
  refused when there are no tags at all.
- **Lens (P8):** the region's strokes and sketches are nested into one SVG. Local tags inside the region, or within
  half its size around it, are sent with a coarse position ("top-left of the region"). The result is laid exactly
  over the region. Empty regions are refused.
- **Remix (P9):** each part is a rectangle cut from a sketch, stored as a crop in fractions of that sketch. One drag
  over two sketches yields two parts. In the composer (400×400) parts start on a grid, can be dragged, scaled from the
  corner, raised by clicking, and removed with ×. The remix is placed to the right of the source sketches.
- **Redraw (P10):** the person's edit strokes are blue (`#1e6bff`) and the prompt tells the model they are edits. The
  result replaces the sketch in place. Earlier rounds are kept in `versions` and can be restored, and "Redraw again"
  repeats the loop.
- **History (P11):** every human edit and every completed generation commits a snapshot. Rapid repeats of
  draw/move/resize within 4 s merge into one, and the cap is 300 snapshots. The timeline shows one row of dots per
  branch, with generative steps in purple. Clicking a dot shows a thumbnail and "Branch from here", which restores that
  board as a new branch. Old branches stay visible.
- **Provenance (P12):** every sketch records its process, request, parent sketch ids and human-readable inputs, and
  an archive keeps deleted sketches. The view is a vertical node-link diagram: ancestors (up to depth 4) on top, then
  an input node per step (tags/weights/style), the focused sketch, and direct descendants below. Nodes for deleted
  sketches are faded, and clicking a node on the board selects it.

## UI / interaction
- **Layout:** top bar; left tool palette grouped Canvas / Generate / Paths from a sketch / Refine; centre canvas with
  a hint bar for the current tool; right inspector (tags, augmented prompt, remix parts, selection with preview,
  actions, analysis, versions, provenance); bottom timeline. Modals hold the redraw editor and the collage composer.
- **Canvas:** an SVG with a 40 px grid. Scroll pans, ⌘/ctrl+scroll (or pinch) zooms, and Space-drag or middle-drag
  pans. Zoom buttons sit in the corner.
- **Selection:** with the Select tool, click or shift-click items, drag a marquee, move by dragging, resize from the
  corner handle, and delete with Delete/Backspace. With the path tools, a click on a sketch selects it (shift-click adds
  for Transform) and a drag draws the path.
- **Local tags:** with the Local tag tool, click to open an inline input and press Enter to save. Clicking an existing
  tag edits it, and clearing the text removes it. Tags are purple pills with an anchor dot.
- **style_choice values:** line art, ink sketch, cartoon, technical drawing, soft color, geometric.
- **Generative states:** dashed placeholders that say "generating…" at the target positions, a busy counter in the top
  bar, and failed items outlined in red with Retry. Every generated sketch has Regenerate, which keeps the old version.
- **Visual style:** neutral stone greys, purple for tags and semantic material, colour-coded path tools
  (semantic purple, transform cyan, variation amber, style pink), lens teal, remix orange, and the system font.
- **Persistence:** browser `localStorage`, holding the board, an SVG pool keyed by id (so snapshots stay small),
  the history, branches and the archive. There is no server database.

## Libraries / stack
- React 18 with TypeScript, Vite, and a small custom store on `useSyncExternalStore` (no state library).
- Express API server run with `tsx`. Vitest for unit tests of the tool steps. Playwright (dev only) for the end-to-end
  walkthrough in `e2e/walk.mjs`.

## Verification
- `npm run typecheck` and `npm run build` pass, and `npm test` passes 12 unit tests.
- `e2e/walk.mjs` ran against the real CLI-backed server and reached every process: P1 tags and strokes, P2, P3, P7,
  P13, P10 (one redraw round), P14, P4, P5, P6, P8, P9, P12 and P11 (branch). There were no model errors, and each
  batch of path generations took about 45–100 s.

## Did the design remind me of a specific published system?
Not one I can name with confidence. The combination is drawing a sketch, pinning concept tags on a 2D canvas, drawing
*paths* through that tag space to get sequences of generated sketches, plus transform/variation/style paths, lenses,
stamps, remix and history branching. It reads like a research prototype for spatial, path-based exploration of
generative sketch space, and I do not recognise the exact paper. Loose associations, and the choices they influenced:

- **Prompt blending by spatial proximity**, as in prompt-mixing canvases such as PromptPaint (Chung & Adar), and
  latent-space interpolation along a path in GAN/diffusion exploration tools. This influenced the Gaussian
  proximity weights for local tags and treating samples along a path as interpolation points with a weight per tag.
  The design only says `[tool extract]` → `tag_weights (numeric)*`.
- **Magic Lens** (Bier et al., Toolglass and Magic Lenses). This led me to treat P8 as a rectangle laid over the
  canvas whose result is drawn exactly over that region.
- **Infinite-canvas tools** such as Figma, tldraw and Miro shaped the pan/zoom conventions, the left tool palette, the
  right inspector and the marquee selection.
- **Version trees / branching history** from creativity-support tools shaped the per-branch timeline rows and
  "Branch from here".

Everything else came from the grammar types and step order alone. That covers which steps are human or tool, what is
a collection, the P10 loop with kept rounds, and the separate model_1, model_2 and model_3 roles.
