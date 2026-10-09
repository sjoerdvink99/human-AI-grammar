# NOTES — decisions the design did not determine

The design gave only expressions: no goal, no system or process descriptions, no representation descriptions,
no references, no images, and opaque identifiers (`r1`…`r27`). Almost everything about *what* the system is
for was therefore my choice.

## Domain and meaning of the representations
- **Domain:** a writing assistant for short structured prose (essays, posts, stories). I inferred this from the
  structure: an instruction record, then a composed language prompt that yields an artifact record, then many span-level
  rewrite, critique and labelling loops over that record.
- r1 instruction record = writing brief `{topic, genre, audience, tone, length, keyPoints}` (all free-text strings).
- r2 = brief suggestions, each tied to one brief field (`{field, text}`). The design says `language*`, so each item is text; the field tag is extra metadata I added.
- r3 = optional free-text "request"; r4 = composed prompt, shown read-only in a collapsible box.
- r5 artifact record = `{title, paragraphs: [{id, text}]}`; paragraph ids `p1…pn` are assigned on the server.
- r6/r9/r13 selection record = `{paragraphId, start, end, text}`, one span inside one paragraph (spans cannot cross paragraphs). The ¶ button selects a whole paragraph.
- r7/r11 = 4 drop-in replacements for the span. r8/r12 = the chosen text, edited before applying.
- r14 = rubric scores 1–5 on clarity, coherence, concision and engagement. I picked the rubric.
- r15 = raw critique remarks. r16 = the same remarks turned by model_2 into prioritised, actionable advice. I read `[model_2 modify]` from r15 to r16 as "refine critiques"; r15 stays visible in a collapsed section.
- r17 = 3 full-paragraph revisions of the selected paragraph `{paragraphId, text, rationale}`.
- r19 = 3–7 theme labels (short noun phrases), stored with ids so renames keep their assignments.
- r20 = `{paragraphId, labelId, strength 0–1}`. Pairs below 0.2 are dropped, and ids are checked against the actual labels and paragraphs.
- r21 = a paragraphs × themes heat-matrix in SVG, using one blue hue for strength, with hover tooltips and click-to-select. `tool_2 translate` builds the matrix data; React draws it.
- r22/r25 = the selected theme's name. r23 = paragraph revisions that strengthen that theme. r26 = per-paragraph `{score 1–5, comment, suggestion}` for that theme.
- r24/r27: choosing a candidate opens an editable box. For r27 the box holds the current paragraph text and the evaluation's suggestion is shown beside it, so the writer makes the edit themselves.

## Model roles and prompts
- **model_1 = "writer"** (default `sonnet`) handles drafting, theme labels and assignment, and revisions.
- **model_2 = "editor"** (default `haiku`) handles brief suggestions, span rewrites, critique and critique refinement.
- Each role has its own appended system prompt (in `server/model.ts`), and each operation has one prompt (in `server/operations.ts`). Every prompt asks for a fixed JSON shape.
- Each prompt only includes representations from the state before its step. Exception: P10 and P11 send only the selected label's assignments (r20 filtered by r22/r25), not every label's.
- Output handling: JSON is pulled out of the reply (code fences and stray prose are tolerated) and checked with zod. On a validation failure the call is retried once with the error message added. Paragraph and label ids are then filtered against the real document.
- `[model_1 assign]` has no `~`. The CLI cannot set temperature, so "not generative" only shows up as a classification-style prompt plus strict filtering of the output.
- Provider: the `claude` CLI is spawned with `-p --output-format json --model … --append-system-prompt … --tools ""`, with `CLAUDECODE` removed from the environment and `/tmp` as the working directory. The only provider code is `complete()`.

## Triggers and flow (the design had no process descriptions)
- P1 runs on the "Suggest improvements" / "Suggest again" button. Editing the brief closes the loop, and earlier suggestion rounds are kept under a "Earlier rounds" disclosure.
- P2 runs on "Generate draft". Generating again creates a new document version rather than overwriting.
- P6 runs both model steps automatically after one click (evaluate, then refine), because no human step sits between them. P7 starts with a separate button.
- P8 runs all three steps after one click on "Find themes". "Re-assign" runs only the assign and translate steps on the current labels. That reuses part of P8 and is not a new step.
- After P9, renamed labels keep their assignments and deleted labels drop theirs. New labels stay empty until Re-assign. When the document has changed since the last assignment, a warning says the map is stale.
- Every `[human modify]` of r5 makes a new version (r5_1, r5_2, …). Undo/Redo and a version dropdown sit in the header. Making a new version after undoing discards the redo branch.

## UI, stack and other choices
- Layout has three columns: the brief and request on the left (320px); the document in the centre, a serif "paper" card; and tool tabs on the right (400px): Rewrite (P4/P5), Critique (P6/P7) and Themes (P8–P11).
- The current selection is highlighted in yellow. When the Themes tab is active and a theme is selected, paragraphs get a left bar whose intensity matches the assignment strength.
- Loading spinners carry role-specific messages, and errors are shown inline. Candidate lists have "Regenerate"/"again" buttons. Nothing touches the document until the user clicks Apply, Replace or Save.
- Stack: React 18 + Vite + TypeScript, Express + tsx, zod for validation, Vitest for tests. Plain CSS with no UI library.
- Persistence: `localStorage` (brief, suggestion rounds, request, document history, labels, assignments). There is no server database.
- Representation ids are shown as small grey tags in the UI so they can be traced to the design.

## Verification
- `tsc --noEmit` is clean, the Vite build succeeds, and Vitest passes 4/4.
- Every API endpoint (P1, P2, P4–P8, P10, P11) was called against the real CLI with a sample brief, and each returned valid, schema-checked output.
- The dev proxy was checked.
- The UI was **not** driven in a real browser; no browser automation was available in this run. P3, P9 and the human select/modify steps are client-only code that type-checks and builds but was not clicked through.

## Did the design remind me of a published system?
Partly. Several published LLM writing tools have a similar shape:
- **VISAR**, an argumentative-writing assistant with visual planning. It is the closest overall match.
- **Wordcraft** and similar story tools, for "select text → rewrite / rewrite with instruction".
- Tools that turn an LLM critique into actionable feedback.
- Tools that extract themes or aspects from a draft and visualise how each paragraph covers them.

I did not identify one specific system with confidence, and the opaque identifiers gave no topic. Choices that came from that general knowledge rather than from the design:
- reading the whole system as a **writing assistant**, with r1 as a writing brief and r5 as a paragraph document;
- reading r19/r20/r21 as **themes assigned to paragraphs and shown as a coverage map**;
- reading `[model_2 modify]` on critiques as **turning critique into actionable advice**;
- the rubric dimensions in r14.

The layout, prompts, schemas and libraries are my own defaults and are not modelled on any particular paper.
