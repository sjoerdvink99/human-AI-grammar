# NOTES — decisions the design did not determine

The design gives only six process expressions with opaque identifiers (`r1`–`r18`). It has no
goal, no system or process descriptions, no representation descriptions, no references and no
images. So nearly every decision below is mine. The design does fix the roles, media, actors,
operations, which states hold which representations, the version changes, the loop in P2 and the
connections between processes.

## Overall interpretation

| Open question | Choice |
|---|---|
| What the system is for | A **synthetic tabular data designer**: r1 = dataset spec, r2* = constraints, tables = synthetic datasets, visuals = plots of them, r12 = reference dataset, r13 = fidelity metrics, r18 = exported dataset. I picked this because every step is a `tool` (deterministic generation, translation, evaluation), there are tables with their visuals, records turn into tables and back, and the last process evaluates one table against another and then exports. |
| No model steps | The design has **no `[model …]` step**, so the app makes no model call. The experiment brief asks for a `claude -p` wrapper behind one function; adding one would add a step the design does not contain. So I did **not** add a provider function or backend. If a later design adds a model step, the natural place is one `callModel()` module on a small Node backend. |
| How the processes fit together | One single-page app with a shared state store (`src/state.ts`). r1 (spec) sits in a sidebar that every process uses. There are four tabs: *Specify & generate* (P1+P2), *Explore variants* (P3), *Refine* (P4+P5), *Evaluate & export* (P6). |
| Process triggers | All explicit buttons or direct manipulation: "Generate dataset" (P1), "Apply changes" (P2 loop), "Generate variants" / "Use this variant" (P3), dragging a rectangle (P4 starts and candidates are generated at once), clicking a candidate (applies at once), editing a cell or dragging a point (P5 runs at once on commit), "Evaluate working dataset", "Prepare export", "Download" (P6). |
| Shared r2 | One constraint list. P1 and P2 edit it; P4 and P5 append derived constraints to it (source `region` / `edit`). Region constraints also affect later P1/P2 regenerations, because the identifier is shared. |
| r2 in P3 | P3's states do not contain r2. Picking a variant does not change user constraints, but it **drops pin constraints**, because pins refer to row numbers of the previous working dataset. |
| r2_2 → r2_1 in the P2 loop | Read as: the human edits a draft (r2_2); the tool applies it and regenerates, which gives a new committed constraint list plus dataset (back to the r2_1/r3_1/r4_1 state shape). Every round is kept as a thumbnail with "restore". |
| r12 source | Upload CSV, paste CSV, or use the latest P1/P2 dataset (r3) as the reference. The last option is an added convenience so the flow can be demoed without a file. |
| Version history for r7 | Each r7 version is stored together with the constraint list, so the refine view has **Undo**. |

## Representations (data formats)

| Id | Format chosen |
|---|---|
| r1 | `{name, rowCount, seed, columns: [{name, type: numeric (min,max) \| categorical (categories)}], plot: {x, y, color}}`. Default example: customers with age, income, spend and segment. |
| r2 | Tagged union `distribution` (shape normal/uniform/skewed/bimodal, mean, sd) · `correlation` (a, b, r) · `categorical` (weights) · `region` (x, y, bounds, pattern, fraction, seed) · `pin` (row, column, value). Each has `id` and `source` (user/region/edit). |
| Tables | `{columns: string[], rows: Record<string, number\|string>[]}`. Numbers are rounded to 2 decimals at generation. |
| r4/r6/r8/r10 visuals | SVG scatter plot of `plot.x` × `plot.y`, coloured by `plot.color`. Axis domains come from the spec min/max. |
| r9 | Rectangle in data coordinates on the plotted axes. |
| r10 | Five pattern candidates: cluster, rising trend, falling trend, uniform fill, empty gap. Each is previewed by applying it to a copy of r7. |
| r13 | KS statistic per numeric column, total variation distance per categorical column, means and SDs, Pearson matrices for both tables, mean absolute correlation difference. Overall fidelity = mean(column score, 1 − corrDiff/2). |
| r14*, r15*, r16 | r14*: overlaid histograms / grouped bars per column. r15*: three heatmaps (synthetic, reference, difference). r16: horizontal score bars. |
| r17 | `{format: csv\|json, columns, rowLimit, decimals, includeIndex}`. |
| r18 | Exported table, shown as a preview and downloadable as `<spec name>.csv/json`. |

## Algorithms (tool steps)

* **Generate (P1):** Gaussian copula. A correlation matrix is built from the correlation constraints. If it is not positive definite, its off-diagonal entries are shrunk until Cholesky succeeds. Each numeric column gets a monotone shape transform. Values outside the spec range are reflected back and then clamped. Categories are sampled by weight. Region constraints and pins are applied after that. A seeded PRNG (mulberry32) makes every step deterministic.
* **Variants (P3):** six by default (user can set 2–12). Each draws a random shape, mean and sd per numeric column, random correlations for about half the pairs, and random category weights. The card lists the draws.
* **Region patterns (P4):** cluster, trend and uniform move the `fraction` (15%) of rows nearest the region centre into the region, so the change stays local. Empty pushes rows inside the region just past the nearest edge that is still within the axis range.
* **Edits (P5):** every changed cell becomes (or replaces) a pin. Modify enforces pins, clamps to the column range, and maps invalid categories to a valid one.

## UI and styling

* Stack: Vite + React 18 + TypeScript, plain CSS, hand-written SVG charts (no chart or state library). Vitest for engine tests. Playwright (dev only) for a scripted walkthrough (`e2e/walkthrough.mjs`).
* Layout: a header with tabs, a sticky left sidebar with the spec, and two-column panels in the main area that stack below 1100px.
* Neutral light theme with blue as the accent. Categorical palette of 8 colours. Synthetic is blue and reference is orange. Constraint cards have a coloured left border by source: user blue, region green, edit orange. Pinned cells are tinted orange.
* Every panel shows its design identifier as a small badge (`r7`, `r10*`, …) for traceability.
* Refine view has a segmented toggle between "Select region" and "Drag points", because both use pointer drags on the same plot.
* Persistence: r1 and r2 autosave to localStorage. Datasets are kept in memory only.

## Model prompts

None. There are no model steps.

## Did the design remind me of a published system?

Somewhat, but nothing specific enough to name with confidence. The structure (constraint records → generated table → chart; brushing a region of a chart to get candidate patterns that become constraints; editing data points that are turned back into constraints; evaluating synthetic against real data, then exporting) reminded me in general of research tools for **interactive, constraint-based synthetic data generation by sketching on visualizations**. Examples are systems that let users draw or brush trends and clusters on scatter plots to create test datasets for visualization or ML, and synthetic-data fidelity reports such as SDV/SDMetrics-style quality reports. I did not identify a single paper.

Choices that came from that general background knowledge rather than from the design:

* reading the whole design as synthetic tabular data generation at all (the design itself never says so);
* the specific pattern vocabulary for region candidates (cluster, trend up/down, uniform, gap);
* evaluating with per-column KS / TVD plus correlation-matrix differences, presented as distribution overlays and paired correlation heatmaps (this follows common synthetic-data quality reports);
* the Gaussian-copula generator with per-column shapes.

Everything else (layout, tabs, data formats, triggers, undo/rounds) is my own default and not modelled on a known system.
