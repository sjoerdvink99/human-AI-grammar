# PLAN — System X

The design has no goal, description, representations, references or images. These are my readings of the four processes:

1. **Extract**: the user brings an unlabeled image pool (`images`) and a labeled holdout set (`holdout_images` + `holdout_labels`). They specify which visual predicates a vision-language model should extract (`predicate_config`) and how to run the extraction (`extractor_config`). The model turns every image into a feature record (`visual_features`, `holdout_features`).
2. **Bootstrap rules**: the user picks a few seed images and labels them by hand. A deterministic learner induces symbolic labeling rules over the predicates (`rules`). The rules label the whole pool (`auto_labels`), get scored on the holdout (`rule_accuracy`), and the tool recommends the most useful images to label next (`recommended_images`).
3. **Active-labeling loop**: the user labels images, starting with the recommended ones. Rules are re-learned, applied, scored, and new recommendations come back. This repeats until the user stops, and every round is kept for comparison.
4. **Rule debugging**: the tool computes how important each predicate is. The user edits the rules directly. The edited rules are re-applied and re-scored, then accepted as the current rules (the loop back to `rules_1`).

The stack is Node 20 + Express, serving a single-page vanilla JS frontend with no build step. Project state is stored as JSON in `data/`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| images | `Image[]` {id, file, name} | unlabeled pool | server/store.js |
| holdout_images | `Image[]` | labeled evaluation images | server/store.js |
| holdout_labels | `{[imageId]: className}` | ground-truth class from a fixed class set | server/store.js |
| predicate_config | record {predicates:[{name,type: boolean\|count\|category, question, options?}]} | what to extract | public/app.js (form), server/store.js |
| extractor_config | record {batchSize, concurrency, model, extraInstructions} | how to run the model | same |
| visual_features / holdout_features | `{[imageId]: {[predicate]: value}}` | validated model output | server/extract.js |
| seed_images / images_to_label | selection: list of image ids | gallery selection | public/app.js |
| manual_labels | `{[imageId]: className}` (versioned per round) | human labels | server/store.js |
| rules | `Rule[]` decision list in a small DSL: `IF p >= 2 AND q = true THEN cls` | formal artifact | server/rules.js |
| auto_labels | `{[imageId]: {label, ruleIndex}}` | labels from the rules | server/rules.js |
| rule_accuracy | per rule {coverage, correct, precision} + overall accuracy/coverage on the holdout | evaluation | server/evaluate.js |
| recommended_images | `{imageId, score, reason}[]` | selection record | server/recommend.js |
| predicate_importance | `{predicate, importance, usedInRules}[]` | evaluation numeric | server/evaluate.js |

## Transformations

| process | actor op | code |
|---|---|---|
| 1 | human specify | Setup tab: predicate and extractor forms (`public/app.js` renderSetup) → `PUT /api/config` |
| 1 | model extract ~ | `server/extract.js` extractFeatures → `server/model.js` callModel (claude -p); validated per predicate |
| 2 | human select | Label tab: click thumbnails to pick seed images |
| 2 | human assign | class buttons apply a label to the selected images → `POST /api/labels` |
| 2/3 | tool generate | `server/rules.js` learnRules (CART tree → decision list) |
| 2/3 | tool assign | `server/rules.js` applyRules |
| 2/3 | tool evaluate | `server/evaluate.js` evaluateRules |
| 2/3 | tool select | `server/recommend.js` recommendImages |
| 3 | human select / assign | same Label tab, with recommended images highlighted and a "select recommended" button; a "Learn rules" button closes the round |
| 4 | tool evaluate | `server/evaluate.js` predicateImportance |
| 4 | human modify | Rules tab: editable DSL text area plus per-rule enable toggles |
| 4 | tool assign + tool evaluate | `POST /api/rules/preview` then `POST /api/rules/accept` |

## Open choices (defaults taken)

- Model provider: the local `claude -p --output-format json` CLI, reached only through `callModel` in `server/model.js`.
- Persistence: one JSON file at `data/project.json`, with images stored in `data/images/`.
- Sample data: a generated synthetic shapes dataset (PNG), so the app can be tried without uploading anything.
- Layout: four tabs that follow the processes (Setup & Extract, Label, Rules, History).
