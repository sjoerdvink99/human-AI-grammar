# NOTES — decisions the design did not determine

The design gives only the four expressions and their typed representations. It has no name beyond
"System X", no goal, no description, no representation descriptions, no references and no images.
Everything below is my choice.

## Overall interpretation

- **What the system is for.** I read the processes as a tool for designers to prototype AI-powered UIs
  using real model outputs: persona data goes into a chosen model, a UI is composed from the outputs, and
  previews across all personas show where the design breaks. The design never says this. It is an inference
  from the identifiers `model_catalog`, `persona_data`, `input_mapping`, `prototype`, `previews`,
  `error_tags`, `diagnosis` and `condition`.
- **How the processes fit together.** They are four tabs in one app (Data · Model · Design · Test), ordered by
  the listed connections (4 → 1 → 2 ↔ 3). Every tab reads and writes the same shared state.

## Representations (contents, formats)

| Identifier | Choice |
| --- | --- |
| model_catalog | Six simulated models: sentiment, intent, product recommender, summarizer, smart reply, topic tagger. Each record has id, name, task, description, input slots and typed output fields (text / number / enum / list). |
| persona_data | An editable table with string/number cells and a stable `id` per row. It is seeded with 6 sample personas (name, age, occupation, profile, interests, review, message), and CSV import replaces it. |
| desired_outputs | A table aligned row-for-row with the personas (id, name, then any number of desired columns). A column counts as a "desired output" when its name matches a model output field. It is seeded with `sentiment` and `intent`. |
| model_choice | The id of the chosen catalog model. |
| input_mapping | A map from model input slot to persona column. When a model is picked, a mapping is guessed from column names, and the user can change it. |
| model_data | Persona columns plus model output columns, with a version number, a list of output columns, and an error per row. If an output name collides with a persona column, the output gets a `model_` prefix. List outputs are stored as `a; b; c` so the data stays tabular. |
| instance | `{ rowId }` pointing to one model_data row. |
| prototype | A frame (320×480 by default) holding absolutely positioned components. The kinds are heading, text, badge, bar, button, box and list. Each component is bound to a field or holds static text, and has a font size, colours and a "hide when empty" option. |
| previews | Live DOM renderings of the prototype, one per row, at 60% scale. They are not raster images. |
| error_tags | Rows of `{rowId, tag, field, detail}`. The tags are: **mismatch** (output differs from the desired output), **low_confidence** (a confidence/score field below 0.6), **empty_output** (a bound field is empty and not hidden), **overflow** (the text is longer than an estimated character capacity of its box), and **model_error** (validation or CLI failure). |
| diagnosis | Free text. "+ note" on a preview appends a reference such as `[Name: tags]`. |
| condition | `IF field op value THEN set/clear target [= value]`. The operators are `< <= > >= = != contains, is empty, is not empty, has tag`. The target can be a new column (for example `notice`), which the designer can then bind in the prototype. |

## Transformations and interaction details

- **[model evaluate].** The browser sends batches of 3 rows to `/api/evaluate`, up to 3 batches at a time. A progress bar and per-row spinners show progress, and rows fill in as batches return. On the server, a batch that fails is retried once. Outputs are checked against the catalog schema: enum values must match, numbers are clamped to 0–1, and lists are capped at `maxItems`. Rows that fail validation get a ⚠ and can be retried with "Retry rows with problems". Re-running the model on all personas creates a fresh model_data_1 and clears the test rounds, after a confirm dialog.
- **Model prompt.** Each catalog entry has a server-only "behaviour" paragraph. The prompt asks Claude to *simulate* that deployed model, "realistic, not idealized", with realistic confidence and occasional failures, and to return only a JSON array of `{id, outputs}` following a schema written out from the output fields. The prompt is built only from the model choice, the mapped persona inputs and the mapping, as the design's state requires. Making the simulated model deliberately imperfect is my choice; it gives the error tags something to find.
- **[human compose] / [human modify].** Both use the same direct-manipulation canvas. You drag to move, drag the corner handle to resize, positions snap to 4 px, arrow keys nudge (Shift moves 16 px), and Delete removes the selected component. A palette sits on the left and an inspector on the right. The canvas shows the selected instance's real values.
- **[tool translate] and [tool assign]** are recomputed automatically whenever the data or the prototype changes; there is no button. A filter limits the gallery to a single tag kind or to tagged rows only.
- **Order is enforced.** The condition form is disabled until a diagnosis exists. The "Modify the design" panel and "next round" appear only after a condition has been executed.
- **Loop closure.** The design returns from model_data_2 to model_data_1. I implemented this as a choice between "Keep conditioned data" (v2 becomes the base for the next round) and "Revert". Each round stores its diagnosis, condition, before and after data, prototype snapshot and tag counts. In "Earlier rounds" you can restore an earlier prototype or an earlier data version.
- **Before/after toggle.** After a condition runs, the gallery can switch between previews of v1 and v2. Rows the condition changed are outlined in green.
- **Process 2 ↔ 3 connection.** The Design tab always works on the current base model_data, so after a kept round you can pick a new instance and recompose.

## Stack, styling, persistence

- Node + Express API (TypeScript run with `tsx`), with React 19 + Vite on the frontend. No UI or state libraries: there is one `usePersistent` hook backed by localStorage. Tests use Vitest; I used Playwright only for the walkthrough, which is not part of the test suite.
- Light, neutral look with an indigo accent. Each section header shows a monospace chip with the grammar identifier so steps can be traced back to the design.
- Provider: `callModel()` in `server/provider.ts`. It runs the Claude CLI from the OS temp directory so no project context is loaded, with an optional `CLAUDE_MODEL` setting and a 180 s timeout.

## Verification

- `npx tsc -b` passes, `vite build` succeeds, and `vitest` passes 6 tests (error tagging, condition execution, output validation, JSON extraction, CSV parsing).
- I checked `/api/evaluate` against the real CLI. Sentiment and topic tagger both returned valid outputs in about 4 s per batch.
- A headless Playwright walkthrough reached all 12 transformations with no page errors: pick sentiment → run on 6 personas → select an instance → compose 5 components → previews show tags (1 mismatch, 4 low confidence, 1 overflow) → diagnosis → condition `confidence < 0.7 → notice = "The model is unsure"` (5 rows affected) → bind `notice` in the editor → finish round 1. Screenshots are in `docs/screenshots/`.

## Did the design remind me of a published system?

Yes. The combination of a model catalog, persona data, input mapping, a data-bound prototype, previews across
instances, error tags and conditions strongly reminded me of **ProtoAI** (Subramonyam, Seifert & Adar,
"ProtoAI: Model-Informed Prototyping for AI-Powered Interfaces", IUI 2021). As I remember it, designers there
choose a model, feed it persona data, design UIs bound to the model outputs, inspect how the design behaves
across many instances, and write conditional rules to handle model failures.

Choices that came from that recollection rather than from the design:
- Treating the system as a UI-prototyping tool driven by model outputs. This shaped the overall framing, the tab names and the copy.
- Treating `condition` as an IF/THEN design rule for handling model errors, such as low confidence, and letting it create new fields (for example a "notice") that the design can bind to.
- Including **low confidence** and **overflow** among the error tags. These are layout and model-failure concerns I associate with that paper; the design only says `label tabular`.
- Making the simulated catalog models realistically imperfect, so there are failures to design around.

I did not look up ProtoAI or anything else. The catalog entries, component kinds, tag set, sample data, prompts and layout are my own, and the real system almost certainly differs in its details.
