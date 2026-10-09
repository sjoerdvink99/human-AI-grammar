# NOTES — decisions the design did not determine

The design (`design.json`) fixes 14 processes, their representations and actors. It has no references and no images. Everything below is my own choice.

## Stack and architecture

| Decision | Choice |
| --- | --- |
| Frontend | Vite 5 + React 18 + TypeScript, one `zustand` store (`src/store.ts`) |
| Backend | Express 5 run with `tsx`; three endpoints: `/api/model1`, `/api/model2/expand`, `/api/model3/extract` |
| Provider boundary | `callModel()` in `server/model.ts` (the only place that knows about Claude) |
| CLI invocation | `claude -p <prompt> --output-format json --model <alias> --system-prompt <role prompt> --no-session-persistence --strict-mcp-config --tools ""`; with images: `--tools Read --allowedTools Read --add-dir <tmp>`; started with `CLAUDECODE` removed, working directory a fresh temp dir that is deleted afterwards |
| Model per role | `model_1` = `sonnet`, `model_2` = `haiku`, `model_3` = `sonnet` (env-overridable) |
| Concurrency / timeouts | at most 4 CLI processes at once (queued), 240 s timeout per call |
| Persistence | `localStorage`; history snapshots deduplicated by object identity into an item pool |
| Tests | `vitest` for tool steps (sampling, weights, prompts, distance mappings, provenance, SVG validation) |

## How a "diffusion model" is realized

The design's `model_1` is a diffusion model with ControlNet. None is available, so `model_1` is Claude asked to **render one concept sketch as SVG** (viewBox 512×512). Consequences:

- Every generated image (`generated_sketch`, `semantic_sketches`, `stamp_image`, `lens_image`, …) is SVG markup, displayed through `<img src="data:image/svg+xml…">` so it is isolated and cannot run script.
- Image inputs (selection, lens region, composite, drawn-over sketch, style reference) are rasterized in the browser to PNG, written to a temp file on the server, and read by Claude with the `Read` tool. When the source is a single generated sketch, its SVG markup is also passed, which serves as the "preserve source details" analogue of ControlNet.
- ControlNet type/weight and guidance scale are **named fields in the request record** and are explained in words in the prompt (`server/prompts.ts`), since there is no real conditioning.
- Validation of generative output (`server/svg.ts`): extract the first `<svg>…</svg>`, strip `<script>`, `<foreignObject>`, `on*` attributes and non-data/non-fragment `href`s, force viewBox/size, require ≥2 drawing elements and a size limit; one automatic retry on invalid output.

## Representations / data formats

- `canvas` = a `Page` `{ items, globalTags, history }`. Items are `stroke | image | text | tag`. All `*_canvas` identifiers (sketch_canvas, semantic_canvas, …) are the same page after new items were placed; no separate copies are kept.
- `local_tags` are canvas items (`kind: 'tag'`), so they move like content; `global_tags` are per page, listed in the side panel.
- Selections (`source_selection`, `transform_selection`, …, `focused_item`) are lists of item ids; the selection is rasterized from the bounding box of the selected items (8 px padding).
- `style_choice` ∈ {pencil sketch, ink line art, marker rendering, watercolor, blueprint, flat vector}.
- Request records share one type `GenRequest` (`shared/types.ts`): `op, kind, prompt, style?, sourceImage?, sourceSvg?, styleImage?, control?{type,weight}, guidanceScale?, fidelity?, augmentedIntent?`.
- `provenance_links` come from a `Provenance` record stored on every generated item when it is created (`op`, source item ids with a relation, contributing tags with weights, prompt, request summary).
- `history_data` = list of snapshots `{t, label, items}` recorded on every committed change (draw, move, resize, tag edit, delete, each finished generation). Pending or failed images are excluded from snapshots.

## Tool-step parameters (all invented)

