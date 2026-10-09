# NOTES — decisions the design did not determine

The design gives four processes, the actors (the model is described as an "RL neural network"; tool_1…tool_4) and one-line descriptions of each representation. It has no references and no images. Everything below is my own choice.

## Stack and infrastructure
- **Stack**: Node ≥18 with a plain `http` server, a vanilla ES-module frontend, SVG/canvas charts and `node --test`. There are zero npm dependencies, so it runs anywhere without an install step.
- **Persistence**: JSON files in `data/` (training set, model, one file per patient). Uploaded videos go in `data/media/`.
- **Model provider**: one function, `callModel(task, prompt, validate)` in `server/llm.mjs`. It spawns `claude -p --output-format json` with `CLAUDECODE` removed, sends the prompt on stdin, runs in the OS temp dir, and reads the `result` field. The JSON is extracted and validated. If validation fails, it retries once with the error message appended. `MODEL_PROVIDER=mock` swaps in a deterministic handler.
- **Concurrency**: the server rejects a second train or analyze of the same patient while one is running (409).

## How the "reinforcement-learning neural network" is realized
- The experiment forbids API keys and requires model steps to go through the Claude CLI, so I did not implement an RL network. Instead the **model is in-context learned by Claude**:
  - `model train`: Claude receives the feature table and annotations as CSV and returns the `assessment_model`. This is a numeric artifact: per-dimension non-negative feature weights (normalized to sum to 1 in code) plus, for every feature, a basis (`affected` or `ratio`) and reference values for poor (score 0) and good (score 2).
  - `model select` ("dynamically selects kinematic features"): Claude receives the model and the patient's features and returns 3–6 salient features, each with a dimension and a reason. Unknown features are rejected and duplicates dropped.
  - `model evaluate`: Claude receives the model, the patient's features and the salient features, and returns scores in [0,1] per dimension with a one-sentence explanation. Values outside [0,1] are rejected.
- Each of the three operations has its own prompt; they are in `server/assessmentModel.mjs`. Each prompt is built only from the representations in the preceding state of the design. The video and rules are in that state but are deliberately left out of the prompts.

## Data formats
- **Exercise**: forward shoulder flexion (raise the arm forward and lower it). The design names no exercise.
- **Motion (tabular)**: `{fps, columns, rows}` with columns `t` plus `x/y/z` for six joints (head, spine_shoulder, spine_base, shoulder, elbow, wrist), in a Kinect-like frame (y up, z forward), in metres. Each side is a separate table. The CSV upload uses the same columns. Training CSVs add `recording_id` and `side`.
- **Annotations**: therapist scores 0/1/2 (Impaired / Mildly impaired / Normal) for range of motion, smoothness and compensation. Those three dimensions come from the design's process 3 description; the 0–2 scale is my choice.
- **Kinematic features (tool_1)**, 10 in total: max shoulder flexion, max hand height above the shoulder, elbow angle at peak, velocity peaks, log dimensionless jerk, movement time, peak hand velocity, trunk forward lean, trunk lateral tilt, and shoulder elevation (hiking). Each feature is assigned to one dimension. A ratio is computed as affected / unaffected.
- **Rules DSL (assessment_rules, formal)**: one line per feature, `<dimension>: <affected|ratio>(<feature>) <op> <threshold>`, with `#` comments. The default set has 7 rules. Movement time, peak velocity and lateral tilt are left out, so they can be "included". The text is parsed and validated on every change, and only one rule per feature is allowed.
- **rule_scores**: the fraction of satisfied rules per dimension, or null when a dimension has no rules (then hybrid = ML score).
- **hybrid_scores**: 0.5·ML + 0.5·rules. The design says "weighted average" but gives no weights.
- **quality_predictions**: rating 2 if hybrid ≥ 2/3, 1 if ≥ 1/3, else 0.
- **therapist_assessment**: ratings 0–2 per dimension, an optional note, the rules version, and the predicted ratings at the time (shown as "pred n" when they disagree).
- **feature_feedback**: `{feature, action: include|remove|threshold, threshold}`. Revert (`{action: 'revert', version}`) is an extra action I added. It lets the therapist go back to an earlier round, using the design's loop note that earlier versions are kept. Revert creates a new rule version and does not delete history.
- **Rules are per patient** ("patient-specific"). Each patient starts from the default template. Re-analyzing a patient reuses that patient's current rules, which is how process 4 feeds back into process 2.

## Demo data
- A synthetic generator (`server/synthetic.mjs`) produces kinematic recordings from per-dimension severities. The 30-recording training set gets noisy rule-of-thumb annotations, and there are three demo patients (mild, moderate, severe).
- **exercise_video**: there is no real footage. Each patient can have an attached video (mp4/webm/mov). Without one, the "video" slot shows a skeleton replay (side view) of the affected and unaffected recordings, synchronized with a cursor on the trajectory chart.

## Layout and interaction
- Two tabs. **Assessment model** covers process 1: load demo or upload CSV, the annotation distribution, Train, the extracted feature table, and the learned weights as bars with references. **Patients** covers processes 2–4.
- The patient page is a grid:
  - exercise replay or video with play/pause and a scrubber;
  - predicted quality per dimension, with Model, Rules and Hybrid bars, a rating badge, the model's explanation, and a ▲/▼ delta against the previous round;
  - a feature comparison table (affected, unaffected, a ratio bar, rule status ✓/✗), with salient features starred and listed as chips whose hover shows the model's reason;
  - joint trajectories (hand height, shoulder flexion and trunk lean, switched with a segmented control);
  - a refinement panel, the rules shown as syntax-highlighted code with the selected feature's line highlighted, and a table of refinement rounds;
  - the therapist assessment form, using segmented 0/1/2 buttons. It is not pre-filled, to avoid anchoring on the prediction.
- **Process 2 trigger**: an explicit *Analyze exercise* button. **Process 4 loop**: every applied feedback runs immediately; the session ends when the therapist stops.
- **Loading states**: a spinner with text during the model calls. Errors appear as a red toast.
- **Styling**: a neutral light theme with a dark header. Colours: affected red and unaffected blue; model purple, rules orange and hybrid green.

## Known limitations
- The UI interactions were checked with headless screenshots and API calls, not with automated click tests.
- The model call takes about 90 s for training and about 20 s for analysis.

## Did the design remind me of a published system?
Yes. The design closely matches the work by **Min Hun Lee and colleagues** (with Daniel Siewiorek, Asim Smailagic, Alexandre Bernardino and Sergi Bermúdez i Badia, around CHI 2021). It is an interactive hybrid decision-support system for assessing stroke rehabilitation exercises: an RL-based feature-selection neural network combined with a rule-based model, where therapists give feature-level feedback to tune patient-specific predictions. They used Kinect joint data and three exercises, rated on range of motion, smoothness and compensation.

Choices that came from that recollection rather than from the design:
- **Kinect-style joint set and coordinates**, and an upper-limb flexion exercise as the demo task. I recall the original exercises were along the lines of "bring a cup to the mouth", "bring the hand to a switch" and "move the hand forward". I simplified to forward shoulder flexion.
- **Feature families**: joint angles, normalized trajectory (hand height), jerk/velocity-based smoothness, and trunk displacement or shoulder elevation as compensation indicators.
- **Affected vs unaffected comparison as a ratio**, and a **0–2 rating scale** loosely modelled on clinical scoring.
- **Equal weighting** in the ensemble is a guess. I do not remember the original's weights.

Everything else was my own choice, not recalled from the paper: the DSL syntax, Claude as an in-context stand-in for the RL network, the layout, the revert action and the synthetic data.
