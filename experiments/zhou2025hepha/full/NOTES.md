# NOTES — decisions the design did not determine

## Stack and infrastructure
- **Stack:** Node 20 + Express 5 backend, and a frontend in plain ES modules with no build step. Tests use `node:test`. Express is the only runtime dependency. There is no TypeScript, so the "type check" is `node --check` (`npm run check`).
- **Model provider:** every model step goes through `callModel()` in `server/model.js`. It runs `claude -p … --output-format json --json-schema … --model <alias>` with `CLAUDECODE` removed from the environment. It reads `structured_output`, and if that is missing it falls back to the first JSON object in `result`.
- **The "pre-trained vision model":** Claude (haiku by default; sonnet or opus can be picked) looks at the images through the CLI's `Read` tool. Only `Read` is enabled, and the working directory is `data/files`. The extractor-config form offers model, images per call (4), parallel calls (3), switches for attributes, relations and scene attributes, and free-text extra instructions.
- **Persistence:** one project, stored in `data/project.json`. Uploaded images go to `data/files/{pool,holdout}/`. Image ids are `pool/<file>` and `holdout/<file>`.
- **Uploads:** the browser sends base64 JSON in chunks of 20 files, so no multipart library is needed. Holdout labels come from a `filename,label` CSV or from a dropdown under each holdout thumbnail.
- **Progress:** extraction runs as a background job. The client polls `/api/state` every 1.2 s and shows a progress bar. Results appear one by one (a green dot on each thumbnail). Failed images are listed, and "Extract predicates (missing)" retries only those. Each batch is retried once automatically.

## Data formats
- **predicate_config:** `{classes, objectTypes, attributes, relations, sceneAttributes}`. Each term is `{name, description}` and is entered as `name: description`, one per line. Object types and attributes are unary predicates, relations are binary, and scene attributes take no arguments.
- **Classes:** there is a comma-separated field. Classes found in the holdout or manual labels are added to it automatically.
- **visual_features:** `{objects:[{id,type,attributes[]}], relations:[{subject,predicate,object}], scene[]}`.
- **Enforcing the vocabulary:** the "task-specific predicates" are enforced in `validateFeatures`, not only in the prompt. Terms outside the vocabulary are dropped, a trailing plural "s" is tolerated, and relations pointing at objects that don't exist are removed.
- **Rule language (rules):** Prolog-like Horn clauses, e.g. `house :- triangle(X), square(Y), above(X, Y).`
  - `not` is negation as failure, and `_` is an anonymous variable.
  - Different variables must bind different objects (all-different semantics), so `circle(X), circle(Y)` means "two circles".
  - `@locked` marks a locked clause in text mode.
  - Parsing checks every predicate, its arity, and the class in the head.
- **auto_labels:** `{label|null, confidence, ruleId, firing[]}` for each image.
- **rule_accuracy:** for each class: support, correct, recall (shown as "accuracy"), predicted and precision. Overall: accuracy and coverage. It also includes the holdout predictions.
- **recommended_images:** `{imageId, score, reason}`.
- **predicate_importance:** `{literals: {clauseId: [saliency per literal]}, palette: {class: [{pred, literal, gain, freqInClass}]}}`.

## Algorithms (the tools)
- **FOIL:**
  - Covering is done per class, one-vs-rest, using the manual labels.
  - Gain is computed at the example level: `p1·(log2(p1/(p1+n1)) − log2(p0/(p0+n0)))`. It does not count variable bindings.
  - Limits: at most 5 literals and 4 variables per clause, and at most 6 clauses per class. A clause is accepted only if its precision is at least 0.7.
  - A clause must start with a positive literal. I added this after the first runs produced rules like `tower :- not orange(_), not square(_)`.
  - Ties go to positive literals and to literals that add fewer new variables.
- **Lock:** locked clauses are kept unchanged when rules are re-learned, and the positives they already cover are removed before learning the rest.
- **Ban:** a banned clause is stored as a canonical signature (variables renamed, literals sorted). If FOIL produces a banned clause, the last literal is forbidden at that prefix and the clause is grown again (up to 25 retries).
- **Applying rules:** an image gets the class of the firing clause with the highest Laplace precision `(p+1)/(p+n+2)` on the manual labels. On a tie, rule order wins, which is why reordering clauses matters. If no clause fires, the label is "?".
- **Recommendation:** looks only at images without a manual label.
  - Uncertainty is 1.0 when classes conflict, 0.9 when no rule fires, and 1 − confidence otherwise.
  - Diversity is picked greedily: score × (0.4 + 0.6 × the smallest Jaccard distance to already-labeled and already-picked images). The feature set includes types, attribute:type pairs, type-relation-type triples and scene facts.
  - k = 6.
- **Predicate importance ("saliency"):**
  - For each literal: the clause's F1 with the literal minus its F1 without it. It is computed on manual labels and holdout labels together.
  - The per-class palette ranks single predicates by information gain (this class vs the rest) over the same labeled data.
  - Using the holdout set here means the human sees statistics derived from the holdout. That is consistent with the accuracy shown, but the holdout is no longer strictly unseen.
