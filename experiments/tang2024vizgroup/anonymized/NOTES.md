# NOTES — decisions the design did not determine

The design (`design.json`) has nine processes with valid structure but **no** name beyond "System X", no goal,
no system or process descriptions, no representation descriptions, no references and no images. Every identifier
is opaque (`r1`–`r33`). So nearly everything except the step structure (actors, operations, roles, media,
collections, generativity, and which representations flow where) was decided by me.

## 1. Domain and the meaning of each representation

| Decision | Choice |
|---|---|
| What the system is for | An **LLM evaluation and error-analysis workbench** (compare prompt configurations on a test set). Chosen because the structure fits it well: `tool execute` over two record collections, then a model assigning a categorical label *and* generating language per item, composed into a table; then embed → cluster → name → match; chart exploration; slices and metrics that are "executed" and turned into tables/charts. |
| r1 | Prompt configurations (name, template with `{{input}}`, model alias). |
| r2 | Test examples (id, input, optional reference answer). |
| r3 | Run outputs (config × example: output text, latency ms, output length chars, error). |
| r4 | Judge verdict ∈ {pass, partial, fail}. |
| r5 | One- or two-sentence judge rationale per output. |
| r6 | Results table: one row per output with config name, input, output, verdict, rationale, latency, length (topic joined from r10 at read time). |
| r7 | A 12-dimensional vector per *example* (not per output), one value per fixed semantic axis, scored 0–1 by model_2. |
| r8 | k-means cluster index per example. |
| r9 | Cluster topic name (1–3 words) + one-sentence description. |
| r10 | Each example's topic label (= its cluster's name). |
| r11 / r13 | Scatter plot of r6, x = output length, y = latency; r11 is the default encoding (colour by verdict), r13 after the human picks one. |
| r12 | "Colour by" ∈ {verdict, topic, configuration}. |
| r14 | Brush rectangle drawn on the scatter. |
| r15 | "Brushed region" panel: bar chart of group counts in the region + table of brushed rows with rationales. |
| r16 | Chart selection record: a clicked legend group (field = value) or the brush (ranges + row ids). |
| r17 | Candidate slice specifications composed from r16 (field/op/value filters). |
| r18 | Groups of rows by topic × configuration. |
| r19 | First model evaluation: per-group quality score 1–5 + list of systematic issues. |
| r20 | Second model evaluation: an audit of each critique (confirmed?, severity 1–5, reason). |
| r21 | Groups selected by code: confirmed and severity ≥ 3 (top 5); fallback confirmed and severity ≥ 2 (top 3); else none. |
| r22 | Findings report (≤150 words prose). |
| r23 | Failure category per selected group from {factual_error, incomplete, reasoning_error, format_violation, refusal, verbosity, other}. |
| r24 | Suggested slices from selected groups (topic × config, and topic across configs), tagged with category. |
| r25 / r26 | The candidate the user clicked / the edited version (name and filters). |
| r27 | Saved slices (filters + matching row ids at save time). |
| r28 / r29 | Metric spec: rate of a verdict, or mean of latency/length, with threshold and direction (≥/≤) / saved metric list. |
| r30 | Metric table: (slice or topic group) × configuration × metric → value and n. |
| r31 | One horizontal grouped bar chart per metric, threshold line, failing bars outlined. |
| r32 | Cells violating their metric threshold. |
| r33 | One failure card per r32 cell, with a mini bar chart comparing configurations against the threshold. |

## 2. Actors and model roles

- **model_1** = Claude via CLI, alias `sonnet` (judge, namer, critic, auditor, writer, classifier). Each operation has its own system prompt and prompt.
- **model_2** = Claude via CLI, alias `haiku`, acting as an "embedding model". No embedding API was available, so it scores inputs on 12 fixed semantic axes (listed in `server/process2.ts`). This is a stand-in for a real embedding model; swapping in one only requires replacing `translateEmbeddings_model2`.
- **tool_1 execute** = the system under test. It is a tool in the design, but running a prompt needs an LLM, so it calls the same `callModel()` with role `sut` and the configuration's model alias (default `haiku`), with a neutral system prompt. I treated it as "executing" the configuration, not as a design model step.
- **tool_2** = k-means (k = min(5, ⌈n/3⌉), k-means++ init, seeded LCG so results are deterministic).
- **tool_3** = deterministic TypeScript functions (`*_tool3`), some on the server, some shared with the client.
- All model calls go through `callModel()` in `server/llm.ts`: `claude -p --output-format json --model <alias> --system-prompt <…> --tools ""`, prompt on stdin, `CLAUDECODE` removed from the env, cwd = OS temp dir (so no project CLAUDE.md is picked up), 180 s timeout.
- JSON outputs are validated in code (ids complete, enum membership, vector length, distinct names, numeric clamping) and retried up to twice with the validation error fed back.

## 3. Triggers and process composition (no process descriptions existed)

- Process 1: "Run evaluation" button on Setup. Replaces previous results and clears insights.
- Process 2: "Discover topics" button on Topics. Independent of process 1 (it only needs r2), so it can run in parallel.
- Process 3: the Explore tab; tool_3 translate re-runs on every render.
- Process 4: "Make slices from selection" (legend click) or "Make slices from brush". Candidates (r17) live in client memory, not persisted.
- Process 5: "Find problem areas" button on Insights. Groups use "All inputs" as the topic if topics have not been discovered.
- Process 6: Slices tab. Click a candidate (select), edit name/filters (modify), "Save slice" (execute on server, validated).
- Process 7: "Define metric from this view" on Explore, prefilled from the current encoding (verdict colour → rate of the selected verdict; otherwise mean of the y-axis field).
- Processes 8 and 9: the Report tab computes r30 and r32 live in the browser from r27, r29, r6 and r18 (toggle "include insight groups").
- Long model processes run as background jobs on the server; the client polls `/api/state` every 1.2 s while any job is running and shows the current design step name and a progress bar.

