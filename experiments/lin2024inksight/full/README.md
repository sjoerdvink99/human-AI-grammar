# System X — sketch-driven documentation of chart findings

![Screenshot of the rebuilt app](screenshot.webp)

A notebook-style web app. You sketch on a chart to mark data of interest, and the app writes natural-language documentation of the finding into cards linked to your sketches. You can then edit, delete, group and reorder those cards. It was implemented from the Human-AI grammar design in [`design.json`](design.json). The plan is in [PLAN.md](PLAN.md), and the decisions the design left open are in [NOTES.md](NOTES.md).

## Run

```bash
npm start              # http://localhost:5173 — model steps call the local Claude Code CLI
npm run start:offline  # no model: cards keep the template text
npm test               # unit tests for the deterministic tools and output validation
npm run check          # syntax check of all modules
```

Requirements: Node ≥ 20 and, for the model steps, the `claude` CLI on `PATH`. There are no npm dependencies.
Environment variables: `PORT`, `MODEL_PROVIDER` (`claude` | `template`), `CLAUDE_MODEL` (default `haiku`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.

## Using it

- **Sketch:** drag on a chart. A **closed** path (a circle or lasso) selects the marks it encloses. An **open** path selects the bars it crosses, the points it passes over, or the x-range of the line series it follows.
- **Single item in a chart with colour groups:** you get the finding card plus a yellow group of alternative comparisons (against the same group, the same x value, or all items). Delete the readings you did not mean.
- **Edit:** click a card's text. Press Ctrl/⌘+Enter or click outside to save, or Esc to cancel. "Revert to generated" restores the model text.
- **Select:** click a card, its checkbox, or its sketch on the chart. Ctrl/⌘/Shift adds to the selection.
- **Group:** select cards or groups, then press **Group selected**. Group titles are editable.
- **Reorder:** drag cards or group headers within a group or between groups.
- **Delete:** use ✕, the Delete button, or the Delete/Backspace key. Deleting a finding card also removes its linked sketch.
- **↻** regenerates a card's text with the model.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 Generate Finding Documentation | `[human select]` chart → sketch | `Cell.attachSketching` — `public/cell.js` |
| | `[tool_1 assign]` → sketch_type | `classifySketch` — `shared/sketch.js` |
| | `[tool_1 select]` → data_subset | `selectData` — `shared/sketch.js` (uses mark geometry from `renderChart`, `public/chart.js`) |
| | `[tool_2 select]` → fact_types | `selectFactTypes` — `shared/facts.js` |
| | `[tool_2 extract]` → data_facts | `extractFacts` — `shared/facts.js` |
| | `[tool_3 translate]` → draft_texts | `factsToText` — `shared/templates.js` |
| | `[model modify]~` → documentation | `POST /api/documentation` → `polishDocumentation` — `server/prompts.js` → `callModel` — `server/model.js` |
| | `[tool_4 compose]` → documentation_cards, sketches | `Cell.composeCard` / `Cell.onSketch` — `public/cell.js` |
| 2 Resolve Ambiguous Comparisons | `[tool_2 expand]` → comparison_options | `expandComparisons` — `shared/facts.js` (trigger: `isAmbiguousComparison`) |
| | `[tool_2 extract]` → comparison_facts | `extractComparisonFacts` — `shared/facts.js` |
| | `[tool_3 translate]` → comparison_drafts | `comparisonsToText` — `shared/templates.js` |
| | `[model modify]~` → comparison_texts | `POST /api/comparisons` → `polishComparisons` — `server/prompts.js` |
| | `[tool_4 compose]` → comparison_cards | `Cell.resolveAmbiguousComparisons` — `public/cell.js` |
| | `[human select]` → unwanted_comparisons | `Cell.toggleSelect` (card click/checkbox) |
| | `[human modify]` → comparison_cards_2 | `Cell.deleteCards` |
| 3 Edit Finding Documentation | `[human modify]` documentation_1 → _2 | `Cell.commitEdit` / `Cell.revert` (history kept in `card.history`) |
| 4 Group Related Findings | `[human select]` → selected_cards | `Cell.toggleSelect` |
| | `[human compose]` → documentation_hierarchy | `Cell.groupSelected` |
| 5 Reorder Finding Documentation | `[human modify]` hierarchy_1 → _2 | `Cell.attachDrag` / `attachDrop` / `moveNode` |
| 6 Delete Finding Documentation | `[human select]` → selected_card | `Cell.toggleSelect`, `Cell.clickChart` (click on a sketch) |
| | `[human modify]` → cards_2 + sketches_2 | `Cell.deleteCards` (removes the card and its linked sketch) |

Model output is validated in `server/prompts.js`. The text must be non-empty, have no markdown, stay within a length limit, and contain no number that does not appear in the template drafts. An invalid answer is retried once with the rejection reason. If it fails again, the card keeps the template text and shows a `template` tag.

Screenshots: `docs/screenshot-comparisons.png`, `docs/screenshot-grouped.png`, `docs/screenshot-all.png`.
