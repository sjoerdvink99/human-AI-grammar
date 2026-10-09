# NOTES — decisions the design left open

The design has four processes and nothing else: no goal, description, representation descriptions,
references or images. Everything below is my choice.

## Domain and data
- **What the system is for.** From the identifiers (`overuse_labels`, `monitored_apps`, `app_access`, `intervention`, `other_users_data`), I read it as a coach for smartphone app *overuse*.
- **No real device.** A browser cannot read phone usage, so I built a **simulated phone** with 10 fictional apps in 9 categories, a simulated clock, and a location picker. It also generates a 7-day usage log from a fixed seed, with habitual re-opening of the same app. `tool_1 extract` reads this simulated log.
- **other_users_data**: 600 synthetic labelled rows from 40 "other users". Labels come from a hidden logistic ground truth plus noise (`server/device.js`).
- **Features** (same for training and monitoring): `app_category`, `location`, `hour_of_day`, `is_weekend`, `session_minutes`, `launches_last_hour` (same app), `app_minutes_today` (same app, before this session), `unlocks_today`.
- **Labels** (overuse_labels, feedback, overuse_prediction, retrospective_labels): the binary set `overuse` / `not_overuse`.
- **label_prompt**: one experience-sampling question ("did you use the app more, or for longer, than you meant to?"). It is applied to 12 past sessions, sampled across session lengths.
- **training_data composition**: own rows are tagged `source = "me"`; other rows keep `user_N`. Every version is kept (`training_data_versions`), and so is every model version.
- **overuse_model (formal)**: a JSON logistic scoring model with an intercept, weights on standardised numeric features, per-value categorical weights, and a threshold. Means and standard deviations are computed in code from the training data. The model's weights are clamped to [-4, 4] and its threshold to [0.2, 0.8].
- **feature_importances**: the exact additive contribution of each feature to the log-odds (weight × z-score, or the category weight). This works like SHAP for a linear model.
- **explanations**: the top 3 contributions in the direction of the prediction. Each one is a record with a sentence, the typical value, the mean per label in all data and in the person's own data, and the contribution.
- **intervention**: a break suggestion with three options: close the app (it is then blocked for 15 simulated minutes), 5 more minutes (5-minute snooze), or keep using (20 minutes of quiet).
- **app_access**: `blocked` | `allowed`. When blocked, the phone refuses to open that app until the block expires.
- **feedback → training row**: the person's answer to "Were you overusing?" becomes the label of the current feature vector in `training_data_{n+1}`.
- **app_usage_history** (P4): one summary per app per day (sessions, total minutes, longest session, late-night minutes). It is built from `usage_context_1` only, as the design says, so live sessions are not included.
- **retrospective_labels** are stored and shown but **do not** feed training. The design does not connect them to anything.

## Process triggers and flow
- **P2 trigger.** After each simulated time step, if a monitored app is open, a model exists, the app is not snoozed, and no round is pending, the client calls `/api/p2/check`. There is also a manual **Check now** button.
- **"Not overuse" predictions.** The design always continues to an intervention. I end the round with an "OK" entry instead of interrupting the person.
- **Retraining after each response.** It runs in the background, and the UI polls until it finishes. Monitoring keeps using the previous model until the new one is ready.
- **Re-running P1.** It resets labels, models, rounds and history.
- **P3** runs inside the intervention sheet. "Why?" toggles the details under that explanation, and the details are cached on the round.

## Model steps and prompts
- **Provider.** Both model steps (`train`, `assign`) go through `callModel()` in `server/model.js`. The default runs the Claude Code CLI (`claude -p --output-format json`, prompt on stdin, `CLAUDECODE` removed, cwd set to the temp dir). `MODEL_PROVIDER=local` swaps in a gradient-descent logistic regression for tests and offline use.
- **Train prompt** (`server/prompts.js`). It contains the model form, standardisation statistics, per-label means, overuse rates per category, and a CSV of training rows: all of the person's rows plus a sample of other users' rows, about 400 in total. It asks Claude to weight the person's rows more heavily and to return JSON weights. In the live test this took about 30 s. Claude said in its notes that it set the weights by hand, without running code.
- **Assign prompt.** It contains the formal model JSON and the current features, and asks for `{label, probability}`. The output is checked: the label must be in the allowed set and the probability is clamped to [0, 1]. One call takes about 7 s.
- **Limitation.** Using an LLM to "train" and "apply" a logistic model is imprecise; it does the arithmetic approximately. The brief required it. The explanations (tool_3) are computed exactly from the formal model, so they can differ slightly from the probability Claude reports.

## Stack, layout, styling
- **Stack.** Node 20 with no dependencies: a `node:http` server, a vanilla ES-module front end with template-string rendering, state in a JSON file, and tests with `node --test`. There is no TypeScript, so `npm run check` only checks syntax.
- **Layout.** A top bar with the tabs **1 · Setup**, **2 · Monitor**, **History** and **Model**, plus a Reset button.
  - Setup: three cards (a/b/c): app chips, session labelling cards, and train.
  - Monitor: a phone mock-up (home screen with app tiles, monitored dot, lock overlay, app screen with a session timer) on the left. On the right are the status, a log of every round, and recent sessions. The intervention is a bottom sheet over the phone.
  - Model: a diverging bar chart of the weights, the raw JSON, and version tables with a row viewer.
  - History: a table with a total-minutes mini-bar and Overused / Fine buttons.
- **Styling.** Light neutral theme with an indigo accent. Red means overuse and green means fine. Each app category has its own colour.

## Did the design remind me of a published system?
Yes. As a whole (ESM-style self-labelling of overuse, other users' data to make up for few personal
labels, a classifier on contextual phone features, feature-importance explanations turned into
sentences, an intervention, feedback that retrains the model, and a "why?" detail view), it reminded me of
**research on explainable, ML-based smartphone overuse interventions**. I think this is work from
HCI/ubicomp groups in Korea around 2022–2023 that studied how explanations of an overuse prediction
affect people's responses to an intervention. It is also close to earlier app-lockout systems
(lockout timers, snooze or continue). I do not remember the exact title or authors, and I did not look them up.

Choices that came from that background knowledge rather than from the design:
- reading the domain as smartphone overuse at all, and the "more than you meant to" self-report wording;
- the contextual features (time of day, weekend, location, launches in the past hour, minutes today, unlocks);
- SHAP-style additive feature contributions as `feature_importances`, rendered as one sentence per feature;
- the intervention as a lockout with a timer and snooze / continue options;
- asking "were you really overusing?" as feedback at intervention time and using it as a new training label.

The simulated phone, the formal JSON logistic model, the use of Claude for training and assignment, and the UI
layout are my own choices, made for this experiment.
