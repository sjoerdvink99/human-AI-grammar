# Notes: decisions the design did not determine

The design gives only the eight process expressions. It has no name beyond "System X", no goal, description, process descriptions, representation descriptions, references or images. Everything below was my choice.

## Overall interpretation
- **Domain.** I read `data` (tabular) + `chart_settings` → `source_design` + `source_view` as making a chart. I read `target_device`, `responsive_view` and `artboard_views` as adapting that chart to other screen sizes: a responsive visualization authoring tool.
- **Design record.** A design is a Vega-Lite spec plus its device, the data, the rules applied so far, and the solver atoms it came from (`src/types.ts`, `Design`).
- **No model steps.** Every transformation is `tool_n`, so nothing is generative (`~` never appears). The brief asked for model steps to call `claude -p` behind one swappable function. There are no model steps, so no such function and no backend exist. Adding one would have added steps the design does not contain.
- **Tool numbering.** I kept each tool's role consistent across processes. `tool_1` builds and edits design records (build, compose, modify, translate edit request). `tool_2` is the search-and-ranking component (compose search, evaluate, select, match, extract, modify constraints). `tool_3` is the solver. `tool_4` is the rule engine (atoms → rules, execute rules). `tool_5` is the renderer.

## Representations (formats chosen)
- `data`: rows of a JSON array with inferred field types (quantitative, nominal or temporal). Loaded from two bundled fictional samples or a CSV upload with my own small CSV parser.
- `chart_settings`: mark (bar, line, point, area), x, y, optional color, aggregate, title, desktop width and height.
- `target_device`: name, width, height, with presets for phone portrait and landscape, tablet portrait, a small widget, and custom.
- `constraints`: max changes per suggestion (1–4), number of suggestions (k), eight on/off "operation families", and a list of excluded rules. An excluded rule is an atom or a conjunction `a & b & c`. There is also a version counter.
- `exploration_search` / `alteration_search` (formal): an ASP-like program text (`group(...)`, choice rule, `:- …` integrity constraints, `#show`), generated from a structured `SearchProgram`. It is shown with simple syntax highlighting.
- `*_candidates` (formal, collection): answer sets as lists of atoms such as `transpose`, `rotate_x(45)`, `legend(top)`, `title(wrap)`, `aspect(tall)`, `topn(10)`, `time(quarter)`, `mark(thin)`, `text(small)`, `qformat(compact)`, `qtitle(none)`.
- `*_rules`, `edit_rule`, `quick_edit_rules` (formal): my own declarative rule language, `target.action { options }`. Targets are view, xAxis, yAxis, legend, title, mark, data and text. Actions are transpose, modify, reposition, remove, wrap, reduce, aggregate and resize. Rules are idempotent "set" operations, so accepting several suggestions in a row composes cleanly.
- `candidate_scores` / `alteration_scores` (numeric): a 0–100 score computed as 100 minus named heuristic penalties. The penalties are label overlap, rotated labels, thin bars, label width, legend width/placement/removal, title overflow, title lines, title removed, flat/tall aspect, vertical overflow, unused screen, smaller text, axis title removed, data reduced/aggregated, and 2 points per change (to preserve the source). The score shows as a bar with an expandable penalty breakdown.
- `edit_request`: element (title, xAxis, yAxis, mark, legend) + property + value, from a fixed property catalog.
- `propagation_controls`: a checkbox per artboard (working design and branches), plus "same value everywhere" vs "scale to each device". Scaling multiplies size-like values by √(width ratio).

