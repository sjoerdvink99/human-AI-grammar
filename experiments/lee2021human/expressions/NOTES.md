# NOTES — decisions the design did not determine

The design gives four processes as expressions only. It has an empty goal, no description, no
process descriptions, no representation descriptions, no references and no images. Everything
below was my choice.

## Domain and content

| Open point | Choice |
| --- | --- |
| What the system is for | Upper-limb rehabilitation exercise assessment (e.g. after stroke). I inferred this from `affected_motion`/`unaffected_motion`, `exercise_video`, `therapist_assessment`, `quality_predictions` |
| Exercises | Two: forward reach (shoulder flexion) and lateral raise (shoulder abduction) |
| Quality dimensions (fields of `quality_predictions`, `therapist_assessment`, `training_annotations`) | `range_of_motion`, `smoothness`, `compensation`, each `normal` / `impaired` |
| Motion format (`*_motion`, `training_motions`) | Kinect-style 3D trajectories of 9 upper-body joints at 30 fps; CSV columns `t, <joint>_x/_y/_z` |
| Data source | No dataset ships with the design. I wrote a deterministic synthetic generator (`server/src/tools/synthetic.ts`) for a 30-session training set and 5 demo patients. Latent impairment parameters drive the motion and the labels, with 4% label noise. CSV upload is supported too |
| Features (`affected_features`, `unaffected_features`) | 9 kinematic features: max arm elevation, elbow angle at peak, max hand height, max trunk tilt, shoulder hiking, velocity peaks, log dimensionless jerk, movement time, path ratio |
| `training_features` | One row per session: 9 affected-arm values (`a_…`) and 9 affected − unaffected differences (`d_…`), with column mean/std |
| `assessment_model` (numeric) | Logistic scorer per dimension: bias plus weights over the 18 z-scored columns, with the normalisation stats |
| `assessment_rules` (formal) | A small line-based DSL I designed (`rule <name> <dim> when affected.<f> (<|>) <n> [* unaffected.<f>] [weight w]`, `off` prefix to disable). Seven default rules. Soft firing degree is a sigmoid of the margin past the threshold |
| `rule_scores` | 1 − weighted mean firing degree per dimension; `null` if the dimension has no active rule |
| `hybrid_scores` (`tool_3 compose`) | 0.5·ML + 0.5·rules, falling back to ML alone when no rule is active. α is fixed in code, not user-configurable, because the design has no configure step |
| `quality_predictions` (`tool_3 assign`) | `normal` if hybrid P(normal) ≥ 0.5, with confidence = |p − 0.5|·2 |
| `feature_feedback` (instruction record) | `{feature, dimension, action: disable | enable | set_threshold | set_weight, operator, threshold, relative, weight, comment}` |
| `tool_2 modify` | Deterministic: disables/enables matching rules, sets weight, or changes the threshold. Adds a new rule if none uses that feature for that dimension. Every change creates a new global rules version |
| `therapist_assessment` | Per-dimension label (normal/impaired/unset) plus free-text notes |
| `exercise_video` | Optional uploaded video file. When there is none, a skeleton replay of both arms rendered from the joint data stands in |

## Model steps

The user's instruction says every model step calls the Claude Code CLI. So the three model steps,
including `[model train]`, are LLM calls through `callModel()` in
`server/src/model/provider.ts`. That function spawns
`claude -p --output-format json --tools "" --system-prompt …`, removes `CLAUDECODE` from the
environment, runs in the OS temp dir, and passes the prompt on stdin. It parses the `result`
field and extracts JSON, from a fenced block if there is one.

- **model train**: the prompt holds the z-scored training table and the labels. It asks for a sparse logistic model per dimension as JSON. Weights are clamped to ±10, missing weights become 0, and training accuracy is then computed in code and shown. A conventional fitted classifier would be the obvious replacement; it fits behind the same `modelTrain` signature.
- **model select**: the prompt has the model weights, the rules, and this patient's feature table (affected, unaffected, difference, z-values). It asks for 3–6 `{feature, dimension, reason}` items. Feature names are checked against the fixed feature set (the categorical constraint), and invalid or duplicate items are dropped.
- **model evaluate**: the prompt has the model, the rules (as context), the features, the salient features and the video note. It asks for P(normal) per dimension. Values are checked as numbers and clamped to [0, 1], and percentages are rescaled. I deliberately did **not** precompute the logit for the model.
- The video is in the state before select and evaluate, but the CLI call is text-only. The prompt therefore only says whether a video exists. It is not sent to the model.
- None of the design's steps is marked `~`. I still treat model output as untrusted and validate it. Results are committed directly, with no review gate, because the design has no human step between the model and the tools.
- Model steps run as background jobs. The UI polls them and shows which design step is running.

