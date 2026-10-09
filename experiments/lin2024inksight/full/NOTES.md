# NOTES — decisions the design did not determine

The design (`design.json`) fixed six processes, their representations, the actors (tool_1–tool_4 and a language model) and the order of the steps. It had no references and no images. Everything below is my own choice.

## Platform and libraries
- **Host environment.** The design says "Jupyter Notebook plugin", but the task asked for a standalone web app. I built a **notebook-like web page** instead of a real Jupyter extension. It has `In [n]` cells holding a JSON chart spec and `Out[n]` areas holding the chart and a documentation panel. It stands in for tool_4.
- **Stack.** Node ≥ 20 with **zero npm dependencies** (`node:http`), vanilla ES modules, and hand-written SVG charts. I used no D3, Vega or framework, to keep setup to `npm start`.
- **Shared tools.** tool_1–tool_3 are plain modules in `shared/`. They run in the browser and in `node --test`. Only the model steps run on the server.
- **Persistence.** The whole notebook (cells, sketches, cards, hierarchy, edit history) is saved to `localStorage`. "Reset" restores the example cells.
- **Tests.** `node:test` covers tool_1/2/3 and the validation of model output. End-to-end checking was done with a throwaway Playwright script outside the repo.

## Data formats
- **chart_spec.** A small Vega-Lite-like subset: `{title, mark: bar|line|point, data: [...rows], encoding: {x:{field,type}, y:{field,type}, color?:{field}, label?:{field}}}`. Grouped bars are drawn side by side when `color` is set. Users edit the spec as JSON in the cell.
- **Example charts.** These are made-up datasets: quarterly revenue by product (grouped bar), monthly temperature for three cities (multi-series line), horsepower vs. mpg (scatter, generated from a seeded random source), and population by country (plain bar).
- **sketch.** `{id, n, points:[[x,y]...], color, type, subset:[row indices]}` in chart pixel coordinates. The chart has a fixed 600×360 viewBox so stored sketches stay aligned after a reload.
- **data_facts.** `{type, score, params}`. The ten types are value, rank, difference, extreme, trend, aggregate, proportion, distribution, outlier and correlation. Facts are scored, filtered (score ≥ 0.3), and capped at 4 per finding.
- **documentation_cards.** `{id, sketchId, kind: finding|comparison, comparisonKind, text, generated, history[], drafts, facts, highlight, status, source}`.
- **documentation_hierarchy.** A tree `{type:'group', id, kind: user|comparison, title, children:[group | {type:'card', cardId}]}`. Empty groups are pruned automatically.

## Algorithms (tool_1, tool_2)
- **Open vs. closed (tool_1 assign).** A sketch is closed when its end is within max(25 px, 25 % of the bounding-box diagonal) of its start, its path is longer than 1.6× the diagonal, and its box is more than 8 px in both directions. A stroke shorter than 6 px counts as a click, not a sketch.
- **Data selection (tool_1 select).**
  - Closed paths use point-in-polygon. Bars are tested at 12 sample points, so circling just the top of a bar selects it.
  - Open paths on bars select the bars the stroke crosses (3 px tolerance).
  - Open paths on scatters select points within 10 px of the stroke.
  - Open paths on line charts select the x-range of the series that the stroke follows most closely (mean distance < 60 px), so a "trend" stroke documents that range.
- **Fact-type selection (tool_2 select).** Rules depend on the number of selected items and the mark:
  - 1 item: value and rank.
  - 2 items: difference and proportion.
  - Bars and lines with 3+ items: extreme and aggregate, plus trend for one series over an ordered x, proportion for bars, outlier at n ≥ 5, and distribution for open strokes.
  - Scatter: correlation, distribution, aggregate and outlier.
- **Process 2 trigger.** Exactly one item is selected, the chart has a `color` field with more than one group, and the mark is not a scatter. The three comparison sets are those named in the design: the same colour group, the same x value, and all items. For each set the app computes the rank, the difference from the set's average, and the percentage.

## Model steps
- **Provider.** One function, `callModel()` in `server/model.js`, spawns `claude -p --output-format json --model haiku --system-prompt … --tools "" --no-session-persistence`. It runs in a temporary working directory with `CLAUDECODE` removed from the environment. `MODEL_PROVIDER=template` turns the model off. I chose Haiku for latency (about 4 s per call); `CLAUDE_MODEL` changes it.
- **Prompts** (in `server/prompts.js`):
  - Finding: "polish template sentences into 1–3 sentences of plain prose, merge redundant statements, use only these facts, copy numbers exactly, no speculation". The answer is JSON `{"documentation"}`.
  - Comparisons: one call for all alternatives, which rewrites each draft separately, makes the comparison scope explicit, and copies numbers exactly. The answer is JSON `{"texts":[...]}`, one entry per draft.
  - The prompt contains only the draft texts. I dropped the sketch type, because sketch_type is not part of the state that precedes `[model modify]`.
