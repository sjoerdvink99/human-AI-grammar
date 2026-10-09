# Implementation notes: decisions the design did not determine

The design (`design.json`) gives the processes, the actors (supervised classifier; sensing tool; feature/model
pipeline; feature-attribution method; labeling/intervention overlay), the representations, and the triggers
(app launch + every five minutes; nightly retraining; recent data weighted higher; own data weighted higher than other
participants'). It has no references and no images. Everything below is my choice.

## Platform and stack
- **Simulated phone instead of Android.** The brief asks for a web application, so a browser phone mock-up stands in for
  the device: home screen with 14 fictional/generic apps, the system's own app (“Overuse Guard”), a status bar, and a
  Home button. Sensing (tool_1) reads a simulated clock and simulated sensors (location, battery, Wi-Fi) plus the app
  sessions the user opens in the mock-up.
- **Simulated clock** starting at 19:30 today, default speed 30× (5 sim-minutes ≈ 10 s), options 1–120×, plus “+1 hour”
  and “Skip to 03:01” buttons so the five-minute checks and nightly retraining can be seen in a session.
- Stack: TypeScript; Express 5 server run with `tsx`; React 19 + Vite; plain CSS; Vitest. No UI or ML libraries.
- Persistence: one JSON file (`server/data/state.json`); a “Reset everything” control.
- Layout: phone on the left; a side panel on the right with simulation controls, a model inspector, a list of
  interventions, and an event log. The side panel is a researcher/demo view, not part of the design.

## Model steps (no API key)
- Every model step goes through one function, `callModel()` in `server/model/provider.ts`. The default provider spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment, the prompt on stdin, cwd = OS temp
  dir, and a 180 s timeout. It reads the `result` field. `MODEL_PROVIDER=local` swaps in a deterministic weighted
  L2-regularised logistic regression (600 gradient steps) so the app and tests also run without the CLI.
- The design's “model” is a supervised classifier, not a generative model (no `~` anywhere). To keep the model's
  formal artifact inspectable and to make tool_3's attribution well defined, **overuse_model is a logistic model on
  standardised features** (intercept, 13 weights, per-feature mean/std, decision threshold, one-sentence rationale).
  - `[model train]` prompt: the full weighted training data as CSV (all own rows; other users' rows sampled down to a
    total of 360, with weights scaled so the total weight is unchanged) plus feature means/stds. Claude is asked to fit a
    weighted logistic regression, keep |w| ≤ 4, favour the person's own labels, pick a threshold in [0.3, 0.8], and return
    JSON only. In testing Claude said openly that it *estimated* the weights by reasoning rather than optimising; that is
    a real limitation of using an LLM as the trainer (see the rationale shown in the side panel).
  - `[model assign]` prompt: the model spec plus the current feature values only. Claude applies the formula and
    returns `{label, probability}`.
  - Validation: the output must be a JSON object with every weight finite (clamped to ±4, intercept to ±8, threshold to
    [0.3, 0.8]); for assign, the probability must be in [0, 1], the label one of `overuse | not_overuse`, and the label
    must agree with the threshold. Each call is retried once, then the error is shown in the UI/log.
- Feature attribution (tool_3 evaluate) is exact linear attribution relative to the training mean:
  `w_f · (x_f − mean_f) / std_f` (the same as linear SHAP). It is deterministic code, not a model call.

## Data formats and features
- 13 numeric features (in `shared/features.ts`): minutes in session, minutes on the app today, total screen minutes today,
  launches of this app in the last hour, all app launches in the last hour, minutes since last use (capped at 1440),
  late night (22–06), weekday working hours (9–18), weekend, at home, battery %, on Wi-Fi, entertainment app
  (social/video/game).
- Feature categories used to group explanations: usage intensity, usage frequency, time of day, place & phone state, app
  type. These categories are what the design calls the “displayed feature categories” in process 3.
- **other_users_data** is synthetic: 6 users × 120 rows generated from a seeded hidden logistic rule with noise and a
  per-user late-night bias, written to `server/data/other_users_data.json` on first run.
- **training_data weighting**: other users' rows weigh 1; own rows weigh 4 × a recency factor with a 7-day half-life
  (never below 0.25).
- Labels: one store for in-the-moment labels, feedback-derived labels, and retrospective labels (tagged by source).
  Feedback is turned into a label: agree means the prediction was right, disagree flips it. Leaving the intervention
  without feedback adds no label (the design makes feedback optional; I did not infer labels from leave/continue).
- **Retrospective labels feed the next retrain.** The design ends process 4 at the labels; using them for training is my
  reading of “add missed overuse labels”. A new retrospective label replaces an earlier retrospective label on the same
  session.

## Interaction details
- Learning phase: once monitored apps are saved, every launch of a monitored app and every 5 sim-minutes of use show a
  bottom-sheet prompt “Right now, are you overusing X?” with **Yes, overuse / No / Not now**. Only one prompt per session
  is open at a time. The first model trains automatically at 10 labels; “Train now” becomes available at 4.
- Intervention phase: the check runs in the background (a “checking…” indicator in the status bar) while the app is
  open. On “overuse” a full-screen overlay shows “Pause for a moment”, the probability, up to 3 reason cards (categories
  with positive total contribution, sorted, each with a contribution bar and a template sentence from its strongest
  feature), optional **Agree / Disagree** toggles, the 12 random digits grouped 4-4-4, and an input that blocks paste.
  **Continue** is enabled only when the digits match; **Leave X** is always available and returns to the home screen.
  A “not overuse” result shows nothing to the user. Checks are skipped while an overlay is open or a check is pending.
- Process 3: “See more” on a reason card expands the per-feature descriptions in that category (value + whether it
  raises or lowers the estimate, with the contribution); “See less” collapses it.
- Process 4: Overuse Guard → History lists up to 200 finished sessions (newest first) with existing labels and
  **Overuse / Not overuse** buttons.
- Nightly retrain: when the simulated clock crosses 03:00 and there are labels newer than the last training. Training
  runs in the background; the previous model stays active until the new one is ready. All model versions are kept and
  the inspector shows each weight's change from the previous version.
- Typing-task digits, explanation templates, copy text, colours (green for the system, orange for “raises overuse”,
  blue for “lowers”) are mine.

## Steps not in the design
- None were added to the processes. Extra controls outside the processes: the simulation panel (clock, sensors, reset),
  the “Train now” button (an earlier manual trigger for the same `[tool_2 compose] → [model train]` step), the
  “Not now” option on the label prompt (dismissing adds no label), and the model inspector.

## Verification
- `npm run typecheck`, `npm test` (6 tests on feature extraction, composition/weighting, attribution/explanations, and
  model-output validation) and `npm run build` pass.
- With the Claude provider, an API walkthrough reached every step: 6 in-the-moment labels → automatic training (≈14 s)
  → a check on Instagram classified as overuse with explanations → disagree + continue → a retrospective label → the
  sim clock passing 03:00 triggered retrain v2.
- With the local provider, a headless-browser walkthrough of the UI went through setup, labelling, intervention (See
  more, Agree, typing task, Continue), history labelling, and the nightly retrain, with no console errors
  (screenshots in `docs/screenshots/`).

## Did the design remind me of a published system?
Yes, though only partly at first. While writing these notes I recognised the combination (personalised overuse
classifier, interruption with a typing task, feature-based explanations, agree/disagree feedback, nightly retraining
with other participants' data) as most likely **Time2Stop** (Orzikulova et al., CHI 2024, “Time2Stop: Adaptive and
Explainable Human-AI Loop for Smartphone Overuse Intervention”, KAIST). I did not look it up and I don't remember its
details: its feature set, explanation wording, UI layout, or exact weighting scheme.

Choices that may come from that knowledge rather than from the design:
- Calling the system's app an “intervention overlay” with reasons above the typing task, and grouping explanation
  sentences by feature category, is consistent with what I vaguely remember, but the design text also implies it.
- One app in the simulated phone has the internal id `kakaotalk` (shown as “Chat”), a Korean messenger, which probably
  reflects a background association with a Korean study. It does not affect behaviour.
- Everything else (the logistic-model spec, the 13 features and 5 categories, weights ×4 and a 7-day half-life,
  thresholds, the simulated phone, the side-panel inspector, prompts, and copy) came from the design and my own defaults,
  not from that paper.
