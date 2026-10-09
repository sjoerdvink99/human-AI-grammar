# NOTES — decisions the design did not determine

The design has 15 processes written as typed expressions. Everything else is empty: the name ("System X"), the goal, the descriptions, the process names, the representation descriptions, the references and the images. Every point below is therefore my own choice.

## Interpretation of the identifiers

| id | design type | what I made it |
|---|---|---|
| r1 | instruction language | the prompt template being engineered; `{{input}}` marks where each test input goes |
| r2 | artifact language* | test inputs used in the workbench |
| r3 | instruction record* | evaluation criteria `{name, description}` |
| r4 | instruction record* | generation configurations `{name, model, system prompt}` |
| r5 | instruction record | run settings `{repetitions, judge model, parallelism}` |
| r6, r32 | instruction record* | generation requests (input × config × repetition) |
| r7, r33 | artifact language* | generated outputs |
| r8, r27, r34, r54 | instruction record* | judge requests: one per output, covering all criteria |
| r9, r28, r35, r55 | evaluation record* | per output × criterion: score 1–5, rationale, verbatim evidence quotes |
| r10, r56 | evaluation record* | per config × criterion: mean score, pass rate, n |
| r11, r57 | evaluation numeric* | mean score of each output |
| r12 | artifact language* | a dataset of candidate inputs (a sample of 20 customer-support messages is included) |
| r13 | artifact numeric* | 12-dimensional semantic feature vectors |
| r14 | label categorical* | cluster labels C1…Ck |
| r15 / r16 | instruction record* | built-in library of 10 criterion templates / the templates the user ticks |
| r17 / r18 / r19 | | suggestion request / model-suggested criteria / suggestions the user ticks |
| r20–r24 | | the clicked evaluation, its rationale, that output's scores on all criteria, its evidence spans, and the output rendered with highlights plus score bars |
| r25 / r26 | | a random sample of (input, output) pairs / the human's pass or fail per pair × criterion |
| r29 | evaluation numeric* | per-criterion percent agreement and Cohen's κ between the human and the judge |
| r30 | instruction record | experiment spec `{configIds, clusterIds, perCluster, seed}` |
| r31 | artifact language* | stratified sample of the dataset by cluster |
| r36 / r37 / r38 / r39 | | config × cluster × criterion summaries / per-config means / per-cluster means / heatmap |
| r40–r43 | | a second model's (model_4) audit of each judge score / per-criterion agreement rate and mean absolute score difference / bar chart |
| r44–r47 | | clicks on the heatmap or audit chart, and the rows they select |
| r48–r51 | | run-history entries (configs, criteria, summaries) / line chart of pass rate per run / the clicked run / the restored configs and criteria |
| r52 / r53 | artifact language* | imported logged inputs / imported logged outputs (Process 15 = "evaluate existing logs") |

Two readings were genuinely ambiguous:
- **r4.** I read it as generation configurations (model plus system prompt) rather than as prompt variants.
- **r52 and r53.** I read them as imported input/output logs rather than as two output sets for a pairwise comparison.

## How the processes are triggered (no descriptions were given)
- **P1** runs when the user clicks "Generate & evaluate". After the first run the button reads "Run again with edited prompt", which closes the human-modify loop on r1. Every completed run adds a history entry (P14).
- **P2, P4.** The user ticks dataset rows (P2), or clicks "Use as test inputs" to take a per-cluster random sample (P4).
- **P3** runs when the user clicks "Cluster" with a chosen k.
- **P5, P6, P7** are the three buttons in the Criteria panel: Write, From library, ✦ Suggest. Library and suggestion candidates become editable once ticked, which is the human-modify step, before they are added.
- **P8** opens when the user clicks a criterion chip on an output.
- **P9** is the "Validate judge" tab: sample, grade pass/fail, run the judge, see agreement.
- **P10–P13** are the "Experiment" tab. P11 is an explicit "Audit judge" button, and P12/P13 are chart clicks.
- **P14** is the history panel under the results.
- **P15** is the "Evaluate logs" tab.

## Model steps (all go through `callModel` in server/llm.ts → `claude -p --output-format json`)
- **model_1 generate.** The model is chosen per config (haiku, sonnet or opus; haiku by default). The system prompt comes from the config, the user prompt is the filled template, and tools are disabled (`--tools ""`).
- **model_2 evaluate (judge).** One call per output covers all criteria, with structured output via `--json-schema`. Scores are 1–5 and pass means score ≥ 4.
  - Validation: scores are clamped and rounded. Any evidence quote that is not an exact substring of the output is dropped. Missing criteria are filled with score 1 and a note.
  - The judge model is set in the run settings (haiku by default).
