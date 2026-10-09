# Plan — System X (rule-based image labeling)

Design: `design.json` (4 processes, no references, no images).
Stack (empty repo → minimal): Node 20 + Express backend, vanilla ES-module frontend (no build step), `node:test` for tests.
Model steps go through one function, `callModel()` in `server/model.js`, which shells out to `claude -p --output-format json`
with `CLAUDECODE` removed from the environment.

## Representations

| Identifier | Type (role medium) | Contents | File |
| --- | --- | --- | --- |
| images | artifact visual* | unlabeled pool images `{id, filename, url}` | `server/store.js` (`state.images`) |
| holdout_images | artifact visual* | holdout images | `state.holdoutImages` |
| holdout_labels | label categorical* | `{imageId: className}` ground truth | `state.holdoutLabels` |
| predicate_config | instruction record | `{classes, objectTypes, attributes, relations, sceneAttributes}` | `state.predicateConfig` |
| extractor_config | instruction record | `{model, batchSize, concurrency, extractAttributes, extractRelations, extractScene, notes}` | `state.extractorConfig` |
| visual_features | artifact record* | `{objects:[{id,type,attributes}], relations:[{subject,predicate,object}], scene:[…]}` per image, validated against predicate_config | `state.visualFeatures` |
| holdout_features | artifact record* | same, for holdout images | `state.holdoutFeatures` |
| seed_images | selection visual* | ids selected in the gallery before any rules exist | `public/app.js` (`ui.selection`, mode "seed") |
| images_to_label | selection visual* | ids selected for review/labeling after rules exist | `ui.selection`, mode "refine" |
| manual_labels | label categorical* | `{imageId: className}` assigned by the user | `state.manualLabels` |
| rules | artifact formal* | per class: list of Horn clauses over predicates, `house :- triangle(X), square(Y), above(X, Y).`, with `locked` flag, plus banned clause signatures | `state.rules`, DSL in `server/rules.js` |
| auto_labels | label categorical* | `{imageId: className|null}` from applying rules | `state.autoLabels` |
| rule_accuracy | evaluation numeric* | per class recall/precision/support on holdout + overall | `state.ruleAccuracy` |
| recommended_images | selection record* | `{imageId, score, reason}` | `state.recommendedImages` |
| predicate_importance | evaluation numeric* | per clause literal ablation saliency + per class ranked predicate palette | `state.predicateImportance` |

Versions (`manual_labels_2`, `rules_2`, `rules_3`, …) are kept as entries in `state.history` (each round stores rules, accuracy, label count) so rounds can be compared and reverted.

## Transformations

| Process | Step | Function / component | File |
| --- | --- | --- | --- |
| 1 | human specify | Setup view: upload pool + holdout, holdout labels (CSV or per image), predicate + extractor forms | `public/app.js` `renderSetup` |
| 1 | model extract ~ | `extractFeatures()` → `callModel()` batches of images, JSON schema, vocabulary validation | `server/extract.js`, `server/model.js` |
| 2 | human select | gallery click/shift-click (seed mode) | `renderWorkspace` |
| 2 | human assign | class buttons apply label to selection | `POST /api/labels` |
| 2 | tool generate | `induceRules()` FOIL | `server/foil.js` |
| 2 | tool assign | `applyRules()` | `server/labeling.js` |
| 2 | tool evaluate | `evaluateAccuracy()` on holdout | `server/labeling.js` |
| 2 | tool select | `recommendImages()` uncertainty × diversity | `server/labeling.js` |
| 3 | human select | gallery with filters Recommended / Conflicts / No rule / class | `renderWorkspace` |
| 3 | human assign | same label buttons → manual_labels_2 | `POST /api/labels` |
| 3 | tool generate→assign→evaluate→select | "Update rules" runs the same chain, new history round (loop) | `POST /api/learn` |
| 4 | tool evaluate | `predicateImportance()` | `server/labeling.js` |
| 4 | human modify | Rule editor: edit/reorder/add/remove literals and clauses, lock, ban, text mode | `renderRules` |
| 4 | tool assign + evaluate | "Preview" applies edited rules, updates accuracy with deltas, new round (loop) | `POST /api/rules/preview` |

## Open choices and defaults taken
- Vision model: Claude (haiku default, selectable) via CLI, reading image files with the Read tool, batched.
- Persistence: single project in `data/project.json`, uploaded files in `data/files/`.
- Layout: three tabs (Setup · Label & learn · Rule editor).
- Demo data: synthetic shape scenes (`scripts/make_demo.py`), classes house / target / tower.
