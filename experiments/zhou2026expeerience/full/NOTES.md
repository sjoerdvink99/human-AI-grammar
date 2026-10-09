# Implementation notes — decisions the design did not determine

## Stack and libraries
- Node 20 + Express 4 backend; front end in plain HTML/CSS/JS (classic scripts, no framework, no build step).
  I first used ES modules in the browser and switched to classic scripts so the jsdom UI test could run them.
- No SQL highlighting library. `public/sql.js` has a small regex tokenizer, and the editor is a textarea laid over a highlighted `<pre>`.
- Tests use `node:test` and `jsdom@24` (a dev dependency; v25+ needs a newer Node). There is no TypeScript, so there is no type checker. `npm run check` runs `node --check` on every source file.

## Model provider
- `callModel()` in `src/model.js` is the only model entry point. It spawns `claude -p --output-format json --json-schema … --system-prompt … --tools ""`, sends the prompt on stdin, removes `CLAUDECODE` from the environment, and reads `structured_output` (it falls back to parsing JSON out of `result`).
- The default system prompt is replaced with a short tutor persona and tools are turned off, which makes calls cheaper and more focused.
- A `mock` provider gives deterministic output for tests and offline demos. Timeout is 180 s.
- The CLI's default model is used; `CLAUDE_MODEL` overrides it.

## Model prompts (src/operations.js), one per operation
- **Context candidates**: exactly 3 scenarios, 2–3 sentences each (who keeps the data, which entities, why they query it), with no problem statement and no SQL. The count of 3 is my choice.
- **Context evaluation**: one comment each on clarity, appropriateness and completeness (the three criteria named in the design), plus 1–4 suggestions. The model is told not to rewrite the context, so the student stays the author.
- **Problem candidates**: 3 single-query problem statements of varied difficulty, with no SQL.
- **Table schemas**: 2–4 tables, snake_case, standard SQL types, and constraints such as PK / NOT NULL / REFERENCES as a free-text field.
- **Sample tables**: 5–8 rows per table, including rows the query must exclude, with valid foreign keys. All values are strings and nulls are written as `NULL`.
- **SQL evaluation**: comments on correctness, logic and structure (the criteria in the design), an issue list with suggested corrections, and a verdict `accepted | needs_revision`. I added the verdict so the stopping condition in process 4, "until it is accepted", can be shown.
- Each prompt contains only the representations in the state before that step. As a result, the **process 4 recheck** sends only the context, the problem and the SQL, without tables. The first check in process 1 also sends the schemas and sample data, because they are in that state. I followed the design literally here, even though including the tables would probably give better rechecks.

## Data formats
- `context_feedback`: `{clarity, appropriateness, completeness, suggestions[]}`, shown as prose.
- `code_feedback`: `{verdict, correctness, logic, structure, issues[]}`.
- `table_schemas`: `[{name, columns:[{name, type, constraint}]}]`. Identifiers are validated, and duplicate tables or columns are rejected.
- `sample_tables`: `[{table, columns[], rows[][]}]`. These are validated against the schemas: every schema table must be present, columns are reordered to match the schema, a mismatch is rejected, and empty tables are rejected.
- `solution_steps`: `[{explanation, snippet}]`. The snippet must occur in the SQL solution (whitespace and case are normalized). This is enforced on the server at compose time and flagged live in the UI.
- `worked_example`: `{id, createdAt, author, topics, context, problemDescription, tableSchemas, sampleTables, sqlSolution, solutionSteps}`.

## Persistence
- Published worked examples are appended to `data/examples.json`, which is seeded on first run from `data/seed-examples.json` (2 hand-written examples). Published examples become the `peer_examples` that later students see.
- Peer examples are grouped by topic by splitting the `topics` text on commas or semicolons and upper-casing each part.
- The in-progress draft is kept in `localStorage` and survives reloads. The "New" button clears it.

## Layout and interaction
- A five-step wizard runs across the top: Context · Problem · Tables & data · Solution · Explain & publish. A step only becomes reachable once the earlier parts exist.
- From step 2 on, a tinted summary band shows the context and problem, so the combined state (`a + b`) stays visible.
- **Context step**: a topics field with chip shortcuts, three candidate cards with "Use this context", an editable context, and a feedback panel. Feedback rounds are kept: the latest is expanded, earlier ones are collapsed and marked when they refer to an earlier version. Earlier context versions can be restored.
- **Peer examples (process 2)**: a right-hand drawer opened from the header, or from the "Need inspiration?" button in the context step. It shows topic cards listing examples. Opening one shows its problem context and its tables with sample data, as the design describes.
- **Tables**: an inline schema editor (rename, retype, add or remove columns and tables). If the schema changes after dummy data was generated, a "stale data" warning appears with a regenerate button. The sample tables are read-only because the design has no human modify step for them.
- **Solution**: the SQL editor sits on the left, with the tables (CREATE TABLE view plus sample rows) on the right. The button reads "Check my SQL" and becomes "↻ Check again" after the first check. Each check shows a verdict badge, and earlier checked queries can be restored.
- **Explain**: the student selects text in a read-only copy of the query and presses "Use selection" (or "+ Add step") to fill a step's snippet. Steps can be reordered and removed. Publishing runs the tool compose step and shows the finished worked example.
- **Generative steps (`~`)**: each has a spinner on its button, an error toast, and regenerate (↻) buttons. Every output is checked on the server against its schema before it is used. Regenerating tables asks for confirmation before replacing edits.
- **Styling**: a neutral light theme with a blue accent, a system font stack, and a monospace font for SQL and data.

## Not in the design and not added
- No SQL execution against the sample data, because the design has no `[tool execute]` step.
- No accounts. The author is an optional free-text name.

## Did the design remind me of a published system?
Yes. A learnersourcing tool where students write contextualized SQL worked examples with LLM suggestions for contexts, problems, tables and dummy data, plus code feedback, made me think of LLM-assisted learnersourcing research in database education from HCI/learning-at-scale venues. In particular, it reminded me of work on students authoring personalized or contextualized SQL problems with GPT support, and of the subgoal-labelled worked-example tradition (Catrambone; Margulieux et al.). I can't name a specific paper with confidence, and I didn't look one up.

Choices that came from that background knowledge rather than from the design:
- Requiring each step's snippet to be an actual substring of the query. The design's goal mentions "subgoals", and its representation says "explanatory steps, each with a code snippet of the query". Pairing each explanation with a query fragment that really appears in the query follows my reading of subgoal-labelled worked examples.
- The "Use selection" interaction for picking snippets out of the query.
- Seeding the peer gallery with example entries, and showing the problem context plus tables when a peer card is opened. The design also names those two things.

Everything else, including the stepper layout, prompts, schemas, verdict field and validation rules, is my own choice and was not taken from any recalled system.
