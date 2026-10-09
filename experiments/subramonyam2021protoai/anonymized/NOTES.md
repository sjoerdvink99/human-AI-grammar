# NOTES — decisions the design did not determine

The design gives four process expressions and nothing else: no name beyond "System X", no goal,
no description, no process descriptions, no representation descriptions, no references, no images.
So almost every decision below comes from me, not from the design.

## 1. Overall interpretation

| open question | choice |
| --- | --- |
| What the system is for | A **dataset evaluation and dashboard tool**: a model judges every row of a user's table against chosen criteria, and the user builds and refines a dashboard over the result. I picked this because `[model evaluate]` turns a table into a table, and processes 2–3 (select → compose spatial → tool translate to visuals*) look like composing charts. |
| r1 (artifact record *) | A gallery of **evaluator templates** (Sentiment, Helpfulness/Quality, Toxicity, Topic, Relevance, Custom), each with name, category, description, output type, labels or scale, default criteria, and output column. |
| r2 (artifact tabular) | The user's **dataset**: CSV upload, pasted CSV, or a built-in 36-row sample of product reviews I wrote. |
| r3 (selection categorical) | The **id of the selected template**. |
| r4 (instruction record) | The **evaluation spec**: target columns, criteria text, output type (score/label), allowed labels or min/max, output column name, and whether to include a rationale. It is prefilled from the template. |
| r5 (artifact tabular) | **r2 plus the model's output column** (and an optional `<col>_rationale` column). It is versioned: v1 comes from the model, and later versions come from committed data operations. |
| r6 (selection record) | A **chart field selection** `{mark, x, y, color, aggregate}`, picked by clicking column headers of r5 (or using dropdowns as a fallback). |
| r7 (artifact spatial) | The **dashboard layout**: panels with grid position and size on a 4-column grid. |
| r8 (artifact visual *) | **One chart per panel** (Vega-Lite rendered to SVG). |
| r9 (label tabular) | A table of **deterministic findings per chart** `{panelId, label, value}`: row count, missing values, number of groups, highest/lowest group, and mean/min/max for histograms or Pearson r and trend for scatters. They are shown as chips under each chart. |
| r10 (evaluation language) | **Free-text observations**, saved as notes tagged with the r5 version they were written against. |
| r11 (instruction record) | A **data operation**: filter, sort, derive (a safe arithmetic expression with `len()`), or drop column. |
| r12 (artifact tabular) | A **data dictionary** for r2 (column, type, description), editable and exportable as CSV. |
| Process 4 (r2 → r12) | Lives on the Data tab after loading. r12 is not used by any other process, because the design connects nothing to it. In particular it is **not** put into the evaluation prompt: the design's model step only sees r3 + r2 + r4. |
| Process 3 loop (`[human modify]` back to r5_1 + r7_1) | `tool execute` gives a **preview** (r5_2). The human can edit cells or remove rows, then clicks "Commit & re-render dashboard". That makes it the current table, the charts and labels recompute, and all earlier versions stay in a Versions list you can revert to. "Discard" drops the preview. |
| How processes connect | Three tabs, **Data → Evaluate → Dashboard**. Processes 2 and 3 share one Dashboard view because they share r5 + r7. Translate and assign run automatically (memoised) whenever r5 or r7 changes, so composing a panel renders it immediately. |
| Re-running the evaluation | It produces a fresh r5_1 from r2 (as the expression says) and starts a new version history, after asking for confirmation. Earlier model columns are **not** merged in, so you can't stack two evaluations. This keeps to the design's `r2 → r5` data flow. |

## 2. Model step

| question | choice |
| --- | --- |
| Provider | Local Claude Code CLI: `claude -p --output-format json`, spawned with `CLAUDECODE` deleted from env, cwd = OS temp dir (so no project CLAUDE.md is loaded), prompt sent on stdin, `result` field parsed. Isolated in `callModel()` (`server/model.ts`). Optional `SYSTEMX_MODEL` / `CLAUDE_BIN` env vars. |
| Prompt | One prompt for `[model evaluate]` (`buildPrompt()` in `server/evaluate.ts`). It contains the template name/category/description (r3), the criteria, output rule, and rationale instruction (r4), and the target-column values of a batch of rows with their row numbers (r2). Other columns are not sent. It asks for `{"results":[{"row","value","rationale"}]}` and nothing else. |
| Batching | 15 rows per call, 3 calls in parallel. |
| Validation | The **server enforces** the r4 constraints (it does not rely on the prompt). Labels must match the allowed set (case-insensitive, then normalised to the canonical spelling). Scores must be numeric and within [min, max]. Out-of-range values are rejected, not clamped. Code fences and surrounding prose are tolerated. |
| Failures | Invalid or missing rows are retried once in a smaller batch. Rows still invalid after that are left empty, and a warning is shown. |
| Progress | Job id plus 1-second polling (`GET /api/evaluate/:id`), shown as a progress bar with a spinner. No streaming. |
| Review before commit | `[model evaluate]` is not marked `~` and no human step follows it in process 1, so the result is stored as r5 v1 straight away. It is shown highlighted ("model" badge) for inspection, and can be re-run. |

