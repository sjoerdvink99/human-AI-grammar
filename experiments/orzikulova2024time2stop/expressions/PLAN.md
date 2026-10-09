# PLAN — System X (app-overuse detection, explanation and intervention)

The design has no goal, description, representation descriptions, references or images. From the
identifiers, it is a system that learns when a person is *overusing* phone apps. The person labels
their own sessions. Other users' labelled data is added, a model is trained, live usage is monitored,
explained interventions are shown, and the person's feedback is used to retrain the model. There is no
real phone in a web app, so a **simulated phone** (an app launcher with a simulated clock) creates
the device usage log. `tool_1 extract` reads that log.

## Stack (repository was empty)

- Node 20, no runtime dependencies: `node:http` server, a vanilla-JS single page in `public/`, and state persisted to `data/state.json`.
- Model steps go through one function, `callModel()` in `server/model.js`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Set `MODEL_PROVIDER=local` to swap in a deterministic logistic-regression provider, which is used for offline tests.
- Tests: `node --test`.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| available_apps | `string[]` (language*) | apps installed on the simulated phone | server/device.js |
| other_users_data | rows (tabular) | synthetic labelled sessions from 40 other users (feature columns + `label`) | server/device.js `otherUsersData()` |
| monitored_apps | `string[]` selection | apps the person chooses to monitor | state.monitored_apps |
| usage_context | rows (tabular) | the person's past 7 days of sessions on monitored apps (app, start, minutes, location, …) | server/tools.js `tool1ExtractUsageContext` |
| training_features | rows (tabular) | one feature vector per session (see FEATURES) | server/tools.js `tool2ExtractFeatures` |
| label_prompt | text | an experience-sampling question shown for each session to label | server/tools.js `tool4LabelPrompt` |
| overuse_labels | `('overuse'\|'not_overuse')[]` | the person's labels for the prompted sessions | state.overuse_labels |
| training_data (versions) | rows (tabular) | own labelled rows + other users' rows; every version is kept | state.training_data_versions |
| overuse_model (versions) | JSON DSL (formal) | logistic scoring model: intercept, standardised numeric weights, categorical weights, threshold | server/processes.js `modelTrain` |
| current_context | record | the live session on the simulated phone | tools.js `tool1ExtractCurrentContext` |
| current_features | record | feature vector for the live session | tools.js `tool2ExtractFeatures` |
| overuse_prediction | `'overuse'\|'not_overuse'` + probability | model output | processes.js `modelAssign` |
| feature_importances | `{feature: number}` | signed contribution of each feature (weight × z-score) | tools.js `tool3Evaluate` |
| explanations | record[] | `{feature, value, contribution, direction, text}`, top 3 | tools.js `tool3Translate` |
| intervention | record | `{app, message, kind, options}` | tools.js `tool4Intervention` |
| feedback | `'overuse'\|'not_overuse'` | the person's own label for this moment ("was I really overusing?") | UI |
| user_response | record | `{action: close_app\|snooze_5\|continue, note}` | UI |
| app_access | `'blocked'\|'allowed'` | resulting access state of the app | tools.js `tool4ExecuteResponse` |
| detail_request | category: which explanation feature | the "Why?" click | UI |
| explanation_details | text[] | facts about that feature: your history, other users, model weight | tools.js `tool4ExplanationDetails` |
| app_usage_history | record[] | per-app, per-day summaries | tools.js `tool4AppUsageHistory` |
| retrospective_labels | categorical[] | the person's labels for each day summary | state.retrospective_labels |

FEATURES: `app_category` (cat), `location` (cat), `hour_of_day`, `is_weekend`, `session_minutes`, `launches_last_hour`, `app_minutes_today`, `unlocks_today`.

## Transformations

| process | step | implementation |
|---|---|---|
| P1 Setup | human select | "Setup" tab: checkboxes over available_apps |
| | tool_1 extract | `tool1ExtractUsageContext` |
| | tool_2 extract | `tool2ExtractFeatures` |
| | tool_4 execute | `tool4LabelPrompt` (picks 12 sessions and phrases the question) |
| | human assign | labelling cards with Overuse / Not overuse buttons |
| | tool_2 compose | `tool2Compose` |
| | model train | `modelTrain` → `callModel('train')` |
| P2 Monitor | tool_1 extract | `tool1ExtractCurrentContext` (triggered after each simulated clock step while a monitored app is open, or by "Check now") |
| | tool_2 extract | `tool2ExtractFeatures` |
| | model assign | `modelAssign` → `callModel('assign')` |
| | tool_3 evaluate | `tool3Evaluate` |
| | tool_3 translate | `tool3Translate` |
| | tool_4 execute | `tool4Intervention` (only when prediction = overuse; otherwise the round ends with an "OK" status) |
| | human assign | intervention overlay: "Was this overuse? Yes / No" |
| | human specify | overlay: Close app / 5 more min / Keep using + optional note |
| | tool_4 execute | `tool4ExecuteResponse` → app_access |
| | tool_2 compose | `tool2Compose` → training_data_{n+1} |
| | model train | `modelTrain` → new model version; loop back to monitoring |
| P3 Why? | human select | "Why?" on an explanation in the overlay |
| | tool_4 extract | `tool4ExplanationDetails` |
| P4 History | tool_4 extract | `tool4AppUsageHistory` |
| | human assign | "History" tab: label each day summary |

## Open choices (defaults taken)

- Provider: Claude Code CLI. Persistence: JSON file. Layout: a top bar with four tabs (Setup, Monitor, History, Model), and on the Monitor tab a phone simulator on the left with the monitor log on the right.
- Retrospective labels (P4) are stored and shown, but they are **not** added to training data, because the design does not connect them.
