# NOTES: decisions the design did not determine

The design gives five process expressions and nothing else: no goal, no descriptions, no representation descriptions, no references, and no images. Every item below is my choice.

## Overall interpretation
- **What the system is.** I read the identifiers (`data` tabular, `views` visual collection, `history`, `selection_context`, `function_calls`, `insights`, `report_latex`, `tour_steps`) as describing a visual analytics workspace. Coordinated charts over one dataset get an AI layer for insights, Q&A, provenance-based reporting, and onboarding.
- **How the processes connect.** All processes share one application state (data, views, task, history, system_spec). P2 and P3 loop back to the same ready state, so they are two modes of one selection-driven loop. P1, P4, and P5 are separate entry points: the Tour button, the Ask panel, and the Report button.
- **Triggers.** The design does not say what separates the human `select` in P2 from the one in P3. I added a header toggle, "On selection: Insights | Questions". A selection runs P2 or P3 depending on the toggle.
- **The loop-closing `[tool_1 execute]` in P2 and P3** returns to `views_1` and `history_1`. I implemented it as committing the round: the results are shown in the Insight panel, the round is logged to history, and the app is ready for the next selection. The brush and the linked highlighting stay visible until the user clears them or makes a new selection; they are not reset. Earlier rounds stay in the panel, shown dimmed, so they can be compared.
- **History is appended.** Grammar-wise, `history_1` never changes version. But P5 needs the insights and Q&A in the history, so selections, insight rounds, question rounds, Q&A, task edits, and data loads are all appended to it. This is a deliberate deviation.
- **The P4 state** has no `task_1` or `history_1`, so the Q&A prompt does not get the task or the history. P4 does not write back to state except through history, which is needed for P5.

## Representations (formats)
- `system_spec`: a generated record of app name, purpose, UI components (DOM id, name, description, interactions), the analysis-function library, the insight types, the current views, and the dataset schema (`src/spec/systemSpec.ts`).
- `task`: free text, defaulted to a housing-related task and saved in localStorage.
- `data`: `{name, description, columns[{name, type numeric|categorical}], rows}`. The default is a seeded synthetic housing dataset (400 rows, 7 columns). You can also upload a CSV, parsed with papaparse; a column is numeric if at least 90% of its values parse; at most 5000 rows are kept.
- `views`: up to 4 deterministic default views (scatter, bar, histogram, bar), chosen from the column types. There is no UI for adding or editing views, because the design has no such step.
- Model context for `data`: a column summary (quantiles, top categories) plus an evenly spaced CSV sample of the rows: up to 120 rows for P2, and 400 rows for P3 and P4.
- Model context for `views`: the view specs (id, type, fields), not images.
- Model context for `history`: the last 25 entries as `{time, kind, summary}`.
- `current_selection`: `{viewId, kind brush|categories, ranges per field, categories per field}`.
- `selection_context`: the count and total, per numeric field the mean, median, std, and min/max of the selection against the rest, and per categorical field the shares in the selection against overall.
- `function_calls`: `{name, args, rationale}` from a fixed library of 6 functions (`compare_mean`, `compare_spread`, `correlation`, `category_lift`, `outliers`, `extremes`). They are validated in code against the library and the column types, and invalid or duplicate calls are dropped. The JSON schema also restricts names to the library through an enum.
- `computed_insights`: `{id, call, statement, values}`, a deterministic sentence plus the numbers.
- `assessed_insights`: the computed insight plus `score` (0–1, clamped), `verdict` (key/supporting/minor), and `explanation`. They are sorted by score and shown as a score bar.
- `insight_types`: one or more of a fixed set of 6 (distribution, comparison, correlation, outlier, composition, extremes), each with a reason.
- `proposed_questions`: 4 strings. `text_insights`: `{title, text, insight_type, evidence}`.
- `source_locations`: `{viewId, field, range | categories, note}`. They are validated on both server and client: the view must exist, the field must be shown in that view, and the range or categories must match the field type.
- `highlighted_views`: orange outlines on matching marks, a translucent orange band for ranges, and the note printed in the chart corner. These are separate from the blue selection highlighting.
- `interaction_stream`: an SVG timeline with one lane per history kind and nodes in time order. The selected path is drawn as an orange numbered polyline.
- `screenshots`: at each history entry, the view SVGs are serialized from the DOM (charts use inline styling so the snapshots render standalone). For each selected entry, extraction picks the snapshot of the view the entry concerns, or else the first view.
- `report_draft`: markdown-like text with `[[figN]]` figure markers.
- `report_latex`: a restricted LaTeX subset that the prompt lists explicitly.
- `report`: no TeX distribution is installed, so a custom deterministic LaTeX-subset → HTML renderer produces a paper-styled page. There are also "Download .tex" and "Print / Save PDF" buttons.
- `tour_steps`: `{targetId, title, body}`. `targetId` is restricted by enum to component ids and filtered to elements present in the DOM. `tour_start` is the index of the step to start from, chosen with radio buttons. `tutorial` is a spotlight overlay with Back/Next/Exit and arrow-key navigation.

