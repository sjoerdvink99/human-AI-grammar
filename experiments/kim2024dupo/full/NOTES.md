# NOTES: decisions the design did not determine

## Scope and architecture

- **No model calls.** The design has no `[model …]` step: every actor is `human` or `tool_1..5`. The brief said to route model steps through the Claude CLI, but with no model steps I added no LLM provider. A `callModel()` wrapper would have been dead code. If a model step is added later, it belongs in a new server module next to `/api/solve`.
- **Stack:** Vite + React 18 + TypeScript, zustand (with `persist` to localStorage), Express 5 server run with `tsx`, vitest, and Playwright for the walkthrough script.
- **tool_3 (ASP solver):** clingo 5.8 through `clingo-wasm`, run on the server (`POST /api/solve`) rather than in the browser so the WASM file does not have to be bundled. The solver enumerates **all** answer sets (`maxModels = 0`), and ranking happens afterwards in `tool_2 evaluate`. There is no `#minimize` in the program.
- **tool_5 (rendering):** Vega-Lite 6 / vega-embed 7 with the SVG renderer. Annotations are drawn in my own SVG overlay, positioned with the Vega view's `origin()` and `scale('x'|'y')`. Vega-Lite cannot draw a connector with pixel offsets, and the overlay makes annotations draggable.
- **tool_4 (grammar):** my own small rule language, `{ specifier, action, option }`. Actions are `modify | add | remove | transpose | reposition | filter`. Specifiers are `view, data, axes, mark, mark.label, legend, title, subtitle, tooltip, axis.{x|y|*}[.labels|.grid|.title], annotation.{*|#id}[.connector]`. `axis.x` always means the axis of the x **field** (the category/time axis), even when the chart is transposed. Rules are shown as text, e.g. `modify legend { orient: "top" }`, with colour highlighting.
- **Design record:** my own `Design` type (`src/types.ts`), compiled to Vega-Lite. It is not raw Vega-Lite, so that rules can address semantic parts such as annotations or the legend.

## Data formats

- `data`: three built-in sample datasets (renewable-energy share by country, synthetic monthly revenue by region, largest cities) plus CSV upload parsed with `d3-dsv` `autoType`. Column types are inferred as quantitative / temporal / nominal. Dates are stored as ISO strings.
- `chart_settings`: chart type (bar/line/area/point), x, y, optional colour, aggregate (sum/mean/count/none), title, width/height, legend position, and annotations as text anchored to an x value.
- `target_device`: `{name, kind, width, height}`. Presets: Desktop 720×420 (used for the source), Tablet portrait 480×560, Phone portrait 320×480, Phone landscape 520×280, Watch 200×200, plus a custom size. "Small" means width < 420; "portrait" means height > 1.1 × width.
- `constraints`: toggles for transpose / reduce data / remove legend / remove annotations / change chart type, a maximum number of transformations per suggestion (default 3), and the list of exclusions created by hiding.
- Annotation anchor y: the aggregated value at the anchor's x. For multi-series lines it is the **maximum** across series, and for stacked bars/areas it is the sum. The design did not say which series an annotation belongs to.

## Recommendation logic (tool_2), all my own choices

- **Exploration transformation space** (high level): transpose; top-5 / top-10 categories; legend top / bottom / remove; direct labels; annotations remove / move to caption; bar↔line; rotate category labels.
- **Hard constraints in ASP:**
  - at most one option per group;
  - a removed colour legend must be replaced by direct labels;
  - direct labels for series only on line charts and for values only on single-series bars;
  - a right-hand legend is not allowed on small screens;
  - a "crowded" category axis (n × avg label length × 6 > device width) must be fixed by transpose, top-N, or rotation;
  - user exclusions.
- **Alteration space** (low level: "text placement, labels, references, tooltips"):
  - annotation position (above / below / left / right), connector removal, smaller annotation text;
  - label truncation, smaller axis labels;
  - remove gridlines, remove axis titles, add tooltips;
  - smaller title, fewer ticks, value labels.
  - Up to 2 per suggestion.
- **"Excludes redundant transformations":** an alteration may not repeat any transformation of the focused suggestion (`in_focus/1`). It also may not combine value labels with gridline or tick changes, and candidate facts are computed from the focus design, so transformations already in effect are not offered again. "More similar" excludes every alteration set already shown (`shown/2`) and adds a new round below the earlier ones.
- **Scores** (`evaluate.ts`, heuristic weights picked by hand):
  - *Insight preservation* starts at 1 and subtracts for data removed by top-N (0.45 × fraction lost), annotations removed (0.15 each) or moved to the caption (0.05), the legend removed (0.03 with direct labels, 0.3 without), a chart type change (0.1), a transpose (0.05), hidden axes, removed axis titles, and truncated labels. Adding tooltips or value labels gives a small bonus.
  - *Graphical density* uses the estimated plot area per mark, a category-label overlap ratio, a side legend on a small screen, long annotations, a tiny plot area, cluttered value labels, gridlines on small screens, and an overlong title. The sum is squashed with 1 − e^(−1.3x).
  - Total = 0.55 × preservation + 0.45 × (1 − density).
