# NOTES — decisions the design did not determine

The design (`design.json`) gives six process expressions only: no goal, no system or process
descriptions, no representation descriptions, no references, no images. Everything below is my
choice.

## Overall interpretation

- **What the system is for**: documenting findings in a chart. The user marks a finding by sketching
  on the chart; the system turns the sketch into data-grounded text. I inferred this from
  `sketch` (selection spatial) → `data_subset` → `fact_types` → `data_facts` → `draft_texts` →
  `documentation`, and from the later processes about cards and a hierarchy.
- **How processes connect** (from the `design` connections, implemented as one single-page app):
  - Process 1 runs automatically when a stroke ends (pointer up). No confirmation step, because the
    design has no human step between the sketch and the composed card.
  - Process 2 starts from the current sketch's result with a "Suggest comparisons" button. The
    design gives no trigger, so I chose a button so the user asks for comparisons on purpose.
  - Process 3 is the editable documentation textarea under the current sketch. Edits are written
    to the card created from it, so `documentation_2` reaches the card.
  - Processes 4/5 are the card checkboxes + "Group" button and the outline view of the hierarchy.
  - Process 6 is clicking a card (or its sketch in "Select sketch" mode) and editing it inline.
- **Where accepted comparisons go**: the design ends process 2 at `comparison_cards_2*` without saying
  where they are stored. They are attached to the documentation card for that sketch, shown on the
  card, and included in the Markdown export.

## Stack and libraries

- Vite + React 18 + TypeScript. Plain CSS. No UI library.
- `d3-scale` and `d3-shape` for a custom SVG chart renderer. I chose this over Vega-Lite so the same
  layout code (`src/tools/layout.ts`) can render marks and turn sketches back into data exactly.
- Express 5 backend (run with `tsx`) with two endpoints.
- Vitest for unit tests. Playwright (dev dependency) for the end-to-end walkthrough script.
- State: one React `useReducer` store, persisted to `localStorage`. No database, no accounts.

## Data formats

- `chart_spec`: a small Vega-Lite-like record `{id, title, mark: bar|line|point, data, x{field,type,title}, y{…}, color?{field}}`.
  Only bar, (multi-series) line and (coloured) scatter are supported.
- Starting charts: four bundled synthetic datasets (monthly revenue bars, weekly visitors line,
  temperature by city multi-line, horsepower vs mpg scatter). There is no upload. The design starts
  from an existing chart and says nothing about where it comes from.
- `sketch`: list of `{x,y}` points in plot-area pixel coordinates for a fixed 680×420 viewBox, plus a colour.
- `sketch_type`: `point | region | line`. Heuristics: bounding box under 14 px → point. A closed stroke
  (start near end, path longer than 2.2× its size) → region. Anything else → line.
