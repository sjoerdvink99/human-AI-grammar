# PLAN — System X (sketch-driven chart documentation)

The design has no references and no images. The plan was written and its recommended defaults were adopted without waiting for confirmation, as the experiment instructions say.

## Stack (empty repository → minimal proposal)

- **Runtime:** Node 20 with **no npm dependencies**. `node:http` serves static files and two model endpoints.
- **Frontend:** vanilla ES modules and hand-rolled SVG charts in a notebook-style page that stands in for "Jupyter Notebook plugin" (tool_4).
- **Shared deterministic tools** (tool_1–tool_3) live in `shared/` as plain ES modules. The browser imports them, and `node --test` tests them.
- **Model:** one function, `callModel()` in `server/model.js`, which spawns `claude -p --output-format json` with `CLAUDECODE` removed from the environment. The provider can be swapped with `MODEL_PROVIDER` (`claude` | `template`).
- **Persistence:** notebook state is saved in `localStorage`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| chart | SVG element rendered from chart_spec, with item geometry (`marks`) | bars / points / line vertices | `public/chart.js` |
| chart_spec | `{title, mark: bar\|line\|point, data: row[], encoding:{x,y,color?}}` | spec + data | `public/presets.js`, cell editor |
| sketch | `{id, points:[[x,y]...], color}` | freehand stroke in chart pixel coords | `public/cell.js` |
| sketch_type | `'open' \| 'closed'` | | `shared/sketch.js` |
| data_subset | `row[]` (with `_i` index) | selected items | `shared/sketch.js` |
| fact_types | `string[]` from {value, rank, extreme, difference, trend, aggregate, proportion, distribution, correlation, outlier} | | `shared/facts.js` |
| data_facts | `{type, params, score}[]` | computed facts | `shared/facts.js` |
| draft_texts | `string[]` | template sentences | `shared/templates.js` |
| documentation | string | polished finding text | `server/prompts.js` (model), card.text |
| sketches | `sketch[]` per cell | | `public/cell.js` state |
| documentation_cards | `{id, sketchId, text, history[], facts, drafts, kind, status}` | | `public/cell.js` state |
| comparison_options | `{kind: same_group\|same_x\|all, target, others}` | | `shared/facts.js` |
| comparison_facts | `{kind, target, rank, n, mean, diff, max, min}` | | `shared/facts.js` |
| comparison_drafts / comparison_texts | `string[]` (3) | | `shared/templates.js`, `server/prompts.js` |
| comparison_cards | cards with `kind:'comparison'` inside an auto-created group | | `public/cell.js` |
| unwanted_comparisons / selected_cards / selected_card | set of selected card ids | | `public/cell.js` |
| documentation_hierarchy | tree `{type:'group', id, title, children:[group\|{type:'card', cardId}]}` | | `public/cell.js` |

## Transformations

| process | actor op | implementation |
|---|---|---|
| 1 | human select | draw on the chart overlay (pointer events), `cell.js onPointer*` |
| 1 | tool_1 assign | `classifySketch()` `shared/sketch.js` |
| 1 | tool_1 select | `selectData()` `shared/sketch.js` |
| 1 | tool_2 select | `selectFactTypes()` `shared/facts.js` |
| 1 | tool_2 extract | `extractFacts()` `shared/facts.js` |
| 1 | tool_3 translate | `factsToText()` `shared/templates.js` |
| 1 | model modify~ | `POST /api/documentation` → `polishDocumentation()` `server/prompts.js` → `callModel()` |
| 1 | tool_4 compose | `composeCard()` `public/cell.js` |
| 2 | tool_2 expand | `expandComparisons()` `shared/facts.js` (when the subset is a single item and the chart has >1 colour group) |
| 2 | tool_2 extract | `extractComparisonFacts()` |
| 2 | tool_3 translate | `comparisonsToText()` |
| 2 | model modify~ | `POST /api/comparisons` → `polishComparisons()` |
| 2 | tool_4 compose | `composeComparisonCards()` (grouped) |
| 2 | human select / modify | click cards to select them, then press "Delete selected" |
| 3 | human modify | click card text → inline textarea; the history is kept and "Revert" is offered |
| 4 | human select / compose | Ctrl/⌘/Shift-click cards → "Group selected" |
| 5 | human modify | HTML5 drag-and-drop of cards/groups within or between groups |
| 6 | human select / modify | click a card or its sketch → Delete button / Delete key removes the card and its linked sketch |

## Open choices (defaults taken)

- Provider: Claude Code CLI, model `haiku` (override with `CLAUDE_MODEL`); fall back to template text if the call fails or validation fails.
- Layout: notebook cells, each with a code area (chart_spec JSON) above an output area that holds the chart on the left and the documentation panel on the right.
- Persistence: localStorage.
