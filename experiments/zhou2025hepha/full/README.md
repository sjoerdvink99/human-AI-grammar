# System X — image labeling with logic rules

Label an image collection with interpretable logic rules induced from a handful of expert-labeled examples.
A vision model turns each image into visual predicates (objects, attributes, spatial relations); a FOIL learner
induces class rules; you improve them by labeling more images or by editing the rules directly, guided by holdout
accuracy, predicate saliency and recommendations.

## Run

```bash
npm install
npm run demo-data      # optional: synthetic shape scenes in demo/ (needs Python + Pillow)
npm start              # http://localhost:5173
npm test
```

Model steps use the locally installed Claude Code CLI (`claude -p --output-format json`, launched without
`CLAUDECODE` in the environment). No API key is needed. To swap providers, replace `callModel()` in
`server/model.js`.

Walkthrough: **Setup** → “Load demo dataset” → “Extract predicates” → **Label & learn**: select 2 images per class,
press 1/2/3 to label, “Learn rules” → review “★ Suggested”, label, “Update rules” → **Rule editor**: edit, lock or
ban clauses, “Preview: apply & evaluate”.

![Label & learn](docs/screenshots/label-and-learn.png)
![Rule editor](docs/screenshots/rule-editor.png)

## Design → code

The design is in `design.json` (4 processes). Plan: `PLAN.md`. Decisions the design left open: `NOTES.md`.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Prepare image features | `[human specify]` images, holdout + labels, predicate_config, extractor_config | `public/app.js` `renderSetup`; `POST /api/images`, `/api/holdout-labels`, `PUT /api/config` in `server/index.js` |
| 1 | `[model extract]~` → visual_features, holdout_features | `server/extract.js` `extractFeatures` / `validateFeatures` → `server/model.js` `callModel`; `POST /api/extract` |
| 2 Bootstrap | `[human select]` seed_images | gallery selection in `renderLabel` (seed mode, before any rules) |
| 2 | `[human assign]` manual_labels | class buttons / keys 1–9 → `POST /api/labels` |
| 2 | `[tool generate]` rules | `server/foil.js` `induceRules` (FOIL) via `POST /api/learn` |
| 2 | `[tool assign]` auto_labels | `server/labeling.js` `applyRules` |
| 2 | `[tool evaluate]` rule_accuracy | `server/labeling.js` `evaluateAccuracy` (holdout, per class) |
| 2 | `[tool select]` recommended_images | `server/labeling.js` `recommendImages` (uncertainty × diversity) |
| 3 Refine by labeling | `[human select]` images_to_label | gallery filters Suggested / Conflicts / No rule / Rule ≠ manual |
| 3 | `[human assign]` manual_labels_2 | `POST /api/labels` |
| 3 | `[tool generate → assign → evaluate → select]` (loop) | “Update rules” → `POST /api/learn`; each round stored in `state.history` |
| 4 Refine rules directly | `[tool evaluate]` predicate_importance | `server/labeling.js` `predicateImportance`; `POST /api/importance` |
| 4 | `[human modify]` rules_3 | `renderRules` in `public/app.js` (edit, reorder, drag, add, remove, lock, ban, text mode) |
| 4 | `[tool assign]` + `[tool evaluate]` (loop) | “Preview” → `POST /api/rules/preview` (`restat`, `applyRules`, `evaluateAccuracy`) |

The rule language and matcher live in `server/rules.js`.