- `data_subset`: row indices + rows. Point → nearest mark within 40 px. Region → marks whose centre
  (or a bar's mid-height) lies inside the stroke polygon. Line → marks within the stroke's x-range;
  on a multi-series line chart, only the series the stroke follows most closely.
- `fact_types`: from a fixed set of `value, difference, rank, extreme, aggregate, range, trend,
  correlation, outlier, proportion`. Rule-based on sketch type, mark type, subset size and number of
  series. Outlier only when some value has |z| > 2 within the subset.
- `data_facts`: `{type, subject, measure, params}`. Rank, difference and proportion are relative to
  the same series across the whole chart. Trend is labelled "stable" when the fitted change is under
  8 % of the series' range.
- `draft_texts`: one English template sentence per fact (`translateFacts.ts`). Numbers are formatted
  with ≤2 decimals below 10, 1 decimal below 100, and integers above that.
- `comparison_options`: the rest of the same series; the previous and the following period of equal
  length (ordered charts, single series); every other series over the same x values.
- `comparison_facts`: mean of the subset vs mean of the target, with absolute and percent difference.
- `documentation_cards`: `{id, chartId, title, sketchId, sketchType, text, drafts, facts, subsetIndices, comparisons, createdAt}`.
  The auto title is "Point/Region/Trend: <subject>".
- `documentation_hierarchy`: a tree with a fixed root; group nodes `{id, title, children}`, leaf nodes `{cardId}`.
  A card sits in at most one place. Cards from all charts can share one hierarchy.

## Model prompts and handling of generative output

- One provider function: `server/model.ts#callModel()`. It spawns
  `claude -p <prompt> --output-format json --system-prompt … --json-schema … --tools "" --no-session-persistence`
  with `CLAUDECODE` removed, in the OS temp dir, and reads `structured_output`. `CLAUDE_MODEL` overrides the model.
- `[model modify]~` (process 1), `refineDocumentation`: the system prompt asks for ONE 2–4 sentence
  paragraph built only from the drafts, with every number copied exactly, no causes or outside
  knowledge, and no markdown. Input: chart title, sketch type, subject, numbered drafts.
  Output schema `{documentation: string}`.
- `[model modify]~` (process 2), `refineComparisons`: a separate system prompt that asks for one
  sentence per draft, in the same order, keeping every number. Output schema `{texts: string[n]}`.
- Validation: every number in the model output must appear in the drafts (or the subject or title).
  For documentation, a failure triggers one retry with feedback, then a fallback to the joined drafts
  with a visible "drafts only" badge and a warning. For comparisons, each failing sentence falls back
  to its own draft.
- UI for `~`: a spinner while the model runs; "↻ Regenerate" (same drafts); "Revert to generated"
  after edits; an "edited" badge; a collapsible "How this was derived" trace that shows the sketch
  type, the subset table, the fact types and the drafts, so users can check the text against its
  source. Starting a new sketch cancels the pending result of the previous one.

## Layout, styling and interaction details

- Three columns: chart (left), current sketch (trace → documentation → comparisons) in the middle,
  and the card list plus documentation structure (right). Two columns below 1200 px.
- Light neutral theme, blue accent. Each sketch gets a colour from a 6-colour cycle.
- Sketch / Select-sketch mode toggle. A tap must stay a valid point sketch, so clicking a sketch to
  select it needs its own mode.
- Marks in the current subset (or the selected card's subset) are emphasised; other marks and
  sketches fade.
- Process 2 review: each suggested comparison has a "discard" checkbox (the unwanted selection) and
  an editable text. "Add n to card" commits them.
- Process 4: checkboxes on cards, then a group-title field and a "Group n cards" button. Grouping moves
  cards that are already in another group.
- Process 5: inline-editable group titles, HTML5 drag-and-drop to reorder and nest (cards can also be
  dragged in from the card list), "ungroup" (children move up a level), ✕ to remove from the structure.
- Process 6: the selected card expands into an editor (title, text, attached comparisons, sketch
  colour, delete card + sketch with confirmation).
- Extras outside the design: "Copy as Markdown" export of the hierarchy, a "Reset" button, and a
  chart picker. None of these adds a model step.

## Did the design remind me of a published system?

Yes. The structure closely matches **InkSight** (Lin et al., "InkSight: Leveraging Sketch Interaction
for Documenting Chart Findings in Computational Notebooks", IEEE VIS 2023). As I remember it,
analysts sketch on notebook charts, the sketch is mapped to a data subset, data facts are extracted
by rules, rendered with templates, polished by an LLM, and the documentation is organised. I did not
look the paper up; this is from memory and may be imprecise.

Choices that came from that knowledge rather than from the design:

- Reading the whole design as "documenting chart findings", and calling the model's output
  documentation of a finding in the prompts.
- Using a sketch-type taxonomy of point / enclosing region / line stroke to decide which facts apply.
  The design only says `sketch_type` is a categorical label.
- The fact-type vocabulary (value, difference, rank, extreme, aggregate, trend, correlation, outlier,
  proportion…). It comes from the data-fact taxonomies I know from InkSight and the auto-insight /
  data-story line of work (e.g. DataShot, Calliope), not from the design.
- Prompting the model to *refine* templated drafts without adding information. The design's
  `[model modify]` on `draft_texts` points this way, but the "facts first, LLM only rephrases" framing
  matches what I remember of InkSight.
- Treating comparisons as an extra fact category the user can request and prune.

The concrete stack, the chart renderer, the classification heuristics, the comparison option kinds,
the number-validation scheme, the card/hierarchy UI and the layout are my own choices. They were not
taken from InkSight. As far as I recall, InkSight runs inside Jupyter, while this is a standalone
web app.
