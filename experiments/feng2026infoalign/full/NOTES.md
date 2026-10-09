# NOTES — decisions the design did not determine

The design fixes the six processes, their representations, actors, and operations, and short descriptions of each representation. It has no references and no images. Everything below is my own choice.

## Stack and infrastructure
- **Libraries:** TypeScript throughout; React 19 + Vite for the UI; Express for the API, run with `tsx`; vitest for tests; Playwright only for the screenshot and live-UI scripts. No UI kit, no state library, no chart library. Charts, layout, and rendering are hand-written SVG.
- **Model provider:** `server/llm.ts → callModel(role, {system, prompt, schema})` spawns `claude -p --output-format json --json-schema <schema> --tools "" --no-session-persistence --system-prompt …`, with `CLAUDECODE` deleted from the environment. The prompt goes in on stdin and the result is read from `structured_output`, with a fallback that parses JSON from `result`. Timeouts are 240 s for model_1 and 300 s for model_2. The default CLI model is used unless `MODEL_1` or `MODEL_2` is set.
- **model_2 ("image generation model"):** no image model is available. model_2 is a second role on the same CLI, with its own system prompt ("icon generator"), that writes SVG markup. Icons are requested in parallel batches of 3 keywords. If an icon fails sanitization, a monogram badge replaces it so composition never breaks.
- **Tools run client-side:** tool_1, tool_2, and tool_3 are deterministic TypeScript in `src/tools/`, run in the browser so they react instantly to edits. They are unit-tested with an approximate text measure.
- **Persistence:** the whole project autosaves to `localStorage`. "Save project" and "Open…" export and import JSON. There is no server database.
- **Document input:** .txt, .md, .csv, or .html upload (HTML is stripped to text), drag-and-drop, or paste. There is no PDF or DOCX parsing. The first 60,000 characters are sent to the model. A built-in, invented sample report about bike lanes is offered via "Load sample".

## Data formats
- `story_pieces`: `{id: p1…, title ≤6 words, summary}`, 3–6 requested and at most 8 accepted. Ids are reassigned in order by the validator.
- `story_links`: `{from, to, relation}`, where relation ∈ **sequence, cause, contrast, elaboration, parallel**. I chose this relation vocabulary.
- `story_units`: `{id, pieceId, text ≤20 words, label}`, 1–3 per piece requested and at most 5 accepted.
- `insight_labels`: stored on each unit as `label` ∈ **value, trend, comparison, proportion, rank, distribution, qualitative**. I chose this set.
- `highlights`: `{unitId, phrase}`, at most 2 per unit from the model. The phrase must be a verbatim substring of the unit text; matching is case-insensitive and then snapped to the exact substring.
- `icon_keywords`: one keyword per **story piece**, not per unit. Every piece is guaranteed a keyword; if the model gives none, the first word of the title is used.
- `charts`: a spec `{unitId, type ∈ bar|line|pie|donut|pictograph|number, title, unit, data[{label,value}]}`, rendered to SVG. Charts are produced only for units that contain digits and are not labeled qualitative. A chart is rejected unless at least one value appears in the unit's text (also accepted at ×10³, ×10⁶, or ×10⁹ scale). A single-value chart becomes a "number" chart.
- `style`: `{palette{background, primary, secondary, accent, text, muted} as hex, titleFont, bodyFont, tone, rationale}`. Fonts come from a fixed list of 10 Google Fonts.
- `refresh_request`: not stored. It is the button press itself (categorical, one value).
- `layout_rankings`: `{layout, score 0–100, reasons[]}` for six layouts: **list, timeline, grid, comparison, radial, flow**. I chose these six.
- `layout_blueprints`: `{layout, width, height, score, elements[{kind: title|piece|pieceTitle|unit|icon|chart|connector, ref, x, y, w, h, x2?, y2?}]}`.
- `infographic`: `{width, height, background, palette, elements: CanvasElement[]}`, where elements are text, rect, icon, chart, line, or annotation, each with styling fields.
- `svg_file`: a standalone SVG document. It contains wrapped text as `<tspan>`s with highlight tspans, nested icon `<svg>`s, chart groups, and a Google Fonts `@import`.

