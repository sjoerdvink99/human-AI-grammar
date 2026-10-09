# System X — app-overuse detection, explanation and intervention

![Screenshot of the rebuilt app](screenshot.webp)

A runnable web app built from `design.json` (the Human-AI grammar design). The person picks the apps to
monitor and labels some of their past sessions. Those labels are combined with other users' data to
train an overuse model. The model then watches live use on a simulated phone. When it detects
overuse, it shows an explained intervention, and the person's feedback becomes new training data for
retraining.

```bash
npm start            # http://localhost:3000, model steps go through the Claude Code CLI
npm run start:local  # same, with the offline logistic-regression provider
npm test             # node --test, using the local provider
npm run check        # syntax check of all sources
```

Requirements: Node ≥ 20. For the default provider, `claude` must be on PATH and logged in.
Environment: `PORT`, `MODEL_PROVIDER` (`claude` | `local`), `CLAUDE_MODEL`, `CLAUDE_TIMEOUT_MS`, `STATE_FILE`.
State is saved in `data/state.json`. The **Reset** button starts over.

**How to use it:** In **1 · Setup**, pick apps, label the 12 sessions, and click **Train model**. In **2 · Monitor**,
open a monitored app on the phone and press **+15 min** a few times. A check runs on its own, and when overuse is
detected a sheet appears. Use **Why?** on an explanation, answer *Were you overusing?*, then choose an action.
The model retrains in the background. **History** shows daily summaries you can label afterwards. **Model**
shows the weights and every version of the training data and model.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 Setup | `[human select]` available_apps → monitored_apps | `public/app.js` `viewSetup` (app chips) → `server/processes.js` `p1Select` |
| | `[tool_1 extract]` → usage_context | `server/tools.js` `tool1ExtractUsageContext` |
| | `[tool_2 extract]` → training_features | `tools.js` `tool2ExtractFeatures` |
| | `[tool_4 execute]` → label_prompt | `tools.js` `tool4LabelPrompt` |
| | `[human assign]` → overuse_labels | session cards in `viewSetup` → `p1Label` |
| | `[tool_2 compose]` → training_data | `tools.js` `tool2Compose` via `p1Compose` |
| | `[model train]` → overuse_model | `processes.js` `modelTrain` → `server/model.js` `callModel('train')`, prompt in `server/prompts.js` |
| 2 Monitor | `[tool_1 extract]` → current_context | `tools.js` `tool1ExtractCurrentContext` (in `p2Check`) |
| | `[tool_2 extract]` → current_features | `tool2ExtractFeatures` |
| | `[model assign]` → overuse_prediction | `processes.js` `modelAssign` → `callModel('assign')` |
| | `[tool_3 evaluate]` → feature_importances | `tools.js` `tool3Evaluate` |
| | `[tool_3 translate]` → explanations | `tools.js` `tool3Translate` |
| | `[tool_4 execute]` → intervention | `tools.js` `tool4Intervention` |
| | `[human assign]` → feedback | intervention sheet "Were you overusing?" → `p2Feedback` |
| | `[human specify]` → user_response | sheet actions + note → `p2Respond` |
| | `[tool_4 execute]` → app_access | `tools.js` `tool4ExecuteResponse` |
| | `[tool_2 compose]` → training_data_2 | `tool2Compose` in `p2Respond` (each version is kept) |
| | `[model train]` → back to monitoring | `startTraining` (background) → new model version |
| 3 Why? | `[human select]` → detail_request | "Why?" button in the sheet → `p3Detail` |
| | `[tool_4 extract]` → explanation_details | `tools.js` `tool4ExplanationDetails` |
| 4 History | `[tool_4 extract]` → app_usage_history | `tools.js` `tool4AppUsageHistory` via `p4Extract` |
| | `[human assign]` → retrospective_labels | History table buttons → `p4Label` |

Every model step goes through `callModel(task, input)` in `server/model.js`. The `claude` provider runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment and the prompt on stdin.
The model's output is checked in `validateModel` and `modelAssign` before it is used.
