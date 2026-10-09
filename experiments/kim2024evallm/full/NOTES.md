# NOTES — decisions the design did not determine

The design specifies 15 processes, 4 model actors, 2 tool actors and the representations in each state. It gives no `representations` descriptions, references, or images. Everything below was chosen by me.

## Stack and architecture

| Decision | Choice |
|---|---|
| Stack | Node 20 + Express + TypeScript (run with `tsx`) backend. React 18 + Vite frontend. Plain CSS, no component library. |
| How processes fit together | One single-page app with five tabs. **Workspace** covers processes 1–8. The other tabs are **Validation** (9), **Experiments** (10–13), **Upload outputs** (15) and **History** (14). The task, criteria, prompts, dataset and clusters are shared across tabs as the design's shared identifiers. |
| State ownership | The UI owns the human-edited representations (task, criteria, prompt_templates, evaluation_settings, sampled_inputs) and saves them to the server after a 400 ms debounce. The server owns the dataset, clusters, runs, experiments, validation and sessions. |
| Persistence | A single local workspace stored in `data/workspace.json`, written with a debounce. There are no user accounts and no multiple projects. Jobs that are running when the server stops are marked “interrupted” at the next start. |
| Long-running jobs | Runs and experiments are background jobs on the server. The UI polls every 1.5 s while a job runs. Partial outputs and evaluations stream into the results table, with a progress bar showing phase and done/total. |
| Concurrency | At most 4 `claude` CLI processes at once (`MODEL_CONCURRENCY`). |

## Models and prompts

| Decision | Choice |
|---|---|
| Provider | Claude Code CLI, called through the single function `callModel()` in `server/llm.ts`. It runs `claude -p --output-format json --model <m> --tools "" --no-session-persistence --system-prompt … [--json-schema …]` with `CLAUDECODE` unset, and the prompt goes in on stdin. |
| Structured output | Uses `--json-schema`; the result is read from `structured_output`, falling back to parsing JSON out of `result`. Each generative step is retried once if the call fails or validation fails. |
| model_1 (generator) | Defaults to `haiku`; selectable (haiku/sonnet/opus). The system prompt says “output only the response”. The template's `{{input}}` placeholder is replaced by the input; if there is no placeholder, the input is appended. |
| model_2 (evaluator) | Defaults to `sonnet`. **One call per output pair per trial covers all criteria.** For each criterion it returns a comparative explanation, an integer 1–10 score per output, and verbatim evidence quotes per output. The verdict comes from the scores (higher wins; equal = tie). |
| Position bias | On odd-numbered trials, outputs A and B are shown in swapped order. Scores, evidence and the words “Output 1/2” in the explanation are mapped back to A/B. |
| Evidence validation (`~`) | Evidence fragments must occur verbatim in the cited output (ignoring whitespace and case). Fragments that do not are dropped. |
| Criteria review (model_2 generate) | Uses the same model as the evaluator. It returns typed suggestions `{kind: refine|merge|split, targetIds, reason, proposed[]}`. These are validated: target ids must exist, a merge needs ≥2 targets, and a split needs ≥2 proposals. |
| Review trigger | A “Review criteria” button, plus an automatic review **6 s after the user stops editing criteria** (can be switched off). Applying suggestions does not trigger an automatic review, so it cannot loop. |
| model_3 (embedding) | Local `Xenova/all-MiniLM-L6-v2` through `@huggingface/transformers` (mean pooling, normalized). If loading fails, a hashed TF-IDF vectorizer is used instead. The method used is shown in the UI. |
| model_4 (alternative evaluator) | The design means “another provider's language model”. Only the Claude CLI is available, so a **different Claude model** stands in (e.g. haiku vs sonnet). It uses the same prompt, criteria and number of trials as model_2. |

## Tool steps and statistics

| Decision | Choice |
|---|---|
| Clustering (tool_2) | k-means with k-means++ seeding and a fixed seed. k = round(√(n/2)), clamped to 1–20. Runs automatically after every upload. |
| Diverse sampling (tool_1 select) | Round-robin across clusters, shuffled within each cluster, starting at a random cluster. Used by the “Sample diverse” button and by experiments. |
| comparisons | Majority verdict over trials. An A/B split or no majority counts as a tie. Also stores mean scores and a consistency flag (all trials agree → consistent). |
| performance_overview | Per criterion: counts of A-better / tie / B-better, win rates and mean scores. |
| Test–retest reliability | Per criterion: % of samples where trials agree, plus Fleiss' κ with trials as raters. Needs ≥2 trials. |
| Inter-rater reliability | Per-sample category from the two evaluators' majority verdicts: *agree* (same), *partial* (one says tie), or *disagree* (opposite). Also % agreement, and Fleiss' κ over all individual ratings, with every trial of both evaluators counted as a rater. |
| Validation accuracy | The evaluator's majority verdict (1 trial) vs the human A/Tie/B label, per criterion. Unannotated cells are skipped. |
| Sessions (process 14) | Each completed Workspace round is recorded as one session: snapshots of the prompts, criteria and performance. Uploaded-output runs are not recorded, since process 14 is about prompt development. |

## Data formats