## Model prompts (summarised; full text in `server/operations.ts`)
- The shared model_1 system prompt says: faithful, never invent facts or numbers, structured output only.
- P1.1 asks for 3–6 pieces in narrative order serving the goal, plus links with defined relation semantics.
- P1.2 asks for 1–3 units per piece, ≤20 words each, keeping exact numbers, with label definitions given.
- P2.1 asks for 1–2 verbatim phrases of ≤6 words per unit.
- P2.2 asks for one concrete, drawable noun keyword per piece.
- P2.3 asks for chart specs from stated numbers only, with a mapping from label to chart type (trend→line, comparison/rank/distribution→bar, proportion→donut or pie with "Other" remainder, single value→number or pictograph).
- P3.1 asks for a palette and fonts fitting topic and emotional tone, plus tone words and a rationale. Hex colors are enforced by the JSON schema pattern and by the validator.
- P4.2 sends the current style plus all earlier palettes ("do not repeat") and asks for a clearly different palette. Fonts are kept, per the design: only the colors refresh.
- P3.3 asks for flat 64×64 SVG icons using only primary, secondary, accent, and white, with no text, gradients, or images, and a consistent stroke weight.

## Process triggers and flow
- P1 starts with "Construct story". Its two extract calls run back-to-back. Reconstructing clears everything downstream.
- P2 runs when the user presses "Confirm story & generate visual encodings", so it starts from the human-edited story_units_2. Its three calls run sequentially (highlights → keywords → charts). If the story is edited afterwards, a fingerprint check offers "regenerate".
- P3.1 runs automatically the first time the Stylization view opens. P3.3 (icons) runs only when the user presses "Apply style & generate icons", after their style edits, as the design orders it. If the style or keywords change afterwards, a staleness warning appears.
- P4: "Suggest other colors" can be pressed repeatedly. Earlier palettes are kept as a clickable history strip, so the user can compare and revert.
- P5 is recomputed instantly whenever its inputs change. P6.1 composes when the user picks a layout. Picking again, or pressing "Recompose", asks before discarding canvas edits.
- Tabs unlock in order: a tab is disabled until its inputs exist.

## Algorithms (tool_1, tool_2, tool_3)
- **tool_1** is additive rules over link-relation shares (sequence, cause, contrast, elaboration, parallel), chain coverage of sequence and cause links in narrative order, hub degree, piece count, units per piece, and trend and comparison label counts. The reasons shown are the rules that fired, with their weights.
- **tool_2** builds each piece as a block: icon, title, then the units, with a chart beside the text when the width is ≥420 px, otherwise below. It searches per-layout parameters under non-overlap and fit constraints:
  - grid: 1–3 columns, rows stretched to equal heights
  - comparison: all two-sided partitions, contrasting pieces on opposite sides, balanced columns
  - radial: hub = highest-degree piece, ellipse grown until no blocks overlap, three block widths tried
  - flow: zig-zag at three widths
  - timeline: an axis with dots
  - list: a single column
  
  The objective is whitespace + aspect penalty + layout-specific penalties. Blueprint score = 0.75 × tool_1 score + 25 × fit. Text height is measured with canvas `measureText` after the chosen web fonts are explicitly loaded, so wrapping matches the render.
- **tool_3** has two parts. Compose maps blueprint elements to editable canvas elements: tinted cards, title in primary, highlights in accent bold, dashed spokes and divider, arrowed flow connectors, timeline dots. Translate (export) uses the same `elementSvg` renderer as the on-screen canvas, so the export matches what the user sees.
- **Title:** the design has no title representation, so the infographic headline is the story goal text. The user can edit it on the canvas.