## 3. Tools

- **translate**: field selection → Vega-Lite spec. Marks are bar (aggregate count/mean/median/sum/none), histogram, scatter, line, and box plot. Quantitative vs nominal is inferred (at least 90% of non-empty cells numeric). Bars and boxes are grouped side by side when color is nominal. Invalid combinations (e.g. a box plot with a text y) show an inline message in the panel instead of a chart.
- **assign**: the findings listed for r9 above, computed in TypeScript (`client/src/tools/assign.ts`).
- **execute**: a pure function that never mutates its input. Comparisons are numeric when both sides are numeric, otherwise case-insensitive strings. Sort puts nulls last. Derive uses a hand-written recursive-descent parser (no `eval`): `+ - * /`, parentheses, `[column name]`, `len(col)`.

## 4. UI, layout, and styling

- One top bar with three step tabs, each showing a status hint, plus a Reset button.
- **Data tab**: load buttons, the r2 table (50 rows at a time with "show more"), and the data dictionary editor.
- **Evaluate tab**: a two-column layout with the template card gallery on the left and the spec form on the right (column chips, criteria textarea, a score/label segmented toggle, label list or min/max, output column, rationale checkbox). Below them is the evaluated table, with model columns tinted purple.
- **Dashboard tab**: three columns.
  - Left: the chart builder (r6) with **slots**. You click a slot and then a table header to fill it, and the active slot advances x → y → color. There is also a layout summary.
  - Centre: the layout canvas (CSS grid, 4 columns, 220 px rows, dashed empty cells). Panels are dragged by their header with HTML5 drag-and-drop and resized with ◂ ▸ ▴ ▾ buttons (max 3 rows tall). Overlapping panels get pushed down. Panel titles are editable and ✎ loads the panel back into the builder. Under the canvas are the operation preview (when present) and the r5 table with clickable headers and CSV export.
  - Right: observations (r10), data operation form (r11), and version history.
- New panels are 2×1 and go in the first free slot. Default titles are generated from the fields ("mean rating by category").
- Visual style: neutral light theme, system font, blue accent for UI and purple for model output, orange chips for tool labels. Small `r#` code tags next to headings make design identifiers traceable in the UI.
- Persistence: the entire app state is saved in `localStorage`. There is no database and no accounts.

## 5. Libraries and stack

Vite + React 18 + TypeScript client, Express 5 server run with `tsx`, Vega / Vega-Lite / vega-embed for charts, PapaParse for CSV, Vitest for tests, and concurrently for `npm run dev`. I wrote state management with plain `useReducer` (no Redux etc.) and the grid layout myself (no react-grid-layout).

## 6. Verification performed

- `npm run typecheck` and `npm run build` are clean. `npm test` passes 13 tests covering execute, translate, assign, layout collision, label/range validation, the prompt containing only target columns, and retry of invalid model rows.
- Real CLI call through `/api/evaluate` on 4 rows: valid labels and rationales came back.
- Headless-browser walkthrough of the full 36-row sample covered every transformation: sample loaded, a dictionary description typed, Sentiment selected, evaluation run, two charts composed via header clicks, labels shown, a note saved, a filter executed, a preview row removed, and the result committed to v2 with charts re-rendered. No console errors. Screenshots are in `docs/`.

## 7. Did the design remind me of a published system?

Not of one specific system I could name with confidence. The expressions are abstract (anonymous ids, no descriptions), and several published systems share the structure. What it evoked:

- **LLM-as-judge / criteria-based evaluation tools** (e.g. EvalLM, ChainForge, LLM Comparator style interfaces): picking an evaluator, writing criteria, and having a model score rows of a table.
- **Visualization authoring with encoding shelves** (Polaris/Tableau, Voyager) and **dashboard composition** tools: selecting fields, placing charts spatially, and having a tool translate specs into charts.

Choices that came from that background knowledge rather than from the design:

- reading r1 as *evaluator templates* and r4 as *criteria + label set / score scale* (LLM-as-judge conventions), and asking for a per-row rationale;
- reading r6 as *x / y / color encoding slots* (Polaris/Tableau shelf metaphor) and using **Vega-Lite** for `[tool translate]` (Voyager lineage);
- reading r7 as a *grid dashboard* with draggable, resizable panels (common dashboard builders);
- reading r9 as automatically computed "insight" labels attached to charts (auto-insight features of visual analytics tools);
- reading r11 as filter / sort / derive / drop operations (spreadsheet and dataframe conventions).

None of these come from a single identified paper, and I did not consult any external source or other files on disk.
