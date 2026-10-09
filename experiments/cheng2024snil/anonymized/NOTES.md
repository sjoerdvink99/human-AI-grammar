# NOTES — decisions the design did not determine

The design gives six processes as bare grammar expressions with opaque identifiers (`r1`…`r38`).
It has no name beyond "System X", and no goal, process descriptions, representation texts,
references or images. So everything below except the *structure* (which steps exist, which
actor does them, which representations are present together, and which versions change) is my own choice.

## 1. What the system is (interpretation)

| Decision | Choice | Grounds in the design |
|---|---|---|
| Domain | Authoring **data reports** from a tabular dataset | r1 categorical selection → tool execute → two tables + record + visuals; later steps extract, execute, translate tables into visuals and compose a `multimodal` artifact |
| r1 | Choice of one of the bundled datasets | `selection categorical` executed by a tool |
| r2 / r3 | r2 = data rows; r3 = column profile table (type, distinct, missing, range, top values, histogram) | P3 renders r3 into a visual and lets the human select from it, so r3 had to be something worth browsing next to the report |
| r4 | Dataset metadata (title, description, source, column descriptions, counts) | `artifact record`, carried along unchanged |
| r5 | **Illustration assets** shipped with each dataset (SVG with `<title>`/`<desc>` tags) | r5 visual* is matched (tool_4 match) after tool_3 extracts records from it, and the match result r14 survives into the final compose. Preview charts would not need matching, so I read r5 as illustrations |
| r6 | Free-text question/brief | `instruction language` from `[human specify]` |
| r7 | Analysis intent record: title, focus, audience, filters, 2–4 sub-questions with columns and analysis type | the model `extract`s a record that a tool then `decompose`s |
| r8 | One analysis task per sub-question (dimension, breakdown, measures) | the `*` output of decompose |
| r9 / r10 | r9 = report **genre** {article, dashboard, infographic}; r10 = **tone** {neutral, formal, casual, journalistic} | two `label categorical` assigned by a separate model, later used by `[tool_4 select]` → r15 |
| r11 / r12 | r11 = filtered working data; r12 = profile rows of relevant columns | tool_4 extract consumes r2, r3 and r8 |
| r13 / r14 | Illustration metadata; the top-3 illustrations by tag overlap | see r5 |
| r15 | Layout/style template (grid widths, hero image, palette, fonts) | `select` from r9 + r10 |
| r16 / r17 | Section plan records; per-section grouped summary tables | `compose` produces both; they are the only data model_3 sees |
| r18 / r19 | r18 = section narrative; r19 = a one-line **chart description in a constrained phrasing** | both language*, and r19 is followed by a *tool* extract → record, so it must be parseable deterministically |
| r20 → r21 → r22 | chart spec → aggregated chart data → SVG | extract → execute → translate |
| r23 | Chart captions | second `[model_3 generate]~` after the charts exist |
| r24 / r25 | Report document (structured content + rendered HTML) / per-block layout records (order, width, visible) | P4 modifies only r25 and recomposes |
| r26 / r27 / r28 | Overview of column cards (marked "in report") / clicked column / detail record incl. where the report uses the column | P3 |
| r30 | Chart spec re-derived **from the edited text** (mentioned columns, values, aggregation and trend words) | P5: `[human modify]` on r18 then `[tool_5 extract]` → record → execute → translate |
| r35 | Chart-edit command record {sectionId, changes, warnings} | P6: `instruction record` emitted together with r20_2 |
| r29 / r34 / r38 | New report versions; repeated edits get ids `r29.2`, `r34.3`… | |

## 2. Behaviour and flow

- **Processes 4–6 start from the *current* version**, not literally from r24. The design writes each as starting from r24. Applying them only to the first version would throw away earlier edits, so each new version builds on the latest one. Every version (r24, r29, r34, r38, …) is kept in the **Version** menu, and the user can revert to any of them.
- **Regeneration** (`~`): P2 can be re-run with the same or an edited question ("Regenerate report"). This resets the version history for the new run.
- **P6 does not regenerate captions**, because the design has no model step in P6. After a chart edit the old caption is kept and marked "caption is from the earlier chart".
- **P5 edits one section at a time** in the UI. The API accepts several edits at once.
- The design drops **r15 (template)** from the state at `[tool_4 compose]`, but the later `[tool_5 compose]` still needs styling. The template object therefore travels inside the composed report (`r24.template`), and the charts read its palette. This is a small departure from "built only from the preceding state".
- The design also drops **r16** before the second compose. The **report title and lede** are therefore produced by model_3 together with r18 (an "intro" part of the narrative collection).
- **r8 is gone** when `[tool_4 compose]` runs. The section plan re-normalises r7's sub-questions with the same deterministic function (`toTask`) that tool_2 uses.
- **Validation of generative output:**
  - Every model call uses a JSON schema (`--json-schema`) plus a code validator, with one retry that tells the model the reason it was rejected.
  - model_1: filters and columns must exist in the data, and at least one sub-question must reference a real column.
  - model_2: genre and tone must come from the fixed sets.
  - model_3: every section must be present.
  - Invalid r19 chart descriptions fall back to the plan's default chart and record a warning, which is visible in the Pipeline tab.
- **Analysis type → default chart:**
  - trend → line (coloured by a breakdown with ≤ 6 values)
  - ranking → sorted bar
  - composition → donut (≤ 8 categories)
  - correlation → scatter
  - otherwise → bar