- **Select:** top 6 exploration and 4 alteration suggestions per round, de-duplicated by resulting design. Selection is greedy and diversity-aware: the score is penalised by 0.08 × the maximum Jaccard overlap of transformations with suggestions already picked.
- **Hide (process 8):** "transformations unique to that suggestion" are those that appear in no other visible suggestion. When none are unique, the **exact combination** is excluded instead (`excluded_combo`). The current list is not re-searched automatically. A "Search again with updated constraints" button appears instead, and "Unhide" in the History panel removes the exclusion.
- **Quick edits (process 7):** 15 hand-written patterns. Examples: reposition an annotation → remove its connector; on a small screen also shrink its text; transpose → move the legend to the top or reset the label angle; remove the legend → direct labels; filter to top N → add a "Top N shown" subtitle; remove an annotation → add tooltips. A quick edit is offered only if it would actually change the design.

## Interaction and layout

- Three-column layout:
  - **Left:** Author tab (data table preview + chart settings form) and Edit tab (controls for the active artboard, propagation controls, recent edit rules).
  - **Centre:** artboard canvas. Each artboard is drawn at device size, scaled to fit a height of 360 px.
  - **Right:** quick edits (yellow, at the top when present), then Recommendations (collapsible constraints, ranked cards), then History.
  - **Bottom drawer:** "Under the hood", showing the logic program, answer sets and rules.
- Creating a responsive artboard runs the exploration immediately. Any artboard can also be explored with its "Suggest designs" button.
- Suggestion cards show a preview, transformation chips, two score bars (insight, density), the collapsible formal rules, and the buttons Apply / Branch / See similar / Hide. Alteration cards have Apply / Branch only, since the design's hide step targets exploration suggestions. They sit in a highlighted group directly under the focused exploration suggestion ("next to the original").
- Apply targets the artboard the suggestions were computed for and saves the previous version. Every manual edit and quick edit also saves one, and the History panel lists versions with "Revert", which is itself versioned.
- Propagation: a global "Propagate edits to unlocked artboards" checkbox plus a per-artboard lock. The active artboard always receives its own edit, even when locked. A lock only blocks edits from elsewhere.
- Direct manipulation: annotation text on the active artboard can be dragged. On release it becomes an `edit_request` `{target: annotation#id, property: offset}`. Other edits come from form controls. The title text is committed on blur.
- When drawn, annotation text is clamped inside the chart bounds. The stored offset is not changed.
- Nominal bar charts are sorted by descending value.
- Styling: neutral grey UI, blue accent, Inter/system font, Vega default colour scheme.

## Similar published system

Yes. The design closely matches **Dupo** (Hyeok Kim, Ryan Rossi, Jessica Hullman, Jane Hoffswell, et al., *"Dupo: A Mixed-Initiative Authoring Tool for Responsive Visualization"*, IEEE VIS 2023 / TVCG 2024). It builds on **Cicero** (Kim et al., *"Cicero: A Declarative Grammar for Responsive Visualization"*, CHI 2022), which is "tool_4". Its ASP-based search is in the style of Draco/Dziban, which is "tool_3". The design's vocabulary gave it away: Exploration vs. Alteration suggestions, "see similar", artboards with lock-based propagation, quick edits, hiding suggestions that become constraints, and insight preservation vs. graphical density.

Choices that came from that knowledge rather than from the design:

- **Rule shape** `{specifier, action, option}` and action names such as `modify / add / remove / transpose / reposition`. This mirrors my memory of Cicero's rule structure. The design says only "transformation grammar".
- Using **clingo** specifically, as in Draco-style tools. The design says only "Answer Set Programming solver".
- Using **Vega-Lite** as tool_5. The design says only "visualization specification and rendering library", and I recall the original targets Vega-Lite.
- The **kinds of transformations** in each tier: transpose, data reduction, legend repositioning and removal, direct labelling, moving annotations to a caption for exploration; annotation placement, connector removal, label truncation and tooltips for alteration. The design lists only "text placement, labels, references, or tooltips" for alterations. The example quick edit (connector removal after moving an annotation) is from the design itself.
- Scoring as two separate visible measures, **insight preservation** and **density**. The names are in the design, but showing both as bars on each card is my reconstruction of that paper's UI. The formulas are my own, and I do not remember the paper's.
- Laying alteration suggestions **under/next to** the focused exploration suggestion, and offering "Branch" as a separate artboard, follow my rough memory of Dupo's interface. The design also describes both.

I did not consult the paper or any code, and I don't remember the paper's actual ASP encodings, scoring weights or quick-edit catalogue, so those parts are original.
