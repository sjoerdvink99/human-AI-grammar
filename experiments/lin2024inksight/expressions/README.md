# System X — sketch on a chart to document what you see

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in [`design.json`](design.json). A user sketches on a
chart (tap, circle, or line). Deterministic tools classify the sketch, find the data under it, pick
applicable fact types, compute the facts, and fill sentence templates. A model rewrites the drafts
into documentation, which is stored as a card linked to its sketch. Users can ask for comparisons,
edit documentation and cards, and arrange cards into a hierarchy.

## Run

```bash
npm install
npm run dev          # API on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
```

The model steps call the local Claude Code CLI (`claude -p --output-format json`, started with
`CLAUDECODE` removed from the environment). Optional env: `CLAUDE_MODEL`, `CLAUDE_BIN`, `PORT`.

Checks: `npm run typecheck`, `npm test` (unit tests for the tool steps and the hierarchy store),
`node e2e/walkthrough.mjs` (Playwright walkthrough of every process against a running `npm start`;
uses the real model).

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(chart_1) + (chart_spec_1)` | `src/data/samples.ts` (specs), `src/components/ChartView.tsx` (rendering), `src/tools/layout.ts` |
| 1 | `[human select]` → `sketch_1` | `ChartView.tsx` pointer handlers → `App.tsx#onSketch` |
| 1 | `[tool_1 assign]` → `sketch_type_1` | `src/tools/classifySketch.ts` |
| 1 | `[tool_1 select]` → `data_subset_1` | `src/tools/selectSubset.ts` |
| 1 | `[tool_2 select]` → `fact_types_1*` | `src/tools/selectFactTypes.ts` |
| 1 | `[tool_2 extract]` → `data_facts_1*` | `src/tools/extractFacts.ts` |
| 1 | `[tool_3 translate]` → `draft_texts_1*` | `src/tools/translateFacts.ts` |
| 1 | `[model modify]~` → `documentation_1` | `POST /api/documentation` → `server/operations.ts#refineDocumentation` → `server/model.ts#callModel` |
| 1 | `[tool_4 compose]` → `documentation_cards_1*`, `sketches_1*` | `src/tools/composeCard.ts`, store action `addCard` |
| 2 | `[tool_2 expand]` → `comparison_options_1*` | `src/tools/comparisons.ts#expandComparisons` |
| 2 | `[tool_2 extract]` → `comparison_facts_1*` | `comparisons.ts#extractComparisonFacts` |
| 2 | `[tool_3 translate]` → `comparison_drafts_1*` | `comparisons.ts#translateComparisons` |
| 2 | `[model modify]~` → `comparison_texts_1*` | `POST /api/comparisons` → `server/operations.ts#refineComparisons` |
| 2 | `[tool_4 compose]` → `comparison_cards_1*` | `comparisons.ts#composeComparisonCards` |
| 2 | `[human select]` → `unwanted_comparisons_1*` | "discard" checkboxes in `src/components/ComparisonPanel.tsx` |
| 2 | `[human modify]` → `comparison_cards_2*` | editable texts + "Add n to card" in `ComparisonPanel.tsx` (store `setComparisons`) |
| 3 | `[human modify]` → `documentation_2` | `src/components/DocumentationEditor.tsx` (with revert to `documentation_1`) |
| 4 | `[human select]` → `selected_cards_1*` | checkboxes in `src/components/CardList.tsx` (store `toggleSelectCard`) |
| 4 | `[human compose]` → `documentation_hierarchy_1` | "Group n cards" in `CardList.tsx` (store `groupSelected`) |
| 5 | `[human modify]` → `documentation_hierarchy_2` | `src/components/HierarchyView.tsx` (rename, drag/drop, ungroup, remove; store `renameGroup`/`moveNode`/`ungroup`/`removeFromHierarchy`) |
| 6 | `[human select]` → `selected_card_1` | click a card (or a sketch in "Select sketch" mode) — `CardList.tsx`, `ChartView.tsx` |
| 6 | `[human modify]` → `documentation_cards_2*`, `sketches_2*` | card editor in `CardList.tsx` (title, text, comparisons, sketch colour, delete card+sketch) |

State lives in `src/state/store.tsx` (React reducer, persisted to `localStorage`). Types named after
the design identifiers are in `src/types.ts`.
