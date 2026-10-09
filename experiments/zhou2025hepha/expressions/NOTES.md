# NOTES — decisions the design did not determine

The design gives only four expressions. It has no goal, no description, no representation descriptions, no references and no images. Everything below was my choice.

## Interpretation
- **What the system is for.** I read it as an image-labeling tool. A vision model extracts predicates, and symbolic rules learned from a few labels then label the pool, with an active-learning loop and a rule-debugging mode.
- **predicate_config**: a list of predicates, each with `{name, type: boolean | count | category, question, options}`. The `question` is what the model is asked.
- **extractor_config**: `{batchSize, concurrency, model, extraInstructions}`.
- **visual_features / holdout_features**: one flat record per image, `predicate → value`, kept in a single `features` map keyed by image id. A value that fails validation is stored as `null` and shown as a red "?".
- **holdout_images + holdout_labels**: the user uploads them per class. The class set is defined in the Setup tab. The design has no step that produces classes, so I treated them as part of the starting dataset.
- **rules (formal)**: a decision list in a small DSL (`IF a >= 2 AND b = true THEN cls`, `ELSE cls`, `#` disables a rule). The first matching rule wins, and an image no rule matches gets no label (abstains).
- **[tool generate]**: a CART decision tree (gini, max depth 4 by default, adjustable), flattened into one rule per leaf. Sibling leaves with the same label are merged and redundant thresholds are simplified. I picked a decision tree as the deterministic rule learner.
- **[tool assign]**: rules are applied to the pool only. Holdout images are used only for evaluation.
- **rule_accuracy**: for each rule, the holdout images it fires on, how many it gets right, and its precision. It also counts pool hits and training agreement. Overall figures are holdout accuracy (abstaining counts as wrong), coverage, precision when covered, pool coverage, and a confusion matrix.
- **recommended_images (selection record)**: `{imageId, score, reasons[]}`, top 8. The score adds up three signals: no rule covers the image, the firing rule is weak (low holdout precision, untested, or learned from a single example), and the image is unlike any labeled image (distance in feature space). Each reason is shown next to the image.
- **predicate_importance**: two numbers per predicate. Ablation is the holdout-accuracy drop when every condition on that predicate is removed from the rules. Info gain is the information gain of the predicate's raw values about the holdout labels. I also show how many rules use each predicate.
- **Process triggers.** Process 1 runs on the "Extract" button. Processes 2 and 3 share the Label tab: the first "Learn rules" is process 2, and each later "Re-learn rules" closes one round of process 3. The loop stops whenever the user stops. Process 4 starts with `[tool evaluate]` when the user opens the "Debug rules" tab. "Preview" runs the assign and evaluate steps without committing. "Accept" commits the edited rules, which is the loop back to `rules_1`.
- **Keeping versions.** Every learned, edited or restored rule set is stored as a round, with its labels snapshot, rule text and holdout metrics. The History tab charts the rounds and can restore one. Restoring is an extra convenience to support comparing and reverting; it adds no step to the design.
- Process 4 does not show `manual_labels` in its state, but labels are kept. If the user re-learns afterwards (process 3), their manual rule edits are replaced, and the old ones remain in History.

## Model
- Provider: the local Claude Code CLI, `claude -p <prompt> --output-format json --allowedTools Read --add-dir <image dir>`, with `CLAUDECODE` removed from the environment. Images reach the model as file paths that it opens with the Read tool. Everything goes through `callModel` in `server/model.js`.
- Extraction prompt (`buildExtractPrompt`): it lists each predicate with its type and question, adds any extra instructions and the image file names, and asks for JSON only: `{"results":[{"image", "values":{…}}]}`. The reply is pulled out of any surrounding text or code fences, and each value is checked against its type and options (`validateValue`).
- Images are sent in batches (default 4 per call) with 3 calls in parallel. Progress is polled every 1.5 s. Extraction can either fill in missing values or redo everything.

## Stack, data, UI
- Node 20 + Express 4 + multer, with a vanilla-JS single-page frontend and no build step. The rule DSL module (`server/rules.js`) is shared with the browser.
- Persistence: `data/project.json` plus `data/images/`, a single project. Tests use `node:test`. The type check is only `node --check`, since there is no TypeScript.
- Sample data: `scripts/make-sample.js` draws synthetic PNGs of coloured shapes with a tiny built-in rasterizer and PNG encoder. The classes are stop (contains a red circle), go (two or more green shapes) and other. It produces 40 pool images, a holdout of 6 per class, and 7 default predicates.
- Layout: four tabs (Setup & extract, Label & learn, Debug rules, History). The Label tab has a gallery grid with a right-hand panel showing metrics, a compact rule list, the recommendations with their reasons, and the features of the clicked image. A filled chip is the user's label, an outlined chip is the rules' label with the rule number, and a dashed orange border with ★ marks a recommendation. Selection is click or shift/⌘-click, and number keys apply a class.
- Rule editing works two ways: a text editor, or a table where you can toggle, relabel, move up, delete a rule, or remove one condition chip. Table edits rewrite the text and preview automatically. "+ rule" next to a predicate inserts a rule template.
- Styling: neutral light theme, one accent blue, a fixed class palette.

## Verification
- `npm test`: 5 tests pass (DSL round-trip and validation, learner, evaluation, importance, recommendation, output validation).
- End-to-end run on the sample data with the real CLI: all 58 images were extracted with no errors. Round 1 from 6 seed labels scored 67% holdout accuracy. After labeling recommended images, round 2 reached 100% with the rules `has_red_circle` / `num_green >= 2`. Importance, preview, accept and restore were all exercised.
- Every tab was driven in headless Chromium with no console errors.

## Resemblance to published systems
Yes. The design reminded me of **"Rapid Image Labeling via Neuro-Symbolic Learning"** (Wang et al., KDD 2023). In that system, vision models extract semantic predicates, inductive logic programming learns labeling rules from a few labels, the rules are checked on a small validation set, and active learning picks the next images to label. Its sequence of steps (extract features → seed labels → generate rules → assign → evaluate → recommend → loop, plus rule debugging with predicate importance) fits this design closely. More loosely it is also in the family of Snorkel and data programming, with labeling functions as rules. I am fairly but not fully sure of the exact paper.

Choices that came from that knowledge rather than from the design:
- Reading the whole system as image labeling through *predicates* extracted by a vision model, and calling the extracted fields "predicates" (the name `predicate_config` hinted at it, but the semantics came from memory).
- Treating `rules` as logic-style rules over predicates (a first-match decision list), and putting rule precision on the holdout set at the centre of the display.
- Framing `[tool select] → recommended_images` as active learning that targets uncovered images and weak rules.
- Measuring predicate importance through its effect on the rules' accuracy (ablation).

My implementation differs from what I remember of that paper. I use a decision-tree learner instead of ILP, a general vision-language model answering user-written questions instead of task-specific CV models, and a synthetic shapes dataset.