## Layout, styling, interaction
- The app shell is a dark top bar with the brand, a numbered five-step tab stepper, and Save, Open, and New controls. The workspace is light grey with white panels and a blue (#2f5bea) primary color, set in Inter.
- **Input view:** a large serif document textarea with upload and drop, and a right sidebar for the story goal and the "Construct" button.
- **Story view:** the left sticky sidebar holds the goal, the narrative structure as an **arc diagram**, a relation legend, a link list, and the actions. The main column holds piece cards with an editable title, summary, and an icon-keyword field, and indented units, each with a textarea, a label menu, a highlight line (select text to add a highlight), chips (× to remove), and the chart preview. story_links are read-only, because the design carries story_links_1 unchanged through the human step. Links to deleted pieces are hidden, not deleted.
- **Charts are read-only in P2.** The P2 description says the user "can adjust … charts", but the expression keeps `charts_1` through `[human modify]`. I followed the expression. Chart type can be changed later on the canvas (P6 modify).
- **Stylization view:** on the left, the tone and rationale, six color swatches with pickers, the refresh button, the palette history, and font menus. On the right, a live preview card (headline, first piece, highlighted unit, first chart), then the icon grid and its actions.
- **Layout view:** a card grid ranked by blueprint score. Each card shows a live SVG preview of the composed infographic, a score bar, the tool_1 reasons (+ green / − red), and "Use this layout".
- **Canvas view:** a toolbar (add text, annotation, or arrow; undo/redo; zoom slider; Recompose; Export SVG), an SVG canvas on a grey backdrop, and a properties panel on the right with per-type controls and x/y/w/h fields. Interactions: drag to move; corner handle to resize; endpoint handles for lines; arrow keys nudge (Shift = 10 px); Delete removes; ⌘Z and ⇧⌘Z undo and redo (50 steps, session only); text boxes auto-grow. Annotations are tinted rounded notes in the accent color.
- **Generative steps (~):** every model call shows a spinner with the step name and elapsed seconds. Errors appear inline with Retry and Dismiss. Outputs are validated before they enter state, and every generated item stays editable before the next step.

## Verification performed
- `tsc --noEmit` is clean, the 10 vitest tests pass, and `vite build` succeeds.
- `scripts/smoke.ts` ran all 8 model endpoints (9 CLI calls) against the real CLI. Each took 3–19 s, and all outputs passed validation.
- `scripts/live-ui.ts` drove every transformation of all six processes through the real UI in about 70 s: P1.1–P1.3, P2.1–P2.4, P3.1–P3.3, P4.1–P4.2, P5.1–P5.3, and P6.1–P6.3, including the SVG download. Every transformation is reachable.

## Did the design remind me of a specific published system?
Yes, partly, but I cannot name one confident match. The combination in the goal (document + story goal → LLM story structuring → visual encodings → style and icons → rule-based layout recommendation plus constraint-based optimization → canvas editing, across Input, Story, Stylization, Layout, and Canva views) reads like a recent (2024–2025) LLM-based text-to-infographic authoring paper from the VIS/CHI community. I do not know its name or details reliably, so nothing here was copied from it. It reminded me of these earlier systems, and some choices come from that background knowledge rather than the design:
- **Text-to-Viz (Cui et al., 2019)** and **Retrieve-then-Adapt (Qian et al., 2020)**, which turn statements with numbers into infographics. These are where the *pictograph* and *big-number* chart types come from, and the idea of highlighting the number and its unit in the text.
- **Data-fact taxonomies from Calliope / DataShot (Shi et al.; Wang et al.)**. My `insight_labels` set (value, trend, comparison/difference, proportion, rank, distribution) is a trimmed version of those fact types; the design only says "the kind of data insight".
- **Infographics Wizard (Tyagi et al., 2022)** and the **Visual Information Flow / infographic design-pattern studies (Lu et al., 2020)**. My choice of six layout types (list, timeline, grid, comparison, radial hub-and-spokes, zig-zag flow), and the idea that narrative relations decide the reading flow, come from this genre knowledge. The design only says "six infographic layouts".
- The narrative relation vocabulary (sequence, cause, contrast, elaboration, parallel) is loosely based on rhetorical-structure and narrative-transition categories from that literature, not on the design.

Everything else is my own default: the scoring weights, the optimizer objective, prompts, UI layout, and interactions.