- Path sampling: one generation per ~160 px of path length, clamped to 3–6, evenly spaced by arc length including both ends.
- Tag weights: Gaussian falloff from the tag centre, σ = 220 px; weights < 0.05 dropped; local weights normalized to sum to 1 per position; global tags always weigh 1.
- Prompt syntax: `global1, global2, (local:0.70), (local:0.30)`.
- Transformation path: control `scribble`, weight 0.85, prompt from tag weights at each sample.
- Variation path: normalized distance d = distance to source bounding box / 600 px (clamped 0–1). d < ⅓ → `lineart`, < ⅔ → `scribble`, else `none`; control weight = 1 − 0.85·d (0 for none); guidance scale = 13 − 10·d on a 1–15 scale (low = free). The design's state has no tags here, so tags are not used.
- Style path: same distance; d < ⅓ high, < ⅔ medium, else low fidelity. The design does not say what content gets styled: I restyle the canvas item under each path sample, or, where nothing is under it, generate a new design of the reference's subject.
- Stamp: one 200×200 image centred on the click.
- Lens: square region (drag); covered content rasterized; tags weighted at the lens centre; result placed exactly over the lens region.
- Placement: path results are 180×180 centred on each sample; process 2 places the result to the right of the selection (40 px gap, size 200–320); remix goes to the right of the cropped parts' source items.
- Recomposition: parts are rectangular crops of the canvas (any content), arranged on a 512×512 stage with move/scale/bring-to-front and freehand detail strokes; the composite is rasterized to PNG.

## Interaction and layout

- Layout: page tabs and a History button on top; left tool bar grouped Compose / Path strokes / Generate; context bar above the canvas with hints and selection actions; right panel with Global tags, Local tags, Augmented intent, Provenance legend/toggle, and Activity log; timeline as a bottom drawer; composer as a modal.
- Keyboard shortcuts: V, P, T, G, 1–4, S, L, C for tools; Delete removes; Esc clears selection/refine mode; Space-drag pans.
- Scroll pans; ⌘/Ctrl-scroll (pinch) zooms.
- Transform/variation/style paths use the current selection made with the Select tool. While drawing, sample markers show tag-weight bars (semantic/transform) or the mapped control/fidelity plus distance bands (variation/style).
- Generative output (`~`): placeholders with spinners appear immediately at target positions; each result arrives independently; errors show in place with *Retry*; *Regenerate* reruns the stored request (kept in memory only); the Activity log shows the composed prompts/requests per operation.
- Process 10 loop: *Draw over* puts the selected generated sketch into a refine mode where strokes are stored as an overlay on the current version; *Revise sketch* appends a new version; ◀ ▶ switches versions; overlays of earlier rounds are kept so rounds can be compared.
- Process 11: timeline thumbnails are rendered from snapshots; slider and thumbnail click choose the moment; branching creates a new page (tab marked ⑂) with that moment's items and the current global tags.
- Process 12: hover (300 ms dwell) with the Select tool and the toggle on; ancestors found recursively; links drawn as curves colour-coded by relation (source blue, style purple, part orange-red, tag orange dashed; context green is defined but unused); unrelated items faded to 15 %; global tags shown as chips under the item.
- Process 13 trigger (unspecified in the design): an *Elaborate intent* button; the result is editable, and an opt-in checkbox appends it to semantic, transform, stamp and lens prompts.
- Process 14 trigger (unspecified): an *Analyze* button on any ready image; the analysis appears as a label under the item. It does not feed generation (the design says this link is unspecified).

## Model prompts

All in `server/prompts.ts`: one system prompt per model role, one prompt template per operation kind (select-generate, semantic, transform, variation, style, stamp, lens, remix, redraw), the expand prompt for `model_2` (≤ 80 words, one paragraph) and the analysis prompt for `model_3` (Content + Handwriting, ≤ 70 words).

## Did the design remind me of a published system?

Partly, but not of one specific system I can name with confidence. The vocabulary — spatial intent tags with proximity weighting, path strokes that interpolate between concepts, prompt stamps, lenses, provenance overlays and history replay on an ideation canvas — reads like a recent CHI/UIST canvas-based generative ideation tool, but I do not recognize a specific paper from these terms alone. Systems I know that touch parts of it: **PromptPaint** (Chung & Adar, UIST 2023; mixing prompts spatially like paint), **Spellburst** (exploring and merging generative variations), sketch-over-and-regenerate loops with ControlNet in tools such as **Inkspire**, and canvas-based sensemaking tools such as **Sensecape** and **Luminate**.

Choices that came from general knowledge rather than from the design:

- The weighted-prompt syntax `(term:0.70)` follows the Stable Diffusion / AUTOMATIC1111 convention.
- Naming the structure-guidance types `lineart` / `scribble` and putting guidance scale on a ~1–15 range come from my knowledge of ControlNet and diffusion pipelines. The design only mentions "Scribble/Sketch ControlNet" for process 4 and "choice and weight of ControlNet and the guidance scale" for process 5.
- Mapping near → `lineart`, mid → `scribble`, far → no ControlNet is my own reading of "subtle variations near the source and increasingly divergent designs farther away", informed by how these ControlNets constrain structure.
- Nothing about layout, styling, colours, or the specific UI came from a known system.