## Algorithms
- **Solver (`tool_3`).** A TypeScript enumerator replaces a real ASP solver (e.g. clingo). It handles one atom per group, min/max cardinality, pairwise conflicts, excluded conjunctions, and "distance exactly 1 from the base" for alteration search. It is capped at 20,000 answer sets.
- **Which groups apply** depends on the design. Transpose only for nominal-x charts on portrait devices. Category-label options differ for nominal and temporal axes. Legend options only when there is a color field. Top-N only above 10 categories. Time aggregation only above 12 time points. Mark thinning or shrinking only for line and point marks.
- **Conflicts:** transpose vs x-label rotation, and title removal vs text shrinking.
- **Working design (`tool_1 compose`)** is a naive proportional rescale of the desktop chart to the device width, keeping the aspect ratio. That makes it a deliberately poor starting point. Re-running exploration reuses the current working design if the device is unchanged. "Reset from source" composes it again.
- **Selection (`tool_2 select`)** is greedy top-k by score with a Jaccard diversity threshold of 0.34 on atom sets, then fills any remaining slots by score.
- **Alterations (P3).** Every set exactly one group-change away from the focus (swap, drop or add one atom), applied to the source rescaled to the focus's device.
- **Accept (P4)** applies the suggestion's rules to the *current* working design and pushes a new version. The previous version is shown beside it, with a Revert button.
- **Branch (P5)** applies the alteration's rules on top of the current working design and adds a new artboard.
- **Quick edits (P7)** come from a hand-written rule library matched on the edit rule's target/property and the device width (narrow < 500 px). Examples: scale the edited size to the device, wrap a title that is too long, mirror a label size on the other axis, rotate labels, move a side legend to the top, thin lines, slightly smaller text. They are computed automatically right after each edit.
- **Hide (P8).** The hidden suggestion's atoms that no other visible suggestion uses are excluded one by one. If every atom is shared, the exact combination is excluded instead. The card is removed from the gallery, and the exclusions appear as removable chips in the constraints panel. A "Re-explore with updated constraints" button reruns P2. Re-running is not automatic.

## UI and layout
- Three columns. Left: data/chart form (P1), device and constraints form (P2), activity log. Center: artboards (source, working with previous version, branches) and the edit/propagate panel with quick edits (P6/P7). Right: suggestion gallery (P2) with Accept / Alterations / Hide buttons (P4, P3, P8), and an alterations gallery with Branch buttons (P5).
- Each gallery has a collapsible "pipeline inspector" showing the search program, the first answer sets, and a score histogram, so the formal intermediates are visible.
- Charts are drawn at full device size inside a rounded "device frame" and scaled down with CSS for previews. Vega-Lite `autosize: fit`, so width and height are the whole chart.
- Styling: plain CSS, neutral greys, one blue accent, numbered step badges.
- Persistence: none; all state is in memory.

## Libraries
Vite 6, React 19, TypeScript 5.8, Vega / Vega-Lite / vega-embed for rendering, and Vitest for tests. Vite 8 from the template needs Node ≥ 20.19, but the machine has 20.17, so I downgraded to Vite 6.

## Verification
- `npm run typecheck`, `npm test` (11 tests covering every process on both sample datasets; all specs compile with Vega-Lite), and `npm run build` all pass.
- A headless Chromium walk-through drove the running app: create source → explore → accept → alterations → branch → hide → edit with propagation → apply quick edit. Every transformation was reachable, with no console errors.

## Did the design remind me of a published system?
Yes. The structure strongly reminded me of the **responsive visualization authoring work by Hyeok Kim and colleagues**: **Cicero** (a declarative grammar of responsive-visualization transformation rules, CHI 2022) and **Dupo** (a mixed-initiative authoring tool for responsive visualization, around 2023–24). It also echoes their earlier work on automatically recommending responsive designs by searching over transformations with answer set programming and Draco-style costs. The design's identifiers point that way: source design → target device → search → candidates → rules → execute → evaluate → select, exploration vs alteration, artboards, edit propagation, quick edits.

Choices that came from that knowledge rather than from the design:
- Reading the domain as responsive *visualization* (chart adaptation from desktop to mobile) and using **Vega-Lite** as the design record and renderer.
- Treating `exploration_search` as an **ASP-style program** and `tool_3` as a solver that returns **answer sets**. My solver is a hand-written stand-in for clingo.
- The **rule language** (`target.action { options }` with actions like transpose, reposition, remove, wrap, modify) is loosely modelled on Cicero's specifier/action/option rules. Exact syntax and semantics are my own.
- The specific adaptations offered (transpose axes, rotate or reduce labels, move the legend to the top, wrap the title, change the aspect ratio, reduce or aggregate data) and the idea of scoring them with penalties for layout problems *plus* a penalty for deviating from the source design (preservation vs. fit).
- "Exploration" as diverse whole-design suggestions vs "alteration" as small variations of one focused suggestion. Branches as extra artboards. Edits propagated across artboards with a choice between identical and device-scaled values.

The details are my own and do not reproduce those systems: the exact atoms, penalty weights, diversity rule, quick-edit library, the hide → exclusion logic, and the UI layout. I did not look up the original systems.
