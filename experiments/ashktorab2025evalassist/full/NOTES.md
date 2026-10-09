# NOTES — decisions not determined by the design

## Stack and libraries
- Node 20 backend using only `node:http` (no Express) and a vanilla-JS frontend with no build step. There are no npm dependencies, so `npm install` is never needed.
- The Python toolkit uses only the standard library (`csv`, `json`, `subprocess`, `concurrent.futures`).
- Tests use `node --test` and `unittest`, with a deterministic fake model (`SYSTEMX_FAKE_MODEL=1`). The fake always prefers whichever option or response comes first, so the positional-bias paths are exercised.
- No TypeScript or type checker. "Check" is a syntax check (`node --check`, `py_compile`).

## Model calls
- There is one provider function: `callModel()` (`server/model.js`), and `call_model()` in the toolkit. Each runs `claude -p --output-format json --model <alias> --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed. The prompt goes in on stdin and the output is read from the JSON `result` field.
- Evaluators (`direct_evaluator`, `pairwise_evaluator`) are the CLI aliases `haiku`, `sonnet` and `opus`, shown as a segmented control. The default is Haiku, for speed.
- **Scores.** The design's `[model evaluate]` asks for "the judge's likelihood for each rubric answer option". The CLI exposes no token log-probabilities. So this step is a separate, non-generative-style call: it gives the model the request plus its own reasoning and asks for a probability distribution as JSON (`{"probabilities": {...}}`). Code checks that every option is present and non-negative, then normalizes the values to sum to 1. On bad output it retries up to 3 times.
- **Judgment selection** (`[tool select]`) is an argmax over the scores. Ties go to the first option in the *canonical* order, so a tie never counts as positional bias.
- **Prompts** (in `server/prompts.js`, mirrored in the toolkit):
  - A shared system prompt: "impartial evaluator… never use tools".
  - Generate: context + response + criterion + options, asking for step-by-step prose that ends with a verdict.
  - Extract: "extract a 2–3 sentence explanation, do not add reasoning", returned as JSON.
  - Evaluate: the request + the judge's reasoning, returning a probability JSON. A literal `OPTIONS_JSON:` line lists the exact option names.
- **Reversed order.** Direct mode reverses the answer-option list. Pairwise mode swaps A and B. The design has no extract step for the reversed pass, so reversed reasoning is shown raw in Details and not summarized.
- **Concurrency.** 4 parallel CLI calls (`MODEL_CONCURRENCY`), with a 180 s timeout per call (`MODEL_TIMEOUT_MS`).
- **Pairwise limits.** All unordered pairs i<j are compared, capped at 8 responses (28 pairs × 2 orders) to bound cost.

## Derived metrics (`[tool evaluate]`)
- **Direct:**
  - agreement = judgment equals the expected label (only for rows that have a label)
  - confidence = mean probability of the chosen option across both option orders
  - positional bias = the judgment differs between the original and reversed order
  - summary: agreement rate, mean confidence, bias count
- **Pairwise:**
  - winner per pair = the higher preference strength (ties go to the lower index)
  - win rate = wins / comparisons, computed from original-order winners only
  - rank = standard competition ranking by win rate
  - order-sensitive = the winner flips when the pair is swapped
  - agreement = the rank equals the expected rank, plus a pair-level agreement rate with the expected ranking

## Interaction and layout
- Three top tabs: Direct assessment, Pairwise comparison, Export & bulk evaluation. The design's processes become modes of one app.
- Direct and Pairwise tabs: setup column on the left (catalog, criterion, context, responses with expected label or rank, evaluator + run button), results column on the right.
- Context is a list of free key/value fields. Field names are exported as `context_fields` and become CSV column names in the toolkit.
- **Expected labels** (`[human assign]`) are a dropdown per response, filled from the current option names. **Expected ranks** are a number input (1 = best), both optional.
- **Results tables:**
  - Direct: a judgment badge with the explanation next to it, expected label, ✓/✗, a confidence bar, and a "Stable" or "Flip → X" flag.
  - The Details row shows option-likelihood bars for both orders and the raw judge reasoning.
  - Pairwise: a ranking table plus a per-pair table with expandable reasoning.
- **Loop (`[human modify]`).** Every run is stored as a numbered round. The button reads "Run evaluation", "Run again" or "Re-run with changes", depending on whether the setup differs from the last round. A round selector lets users compare earlier rounds. A warning banner appears when the setup no longer matches the round being shown.
- **Loading state.** The server streams NDJSON progress events (step name, done/total). Progress updates only the progress element, so text being edited is not disturbed.
- **Persistence.** The workspace (setups + rounds) is kept in `localStorage`. Bulk datasets are not persisted.
- Styling is a light neutral theme, a blue accent, green/red/amber status colors, and the system font.

## Data formats
- **Criteria JSON** (`*_criteria_json`): `{schema_version, type: "direct"|"pairwise", name, description, context_fields[], evaluator, options[{name, description}] (direct only)}`.
- **Bulk direct CSV:** `response` column, optional context columns, optional `expected`.
  - Output: `row, response, judgment, explanation, confidence, p_<option>…, reordered_judgment, positional_bias, expected, agreement`.
- **Bulk pairwise CSV:** `group, response`, optional context columns (taken from each group's first row), optional `expected_rank`. Responses are compared within each group.
  - Output: one row per response with `wins, comparisons, win_rate, rank, order_sensitive_pairs, expected_rank, rank_agreement`.
- `--no-bias-check` skips the reversed pass, to halve cost on large datasets. This is an addition; the design does not mention it.
- Process 3/4 `[tool execute]` can be run from the CLI or from the Export tab. The UI uploads a CSV, the server writes temp files and runs the toolkit, and the results are shown as a table with a CSV download.

## Example catalog (process 5)
- Five hand-written cases: 3 direct, 2 pairwise, in `server/catalog.json`.
- Following the design, `[tool extract]` loads only the criterion and responses. Context and expected labels are cleared, so the catalog's criteria are written to be self-contained (task context folded into the description).
- Loading a case replaces the current setup without asking for confirmation.

## Verification performed
- `npm test`: 9 Node tests and 3 Python tests pass.
- Real-CLI runs succeeded for a direct run (2 responses), a pairwise run (3 responses), and a pairwise bulk run through the toolkit endpoint.
- UI smoke test under jsdom against the fake-model server: catalog load, expected labels, run, details, re-run with changes, round history, pairwise run, and export preview all rendered. No real browser was available, so visual layout was not checked by eye.

## Did the design remind me of a published system?
Yes. The design strongly resembles **EvalAssist** (IBM Research, 2024–2025): a web tool for building LLM-as-a-judge criteria with "direct assessment" and "pairwise comparison" modes. It shows positional-bias checks and explanations, has a catalog of test cases, and exports criteria to a Python toolkit (in that system, I believe, via the *unitxt* library). I did not consult it while building. Choices that came from my memory of it rather than from the design:
- The terms "Direct assessment" / "Pairwise comparison" as tab names. The design uses them too, so this is a weak influence.
- Showing a positional-bias flag per result row and a "test case catalog" dropdown. Both are implied by the design, but my presentation (a flag column, a Load from catalog panel) follows my vague picture of that UI.
- Using the reasoning → explanation → option-probability chain to approximate their log-probability scoring of answer options. I recall that system scoring options with model likelihoods after a chain-of-thought assessment. Because the CLI has no logprobs, the probability step is my substitute.
- Example criteria such as "temperature in both Celsius and Fahrenheit" are the kind I associate with that system's catalog. The specific test cases are my own.
- I did **not** reproduce unitxt or any IBM model names. The toolkit and its JSON schema are my own design.