- **model_2 generate (criteria suggestions).** This uses the same model setting as the judge, since the design gives both steps to model_2. It asks for 3–6 non-redundant criteria and drops names that duplicate existing criteria.
- **model_3 translate (embedding).** The CLI cannot produce embeddings, so the model rates each text from 0 to 10 on 12 fixed dimensions suited to the sample domain (question, negative emotion, billing, shipping, …). Texts go in batches of 15. Values are clamped and missing dimensions become 0.
- **tool_2 assign.** k-means with k-means++ initialisation and a fixed seed.
- **model_4 evaluate (meta-judge).** Sonnet by default. The prompt contains the experiment spec (r30), the judge request (r34) and the judge's evaluations (r35). For each criterion it returns agrees/disagrees, the score it would give, and a reason.
- The exact prompt texts are in server/operations.ts.

## Libraries and architecture
- **Frontend:** Vite, React 18 and TypeScript. State lives in Zustand with `persist`, so everything is kept in localStorage and there is no database.
- **Backend:** Express, run with `tsx`. It is stateless and only proxies model calls.
- **Orchestration:** the client runs model calls one per HTTP request with a concurrency pool (default 4, configurable). This gives live progress bars and lets results stream into the views as each call finishes. Failed calls are counted and reported; they do not abort the run.
- **Charts and tests:** charts are hand-written SVG/HTML with no chart library. Vitest covers the deterministic tool functions, and a Playwright script (e2e/walkthrough.cjs) clicks through all 15 processes.

## Layout and styling
- **Layout:** a top bar with five tabs (Workbench, Dataset, Validate judge, Experiment, Evaluate logs).
  - The Workbench has three columns: setup on the left (prompt, test inputs, criteria, configs and run settings), results in the centre (summary bars, an input × config grid of outputs with criterion chips, run history), and the evaluation-detail drawer on the right.
- **Look:** neutral light theme with one blue accent. Scores are coloured on a red → green hue ramp. Evidence is highlighted in yellow. Small grey `rN` tags show which design identifier each panel displays.
- **Data formats:**
  - Dataset: pasted lines, or a .txt/.csv file (one item per line), or .jsonl (`text` or `input` field).
  - Imported logs: JSONL or a JSON array with `input`/`output` fields, or one pair per line separated by a tab or `|||`.
- **Defaults:** a customer-support prompt, 3 sample inputs, 2 criteria (Helpfulness, Empathetic tone) and one haiku config, so the app works on first load.
- **Sampling:** the history restore (r51) brings back configurations and criteria only, because r1 is not part of Process 14's input. Experiment and alignment sampling use a seeded RNG.

## Did the design remind me of a published system?

Yes. Taken together, the structure strongly reminded me of **EvalLM** (Kim et al., CHI 2024, "EvalLM: Interactive Evaluation of Large Language Model Prompts on User-Defined Criteria"). The parts that match: a prompt plus sampled inputs plus user-defined criteria, an LLM evaluator that scores outputs per criterion with explanations, criteria written by hand, picked from a library or suggested by the model, inputs sampled for diversity by embedding and clustering a dataset, and a check of the evaluator. Process 9 (humans grade a sample, then agreement with the LLM judge is measured) also resembles **EvalGen** (Shankar et al., "Who Validates the Validators?", UIST 2024). The heatmap and drill-down experiment mode is reminiscent of **ChainForge** (Arawjo et al., CHI 2024).

Choices that came from that background knowledge rather than from the design:
- Reading the whole system as "prompt evaluation on user-defined criteria", and naming r3 criteria with name plus description.
- Having the evaluator return a rationale plus **highlighted evidence spans** in the output (my reading of r21–r24, inspired by EvalLM's explanations with highlighted output segments).
- Reading model_3 translate + tool_2 assign + tool_1 select as "embed the dataset, cluster it, and sample diverse inputs per cluster" (EvalLM samples diverse inputs this way). I had to substitute model-rated feature vectors for real embeddings.
- Having criteria suggestions (P7) avoid redundancy with existing criteria. EvalLM's assistant also refines, merges and splits criteria; I did **not** add those operations because the design only has generate → select → modify.
- Reading Process 9 as human-vs-judge agreement with pass/fail grades and Cohen's κ, from EvalGen-style alignment.
- The meta-judge in Process 11 (a second model auditing the first judge) was not drawn from any specific system. It is my reading of a separate `model_4 evaluate` over the judge's outputs.
- EvalLM compares two prompts side by side. The design has a single r1, so I did not build A/B prompt comparison; configurations (r4) carry the comparison instead.
