# NOTES — decisions the design did not determine

## Stack and libraries
- **Runtime:** Node 20, `node:http`, no npm dependencies. **Frontend:** vanilla ES modules and hand-written CSS, with no framework or build step. I chose this so the app runs right after cloning.
- **Tests:** `node:test` for the deterministic logic (CSV, mapping, validation, batching and retry, error tags, conditions, rendering). A throwaway Playwright script outside the repository was used for the end-to-end walkthrough. It is not a project dependency.
- **Persistence:** browser `localStorage` (one project), plus project export and import as JSON. There is no server-side database.

## Model step (`[model evaluate]`)
- **Provider:** the design says "machine learning model", but no real classifiers were available. Every model in the catalog is simulated by Claude through the local `claude` CLI (`-p --output-format json --json-schema <schema> --tools "" --model haiku`, with `CLAUDECODE` removed and the working directory set to the temp dir). All of this sits behind `callModel()` in `lib/llm.js`.
- **Catalog contents** (not specified): four binary or ternary text classifiers: email spam filter, customer complaint detector, sentiment classifier, and toxic comment moderator. Each one has named inputs, a fixed class set, and a "positive" class used for FP/FN.
- **Outputs:** every model returns the same three columns, `model_prediction`, `model_confidence` (0–1), and `model_explanation` (one sentence). The design mentions "confidence scores, flags, and explanations". Flags are expressed through the prediction class and through calculated condition columns.
- **Prompt:** "You are simulating a deployed machine-learning classifier…". It includes the task, the input descriptions, and the allowed classes, and asks for calibrated confidence (lower for ambiguous, short, sarcastic, or unusual inputs) and a one-sentence cue-based explanation. Examples are sent as JSON lines with an index.
- **Ground truth is never sent to the model.** Only the mapped input columns go into the prompt.
- **Batching and validation:** 10 rows per call, 3 calls in parallel, at most 300 rows per run. Output is validated against the class enum, confidence is clamped (and converted if given as a percentage), and every index must be present. An invalid batch is retried once, then the run fails with a visible error.

## Data formats
- `persona_data` is CSV with a header row, parsed by my own RFC-4180-style parser. Rows get an internal `_id`.
- `input_mapping` = `{ inputs: {modelInput → column}, groundTruth: column, positiveLabel: ground-truth value that means the model's positive class }`. The extra `positiveLabel` lets ground truth use its own vocabulary (e.g. `yes/no` for complaints).
- `model_data` = persona_data columns + model columns + calculated condition columns (`conditionColumns` lists the latter).
- `error_tags` = TP/FP/FN/TN per row. They are derived on demand and never stored, so they always match the current model_data.
- `condition` = `{ name, combinator: all|any, clauses: [{column, op, value}] }`. Operators are `< <= > >= = != contains, not contains, is empty, is not empty, word count <, word count >`. The comparison is numeric when both sides are numbers, otherwise a case-insensitive string comparison. I chose a structured clause builder instead of free-form formulas (no `eval`).
- `prototype` = `{ version, widgets: [{id, type, x, y, w, h, text, column, visibleIf: {column, when} }] }` on a fixed 420×520 frame. Text supports `{{column}}` binding.
- `desired_outputs` = `desired_prediction`, `desired_confidence`, and `desired_explanation` per row, exported as CSV next to the input columns.

## Layout and interaction
- Top tab bar with four modes, one per process, each numbered by process: Data & Model, Design, Preview & Repair, Desired Behavior.
- **Data & Model:** left column with import buttons, model cards, and the mapping form. Right column with the spreadsheet. Model columns are tinted blue, ground truth green, and conditions orange. Input cells are editable and rows can be added.
- **Design:** three columns. The left column holds a data-context filter (all / predicted class / FP / FN / condition true), the example list, the control palette, and the example's column values (click one to bind it). The middle holds the wireframe canvas. The right holds the properties panel and the version list.
  - Ten control types: heading, text, data field, prediction badge, confidence meter, explanation overlay, guidance/warning, button, manual fallback, container box.
  - Drag moves a control on a 4 px grid, and a corner handle resizes it.
  - Controls whose condition is false for the current example are drawn faded rather than hidden, so they stay editable.
  - "Quick start from this example" adds a heading, fields for the mapped inputs, a badge, a confidence meter, and a button. This is a convenience inside `[human compose]`.
- **Preview & Repair:** a count bar (All / Errors / FP / FN / TP / TN / one chip per condition) that also filters the gallery. Below it, a gallery of scaled-down previews, with FP outlined red and FN purple. The side panel holds an enlarged inspector with the model's explanation, the diagnosis textarea, the condition builder with coverage feedback ("flags N of M examples, covering k of e errors"), and the "Revise interface" control.
- **Loop:** "Revise interface →" stores the round (diagnosis, conditions, prototype version, FP/FN counts), saves the prototype as a new version, clears the diagnosis, and jumps to Design. It focuses the context on the newest condition and opens a flagged example. A version selector in Preview renders older wireframes so rounds can be compared, and "Revert to" restores one. Reverting also keeps the current version.
- **Model re-run:** re-applies existing conditions to the new outputs.
- **Styling:** neutral GitHub-like palette, system font, and rounded panels.

## Sample content
- Two bundled CSVs: 20 emails (`true_label` spam/not_spam, including phishing-like legitimate mail and CEO-fraud spam) and 20 product reviews (`needs_followup` yes/no, including sarcasm and very short reviews). Both are meant to produce realistic model failures.

## Not implemented or interpreted
- `[tool translate]` produces HTML renders, not image files. A "preview" is a live, scaled DOM render.
- `[human evaluate]` is captured as free text. Selecting previews only drives the inspector and is not stored as part of the diagnosis.
- Desired outputs (process 4) are a shareable spec. They are not fed back in as a stand-in model, because the design does not say so.

## Did the design remind me of a published system?
Yes. The goal ("model-informed prototyping of AI-powered interfaces") and the steps clearly resemble **ProtoAI** (Subramonyam, Seifert & Adar, "ProtoAI: Model-Informed Prototyping for AI-Powered Interfaces", IUI 2021). As I remember it, ProtoAI lets designers pick a model, load example "persona" data, map columns, run the model, build wireframes from model outputs, preview across data, and add conditional states and data transformations.

Choices influenced by that memory rather than by the design:
- Calling the input table "persona data" in the code comments. The identifier `persona_data` came from the design, but my reading of it as user/persona-like example rows comes from memory.
- Treating `[tool execute]` of a condition as a **calculated spreadsheet column**, then using that column to drive **conditional visibility** of interface controls. The design says "calculated condition" and "conditional guidance". The mechanism of a calculated column bound to widget visibility follows my recollection of ProtoAI.
- Rendering previews as a **gallery of small wireframes, one per data row**.
- Offering a **data-context filter** before choosing the instance in Design.

I did not consult the paper or any external source. The model catalog, samples, operators, layout, widget set, and prompts are my own.