## Process wiring

- Process 1 → 2: *Run assessment* is disabled until a model is trained.
- Processes 3 and 4 run inside the analysis view of process 2: the therapist form, the clickable feature chart and the feedback panel.
- Process 4's loop: the new round re-runs execute → compose → assign → translate with the **stored** `ml_scores_1`, so there is no model call and it finishes instantly. All rounds are kept and shown in a *Rounds* table with changed labels highlighted. All rules versions, with diffs, are in the *Rules history* tab.
- Process 4 → 2 (through `assessment_rules`): rules are global, so later assessments use the newest version. If an analysis was made under older rules, a banner offers *Re-assess*. I did not add an automatic re-score without the model steps, because that would be a step the design doesn't have.
- Process 3 stores the therapist's labels and shows agreement or disagreement next to each prediction. The design does not feed them back anywhere, so neither does the app.

## Stack, layout, styling

- Node 20 + Express 5 + `tsx`; React 18 + Vite + TypeScript; Multer for uploads; Vitest for tests. Charts are hand-written SVG/CSS and the skeleton is drawn on a canvas, with no chart library.
- Persistence is one JSON file (`server/data/store.json`), with uploads in `server/data/uploads/`.
- Layout: top tabs (Train model / Assess patients / Rules history). The Assess page has a session list on the left with mini prediction badges. The analysis view is a grid:
  - video/skeleton next to the quality-assessment panel, with the therapist form at the bottom of that panel
  - the feature chart next to a sticky feedback panel
  - the rules (syntax-highlighted, with per-rule firing %) next to the rounds table
- Styling: light, neutral cards. Orange is the affected arm and blue the unaffected arm; green is normal and red is impaired. Small mono tags name the design identifier each panel shows, so the design stays traceable.
- Score bars show hybrid P(normal) as a fill, with markers for the ML score (◆) and the rule score (▲) and a 0.5 threshold line. The feature chart puts salient features first (★ with the model's reason as a tooltip) and draws rule thresholds as dashed lines, red when the rule fires.
- The feedback form pre-fills from the matching rule and previews whether a new threshold would fire for this patient.

## Verification

- `npm run typecheck`, `npm run build` and `npm test` (10 tests over extraction, the rule DSL, modify, compose/assign, CSV and JSON parsing) all pass.
- `scripts/e2e-walkthrough.mjs` ran all four processes in a headless browser against the real CLI. Train took ≈24 s, select ≈10 s and evaluate ≈9 s. The therapist assessment saved, and feedback created rules v2 and round 1. Screenshots are in `docs/screenshots/`.

## Did the design remind me of a published system?

Yes. The combination reminded me strongly of **Min Hun Lee et al.'s work on human-AI
collaborative stroke rehabilitation assessment** (CHI 2020/2021, "Co-design and evaluation of
an intelligent decision support system for stroke rehabilitation assessment" and related
papers). That work uses:

- Kinect joint data of the affected and unaffected side
- a hybrid of a machine-learning model and rule-based assessment
- salient features shown to the therapist
- feature-level feedback from therapists that updates the model
- therapist assessment alongside the system's predictions

I did not look it up. These choices came from that recollection rather than from the design:

- **The stroke-rehabilitation domain.** The identifiers alone (affected/unaffected motion, therapist assessment) could fit other rehabilitation settings, but I settled on it quickly because of that system.
- **The three quality dimensions** range of motion, smoothness and compensation (trunk/shoulder). I recall that work assessing similar movement components. Normal/impaired labels are my simplification.
- **Kinect-style joint trajectories** as the motion format, and **affected − unaffected difference features**.
- **Reading `[model select]` as "identify salient features for this patient"**, and showing them highlighted to the therapist.
- **Reading `[tool_2 modify]` driven by feature feedback** as the therapist saying a feature is or is not relevant, or adjusting a threshold. I expect the original updates a rule-based model from feature-relevance feedback. The exact action set (disable/enable/threshold/weight) and the rule DSL are my own.

These came from neither the design nor that system, and are my own choices:

- the exercises
- the specific features and rule thresholds
- the 0.5/0.5 hybrid weighting
- the synthetic data generator
- the LLM-as-model implementation
- the round history
- the whole UI