- **Dataset upload**: `.txt` (one input per line), `.csv` (column named `input`/`text`/`prompt`/`source`/`document`, otherwise the first column), `.json` (array of strings or objects with one of those keys), `.jsonl`.
- **External outputs upload (process 15)**: `.csv` or `.json` with `input`, `output_a`, `output_b` (aliases: `a`/`b`, `model_a`/`model_b`, `response_a`/`response_b`).
- A built-in **example dataset** of 32 short news paragraphs with a matching example task (“explain to a 10-year-old”), so the app can be tried without a file.
- **Criteria dictionary**: 24 generic criteria I wrote. They are the kind of qualities common in the NLG/LLM evaluation literature (fluency, coherence, factual consistency, helpfulness, harmlessness…), each tagged with a rough source area. They are not quotations from specific papers.

## Layout, styling and interaction

- **Workspace**: a left sidebar (Task → Inputs → Criteria) and a main column (the two prompts side by side with settings and a Run button, then round chips, a performance overview, and the results grid).
- **Results grid**: one row per input. Columns are the input, output A, output B, then one column per criterion with a verdict badge, mean scores, and a “trials differ” warning. Clicking a cell opens a right-side **drawer** with trial tabs, a score bar per output, the explanation, the input, and both outputs with evidence highlighted.
- **Rounds** stay available as chips, so earlier rounds can be compared (the loop in process 1).
- **Dictionary**: a two-stage modal: (1) pick from a grid of checkboxes, (2) adapt the names and descriptions with the task shown above, then “Add to criteria”.
- **Review suggestions**: shown as a checklist with a kind badge, target names, reason and proposed criteria, then “Apply N selected”. After applying, the criteria stay editable as normal.
- **Validation**: three numbered sections: select samples from a round → annotate with A/Tie/B segmented buttons per criterion → run the evaluator and see per-criterion accuracy bars. The evaluator's verdict appears next to each human label with ✓/✗.
- **Experiments**: a settings row with an estimated number of model calls, then three cards of 100%-stacked bars: comparative performance, test–retest (consistent/inconsistent with % and κ), and inter-rater (agree/partial/disagree with % and κ). **Clicking a bar segment** filters the samples below, showing input, both outputs, and per-trial verdicts from one or both evaluators. Clicking a verdict opens the same detail drawer.
- **History**: a grid with sessions as columns and the two prompts plus each criterion as rows. Criterion cells show a mini stacked bar and A–tie–B counts. A dot marks a definition that changed since the previous round. Clicking a cell shows the stored definition.
- **Extra affordance**: “Restore into workspace” on a historical definition. It is a shortcut for the *human modify* step of process 1's loop, not a new transformation, but it is not in the design.
- **Colors**: A = blue `#257de0`, B = orange `#f47230`, tie = gray. These come from a validated categorical palette, and segments always carry count labels or text legends. Agreement categories use green/amber/red with ✓/~/✗ labels.
- A “Reset workspace” button, with a confirmation, clears everything.

## Verification performed

- `npm run typecheck` is clean, `npm run build` succeeds, and `npm test` passes 12 tests. The tests cover stats including the Fleiss κ textbook value, evidence validation and spans, CSV/dataset/pair parsing, clustering and diverse sampling, prompt composition and order swapping, and applying revisions.
- An end-to-end run against the real CLI ran every process:
  - example upload → MiniLM embedding → 4 clusters → diverse sample
  - criteria review (it returned a sensible *split* suggestion)
  - a 3-input × 2-trial round (12 calls, session recorded)
  - validation (accuracy computed)
  - an external CSV upload evaluation
  - an experiment with 4 samples × 2 trials, with haiku as model_2 and sonnet as model_4 (test–retest κ and inter-rater κ computed)
- Every tab was then rendered in headless Chromium, and the detail drawer, dictionary modal, bar-segment filter and history inspection were clicked through, with no console errors.

## Did the design remind me of a published system?

Yes. Taken together, the design closely matches **EvalLM** (Kim et al., “EvalLM: Interactive Evaluation of Large Language Model Prompts on User-Defined Criteria”, CHI 2024). These features identify it:

- two prompts compared side by side on sampled inputs
- an LLM evaluator judging the paired outputs on natural-language, user-defined criteria, with explanations and highlighted evidence
- a criteria-review assistant that suggests refining, merging and splitting criteria
- a criteria dictionary drawn from prior literature
- diverse input sampling through embeddings and clustering
- evaluator validation against human ground truth
- an evaluation history view

The large-scale experiment, the test–retest reliability and the inter-rater (Fleiss' κ) comparison look like extensions beyond what I remember of the CHI paper, perhaps a later version. I implemented those parts from the design text alone. I did not look the system up.

Choices that came from my memory of EvalLM rather than from the design:

- **Scoring outputs 1–10 per criterion with a comparative explanation**, and deriving the winner from the scores. The design only says “scores, explanations, and supporting evidence”.
- **One evaluator call per pair covering all criteria**. I believe EvalLM evaluated criteria jointly, but I am not certain.
- **The overall workspace layout**: task, data and criteria on one side, two prompts side by side, and a results area with per-criterion verdict cells that open a detail view with evidence highlighted in both outputs.
- **Example task and criteria flavor**. The default prompts (“summarize … for a 10-year-old”) and the generic dictionary entries reflect the kind of examples I associate with that work. The dictionary content itself is my own.
- **The history view as a timeline of prompt and criteria versions with their results** was shaped by my vague memory of EvalLM's history panel. The grid form is my own.

These choices did not come from EvalLM: the swapped-order trials against position bias, the verbatim-evidence validation, the 6-second auto-review rule, the agreement categories (agree/partial/disagree), the clustering parameters, and all model prompts.