- **Previewing edited rules:** clause stats are recomputed on the manual labels (`restat`). The preview commits the edited rules as a new version (the loop back to the start state). Earlier versions stay in "Rounds" and can be reverted.
- **Recommendations after a preview:** a preview does **not** recompute recommendations, because process 4's states do not include recommended_images. The next "Update rules" does.

## Interaction and layout
- **Tabs:** three tabs, one per mode: *Setup & features* (process 1), *Label & learn* (processes 2 and 3), *Rule editor* (process 4).
- **Seed vs refine:** processes 2 and 3 share one gallery.
  - Before any rules exist, the left panel reads "Bootstrap: label seed examples" and the selection counts as seed_images.
  - After that it reads "Refine by labeling" and the selection counts as images_to_label.
  - The button says "Learn rules" the first time and "Update rules" afterwards.
- **Selection:** click toggles an image, shift-click selects a range, Esc clears. Keys 1–9 (or the class buttons) assign a class. Double-click opens a detail dialog with the extracted predicates and the rules of the classes that fire.
- **Badges on each card:** a solid "✎ class" for manual labels, an outlined "⚙ class" for rule labels, "⚠" for a conflict, "★ suggested" with the reason, and a red "≠" when the rules disagree with the manual label.
- **Gallery filters:** All, Suggested, Conflicts, No rule, Rule ≠ manual, Labeled, Unlabeled, and rule: &lt;class&gt;.
- **Accuracy display:** bars per class plus overall, with the change from the previous round in green or red. "Rounds" lists each version and has a revert button.
- **Rule editor (block editor):**
  - Each literal is a chip with a negation toggle, a predicate dropdown grouped by kind, variable dropdowns, and buttons to move left/right or delete.
  - Literals can be dragged onto another clause.
  - Each clause has ▲/▼, lock, ban and delete. Each class has "+ clause".
  - A saliency bar sits on each literal (green helps, red hurts). It is hidden while there are unsaved edits.
  - The right sidebar holds the ranked predicate palette (click to add to the focused clause) and the list of banned clauses with an unban button.
  - A "text mode" switch shows the rules as an editable text area. Edits there are parsed and validated on Preview.
- **Styling:** light, neutral theme with one blue accent and eight fixed class colors. Rules are syntax-highlighted in monospace.
- **Demo data:** `scripts/make_demo.py` generates synthetic shape scenes: house = triangle above square, target = circle inside square, tower = circle above circle, plus random distractor shapes. It makes 36 pool images and 15 holdout images. It also writes a demo vocabulary that the user can edit. `demo/pool_answer_key.csv` is used only for my own testing; the app never reads it.

## Model prompt (process 1)
The prompt is built in `server/extract.js` `buildPrompt`. It:
- tells Claude it is the visual predicate extractor and lists the image paths to `Read`;
- lists the allowed object types, attributes, relations and scene attributes, each with its description;
- asks for object ids unique within each image;
- adds the user's extra instructions;
- says to describe, not classify.

Output must follow a JSON schema passed to `--json-schema`.

## Verification
- `npm test` passes all 5 tests. They cover parsing, matching, FOIL with lock and ban, evaluation, recommendation, importance, and feature validation.
- A live run on the demo extracted predicates for all 51 images with haiku through the CLI, with no errors. With 2 seeds per class, holdout accuracy was 73%. After one round of labeling the suggested images it was 100%.
- A Playwright walkthrough reached every view and action (label, update rules, detail dialog, rule editor, add a predicate from the palette, preview) with no console errors. Screenshots are in `docs/screenshots/`.

## Did the design remind me of a published system?
Yes. The description (expert-labeled seeds → visual predicates from a pre-trained vision model → FOIL rule induction → refinement by correcting labels or editing rules in a visual rule editor, with lock/ban, accuracy statistics and recommendations) strongly resembles **Rapid** from "Rapid Image Labeling via Neuro-Symbolic Learning" (Wang et al., KDD 2023, Tianyi Zhang's group at Purdue). I am not certain of the exact title or authors.

Almost everything specific here (FOIL, lock and ban, saliency, holdout accuracy, informative and diverse recommendations) is stated in the design itself. Choices that may have been shaped by my memory of that line of work rather than by the design:
- treating visual predicates as object-detection labels plus pairwise spatial relations, written as first-order literals with variables over objects (the design only says "e.g. objects and spatial relations");
- the clause-and-literal "chip" layout of the rule editor;
- showing per-class accuracy next to each class's rules.

Choices I made on my own, not from that paper as far as I know:
- using Claude as the vision model (required by the experiment);
- the synthetic shape dataset;
- Laplace-precision conflict resolution;
- F1-ablation saliency;
- the uncertainty × Jaccard-diversity recommender;
- the text mode;
- version history with revert.
