# Implementation notes — decisions the design did not determine

The design gives four process expressions and nothing else: no goal, no descriptions, no
representation descriptions, no references, no images, no triggers. Everything below was chosen.

## Domain and meaning

- **Domain**: inferred from the identifiers `resume` and `job_description` — tailoring a resume to a job.
- **control_profile**: interpreted as a one-shot "professional profile" summary paragraph (3–5
  sentences), produced without human involvement and serving as the baseline ("control") for the
  comparison in process 4.
- **experience_statements**: resume bullet points, one sentence each, starting with an action verb;
  5 requested, validated to 1–8 non-empty items, each with a non-empty rationale.
- **rationales**: which job requirement a statement addresses and which part of the resume supports it.
- **rating**: integer 1–5 (stars). Required before a revision can be requested.
- **revision_feedback**: optional free text; if empty, the regeneration prompt says to improve
  based on the rating.
- **iteration_history** (record): `{ versions: [{ text, rationale, rating?, feedback?, prompt? }] }`
  per statement. `[tool compose]` annotates the current version with the rating, feedback and the
  composed prompt (history_2); the model step appends the new version.
- **regeneration_prompt**: deterministic template containing the current statement, rationale,
  rating, feedback and all earlier versions ("do not repeat them"). Shown nowhere in the UI, but
  stored inside the history record.
- **aligned_profile**: a rewrite of the control profile that follows the accepted statements
  (emphasis, wording, dropping unsupported claims).
- **profile_comparison** (visual): side-by-side word-level LCS diff (deletions red/struck, insertions
  green) plus an SVG bar chart of word counts: control, aligned, kept, removed, added. Computed only
  from the two profiles, because those are the only inputs in the preceding state.
- **control_feedback / profile_changes**: process 1 ends with them and no later process takes them
  as input. They are stored and shown next to the aligned profile for the user's own comparison,
  but are deliberately **not** sent to any model call (process 4's state does not contain them).

## Flow and triggers

- One "Start" button runs processes 1 and 2 in parallel (both start from resume + job description).
- Process 3 starts automatically when process 2 returns; `[tool select]` walks the statements in
  generated order, picking the first one not yet accepted.
- The process 3 loop: "Revise with feedback" runs tool compose + model modify and returns to the
  same review state; it repeats until the user accepts.
- `[human select]` is realized as "Accept statement" for the current version and "accept this
  version" on any earlier version in the iteration history (so reverting is possible).
- There is no "skip/reject" control because the design has no such step; the user can build the
  aligned profile at any point once at least one statement is accepted.
- Process 4 runs on a "Build aligned profile" button (enabled when a control profile exists and
  ≥1 statement is accepted); it can be rebuilt after more statements are accepted.
- Regeneration controls for generative steps (`~`): "↻ Regenerate" for the control profile;
  "Generate a fresh set of statements" after all statements are reviewed. Regenerating the control
  profile clears its feedback; regenerating statements clears accepted statements.
- Accepted statements are de-duplicated by exact text.

## Layout and styling

- Single page, three columns (inputs | control profile + statement review | accepted statements +
  aligned profile), collapsing to one column under 1000 px.
- Plain system font, light grey background, white cards, blue accent; numbered progress dots for
  statements (green = accepted, ring = current); spinners for loading states; red error boxes.
- Session persisted in `localStorage`; "Reset session" clears it.

## Technical

- Node 20, built-in `http` server, no npm dependencies; vanilla ES-module frontend, no build step.
- Model provider: `callModel({system, prompt})` in `server/model.js` spawns
  `claude -p --output-format json --append-system-prompt <system>` with `CLAUDECODE` deleted from
  env, prompt on stdin, 180 s timeout, reads the `result` field.
- Structured outputs: prompts ask for JSON only; `extractJson` tolerates code fences / surrounding
  text; `validateStatements` / `validateStatement` / `validateProfile` enforce shape and non-emptiness.
- Shared system prompt for all model steps: careful career writer, never invent employers, titles,
  dates, metrics or skills not in the resume (an honesty constraint I added; the design does not state one).
- No streaming (the CLI JSON mode returns whole results); loading states instead.
- Tests: `node --test` covering tool select/compose, the diff/comparison, and output validation.
  End-to-end, all four API routes were exercised against the real CLI and returned valid output;
  the browser UI was syntax-checked but not driven in a browser during this run.

## Did the design remind me of a published system?

Somewhat. The pattern — an LLM generates resume/experience statements, a human rates and gives
feedback per statement in a revise loop, then a final profile is compared against a no-human
"control" baseline — resembles research prototypes on human-AI co-writing of job application
materials (LLM-assisted resume tailoring studies from HCI venues around 2023–2024), but I cannot
name one specific paper with confidence, so I did not base the implementation on any particular
system. Choices that come from general domain knowledge rather than the design: interpreting
"profile" as a resume summary paragraph, action-verb one-sentence bullets, the "do not invent
facts" constraint, and rationales framed as "requirement addressed + resume evidence". The
"control" naming suggested an experimental baseline, which is why the comparison view contrasts
control vs. aligned profile; that reading is my inference.
