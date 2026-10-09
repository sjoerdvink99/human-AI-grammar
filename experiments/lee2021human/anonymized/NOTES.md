# NOTES — decisions the design did not determine

`design.json` gives only the four expressions: no goal, no system or process descriptions, no
representation descriptions, no references, no images. Every identifier is opaque (`r1` … `r19`).
So almost everything beyond the roles, media, actors and operations is my choice. They are all listed below.

## 1. What the system is (the main decision)

| Open question | Choice |
| --- | --- |
| Domain / goal | A **learned visualization-quality checker** ("chart linter") with a fix loop. Reason: one `formal` artifact (r5) that a tool *executes* and *modifies*, next to tabular data (r6, r7) and a `visual` (r8), fits "a chart spec + its data + its rendering". A model trained on labelled tabular data (P1) that is then used to *select* and *evaluate* fits "learned quality model". |
| r1 / r2 | r1 = training corpus of charts (Vega-Lite spec with inline data, one row per chart); r2 = quality label in [0,1] per chart. |
| r3 | Feature table: one row per corpus chart, 27 numeric features. |
| r4 | Linear quality model: `bias` + one weight per feature (quality ≈ σ(bias + Σ w·x)). |
| r5 | Vega-Lite v5 JSON spec. Data is referenced as `{"url": "datasets/<name>.json"}` so the spec is self-contained — needed because r6 is absent from the states where `tool_2 execute` and `tool_4 translate` run. |
| r6 | The dataset (array of row objects). |
| r7 | Field metadata table: field, type (quantitative/nominal/ordinal/temporal), description. |
| r8 | PNG of the chart, rendered in the browser from r5 (vega-embed `toImageURL`), or an image the user uploads instead. |
| r9 / r10 | r9 = 5 data features (from r6 + r7); r10 = 22 chart/encoding features (from r5 + r6 + r7). `tool_1` is the same feature extractor in P1 and P2 (same tool instance in the design), so r3's columns = r9 ∪ r10. |
| r11* | Checks the model picks from a fixed catalog of 10 check categories (`shared/checks.ts`). |
| r12 | Model score in [0,1] per selected check, plus an overall score. Numbers only (no rationales), to respect `evaluation numeric`. |
| r13 | Deterministic metric score in [0,1] per check, computed after compiling and running the spec headlessly with Vega (mark count, density, cardinalities, label pressure, aspect ratio, scale settings, schemes). |
| r14 | Composite: 0.5 · model + 0.5 · metric per check, only over the checks in r12 (= r11); overall = 0.5 · model overall + 0.5 · mean of check composites. |
| r15 | Verdict per check: pass ≥ 0.7, warn ≥ 0.4, else fail; letter grade A–F from the overall composite. |
| r16 | SVG report: the chart re-rendered from the current r5 on the left, a grade badge and one clickable row per check (verdict pill + score bar) on the right. |
| r17 | Human label: 1–5 star rating, agree/disagree per check, free comment. Appended to `data/human_labels.json` with the spec version and verdicts. |
| r18 | One check id, selected by clicking its row in the r16 report. |
| r19 | Fix record `{op: set \| remove \| swap, path, value}` applied to the spec by dot path; the form is prefilled from per-check suggestions. |

## 2. Process mechanics

- **Triggers** (no descriptions given): P1 runs on two buttons ("Extract features", "Train quality model").
  P2 runs on "Run assessment". P3 is available whenever a report exists. P4 starts when a check row is clicked.
- **P4 loop**: "Apply fix & re-check" runs modify → execute → compose → assign → translate. Following the
  design, the model is **not** called again: r12 from the last P2 run is carried forward unchanged, so the
  composite after a fix still includes the model's earlier judgement (e.g. a fixed zero baseline goes fail → warn,
  not pass). "Re-assess current spec" re-runs P2 on the latest spec version (the design connection
  "process 2 continues from process 4 through r5").
- **Versions**: every r5 version is kept (`r5_1`, `r5_2`, …) and each round's report is reachable in a version
  bar; earlier rounds are view-only and fixes always apply to the latest version. No revert (not in the design).
- **r16 / r8 in P4**: r8 is absent from P4 states, so translate always renders the chart from r5, not from r8.
- **Editing r5 directly**: the spec textarea is the *input* to P2 (how a user supplies r5). Edits become a new
  version when P2 runs. Inside the loop, r5 changes only through P4's modify.
- **Human labels (r17)** are stored but not fed back into the training corpus — the design has no step that does so.
- **Orchestration** is client-side, one HTTP endpoint per transformation, with a stepper that shows each step's state.
- **Validation of model outputs**: train — every feature weight must be a finite number (clamped to [-5, 5]);
  select — ids must belong to the catalog, at least one; evaluate — every selected check and overall must be in
  [0,1]. On invalid output the call is retried once with the error appended to the prompt; then an error is shown.
- **Fix safety**: paths into `data`, `__proto__`, `prototype`, `constructor` are rejected; specs that fail to
  execute produce an error instead of a report.

