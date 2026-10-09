# NOTES — decisions the design did not determine

The design gives only types: a name ("System X"), one process expression, and no goal, descriptions, representation
texts, references, or images. Everything below the level of "role + medium + actor + operation" was my choice.

## Meaning of the representations

| id | design type | what I made it |
| --- | --- | --- |
| r1 | artifact tabular | a dataset of numeric features + an optional `label` column |
| r2 | artifact numeric | a classifier's class-probability vector per row |
| r3 | instruction record | view request: features, focus (uncertainty / class separation / unlabelled regions / outliers), target class, number of views to keep, free-text note |
| r4 | artifact visual * | one scatterplot per pair of requested features, with 6 computed numeric descriptors |
| r5 | artifact numeric | a weight (−1…1) per view descriptor: a linear view-quality model |
| r6 | evaluation numeric * | score 0…1 per candidate view + a short reason |
| r7 | artifact visual * | the top-k views (k from r3), shown large and brushable |
| r8 | selection spatial * | rectangles dragged in a view (data coordinates) |
| r9 | selection spatial * | individually clicked points |
| r10 | selection spatial * | resolved selected points (union of points inside r8 and r9 picks) |
| r11 | evaluation numeric | count, unlabelled count, predicted-class mix, purity, mean uncertainty of the selection |
| r12 | instruction categorical | one class from the class set, or a new class typed by the user |

Overall interpretation: an interactive visual labelling loop where a second model recommends which views to look at.

## Model steps (all via `callModel` → Claude Code CLI)

- Provider: `claude -p --output-format json --json-schema <schema> --system-prompt … --tools "" --model sonnet`, prompt on stdin, `CLAUDECODE` removed, cwd `/tmp`. Structured output read from `structured_output` (fallback: first JSON object in `result`). 240 s timeout. Model defaults to the `sonnet` alias for speed (`CLAUDE_MODEL` overrides).
- **model_2 train**: there is no real training data for "which view is good", so I made the training signal (a) the human's request r3 and (b) the round history — views the human actually brushed in earlier rounds are positives, shown-but-unused views are negatives. The model returns descriptor weights + rationale. Weights are clamped to −1…1; missing ones become 0.
- **model_2 evaluate**: the same model role, separate prompt; applies the weights to every view's descriptors and returns a score + ≤15-word reason. Validation: one score per known view id, clamped to 0…1; a view the model skipped gets the deterministic linear score and is marked "(linear fallback)".
- **model_1 train**: implemented as an in-context classifier — Claude sees all labelled rows (≤ 200 total, balanced per class) and returns probabilities for unlabelled rows in chunks of 80 rows (parallel calls). Labelled rows get one-hot probabilities. Validation: right length, non-negative, renormalised; rows the model skipped keep their previous prediction and the count is reported. Requires labels from ≥ 2 classes; with fewer, training is skipped with a message and predictions stay uniform.
- Model_1 and model_2 are separate prompts/system prompts (distinct roles) but the same underlying model.

## Tool steps

- **tool_1 translate**: all feature pairs from r3; descriptors computed per view: |Pearson correlation|, class separation (between-class / total 2-D sum of squares over predicted classes), uncertainty clustering (correlation of point entropy with 5-NN mean entropy), unlabelled coverage (6×6 grid cells occupied but unlabelled), outlier share (> 2.5 sd), target-class concentration (R² of target probability by grid cell). These descriptors are what model_2 sees — I chose numeric descriptors rather than images, because the CLI is text-in.
- **tool_2 select**: top-k by score.
- **tool_2 extract / evaluate**: run live, client-side, on every selection change.
- Points whose prediction is uniform (untrained) are shown grey and counted as "undecided" instead of being assigned the first class by an argmax tie.

## Flow, triggers, loop

- "Generate views" (end of human specify) runs tool_1 → model_2 train → model_2 evaluate → tool_2 select automatically, with a per-step status list.
- "Re-score views" regenerates r5/r6/r7 for the same r4 (handling `~`-style regeneration even though the design marks no step as generative).
- "Label N points as X & retrain" applies r12 to r1 and calls model_1; on success the round is recorded and the app returns to the view request with r3 kept. On failure nothing is committed and the human can retry.
- The design keeps `r1_1` / `r2_1` identifiers across the loop; in practice labels in r1 and the predictions in r2 change each round. I keep a model version number and a round history table (focus, views used, label, count, model version, number of changed predictions) rather than full copies of every earlier r1/r2.
- Applying r12 overwrites earlier labels of selected rows (warned in the UI).

## Stack, data, persistence

- Vite + React 19 + TypeScript client; Express 5 server run via `tsx`; papaparse for CSV; Vitest for tests. No chart library — scatterplots are hand-written SVG.
- No database: state lives in the browser session. CSV export of dataset + labels + predictions (`p_<class>` columns), which can be re-uploaded as r1 + r2.
- Bundled sample: synthetic "machine-sensors" data, 180 rows, 5 features, 3 hidden classes (normal / bearing_fault / overheating), 2 seed labels per class; initial predictions uniform except labelled rows. Upload limit 500 rows (model_1 cost).

## Layout and styling

- Header with stage pills (Request views → Score views → Select & label → Retrain) and round counter.
- Left column (400 px): view request form, pipeline status, round history, dataset table + predicted-class bars.
- Main area: candidate-view gallery (thumbnails sorted by score, top-k outlined, score bar + reason), view-model weights as diverging bars, then the top views (360×300 px, brushable) beside the selection/label panel.
- Encoding: colour = label or predicted class (fixed 8-colour palette); labelled points solid with a dark outline; unlabelled opacity = confidence; selected points outlined black. Light neutral theme, system font. Each panel shows its design identifier (e.g. "r3 · instruction record") for traceability.
- Interaction: drag = rectangle region, click = toggle a point pick, ✕ on a region removes it, selected rows float to the top of the table.

## Verification done

- `npm run typecheck` clean; `npm test` (5 unit tests for the tool steps) pass; `npm run build` succeeds; server-side render of `App` succeeds; production server serves the built app.
- `scripts/walkthrough.ts` ran one full round through the real API: model_2 train returned weights, model_2 evaluate scored 10 views, tool_2 selected 3, a region selected 44 points, model_1 retrained in ~15 s and predicted 89/45/46 for the hidden 90/45/45 class split.
- Not done: clicking through the UI in a real browser (no browser automation available in this session). Brushing, picking and the commit button were exercised only through code paths shared with the walkthrough and the render check.

## Did the design remind me of a published system?

Yes, loosely, though not one specific system with certainty. The shape — tabular data plus a model's output, a set of
generated 2-D views ranked by a learned view-quality model, brushing regions in the best views, labelling them, and
retraining the classifier — reminded me of **visual-interactive labelling** work (Bernard et al.'s VIAL process and
their "visual-interactive labeling" studies; Chegini et al.'s mVis, which labels multivariate data with linked
scatterplots and active learning) and of **scagnostics-style scatterplot ranking** (Wilkinson et al.) for choosing which
feature pairs to show.

Choices that came from that background knowledge rather than from the design:
- reading the task as classification labelling with r2 = class probabilities and model_1 = the classifier;
- using feature-pair scatterplots as the "visual" collection;
- scagnostic-like numeric descriptors for each view (correlation, separation, outliers) as the input to the view-ranking model, and treating model_2 as a learned linear view ranker whose training signal is the user's past view usage;
- rectangle brushing + point picking as the two spatial selections, and selection purity / uncertainty as the evaluation shown before labelling;
- uncertainty-oriented focus options (an active-learning idea).