## 4. Model prompts (summarised; full text in code)

- Verdict (`assignVerdicts_model1`): strict evaluator; pass/partial/fail definitions; batches of 8 items with input, reference, output; JSON `[{id, verdict}]`.
- Rationale (`generateRationales_model1`): same items + verdict; 1–2 sentences naming the specific problem; JSON `[{id, rationale}]`.
- Embedding (`translateEmbeddings_model2`): "You are an embedding model"; score 0–1 per axis; batches of 15; JSON `[{id, vector}]`.
- Cluster names (`generateClusterNames_model1`): 1–3-word Title Case distinct names + description; JSON.
- Critique (`evaluateGroups_model1`): score 1–5 and systematic issues per group; batches of 4 groups.
- Audit (`reviewCritiques_model1`): check each critique against the evidence, reject unsupported claims, give severity.
- Findings (`generateInsight_model1`): ≤150 words of plain prose comparing configurations.
- Category (`assignCategories_model1`): exactly one category from the fixed list per group; JSON object.

## 5. Stack, layout, styling, persistence

- Node 20, Express, TypeScript (run with `tsx`); React 19 + Vite; no chart or UI library. Charts are hand-written SVG. Tests use Vitest.
- One page with tabs in pipeline order: Setup & Run → Results → Topics → Explore → Insights → Slices → Report. A badge on Slices counts the pending candidates.
- Explore: scatter on the left (60%), brushed-region detail on the right. Slices: two columns (candidates | editor + saved).
- Visual style: light, neutral greys, a blue accent. Fixed verdict colours (green/amber/red). An 8-colour categorical palette for other fields, with the domain sorted so colours match across views.
- Persistence: a single JSON file `data/state.json` (gitignored). Chart candidates (r17), the encoding (r12) and the brush (r14) are not persisted.
- Seed data: 2 configurations (a "≤ five words" terse prompt and a step-by-step prompt, both haiku) and 12 mixed inputs (arithmetic, logic, geography, history, literature, code, SQL, CS concepts, haiku, naming, summarisation). Inputs can be edited or imported as JSON.
- Versions: the design has no version changes (every identifier is `_1`), so I kept no history. Re-running a process overwrites its outputs.

## 6. Interpretation choices worth flagging

- The design does not have process 1 consume r10 or r6 consume topics. I join r10 onto r6 at read time (`withTopics`) wherever the design puts both in one state (processes 3 and 5), instead of rewriting r6.
- Process 5's two consecutive `[model_1 evaluate]~` steps became *critique* then *audit of the critique*. A plausible alternative is two different evaluation criteria.
- Process 7's `instruction record` produced from a chart was read as a **metric definition**, because processes 8 and 9 need something to extract and evaluate against. Reading it as a "saved view" would leave process 9's `evaluate` with nothing to check.
- `tool_3 evaluate` (process 9) = threshold checks. `tool_3 extract` (process 8) = metric aggregation.
- In processes 8 and 9, r18 groups are merged across configurations by topic and treated as extra "slices".
- `~` handling: loading and progress states and validation with retry are implemented. No streaming (the CLI JSON mode returns whole results). Model outputs land directly in state because no human review step immediately follows them in the design. The human review happens later in process 6, where suggested slices must be picked and saved explicitly.

## 7. Verification performed

- `npm run typecheck`, `npm run build` and `npm test` (8 unit tests on all deterministic tool steps) pass.
- Processes 1, 2 and 5 were run end to end against the real `claude` CLI: 24 runs judged, 4 topics found, critiques/audit/findings/categories/suggestions produced. The judge marked all 24 seed outputs `pass`, so the seed data shows few failures.
- Processes 3, 4, 6, 7, 8 and 9 were driven in headless Chromium (Playwright): colour-by change, brush, legend select, candidate creation, slice save, metric creation, and report with threshold failures. No console errors.

## 8. Did the design remind me of a published system?

Yes, partly. Without names, the closest matches I know are:

- **Zeno** (Cabrera et al., CHI 2023, "Zeno: An Interactive Framework for Behavioral Evaluation of Machine Learning"): slices defined by filter predicates, metrics computed per slice, and a report view with charts per slice and metric. Processes 6–9 match that shape closely.
- Clustering-and-naming plus LLM-judged evaluation also resembles LLM-evaluation tools such as **EvalLM** (Kim et al., CHI 2024), **LLM Comparator** (Kahng et al., 2024) and **Divisi/slice-discovery** work. I could not pin the full 9-process design to one specific paper.

Choices taken from that prior knowledge rather than from the design:

- Calling the `instruction record` collections **slices** (filter predicates over a results table) and **metrics** with thresholds, and the report as "metric × slice × model/config" charts and tables (Zeno-like).
- Making r1 "prompt configurations / models being compared" and showing the configuration as the series dimension in every chart.
- The LLM-as-judge verdict + rationale framing for r4/r5, and the "critique then audit" reading of the double `evaluate` in process 5 (LLM-judge self-verification patterns).
- Embed → cluster → LLM-named topics (topic-discovery pattern common in LLM evaluation tools such as LLM Comparator).

The design determined: the step order, which actor does what, which steps are generative, which items are collections, and which representations each step sees.
