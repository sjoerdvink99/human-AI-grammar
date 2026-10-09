# NOTES — decisions the design did not determine

The design contains only four process expressions. Its name, goal, description, process names and
descriptions, representation descriptions, references and images are all empty. So nearly
everything except the structure of the steps was my decision.

## Domain and meaning of each representation

- **Domain.** I chose empirical study planning. The design's media sequence (prose → prose\* →
  prose → records\* → tables\* → code → records\* → one composed record) fits "question → hypothesis →
  variables → data → analysis" well. Other domains that would also fit include product spec → user
  stories → data model → test fixtures → code, and data-journalism story → angle → schema → data →
  query.
- r1 is a topic. r2\* are 5 candidate research questions. r3 is the chosen question. r4 is a prose
  critique covering clarity, scope, measurability, feasibility and novelty, plus one suggested
  rewording.
- r5\* are 4 falsifiable hypotheses. r6 is the chosen hypothesis.
- r7\* are variable records `{name, role, type, description, values}`. The role and type come from
  fixed enums.
- r8\* are 3 mock datasets with 12 rows each, one per scenario: hypothesis supported, no effect, and a
  realistic complication. Each is `{name, scenario, columns, rows}`.
- r9 is Python analysis code that the human writes. I chose Python and a pandas-style starter
  template.
- r10 is a prose code review.
- r11\* are analysis steps `{title, purpose, startLine, endLine, code}`, cut from r9_2 by line range.
- r12 is the composed plan: `{id, createdAt, title, researchQuestion, hypothesis, variables{independent,
  dependent, other, definitions}, datasets[{…, rowCount, rows}], analysisSteps[{order, …}], code,
  codeCoverage}`. It is also exported as Markdown.
- r13\*/r14 (process 2) are the library of saved r12 plans and the plan opened from it. The design
  gives process 2 no connection to the others. Linking it to r12 through persistence was my choice;
  composing a plan saves it automatically.

## Flow and triggers

- With no process descriptions, every step is triggered by a button. The one exception: selecting a
  question (r2 → r3_1) starts the critique (r4_1) right away, because the design follows that
  selection directly with the model evaluation.
- Process 1's code review (r10_1) sends the full state to the model: question, hypothesis,
  variables, the first 3 rows of each dataset, and the code. The loop in process 4 sends only the
  question, hypothesis and code, as its expression states.
- Loops (processes 3 and 4): "Critique again" and "Review again" first save the current edit as
  r3_2 or r9_2, then ask for a new evaluation. Every round is kept and shown under "Earlier rounds",
  with an excerpt of the version it judged.
- Version handling: r3_1 is shown next to the editable r3_2, and r7_1 is kept for "Reset to
  generated". There is also a "Restart review" button, which goes back to a first-round review with
  full context. That control is not in the design.
- Staleness: if an upstream representation changes after a downstream one was generated, the panel
  shows a warning and leaves the stale results in place (it does not clear them). The exception is
  r11: steps are tied to the exact r9_2 text, so editing the code clears them, with a notice.
- No code execution. The design has no `[tool execute]`, so mock datasets and code are never run.
- Panels unlock in order (numbered 1–9). Later panels show greyed out until their inputs exist.

## Generative-output handling (`~`)

- Each model call shows a spinner while it runs, shows the error if it fails, and has a
  Regenerate button. Results reach the human for review through the select and modify steps.
- Validation happens on the server, where each output is produced. Lists are deduplicated and
  checked against minimum counts. Variable names are normalised to snake_case and must be unique,
  and role and type are coerced to the enums. A dataset is rejected unless it has a column for every
  variable; its columns are reordered to match the variables, rows are capped at 50, and it needs at
  least 3 rows. Compose rejects step line ranges that are invalid.

## Model prompts

- There is one prompt per operation in `lib/ops.mjs` (`generateQuestions`, `evaluateQuestion`,
  `generateHypotheses`, `generateVariables`, `generateDatasets`, `evaluateCode`). They share a
  short system prompt: "careful research-methods assistant … answer only with the requested JSON".
  Each prompt is built only from the representations in the state before its step.
- Structured output comes from `claude -p --json-schema`, read from the `structured_output` field.
  If that field is missing, the code falls back to extracting JSON from `result`.
  `--tools ""` turns off tool use. `--system-prompt` replaces the Claude Code system prompt.
  `CLAUDECODE` is removed from the environment. The CLI runs in `$TMPDIR` so it does not pick up
  project context.

## Stack, data, styling

- Node 20 with no dependencies: a `node:http` server and a vanilla ES-module frontend with no build
  step. Tests use `node:test`. `MODEL_PROVIDER=mock` gives deterministic offline output.
- Persistence: saved plans live in `data/plans.json`. The in-progress workbench lives in
  `localStorage`, and "New project" clears it.
- API routes are named after the representation they produce (`/api/r2`, `/api/r4`, …).
- Layout: one column of numbered panels with a sticky header and Workbench/Library tabs. Model
  evaluations sit in a yellow box to the right of the thing they judge, in a two-column layout.
  Candidates are clickable cards, and the selected card gets a blue highlight. The variable table
  is edited inline with selects for role and type. Datasets are shown as tables behind sub-tabs.
- The code editor is a transparent textarea over a highlighted `<pre>`, with a home-made Python
  highlighter, a line-number gutter, and Tab inserting 4 spaces. Decomposition works by selecting
  lines in a read-only copy; covered lines are bold in the gutter, and a coverage bar shows the share
  of lines in steps.
- Visual style: system font, neutral greys, one blue accent (#2f5bd3).

## Verification

- `npm run check` and `npm test` pass (5 tests).
- I called every model endpoint (r2, r4, r5, r7, r8, r10 with both contexts) and the compose and
  library endpoints against the real `claude` CLI, and all returned valid, validated output.
- A Playwright walkthrough in mock mode (script kept outside the repo) reached every transformation
  in all four processes with no console errors.

## Did the design remind me of a published system?

Not of one specific system. With no text, the expression only constrains structure. The domain
choice (research question → hypothesis → variables → data → analysis code) came from my general
knowledge of LLM-assisted research and data-analysis tools, such as research-ideation assistants
and hypothesis-to-analysis tools in the style of hypothesis-driven analysis planners. I cannot name
one paper whose pipeline matches this one step for step. These choices come from that background
rather than from the design:

- the research-planning domain itself, and so the meaning of r1–r12;
- reading r7 as *variables*, r8 as *synthetic/mock datasets* with supported/null/complication
  scenarios, and r9 as *analysis code reviewed against the hypothesis*;
- the critique criteria (clarity, scope, measurability, feasibility, novelty) and the code-review
  criteria (method fit, assumptions, missing data).

Everything about the interaction structure (which steps exist, who acts, what each model sees, the
two loops, and which versions are kept) follows the expressions.
