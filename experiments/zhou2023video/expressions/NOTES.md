# Implementation notes — decisions the design did not determine

The design gives only two expressions and a name ("System X"). Goal, process descriptions,
representation descriptions, references and images are all empty. Everything below was
chosen by me.

## Interpretation

- **Domain.** `cmas_action` read as an item of the Childhood Myositis Assessment Scale. The app is
  framed as a clinician tool for grading paediatric motor-function videos.
- **What exemplar videos are.** Training videos are stored with a CMAS item and a *known grade*.
  The design has no label representation for this, but `model_2 evaluate` can only grade by
  comparison if exemplars carry grades. I treated the grade as part of the training video artifact.
- **Which exemplars process 2 uses.** Exemplars whose item equals the chosen `cmas_action`.
  If none exist, model_2 grades from the grade definitions alone and the UI warns.
- **Process connection.** Process 2 starts from the persisted exemplar selection of process 1
  (a shared server-side flag `exemplar` on each training video).
- **Trigger.** Process 2 starts when the clinician uploads a patient video, chooses an item and
  presses "Run assessment". Steps run sequentially in design order as a server job; the UI polls.
- **What the clinician sees at review.** Only the design's last human state: patient video, machine
  grade, augmented scene. Intermediate representations (features, heatmap, mask, surfaces, pose)
  are stored but not shown; the progress view shows only step names, status and timings.

## Representations and data formats

| id | format chosen |
| --- | --- |
| patient_video / training videos | the uploaded file + 6 evenly spaced keyframes (JPEG, ≤512 px wide) sampled in the browser at (i+0.5)/6 of the duration |
| cmas_action | 14 items with grade ranges and grade descriptions from my memory of the CMAS sheet (`shared/cmas.ts`); not verified against the official form |
| animation_library | procedurally generated side-view stick-figure animations, one per (item, grade) = 63 animations; lower grades perform less of the movement, more slowly and with a wobble; duration items vary hold time |
| patient_features / exemplar_features | 8 named features in [0,1]: range_of_motion, movement_completion, speed, smoothness, stability, symmetry, trunk_compensation, external_support |
| machine_grade / final_grade | integer in 0..maxGrade of the item (validated server-side) |
| virtual_motion | an animation id from the library |
| feature_heatmap | up to 4 weighted rectangles per keyframe (normalized x,y,w,h, weight) |
| patient_mask | one 8–20 point silhouette polygon per keyframe |
| scene_surfaces | labelled polygons (floor, wall, table, bed, chair, other) in frame-0 coordinates; static camera assumed |
| patient_pose | COCO-17 keypoints per keyframe, normalized |
| ar_placement | ground anchor point, figure height (fraction of frame height), side, facing |
| joint_highlights | up to 6 joints with weight and per-keyframe positions |
| augmented_scene | a drawable layer spec rendered on a canvas over the playing video |

## Model steps (all via `callModel` in `server/llm.ts`)

- Provider: `claude -p <prompt> --output-format json --append-system-prompt <role prompt>
  --allowedTools Read --add-dir <frames dir> --max-turns N`, with `CLAUDECODE` removed from the env.
  Images are given as absolute file paths that the CLI opens with its Read tool.
- Output handling: first `{…}` in the result is parsed, validated (`shared/validate.ts`), values
  clamped to [0,1], grades checked against the item's range; one retry with the error message fed back.
- Separate system prompts per role: model_1 (feature extractor, told never to grade), model_2
  (grader — the same system prompt is used for `evaluate` and the heatmap `extract`, since the design
  uses the same actor instance), model_3 (segmentation), model_4 (surface detection), model_5 (pose).
- model_1 sees all 6 keyframes + item + duration. model_2 evaluate is text-only: item, grade
  definitions, feature definitions, exemplar features with known grades, patient features.
  model_2 extract sees the keyframes, the machine grade and the matched animation title
  (cmas_action is not in that state, so the item reaches the prompt only via virtual_motion).
  model_4 sees frame 0 and the middle frame. model_3 and model_5 see all keyframes.
- Exemplar features are cached on the training video and reused across assessments
  (same id, same version).
- An LLM stands in for what would normally be a pose estimator, segmenter and plane detector;
  its coordinates are approximate.

## Deterministic tools

- tool_1 match: exact (item, grade) animation, else nearest grade.
- tool_2 select: patient bounding box from the mask (fallback: pose); free space left/right of the
  patient within the floor polygon decides the side; figure height = patient body length, shrunk to
  fit the free width; anchor y = patient's lowest point clamped into the floor polygon; facing from
  nose vs hip in frame 0. Joint score = 0.4 if the joint is a key joint for the item + 0.6 × max weight
  of heatmap regions containing it; joints ≥ 0.35, top 6.
- tool_3 compose: runs in the browser. Virtual figure (teal) loops on the wall clock at the anchor
  with a floor shadow; joint highlights (orange, pulsing, labelled) follow the patient by linear
  interpolation of keyframe positions at the video's current time. Layer toggles for each.

## UI and interaction

- Three tabs: Assessments (process 2), Exemplar library (process 1), Animation library (browse).
- Exemplar library: upload form (file, item, known grade), card grid with hover-to-play videos,
  click/checkbox to toggle exemplar, explicit "Save exemplar selection" / "Discard changes".
- Assessments: left sidebar with "New assessment" form and history list with status pills; right
  detail with step progress (retry from failed step) or the review layout: augmented video on the
  left, machine grade card and a vertical list of grade buttons with descriptions on the right.
  The machine grade's button is tagged "machine"; no grade is preselected, the clinician must click
  one and confirm. Final grade can be updated later.
- Styling: plain CSS, light clinical palette (teal accent for the system, orange for highlights).

## Libraries and infrastructure

- Node 20, TypeScript, Express 5, React 19, Vite, Vitest, tsx, concurrently. No CV libraries
  (none installed; ffmpeg unavailable), so keyframes are sampled with `<video>` + canvas.
- Persistence: `data/db.json` plus `data/videos` and `data/frames`. No auth.
- Two-part upload (JSON metadata with keyframes → id, then the raw video body).

## Did the design remind me of a published system?

Yes, loosely. The combination of CMAS item grading from video, a "virtual motion" reference
animation, scene-surface detection and AR placement next to the patient, and joint highlighting
reminded me of research on explainable, AR-supported video assessment of juvenile dermatomyositis /
myositis motor function (CMAS) — I do not recall a precise title, authors or venue, so I cannot
name it with confidence. I did not look it up.

Choices that came from my background knowledge rather than from the design:
- Interpreting `cmas_action` as the Childhood Myositis Assessment Scale, its 14 items, grade ranges
  and grade wording (from general clinical knowledge of the CMAS, not from that paper).
- Treating `virtual_motion` as a reference animation placed *beside* the patient on the floor (an AR
  "ghost" demonstration) and `joint_highlights` as markers on the patient's own joints — this framing
  is what the identifiers suggested and matches my vague memory of such systems.
- Using COCO-17 keypoints for `patient_pose` (a common convention, not from the design).
Everything else (features, prompts, data formats, UI layout, placement heuristic) is my own choice.