## 3. Model calls and prompts

- Provider: `callModel()` in `server/model/provider.ts` spawns `claude -p --output-format json
  --append-system-prompt <system>` with `CLAUDECODE` removed, prompt on stdin, cwd = OS temp dir. Optional
  `CLAUDE_MODEL` env var. When an image (r8) is passed, the CLI is allowed only the `Read` tool and told the
  PNG path (stored under `data/tmp/`); otherwise tools are disallowed and max-turns is 2.
- **`[model train]`**: since a CLI LLM cannot run an optimiser, "training" is the model fitting a linear model
  to the CSV of r3 + r2 in-context ("as if by regularised logistic regression") and returning JSON weights. This
  is a deliberate consequence of the "every model step through the Claude CLI" constraint; swapping in a real
  logistic regression would be a one-function change but would turn the step into a tool.
- **`[model select]`** prompt: r4 weights, r5 (data omitted), r9, r10, the image (r8), and the check catalog;
  output `{"checks": [...]}`.
- **`[model evaluate]`** prompt: the same context plus r11; output `{"perCheck": {...}, "overall": n}`; the model
  is told to use the learned linear model as a prior on overall quality.
- The prompts are in `server/model/ops.ts`.

## 4. Seed content

- Four synthetic datasets (cars, sales, countries, weekly weather), generated with a seeded PRNG
  (`scripts/seed.ts`).
- Corpus r1: 19 spec templates × 2 variants (title toggled, width changed) = 38 charts, each with ≤ 120 inline rows.
- Labels r2: **synthetic** — derived from the deterministic metric score plus noise. They stand in for human ratings and
  partly correlate with r13 by construction.
- Five example charts for P2, four with deliberate problems (truncated bar axis, rainbow quantitative color on an
  overplotted small scatter, a line over 60 nominal countries, a 12-slice pie) and one reasonable chart.
- CSV upload creates a new dataset (`data/datasets/upload-*.json`), guesses field types, and creates a starter point spec.

## 5. Stack, layout, styling

- Node 20 + Express (TypeScript via `tsx`), React 18 + Vite, `vega` / `vega-lite` (server-side headless execution
  and SVG rendering), `vega-embed` (client preview and PNG capture), vitest for tool tests, Playwright for a
  browser walk-through script. No database: JSON files in `data/`.
- Two tabs: **1 · Train model** (corpus table with editable labels, rotated-header feature table, diverging weight
  bars) and **2 · Assess, label & fix** (left input column: example picker, CSV upload, spec editor, chart
  preview / image upload, dataset preview, editable metadata; right: stepper, model assessment panel with r9/r10
  lists, r11 chips and r12 bars, then the r16 report with version bar and collapsible r13/r14 bars, and a side
  column with the fix form (P4) and the label form (P3)).
- Colors: green / amber / red for pass / warn / fail; dark navy header; plain system font.

## 6. Verification performed

- `npm run typecheck`, `npm test` (6 tests) and `vite build` pass.
- API walk-through of P1 → P2 → P3 → P4 with real Claude CLI calls (train ≈ 20 s, select ≈ 5 s, evaluate ≈ 7 s).
- Browser walk-through (`scripts/e2e-walkthrough.mjs`): P2 with the r8 image passed to the model, clicking a check
  in the report, applying a suggested fix (new `r5_2` round), and saving a label. P1 checked in the browser
  through extraction; training was run through the API.

## 7. Did the design remind me of a published system?

Yes. Without the design saying so, the combination "train weights from labelled feature tables → use them with a
formal specification of a chart to evaluate it → execute and modify the formal spec in a loop" reminded me of
**Draco** (Moritz et al., *Formalizing Visualization Design Knowledge as Constraints*, IEEE VIS 2018), which learns
soft-constraint weights from labelled chart pairs and uses a formal (ASP) specification of visualizations, and of
**VizLinter** (Chen et al., IEEE VIS 2021), which detects guideline violations in Vega-Lite specs and fixes them.
I am not confident the design actually encodes either: it could equally describe an unrelated domain
(e.g. a trained classifier over images plus executable code). I did not look anything up.

Choices that came from that association rather than from the design:

- The whole interpretation as visualization-quality checking, and the use of **Vega-Lite** for r5.
- A **linear weighted model** for r4 (Draco's learned constraint weights), and features that are mostly
  encoding/design properties.
- The **check catalog** (zero baseline, overplotting, too many colors, rainbow color maps, pie slices, line over
  nominal data, label overlap, aspect ratio, titles), which is general visualization-guideline knowledge of the
  kind both systems encode as rules.
- Treating `tool_2 execute` as compiling/running the spec and measuring the result, and `tool_2 modify` as a
  **spec patch per violated check** with suggested fixes (VizLinter's fixer idea).
- Rendering the evaluation as a linter-style report of pass/warn/fail rows.

Choices that did not come from those systems: having the LLM pick (`select`) and score (`evaluate`) checks,
composing model and metric scores, the letter grade, the human labelling form (P3), and the LLM performing the
"training" in-context.