- **Validation of generative output.** The answer must parse as JSON, be non-empty, contain no markdown, and stay within a length limit. Every number in it must appear in the drafts (single digits are allowed). For comparisons the count must match the drafts. An invalid answer is retried once with the rejection reason. If the retry also fails, the app falls back to the template text and shows a `template` tag.
- **Loading and regeneration.** While the model call runs, the card already shows the template text in grey italics with a spinner. ↻ regenerates a card. The template drafts stay visible in a "data facts" disclosure.

## Interaction and layout
- **Layout.** The chart (600 px) is on the left, the documentation panel on the right, and a status line under the chart traces the pipeline (sketch type → number of items → fact types). The layout stacks on narrow screens.
- **Sketch colours.** Each sketch gets a colour from an 8-colour palette and a numbered badge at its start. The card's left border and badge use the same colour and number, which links each card to its sketch.
- **Hover.** Hovering a card thickens its sketch and dims every mark outside its selection. For comparison cards, the highlighted marks are that card's comparison set.
- **Comparison cards.** The finding card for the item is always created as well, and the alternatives appear in a yellow group directly after it. The group's title reads "Ambiguous comparison — N readings. Delete the ones you did not mean." When one card is left, the title becomes "Comparison".
- **Selection.**
  - A plain click on a card selects only that card.
  - The checkbox, or Ctrl/⌘/Shift-click, toggles a card in or out of the selection.
  - Clicking a sketch on the chart selects its finding card.
  - Clicking empty chart space clears the selection, and Esc clears it too.
- **Editing.** Clicking the card *text* edits it in place, using a textarea. Blur or Ctrl/⌘+Enter commits, and Esc cancels. Earlier versions are kept in `card.history`, and "revert to generated" is offered.
- **Grouping.** "Group selected" wraps the selected cards or groups (nesting is allowed) in a new group named "Group N" with an editable title, placed where the first selected item was. There is no explicit "ungroup" because the design has none. Dragging every card out of a group removes the group.
- **Reordering.** Native HTML5 drag-and-drop. Dropping on a card inserts before or after it, depending on the pointer's vertical position. Dropping on a group header or body appends to that group. A group cannot be dropped into itself.
- **Deleting.**
  - Deleting a **finding** card removes its linked sketch and every card tied to that sketch, including its comparison alternatives.
  - Deleting a **comparison** card removes only that card; the sketch goes once no card refers to it.
  - Deletion works through ✕, the toolbar button, or the Delete/Backspace key.
- **Re-running a cell** with a changed spec asks for confirmation and then clears that cell's sketches and cards, since their geometry would no longer be valid.
- **Styling.** Light, Jupyter-classic-like styling: grey page, white cells, blue `In`/orange `Out` prompts, and the Tableau-10 palette for marks.

## Did the design remind me of a published system?

Yes. Sketching on charts in a Jupyter notebook to document findings, with data-fact recommendation, template NLG polished by a language model, documentation cards, and resolving an ambiguous single-item comparison into three alternatives, closely matches **InkSight** (Lin et al., *"InkSight: Leveraging Sketch Interaction for Documenting Chart Findings in Computational Notebooks"*, IEEE VIS 2023). I did not look the system up. What I remember of it is vague and limited to the concept.

Choices that came from prior knowledge rather than from the design:
- **The data-fact taxonomy** (value, rank/extreme, difference, trend, proportion, distribution, outlier, correlation) and **score-based filtering** come from general knowledge of auto-insight and data-fact systems such as Calliope and DataShot, which I believe InkSight's recommendation builds on. The design only said "facts, e.g. extremes or trends".
- **Line-chart open strokes select an x-range of one series** ("trend" sketches). This reflects my general understanding of how open strokes are meant in sketch-based chart interaction. The design said only "open- or closed-path".
- **The documentation panel sits beside the chart output** inside the notebook cell. I believe the original shows cards next to the chart, but this was also the obvious layout.

Everything else came from the design text or was my own choice: the comparison sets, the deletion semantics, grouping and drag-and-drop, the validation rules, the prompts, the stack, and the styling. The original used a real JupyterLab/Notebook extension and, I believe, GPT-3.5. Here the host is simulated and the model is Claude via the CLI, as the task required.
