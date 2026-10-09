# NOTES — decisions the design did not determine

The design gives only four expressions. Its name is "System X", and it has no goal, no description,
no process descriptions, no representation descriptions, no references and no images. Everything
below is my choice.

## Purpose and interpretation
- **What the system is for**: authoring a *personalised SQL worked example*. I inferred this from the identifiers (topics, context, problem_description, table_schemas, sample_tables, sql_solution, solution_steps, worked_example, peer_examples).
- **Who uses it**: a learner (or teacher) who writes the SQL themselves. The model never writes the solution. The SQL-review prompts say "do not rewrite the whole query".
- **Contents of representations** (all inferred):
  - topics: free text.
  - context: one scenario paragraph of 3–5 sentences that implies relational data.
  - problem: 1–3 sentences asking for one query.
  - table schema record: `{name, description, columns:[{name, type, key: PK|FK|"", references, description}]}`.
  - sample table: `{table, columns[], rows[][]}`.
  - solution step: `{title, explanation, sql}`.
  - worked example: `{id, title, author, created_at, context, problem_description, table_schemas, sample_tables, sql_solution, solution_steps}`.
- **Candidate counts**: 3 context candidates and 3 problem candidates. At least 2 must pass validation.
- **Schema size**: the prompt asks for 2–4 tables, and sample data for 5–8 rows per table.
- **Type vocabulary** is fixed: INTEGER, REAL, DECIMAL, TEXT, VARCHAR, DATE, TIMESTAMP, BOOLEAN. Unknown types become TEXT.
- **Title** of the worked example: `tool compose` takes the first sentence of the problem (max 90 characters).
- **Author name** field: added at publish time so peers can see who wrote an example. It is optional and defaults to "Anonymous". This is metadata, not a new step.
- Topics are **not** stored in the worked example, because `topics_1` is not part of the state that precedes `[tool compose]`.

## Triggers and flow
- Model steps that directly follow a human step are triggered by that human step's button. Selecting a context also automatically requests `context_feedback_1`.
- **P3 loop** ("Check context again"): available once context_2 exists. It saves the current edit as a new revision of context_2, then asks for new feedback. All feedback rounds and context versions are kept and can be restored.
- **P4 loop** ("Review SQL again"): available after the first review. It saves the draft as the next revision of sql_solution_2 and calls a *separate* prompt. That prompt sees only context, problem and SQL, because the P4 state has no schemas or sample data. The first review (`code_feedback_1`) does see schemas and sample data. Earlier rounds show the SQL they reviewed.
- After the first review, "Save revised SQL & continue" commits sql_solution_2 and unlocks the steps stage.
- Choosing a different context after confirming one discards all later work, after a confirm dialog.
- Regenerating the schemas also clears the sample data, after a confirm dialog. Editing the schemas and saving regenerates the sample data.
- Every generative step has a regenerate control. Errors are shown inline next to the step.
- **Process 2** opens from the "Peer examples" tab. After publishing, "See it in peer examples" opens it already selected.
- **No SQL execution tool.** The design has no `[tool execute]`, so I did not add one. Correctness feedback comes only from the model reading the sample data.

## Validation (enforced in code, `lib/validate.js`)
- Identifiers must be valid. Table and column names must be unique.
- Sample tables must cover every schema table, with the same columns in schema order and the right number of values per row. Values are coerced to the column type.
- Feedback must be non-empty. Candidate lists are de-duplicated.
- A worked example needs at least one step, and each step needs a title or explanation.
- When validation fails, the model is called once more with the error message.

## Model prompts
- There is one prompt per model operation in `lib/operations.js`: context generation, context evaluation, problem generation, schema generation, sample-data generation, code evaluation with data, and code evaluation again.
- Each prompt is built only from the representations in the preceding state.
- All prompts ask for one JSON value, and feedback comes as a bullet list.
- The context evaluation criteria are mine: realism, clarity, whether the scenario implies enough structured data, and bias/sensitivity.
- The code evaluation criteria are mine: syntax, whether it uses only schema tables and columns, whether it answers the problem, what it returns on the sample data, edge cases, and readability.
- Provider: `callModel()` in `lib/llm.js` runs `claude -p --output-format json --append-system-prompt …`. It removes `CLAUDECODE`, runs in a temporary working directory, and has a 180 s timeout. `CLAUDE_MODEL` is optional. JSON is pulled from the result text, with or without code fences.

## Stack, persistence, libraries
- Node 20 and `node:http`. **No npm dependencies.** The frontend is vanilla ES modules with no build step. Tests use `node --test` with a mocked model.
- Published examples are saved to `data/examples.json` (atomic write). The in-progress draft is saved in `localStorage`.
- SQL syntax highlighting is my own small tokenizer (`public/sql-highlight.js`), shown under a transparent textarea.

## Layout and styling
- The top bar has two tabs: **Author an example** and **Peer examples**.
- The Author tab is a single column of 8 numbered stage cards: Topics, Context, Problem, Table schemas, Sample tables, SQL solution, Solution steps, Publish. A card unlocks when the previous one is done; locked cards are dimmed, and done cards get a green check.
- Evaluations appear in a yellow "feedback" panel to the right of the artifact they judge (context textarea, SQL editor). Earlier rounds sit in a collapsible list.
- Candidates are shown as a grid of clickable cards; the selected card is highlighted.
- The schema editor is a grid of table cards with inline inputs and type/key dropdowns. FK columns get a "references" field.
- Sample tables are bordered grids. Numbers are right-aligned and NULLs are shown in italics.
- Solution steps: select text in a read-only copy of the final SQL, then use "New step from selected SQL". Steps can be reordered or removed.
- The peer gallery is a grid of cards showing title, author, date, table/step counts and a context snippet. Clicking a card shows the full worked example below the grid.
- Visual style: neutral light theme, system font, blue accent, monospace for SQL and identifiers.

## Verification performed
- `npm run check` and `npm test` pass (6 tests). The API test calls every endpoint with a mocked model.
- All endpoints were called with the real Claude CLI (topics → contexts → feedback → problems → schemas → sample data → code feedback → code feedback again → compose → list).
- A headless Playwright run of the real UI with the real model reached every transformation in P1–P4: contexts, context feedback, problems, the P3 loop, schemas plus an edit, sample data, code feedback 1, the P4 loop, a step from a selection, publish, the peer gallery and selecting a peer example. There were no page errors.
- Two layout fixes came from the screenshots: schema tables overflowed in the example view, and the "Remove table" button wrapped. Test data was deleted afterwards.

## Did the design remind me of a published system?
Yes, a little. The overall shape is: personal-interest topics → context → problem → schema → sample data → learner-written SQL → AI feedback → steps → worked examples shared with peers. It resembles recent CS-education research on **learner-sourced, LLM-assisted worked examples personalised to student interests**. In particular it reminds me of work on students co-creating SQL/programming exercises with GPT about topics they care about, and of learnersourcing systems such as PeerWise/RiPPLE where students author and browse each other's questions. I cannot name one specific paper with confidence. I did not look anything up.

Choices influenced by that background knowledge rather than by the design:
- Framing the user as a **learner** who must write the SQL themselves, so the feedback prompts withhold full solutions.
- Treating "context" as a short narrative scenario built from personal interests, and "peer examples" as a browsable gallery of other learners' published examples (the learnersourcing pattern).
- Making the context evaluation criteria include "enough structured data for joins/aggregations" and bias/sensitivity.
- Using the label "worked example" with step-by-step explanations, each tied to a SQL fragment.

Everything else (stack, layout, schemas, validation, prompts) comes from the design's structure plus general engineering defaults.
