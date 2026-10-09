# System X — rule-based image labeling with a vision model

![Screenshot of the rebuilt app](screenshot.webp)

A vision-language model turns every image into a record of user-defined predicates. A few human labels then train symbolic labeling rules over those predicates. The rules label the whole pool, get scored on a labeled holdout set, and point at the images most worth labeling next. The user can debug and edit the rules directly.

## Run

```bash
npm install
npm run sample   # generate the synthetic shapes dataset in sample/
npm start        # http://localhost:3000
npm test
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, started with `CLAUDECODE` removed from the environment). The only provider boundary is `callModel` in `server/model.js`.

## Design → code

The design lives in `design.json`. Each transformation maps to code as follows:

| Process | Transformation | Code |
|---|---|---|
| 1 | `[human specify]` predicate_config + extractor_config | `public/app.js` `renderSetup`, then `PUT /api/config` in `server/index.js` |
| 1 | `[model extract]~` → visual_features, holdout_features | `POST /api/extract` → `server/extract.js` `extractFeatures` → `server/model.js` `callModel`; outputs are checked by `validateValue` |
| 2 | `[human select]` seed_images | `public/app.js` `renderLabel` (click / shift-click on the gallery) |
| 2 | `[human assign]` manual_labels | class buttons or number keys → `POST /api/labels` |
| 2 | `[tool generate]` rules | `POST /api/learn` → `server/rules.js` `learnRules` |
| 2 | `[tool assign]` auto_labels | `server/rules.js` `applyRules` (inside `recompute`) |
| 2 | `[tool evaluate]` rule_accuracy | `server/evaluate.js` `evaluateRules` |
| 2 | `[tool select]` recommended_images | `server/recommend.js` `recommendImages` |
| 3 | `[human select]` images_to_label | the ★ recommended images and the "Select recommended" button in `renderLabel` |
| 3 | `[human assign]` manual_labels_2 → generate/assign/evaluate/select | the same endpoints. "Re-learn rules" closes the round, and every round is stored in `rounds` |
| 4 | `[tool evaluate]` predicate_importance | runs on opening the "Debug rules" tab → `POST /api/importance` → `server/evaluate.js` `predicateImportance` |
| 4 | `[human modify]` rules_3 | `public/app.js` `renderRules`: DSL text editor plus the rule table (toggle, relabel, reorder, delete rule or condition) |
| 4 | `[tool assign]` auto_labels_3 + `[tool evaluate]` | `POST /api/rules/preview`, then `POST /api/rules/accept` (accepting makes them the current rules) |
| – | compare / restore earlier rounds | History tab → `POST /api/rules/restore` |