- **Aggregation heuristic:** columns whose names look like rates or averages (`avg`, `share`, `temperature`, `pm25`, `minutes`, …) default to mean; everything else defaults to sum.
- **Narrative → chart rules (r30):**
  - A mentioned numeric column becomes y.
  - Trend words ("rose", "summer", "over time", …) switch x to the temporal column and the mark to line.
  - "share/proportion" switches the mark to pie.
  - "highest/lowest" sorts descending.
  - "average/total/number of" sets the aggregate.
  - "top N" sets the limit.
  - Mentioned category values of x are highlighted. Values of another column filter the chart, and if more than one such value is mentioned the chart is also coloured by that column.
  - The UI lists the reasons for each change under the paragraph.

## 3. Layout and styling

- Three panes:
  - **Left:** dataset metadata; tabs Columns (r3), Rows (r2, first 200) and Illustrations (r5); the question box with three example questions per dataset.
  - **Center:** the report.
  - **Right:** inspector tabs Pipeline (step-by-step trace with expandable JSON for every representation), Overview (P3), Layout (P4) and Chart (P6).
- The report is a 2-column CSS grid, and blocks are `full` or `half` width. Genre styling:
  - article: narrow, one column, hero illustration
  - dashboard: wide, text and chart side by side in boxed cards
  - infographic: coloured banner header, larger text
- Tone sets the palette and fonts (e.g. journalistic = red accent, Georgia body, Helvetica headings).
- Progress: a sticky checklist of the steps, updated live from an NDJSON stream.
- Interactions:
  - **P4:** HTML5 drag-and-drop reordering plus width and show/hide toggles, committed with "Apply layout".
  - **P5:** hover a paragraph → "Edit text" → contenteditable → "Apply & update chart".
  - **P6:** clicking a chart selects it in the Chart tab, which has mark buttons, x/y/aggregate/colour/sort/top-n selects, filter and highlight checkboxes, and a live preview of the spec in the constrained phrasing.

## 4. Data formats, libraries, infrastructure

- **Stack:** Node 20, no npm dependencies; `node:http` server, ES modules, vanilla JS front-end. Charts are hand-written SVG (bar/stacked bar, line, area, donut, scatter), so there is no Vega or D3 and no network access at runtime.
- **Datasets:** three synthetic CSVs (coffee-chain sales, European city air quality, bike-share rides) and 5 flat SVG illustrations each, produced by a seeded script (`scripts/make-datasets.js`). Column types are inferred: `YYYY-MM` → temporal, all-numeric → numeric, else categorical.
- **Persistence:** in-memory session per page load, plus a JSON snapshot of the version history in `data/sessions/` (git-ignored).
- **API:** REST JSON plus two NDJSON streaming endpoints (`/api/generate`, `/api/narrative`).
- **Model provider:** `callModel({role, system, prompt, schema, validate})` in `lib/model.js`. It spawns `claude -p --output-format json --json-schema <schema> --tools "" --no-session-persistence --system-prompt <role prompt>` from the OS temp dir, with the prompt on stdin and `CLAUDECODE` deleted from the environment. It reads `structured_output`, falling back to loose JSON parsing of `result`, and has a 4-minute timeout. model_1, model_2 and model_3 are separate system prompts and schemas, and each can get its own model through `MODEL_1`/`MODEL_2`/`MODEL_3`.
- **Model prompts (summary):**
  - model_1 "analysis planner": metadata, compact column profile and the request → intent JSON.
  - model_2 "editor": intent and tasks → genre, tone and a rationale.
  - model_3 "writer": section plans plus summary tables (numbers may come only from these) → title, lede, and per section a heading, narrative and a chart description in the exact phrasing `<mark> chart of <agg> <field> by <field> [colored by …] [where … is …] [sorted …] [top n] [highlighting …]`. Length guidance depends on genre.
  - model_3 captions: spec, up to 150 chart-data rows and the narrative → captions of at most 30 words.
- **Tests:** `node --test` covers all deterministic tool steps across P1–P6. The model steps were verified by a live run: P2 took about 60 s with 4 model calls, and P3, P4, P5 and P6 were each exercised through the API.

## 5. Did the design remind me of a published system?

Not of one specific system I can name with confidence. The structure clearly belongs to the family of **LLM-assisted data-story / data-report authoring tools**, and several parts echo systems I know:

- **CrossData** (Chen et al., CHI 2022), which links text and data in a document so that editing text updates the data and charts. This shaped my reading of **P5**: an edited narrative is parsed by a tool into a new chart spec that follows the text. It also shaped the "Overview" reading of **P3** (where is this column used in the document).
- **DataShot** and **Text-to-Viz** (Microsoft Research), which generate fact sheets and infographics with matched icons and pictographs. These shaped my reading of **r5/r13/r14 as illustration assets matched by tags**, and the presence of an "infographic" genre.
- **Calliope / DataTales**-style LLM data storytelling (question → sub-questions/facts → narrated charts). This shaped the **intent → sub-question decomposition** (r7/r8), the analysis-type vocabulary (trend, comparison, ranking, composition, distribution, correlation), and the choice to give model_3 summary tables so it can only cite real numbers.

The **genre/tone labels** (r9/r10), the **constrained chart-description phrasing** for r19, the template library, and all UI layout and styling are my own choices to make the grammar concrete; they do not come from any particular paper.
