# NOTES — decisions the design did not determine

The design gave only the 15 process expressions. Its name is "System X", and it has no goal, description, process descriptions, representation descriptions, references, or images. Everything below was my choice.

## Overall interpretation
- **Purpose.** From the identifiers (task, criteria, prompt_templates, outputs, evaluations, comparisons, validation, test-retest reliability, inter-rater), I read the system as a workbench for comparing prompt templates with an LLM-as-judge evaluator on user-defined criteria.
- **How the processes fit together.** All 15 are flows in one single-page app that share one state store. They are grouped into 7 tabs: Data (P2–4), Criteria (P5–7), Run & compare (P1, P8), Validate evaluator (P9), Experiment (P10–13), Evaluate uploads (P15), and History (P14).
- **Triggers.** No process has a description, so every process starts from a button the user presses. Nothing runs automatically. For example, clustering does not run on upload.

## Data formats
- `dataset_inputs`: one of CSV (column `input` or `text`, otherwise the first column), JSONL, a JSON array, blank-line-separated blocks, or one input per line. Format is auto-detected or chosen by the user. Ids are `in_N`.
- `criteria`: `{id, name, description}`.
- `prompt_templates`: `{id, name, text}`, with `{{input}}` and optional `{{task}}` placeholders. If `{{input}}` is missing, the input is appended to the prompt.
- `evaluation_settings`: `{scale (1–N, default 5), generatorModel, evaluatorModel, shuffle}`.
- `evaluations`: `{inputId, criterionId, trial, scores: {templateId: int}, evidence: {templateId: string[]}, explanation, labelMap}`. There is one evaluator call per input (and per trial), and it covers all templates and all criteria at once. Outputs are anonymised as "Output A/B/…".
- `comparisons` are derived by code, not by the model: the winner is the template with the highest score (averaged over trials), and equal scores count as a tie. `performance_overview` holds wins, ties, losses, and the average score per template per criterion.
- `test_retest_reliability`: the share of inputs whose winner is the same in every trial. Output order is reshuffled per trial with a deterministic seed.
- `inter_rater_reliability`: percentage agreement on the winner plus Cohen's κ, comparing trial 0 of the primary evaluator with the second evaluator.
- `validation_samples`: an (input, criterion) pair from a run, carrying that run's outputs. `ground_truth_judgments` is one value from {each template id, `tie`}. `validation_accuracy` is reported per criterion and overall.
- `uploaded_inputs/outputs`: a CSV with an `input` column plus one column per system.
- `evaluation_sessions`: every P1 run and every P10 experiment, with its templates, criteria, comparisons, and win rate per template. `historical_definition` is a single template or criterion, which can be restored into the current state.
- Persistence: one JSON file (`data/store.json`).

## Model steps and prompts
- One provider function, `callModel()`, runs `claude -p --output-format json --model … --tools "" --system-prompt …` with `--json-schema` for structured output and `CLAUDECODE` removed from the environment. The prompt is sent on stdin, at most 4 calls run concurrently, and failed calls are retried once.
- model_1 (generator, sonnet): the system prompt is "You are the AI application under test…", and the user message is the filled template.
- model_2 (evaluator, sonnet): the system prompt tells it to be impartial, avoid length and order bias, and quote evidence verbatim. The user prompt contains the task, the input, the anonymised outputs, and the criteria with ids. A JSON schema constrains the output.
- model_2 also produces the P7 criteria review, as three prompts (refine ambiguous criteria / merge overlapping ones / split bundled ones). I gave this to model_2 because the design labels the step `[model_2 generate]`.
- model_3 (embedder, haiku): no embedding API is available, so the LLM rates each input on 12 fixed semantic axes (0–1), 15 inputs per call. A small hashed bag-of-words vector is appended. Missing or malformed vectors fall back to neutral values. Clustering is k-means++ with a user-chosen k (default 4).
- model_4 (second evaluator, haiku by default, selectable): reuses the same evaluation prompts as model_2.
- Validation of generative output, enforced in code: every criterion and every output label must be present, or the call is retried and then reported as failed. Scores are clamped to the scale. Evidence quotes that are not exact substrings of the output are dropped. Criterion ids are matched leniently (with or without brackets, by name, or by position).
- Review suggestions that point at unknown criterion ids, or merges that name fewer than two criteria, are discarded.

## Interaction and layout
- Dark top bar with tabs (each labelled with the processes it implements), plus "Load example project" (customer-support replies, 16 messages, 3 criteria, 2 templates) and "Reset".
- A left sidebar is always visible. It shows the editable task, the criteria, the templates, dataset stats, and the models in use, so task and criteria are on screen in every process that uses them.
- Data tab: a PCA scatter of the embeddings coloured by cluster (click a point to toggle it in the sample), a table with checkboxes, a cluster filter, and "Sample diverse inputs" (N per cluster).
- Criteria tab: inline-editable criterion cards, a dictionary of 18 criteria in 5 categories shown as chips (selected ones become editable before adding), and AI review suggestion cards (checkbox + editable replacement criteria → "Apply selected" → "Review again").
- Run tab: side-by-side template editors with colour coding, the settings row, a progress bar while the job runs, and stacked win bars per criterion with average scores. Below that, a table with one row per input and one column per template, showing each output with coloured score pills. Clicking a pill opens the P8 detail panel: score bars, the explanation with "Output A" replaced by the template name, and each output with its evidence highlighted.
- Earlier rounds stay available through a round selector, which makes the P1 loop's versions comparable.
- Experiment tab: stacked win bars whose segments filter the sample list (P12), test-retest bars, and green/red agreement bars whose segments filter the list (P13). The filtered list shows per-trial and second-evaluator scores, the explanations, and highlighted evidence.
- History tab: an SVG line chart of each template's win rate over sessions. Clicking a session shows its templates and criteria with "Restore" buttons.
- Long model steps run as background jobs that the page polls once a second, with stage and count shown.
- Styling: hand-written CSS with a neutral palette, system font, and one colour per template.
- Libraries: none. The backend uses `node:http`, the frontend is vanilla ES modules, charts are inline SVG, and tests use `node:test`.
- Gaps: there is no type checker because there is no TypeScript; `npm run check` only checks syntax. There is no regeneration of a single output; you re-run the whole round.

## Did the design remind me of a published system?
Yes. The structure closely matches **EvalLM** (Kim et al., CHI 2024, "EvalLM: Interactive Evaluation of Large Language Model Prompts on User-Defined Criteria"). Its pieces line up with this design: comparing prompts on user-defined criteria with an LLM evaluator, a criteria dictionary, AI-suggested criteria revisions (refine / merge / split), sampling diverse inputs by clustering embeddings, validating the evaluator against human judgments, and an evaluation history. Related LLM-as-judge tools, such as ChainForge and EvalGen, are similar more loosely.

Several choices came from that recollection rather than from the design:
- reading the system as prompt comparison with side-by-side outputs, and naming the review types **refine / merge / split** for P7;
- having the evaluator return an explanation **plus highlighted evidence quotes** per output (P8 highlighting);
- showing results as **per-criterion stacked win bars** and supporting **test-retest and inter-rater** checks with a second model;
- the criteria dictionary as a browsable categorised library;
- calling the step "sample diverse inputs" and sampling per cluster.

I did not look up the paper or any implementation. The prompts, the 12-axis LLM "embedding", the 1–5 scale, the use of Cohen's κ, the CSV formats, the layout, and the example project are my own choices.
