# NOTES — decisions the design did not determine

`design.json` names the system "System X". It has no goal, no description, no
process description, no representation descriptions, no references and no
images. Its identifiers are anonymous (`r1`…`r12`), and every representation is
`language`. So the design fixed only the **structure**: which actors act,
which operations they perform, which representations each step sees, the
collection, and the two loops. Everything below is my choice.

## Domain and meaning of representations
- **Domain: guided co-writing of a short piece** (my example is a personal essay).
  I picked it because the process goes model asks → human writes → model asks
  more → compose → alternatives → human picks and writes → model drafts → human
  revises → human keeps passages → compose. That reads like a writing workflow.
- r1 brief = the writer's goal, typed by the user. The design does not say where
  r1 comes from; I made it user input, not a preset.
- r2 = 3–6 guiding questions. r4 = 2–4 follow-up questions.
- r3 = the writer's free-text notes. It is one editable text that grows: each
  follow-up answer is appended to it.
- r5 = a 150–250 word synthesis of the notes (core idea, themes, vivid material).
- r6* = exactly 3 "directions", each with a title and a 2–4 sentence description.
  The design says only "language"; the title + description structure is mine.
- r7 = the direction the user picked. r8 = a passage the writer writes themselves.
- r9 = a 400–700 word model draft with paragraphs. r10 = text the writer
  writes for the next revision. I let it be new material, a rewrite of a
  paragraph, or an instruction, because the design types it as an artifact,
  not an instruction.
- r11 = the passages kept from the draft (whole paragraphs or highlighted spans).
  The order is user-controlled.
- r12 = the final piece, composed from the kept passages with minimal transitions.

## Loops
- **r3 ⇄ r4 loop**: "Ask me more" generates follow-ups, and "Add to notes"
  appends the answers. "Dismiss" skips a round. Earlier rounds stay viewable as
  collapsible "Follow-up round N". The loop ends when the user clicks
  "I have enough — synthesize". The user can also edit the notes textarea
  directly at any time.
- **r9 ⇄ r10 loop**: every "Revise draft" adds a new version. The version list
  lets the user view earlier versions and restore one; a restore becomes a new
  version, so nothing is lost. Revisions always apply to the latest version.
  Passages can be kept from any version.
- "Write a new draft" from stage 4 replaces all versions and clears the kept
  passages.

## Model context (strict to the design)
Each prompt contains only the representations in the state right before its
step. For example, follow-ups and synthesis see only r3, the draft sees only
r7 + r8, and the final composition sees only r11. One consequence showed up in
testing: the draft step never sees the brief or the notes. In one run the model
called the grandfather "Dad", because neither r7 nor r8 mentioned the
grandfather. I kept the design's context boundaries instead of quietly widening
them. If the draft should see the synthesis or brief, the design needs a
representation change, for example `(r5_1) + (r7_1) + (r8_1) -> [model generate]~`.

## Model prompts and outputs
- All prompts share one system prompt: "thoughtful writing partner, never lecture,
  plain prose, reply only with the requested JSON".
- Every model call uses a JSON Schema (`--json-schema`) and reads
  `structured_output`. If that is missing, it falls back to pulling a JSON
  object out of `result`. Outputs are then validated and cleaned again in code:
  non-empty strings, list lengths trimmed to the maximum, at least 2 directions.
- `modifyDraft` also returns a one-sentence `changeSummary`, which is used as the
  version label. That field is not in the design; it is display metadata only.
- Inputs are validated before any model call (required, length caps), returning
  HTTP 400. Model failures return 502 and are shown inline next to the step.

## Provider
- `callModel()` in `src/model.mjs` is the single swappable boundary. It runs
  `claude -p --output-format json --tools "" --system-prompt … --json-schema …`,
  sends the prompt on stdin, removes `CLAUDECODE` from the environment, runs in
  the temp directory so project files are not picked up, and has a 180 s timeout.
- `MODEL_PROVIDER=mock` gives a deterministic, schema-driven stub for tests and
  offline demos.
- The model is the CLI default, overridable with `CLAUDE_MODEL`.

## Stack and libraries
- Zero dependencies. The server uses Node 20 `http`, tests use `node:test`, and
  the front end is vanilla ES modules, HTML and CSS. No build step, so "build"
  is `npm run check` (syntax check).
- State lives on the client in `localStorage` (one session, with a "Start over"
  button). The server is stateless.

## Layout, styling and interaction
- One page with six numbered stage cards in process order. A later stage is
  greyed out and locked until the stage before it has produced its input. Each
  card shows a small tag with the design identifiers it covers (e.g. `r9 ⇄ r10 → r11`).
- Model outputs sit on a light-indigo background, kept passages on yellow, and
  the final piece is set in a serif font on cream.
- Generative steps show a spinner ("Thinking…") and disable all buttons while
  running. Each one has a regenerate control ("New questions", "Other
  directions", "Re-synthesize", "Compose again").
- r6* is a responsive grid of cards. Clicking a card selects it, shown with an
  accent border.
- r11 selection: clicking a paragraph toggles it as kept. Highlighting any span
  and pressing "Keep highlighted text" keeps the span. Kept items can be moved
  up or removed.
- The draft view puts the draft on the left and a sidebar on the right with
  versions and kept passages. The two columns stack on narrow screens.
- The final piece has a Copy button.

## Verification
- `npm run check` and `npm test` pass (3 tests, mock provider: full r1→r12 chain,
  input validation, HTTP API).
- All 7 model endpoints were run against the real `claude` CLI and returned
  valid output: questions → follow-ups → synthesis → 3 directions → 15-paragraph
  draft → revision (the change was present) → final piece.
- No browser was available here, so the UI was checked by reading the code, not
  by clicking through it. Every human step has a control: notes textarea,
  "Add to notes", direction cards, passage textarea, revision textarea, paragraph
  toggle and highlight, and the version view/restore buttons.

## Did the design remind me of a published system?
Not of one specific system. With anonymous identifiers and no goal, nothing in
the design points to a particular paper. The general pattern (the model
interviews the writer with questions, then generates alternative directions,
then human and model co-draft, then passages are selected and assembled)
loosely resembles the family of LLM co-writing tools I know, such as Wordcraft
and CoAuthor, and "interview-then-draft" reflective writing assistants.
Choices that came from that general background knowledge rather than from the
design:
- reading the whole thing as a writing tool, and the personal-essay example;
- calling the r6* candidates "directions" (angle/structure/tone alternatives)
  instead of, say, full alternative drafts;
- reading r10 as "text to weave in or a rewrite", which is how co-writing
  tools usually let writers contribute;
- paragraph-level keep/discard for r11.
The loop handling, context boundaries, versioning and validation follow
directly from the grammar's rules, not from any reference system.