## Model prompts
- There is one prompt per model operation (`server/prompts.ts`), with a shared system prompt: "component of a visual analytics application… follow the schema… never invent columns". Every call uses `--json-schema` structured output. Results are validated afterwards; an empty or invalid result is an error with a Retry or Regenerate control.
- P1: 5–9 steps in learning order, built from the full system_spec.
- P2 select: 3–6 calls, no redundancy, consider the history. P2 evaluate: scores weighted by effect size, n, and novelty, with fixed verdict thresholds.
- P3: 2–4 insight types; then 4 questions under 20 words that cover the types; then 2–4 text insights with numbers, grounded in the selection context and the rows.
- P4: 2–5 sentence answer and 1–4 source locations; if the data is sampled, the model says the numbers are approximate.
- P5: a 300–600 word draft with `[[figN]]` markers, then a translation into the allowed LaTeX subset with figures, captions, labels, and an abstract.
- Model: the `claude` CLI with `--model sonnet` (override with `MODEL`), `--tools ""` (no agent tools), and a 180 s timeout.

## Interaction details
- Scatter: 2-D brush. Histogram: x-brush. Bar: click selects one category, shift-click toggles more. A click without a drag, or a double-click on a bar chart, clears the selection.
- After a model step (`~`), the result is shown before the next step: you choose questions, regenerate questions, and see the pipeline details (selection context table, function calls with rationales, insight types).
- Report: the user picks a path, then "Generate report" runs extract → draft → LaTeX → render in one go. Tabs show the draft, the LaTeX source, and the rendered report. "Re-translate draft" reruns only the translation.
- No human edits of the draft or LaTeX, because the design has no `modify` step.

## Layout and styling
- Dark top bar: dataset picker, selection-mode toggle, Tour, Report. Three columns: left (task, Ask, history), center (2×2 chart grid), right (insight rounds). Report mode replaces the workspace.
- Colors: blue `#1d4ed8` for selection, grey for unselected rows, orange `#f59e0b` for answer highlights and the report path. System UI font; serif for the report "paper".

## Libraries
React 19 + Vite + TypeScript, d3 (charts, brushing), papaparse (CSV), Express + tsx (backend), vitest (tests), concurrently (dev). No state library; one React context store (`src/state/store.tsx`).

## Verification
- `tsc` passes, `vite build` passes, and the 10 vitest tests pass.
- `scripts/smoke.ts` ran every model endpoint against the live CLI successfully.
- A headless-Chromium walkthrough ran all five processes in the UI: brush → assessed insights; bar click in Questions mode → questions → text insights; Ask → answer with highlights; Tour generated, started at step 2, and advanced; Report generated with 5 figures and 7 sections.

## Did the design remind me of a published system?
Yes, partly. The overall pattern reminded me of a family of LLM-assisted visual analytics and provenance systems, rather than one system I could name with confidence:
- **Selection → model picks analysis functions → tools compute → model ranks insights.** This resembles LLM-augmented "auto-insight" work for coordinated views, and earlier automatic-insight systems such as Voder, DataShot, and Foresight-style insight libraries, now with function calling.
- **History → interaction stream → select a path → LaTeX report with screenshots.** This resembles provenance-to-report tools, such as provenance-based storytelling and "InsightLens"-like insight and history management. It also resembles the general idea of exporting an analysis session as a paper-like report.
- **A tour generated from a system spec** resembles recent work on LLM-generated onboarding for VA systems.

I don't know the specific paper this design was extracted from, and I did not look it up. Choices shaped by that general background rather than by the design:
- Calling the function library "insight functions" with effect-size statistics (Cohen's d, lift, correlation compared with the rest), and the fixed list of insight types (distribution, comparison, correlation, outlier, composition, extremes). This taxonomy follows the auto-insight literature.
- Showing the interaction stream as a lane-per-kind timeline, which is a common provenance-visualization idiom.
- Taking screenshots of views at each provenance event and embedding them as LaTeX figures.
- Treating `system_spec` as a component list with DOM ids so the tour can spotlight real UI elements.

Everything else (dataset, layout, mode toggle, prompts, the LaTeX-subset renderer, validation rules) was my own default.
