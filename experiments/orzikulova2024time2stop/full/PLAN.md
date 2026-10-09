# Plan — System X (personalized smartphone-overuse intervention)

The design has no references and no images. The target is an Android system; this is a **web application**, so the
smartphone is simulated in the browser: a phone mock-up with a home screen of installed apps, a simulated clock
(adjustable speed), and simulated phone state (location, battery, Wi-Fi). Everything the design's tools do runs against
that simulated phone.

## Stack (empty repo → proposed minimal stack, default taken)

- One npm package, TypeScript everywhere.
- `server/` — Node + Express (run with `tsx`), JSON-file persistence in `server/data/`.
- `web/` — React + Vite, plain CSS.
- `shared/` — types and the feature definitions shared by both.
- Tests: Vitest for the deterministic tools (feature extraction, composition/weighting, attribution, explanations).
- Model provider: **Claude Code CLI** (`claude -p --output-format json`, `CLAUDECODE` removed from env) behind one
  function `callModel()` in `server/model/provider.ts`. A deterministic local logistic-regression provider is also
  included (`MODEL_PROVIDER=local`) so the provider can be swapped and tests run offline.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| available_apps | `AppInfo[]` | simulated installed apps (name, category, colour) | `shared/apps.ts` |
| other_users_data | `LabeledRow[]` | synthetic labelled feature rows from 6 other users (seeded) | `server/tools/otherUsers.ts` → `server/data/other_users_data.json` |
| monitored_apps | `string[]` | app ids chosen by the user | `server/store.ts` (`state.monitoredApps`) |
| usage_context | `UsageSession[]` + `ContextSample[]` | sensed sessions & context over time | `state.usageContext` |
| training_features | `FeatureRow[]` | features at each label prompt | `server/tools/features.ts` |
| label_prompt | `LabelPrompt` | in-the-moment “Is this overuse?” overlay | `web/src/phone/LabelPromptOverlay.tsx` |
| overuse_labels | `OveruseLabel[]` | yes/no labels (source = in_moment) | `state.labels` |
| training_data | `TrainingData` | combined rows with weights (own > others, recent > old) | `server/tools/compose.ts` |
| overuse_model | `OveruseModel` | formal classifier spec: standardized-logistic weights, intercept, threshold, version | `state.models` |
| current_context | `ContextRecord` | context sensed at launch / every 5 sim-min | `web/src/sensing.ts` → server |
| current_features | `FeatureVector` | features from current context + usage log | `server/tools/features.ts` |
| overuse_prediction | `{label, probability}` | classifier judgment | `server/model/classifier.ts` |
| feature_importances | `Record<feature, number>` | per-feature logit contributions | `server/tools/explain.ts` |
| explanations | `Explanation[]` | short reasons per feature category (top contributors) | `server/tools/explain.ts` |
| intervention | `Intervention` | overlay: 12-digit typing task + explanations | `web/src/phone/InterventionOverlay.tsx` |
| feedback | `'agree' \| 'disagree'` | optional agreement with the judgment | intervention record |
| user_response | `'leave' \| 'continue'` | user’s choice | intervention record |
| app_access | `'exited' \| 'continued'` | resulting access | intervention record / phone state |
| detail_request | category id | tap on “See more” for an explanation | `InterventionOverlay` state |
| explanation_details | `string[]` | lower-level feature descriptions behind a category | `Explanation.details` |
| app_usage_history | `UsageSession[]` | past sessions list | `web/src/phone/GuardApp.tsx` (History tab) |
| retrospective_labels | `OveruseLabel[]` (source = retrospective) | labels added after the fact | `state.labels` |

## Transformations

| process | step | code |
| --- | --- | --- |
| 1 | human select (monitored apps) | `GuardApp` → Apps tab, `POST /api/monitored-apps` |
| 1 | tool_1 extract (sensing) | `web/src/sensing.ts` `senseContext()` + `POST /api/events` → `server/tools/sensing.ts` |
| 1 | tool_2 extract (features) | `server/tools/features.ts` `extractFeatures()` |
| 1 | tool_4 execute (label prompt) | `server/routes` `/api/check` in labeling phase → `LabelPromptOverlay` |
| 1 | human assign (labels) | `LabelPromptOverlay` Yes/No → `POST /api/labels` |
| 1 | tool_2 compose | `server/tools/compose.ts` `composeTrainingData()` (own weight ×4) |
| 1 | model train | `server/model/classifier.ts` `trainModel()` → `callModel()` |
| 2 | tool_1 extract | `senseContext()` at launch and every 5 sim-min |
| 2 | tool_2 extract | `extractFeatures()` |
| 2 | model assign | `classifier.ts` `classify()` → `callModel()` |
| 2 | tool_3 evaluate | `explain.ts` `featureImportances()` |
| 2 | tool_3 translate | `explain.ts` `buildExplanations()` |
| 2 | tool_4 execute (overlay) | `InterventionOverlay` |
| 2 | human assign (feedback) | Agree / Disagree buttons |
| 2 | human specify (leave/continue) | “Leave app” / type 12 digits → “Continue” |
| 2 | tool_4 execute (access) | phone returns home or continues app; `POST /api/interventions/:id/response` |
| 2 | tool_2 compose | `composeTrainingData()` with recency weighting |
| 2 | model train (nightly → loop) | `server/scheduler.ts` on sim-clock crossing 03:00 |
| 3 | human select (see more) | “See more” on an explanation |
| 3 | tool_4 extract | reveal `Explanation.details` |
| 4 | tool_4 extract | `GET /api/history` → History tab |
| 4 | human assign | Overuse / Not overuse buttons per past session → `POST /api/labels` (source retrospective) |

## Open choices and defaults taken

- Phone: simulated in the browser; sim clock default speed 30× (5 sim-min = 10 s); speed adjustable.
- Labeling phase → training: auto-train once 10 own labels exist; “Train now” enabled from 4 labels.
- Label prompts in labeling phase use the same trigger as interventions (launch + every 5 sim-min of monitored use).
- Nightly retrain at sim 03:00 when new feedback/labels exist; plus a simulation-panel button to jump to night.
- Retrospective labels feed the next retrain (the design gives the labels no downstream step; they are training labels).
- Persistence: JSON file; reset button in the simulation panel.
- Layout: phone on the left, simulation & model inspector panel on the right.
