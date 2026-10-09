# System X — Overuse Guard (web simulation)

![Screenshot of the rebuilt app](screenshot.webp)

A runnable web implementation of the design in `design.json`: a personalised classifier detects possible
smartphone overuse and interrupts monitored apps with a 12-digit typing task and model explanations; user feedback
retrains the classifier nightly. The Android phone is simulated in the browser (home screen, simulated clock, location,
battery, Wi-Fi), with a side panel for simulation controls and model inspection.

## Run

```bash
npm install
npm run dev          # server on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from the environment).
Environment variables:

| var | default | meaning |
| --- | --- | --- |
| `MODEL_PROVIDER` | `claude` | `claude` or `local` (deterministic weighted logistic regression, no CLI) |
| `CLAUDE_MODEL` | CLI default | passed as `--model` |
| `LABELS_NEEDED` | 10 | own labels collected before the first model trains automatically |
| `MIN_LABELS_TO_TRAIN` | 4 | minimum labels for “Train now” |
| `DATA_DIR` | `server/data` | where `state.json` and `other_users_data.json` live |

Checks: `npm run typecheck`, `npm test`, `npm run build`.

### Walkthrough

1. Open **Overuse Guard** on the phone → Apps → tick the apps to monitor → Save. (Process 1)
2. Open a monitored app; at launch and every 5 simulated minutes you are asked “Are you overusing …?”. Answer Yes/No.
   Use **+1 hour** in the side panel to spread usage. After 10 labels (or **Train now** from 4) the model trains.
3. Keep using monitored apps. Each check classifies the moment; on “overuse” the intervention overlay appears with the
   reasons, optional Agree/Disagree, a 12-digit typing task to continue, and **Leave**. (Process 2)
4. Tap **See more** on a reason to see the lower-level feature descriptions. (Process 3)
5. Overuse Guard → History lists past sessions; mark missed overuse after the fact. (Process 4)
6. **Skip to 03:01** triggers the nightly retrain; the side panel shows each model version and the weight changes.

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[human select]` available_apps → monitored_apps | `web/src/phone/GuardApp.tsx` `AppsTab`; `server/pipeline.ts` `setMonitoredApps` |
| 1 | `[tool_1 extract]` → usage_context | `web/src/sensing.ts` `senseContext`; `server/pipeline.ts` `sense`, `endSession` |
| 1 | `[tool_2 extract]` → training_features | `server/tools/features.ts` `extractFeatures` (called in `check`) |
| 1 | `[tool_4 execute]` → label_prompt | `server/pipeline.ts` `check` (labeling phase); `web/src/phone/LabelPromptOverlay.tsx` |
| 1 | `[human assign]` → overuse_labels | `LabelPromptOverlay`; `server/pipeline.ts` `answerLabelPrompt` |
| 1 | `[tool_2 compose]` → training_data | `server/tools/compose.ts` `composeTrainingData` (own ×4); `server/tools/otherUsers.ts` |
| 1 | `[model train]` → overuse_model | `server/model/classifier.ts` `trainModel` → `server/model/provider.ts` `callModel` |
| 2 | `[tool_1 extract]` → current_context | `web/src/App.tsx` `runCheck` (launch + every 5 sim-min) → `senseContext` |
| 2 | `[tool_2 extract]` → current_features | `extractFeatures` |
| 2 | `[model assign]` → overuse_prediction | `classifier.ts` `classify` → `callModel` |
| 2 | `[tool_3 evaluate]` → feature_importances | `server/tools/explain.ts` `featureImportances` |
| 2 | `[tool_3 translate]` → explanations | `explain.ts` `buildExplanations` |
| 2 | `[tool_4 execute]` → intervention | `server/pipeline.ts` `runIntervention`; `web/src/phone/InterventionOverlay.tsx` |
| 2 | `[human assign]` → feedback | Agree / Disagree in `InterventionOverlay` |
| 2 | `[human specify]` → user_response | Leave / typing task + Continue in `InterventionOverlay` |
| 2 | `[tool_4 execute]` → app_access | `pipeline.ts` `respondToIntervention`; `App.tsx` `finishIntervention` |
| 2 | `[tool_2 compose]` → training_data_2 | feedback stored as a label in `respondToIntervention`; composed with recency weights in `startTraining` |
| 2 | `[model train]` (loop) | `pipeline.ts` `advanceClock` → `startTraining('nightly retrain')` at sim 03:00 |
| 3 | `[human select]` → detail_request | “See more” in `InterventionOverlay` |
| 3 | `[tool_4 extract]` → explanation_details | `Explanation.details` built in `buildExplanations`, revealed in the overlay |
| 4 | `[tool_4 extract]` → app_usage_history | `pipeline.ts` `appUsageHistory`; `GuardApp.tsx` `HistoryTab` |
| 4 | `[human assign]` → retrospective_labels | `HistoryTab` buttons; `pipeline.ts` `addRetrospectiveLabel` |

Screenshots of a walkthrough are in `docs/screenshots/`.
