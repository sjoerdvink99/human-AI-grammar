# NOTES — decisions the design did not determine

`design.json` has 11 expressions and nothing else. It has no goal, no system or process
descriptions, no representation descriptions, no references and no images. Everything
below the level of "which identifiers and steps exist" was my decision.

## Overall interpretation
- **Purpose.** I read the design as qualitative coding of a review dataset. A human builds a codebook and labels reviews. A pattern synthesiser (tool_1) builds symbolic patterns over linguistic features (tool_2). A linear model (model_1) weights the patterns and predicts codes. The matched spans serve as evidence.
- **How the processes fit together.** All 11 processes are modes of one application that share one workspace. P1 and P2 form the main loop. P3–P7 are pattern and codebook tools. P8–P11 are views over the review list (group and rank).
- **Triggers** (the design has no descriptions):
  - P2 runs when the user presses "Run pattern model".
  - P2 also re-runs automatically 1.5 s after the user accepts or rejects a prediction (the loop). An "auto re-run" checkbox turns this off.
  - P3–P11 run when the user acts on the matching control.
- **Versions.**
  - `candidate_patterns_2` (P4) and `prediction_patterns_2` (P5) are committed as new versions of the shared lists. They show version counters (v1, v2, …).
  - `codebook_2` and `annotations_2` (P7) replace the current codebook and annotations. The previous codebook is kept in `codebook.history`, but there is no revert UI.
  - `revised_code_predictions_1` becomes the current set of predictions.
- **Interaction between processes.**
  - Prediction patterns that the user edited in P5 are marked `pinned`, so a later P2 or P7 run keeps them instead of re-selecting over them.
  - Candidates generated from evidence spans in P4 survive P2 re-runs. They are re-scored on the new labels.

## Representations / data formats
- **reviews**: `{columns, rows:[{id, text, ...extra}]}`. It is loaded from CSV with my own small RFC-4180 parser. The text column is found by its name or, failing that, as the longest column. The sample dataset is 40 product reviews I wrote myself (`data/sample_reviews.csv`).
- **codebook**: `{version, codes:[{id, name, description, color}], history}`. Colours come from a fixed 10-colour palette.
- **annotations**: `{id, reviewId, codeId, codeName, polarity: +1|-1, span?:{start,end,text}}`.
  - Rejecting a prediction stores a negative label (polarity -1), which is used as a negative example.
  - Span selections are snapped to whole words.
  - `codeName` is stored on the record so that model_3 (whose input state has annotations but no codebook) can read code names.
- **Labelled sets per code.** Positives are reviews with a +1 label for the code. Negatives are reviews with a -1 label for the code, or a +1 label for some other code. Unlabelled reviews are ignored when scoring.
- **linguistic_features**: per token `{text, lower, lemma, pos (UD), ent, stop, start, end}`.
- **Pattern language (formal).** I invented it. It is a token sequence made of `word`, `[lemma]`, `POS`, `ENT:TYPE`, `*` (a gap of 0–3 tokens) and `a|b`. Matches never overlap. A pattern cannot start or end with `*`.
- **candidate / prediction patterns**: `{id, codeId, pattern, pos, neg, precision, recall, f1, coverage, source, pinned?, editedFrom?}`.
- **linear_weights**: `{provider, codes:{codeId:{bias, weights:{patternId:w}}}}`. Each code has its own logistic model over that code's own patterns only.
- **code_predictions**: `{reviewId, codeId, codeName, score, matchedPatternIds}`. A review counts as predicted for a code when the score is ≥ 0.5.
- **matched_spans / revised_matches / matching_items**: character offsets into the review text.
  - `revised_matches` is typed as `selection spatial`. It also carries the row position in the dataset and is drawn as a match "strip", a 1-D map of where the matches fall in the dataset, plus in-text highlights.
- **review_embeddings**: 8-dimensional vectors in [0,1] over 8 axes that the model names itself for the chosen mode.
- **Groups**: `{reviewId, groupLabel}`. **ranked_reviews**: `{rank, reviewId, topCode, topScore}`.
- **Persistence**: one JSON file. Embeddings are cached in memory per mode and dataset.

## Algorithms (tools)
- **tool_2 extract**: wink-nlp with `wink-eng-lite-web-model`. It provides POS, lemma, entities and stop-word flags. Character offsets are found by locating each token in the original text.
- **tool_1 generate**:
  - For each code, it enumerates unigrams, bigrams and trigrams (at most one non-lexical element in a trigram) and skip-grams with a gap. These come from the positive reviews, or from their evidence spans when spans exist.
  - Each token can generalise to its word, its lemma, its entity type or its POS. Every pattern needs at least one lexical anchor that is not a stop word.
  - A candidate must have support ≥ 2 when the code has 3 or more positives. Candidates that match more than 60% of the corpus are dropped, and so are candidates whose match set duplicates a better one.
  - Candidates are ranked by F1, then precision, then simplicity, keeping the top 25 per code.
- **tool_1 select**: greedy coverage per code. A pattern is chosen if its precision is ≥ 0.5 and it covers at least one new positive. At most 6 patterns per code, plus pinned patterns.
- **tool_1 assign (P7)**:
  - Annotations on merged codes move to the merge target.
  - Annotations on deleted codes are dropped.
  - A pattern moved from code A to code B relabels the positive A annotations on the reviews it matches to B. This is how a code gets split.
- **tool_3 assign (P8)**: k-means++ with a fixed seed, k = round(√(n/2)) clamped to 2–8. Each group is labelled with the top two centroid axes that score ≥ 0.3.
- **tool_3 assign (P10)**: three modes.
  - Best matching candidate (by F1).
  - Code of the matching candidates ("Several codes" if they disagree).
  - Number of matching candidates.
- **tool_3 rank (P11)**: five strategies.
  - Confidence: highest score first.
  - Uncertainty: score closest to 0.5 first.
  - Label/prediction disagreement first.
  - Unlabelled first.
  - Original order.

## Model steps (Claude Code CLI)
- **The single swap point.**
  - `callModel()` calls the provider, extracts the JSON (fenced or bare), validates it, and retries once with the validation error.
  - The provider is `claudeCliProvider()`. It spawns `claude -p <prompt> --output-format json` in the OS temp directory with `CLAUDECODE` removed from the environment, and reads `.result`.
  - `setProvider()` swaps the provider. The tests use it.
- **model_1 train.**
  - **Prompt:** per code, the list of patterns and one line per labelled review ("+"/"-" plus the ids of the patterns that fire on it). Claude is asked to act as an L2-regularised logistic regression and return a bias and weights in [-8, 8] as JSON.
  - **Validation:** values are clamped, and missing weights become 0.
  - **Fallback:** if the CLI fails or returns invalid JSON twice, a local logistic regression is trained and the UI shows a warning. `MODEL1_PROVIDER=local` forces the local path.
  - Note that using an LLM to "train" a linear model follows the experiment's instruction that every model step use the CLI. With a real ML stack I would use logistic regression.
- **model_1 assign.** Applying the linear model is `sigmoid(bias + Σ weights of firing patterns)`, computed in code. It is not a separate LLM call: the learned weights *are* the model, and inference is arithmetic. This is a deliberate deviation from a literal reading of "every model step calls the CLI".
- **model_2 translate (P8).**
  - **Modes:** topic, sentiment, emotion and intent.
  - **Prompt:** Claude names 8 axes for the mode and scores every review from 0 to 1 on each axis.
  - **Chunking:** reviews are sent 60 at a time. Later chunks reuse the axes from the first chunk.
  - **Validation:** there must be exactly 8 axes, and at most 10% of the reviews may be missing.
- **model_3 assign (P9).**
  - **Modes:** "most likely existing code", and "emerging new themes" (themes not yet covered by any code).
  - **Prompt:** the labelled examples (code name plus text or span) and the unlabelled reviews. Claude returns `{groups:[{label, reviewIds}]}`.
  - **Validation:** ids that don't exist are dropped, each review is placed in one group only, and reviews the model missed go to "Ungrouped by model". Reviews that are already labelled are put in "Already labelled".
- **Retries and timeouts:** one retry on invalid output, and a 240 s timeout.

## UI / layout / interaction
- The page has a three-column layout plus a header with dataset and run controls:
  - **Left (320 px):** the codebook (add form and a "Revise…" mode), the prediction patterns and the candidate patterns. Patterns are grouped by code and show precision bars, +/− counts, F1 and weights.
  - **Centre:** a toolbar (Group by plus mode, Rank by, a text filter) above the list of review cards.
  - **Right (380 px):** tabs for Pattern (the P5 editor or the P6 explorer), Curated model (P3) and Syntax help.
- **Review cards:**
  - Matched spans are drawn as underlines in the code's colour, and evidence spans as bold underlines.
  - Labels are solid chips with ×. Rejected labels are struck through.
  - Predictions are dashed chips with a % score and ✓/✗.
  - Each card has a "+ code" button for every code not yet applied.
- **Text selection** opens a popover with a code menu, "Label span" (P1) and "Patterns from span" (P4).
- **P5:** live preview as you type (300 ms debounce). Syntax errors are shown inline. "Save" commits the pattern, and the patterns are retrained on the next P2 run.
- **P3:** the user ticks checkboxes in both pattern lists and presses "Train curated model". The result compares the curated predictions with the default model's (overlap counts) and lists the weights and the predictions.
- **P7:**
  - The user stages pending operations: rename (text field), merge (menu), delete (🗑), and move a pattern to another code (a menu on each prediction pattern).
  - "Apply & retrain" sends all of them at once.
  - To split a code, the user first adds the new code with the normal Add form.
- **Styling:** plain CSS with a system font, a neutral grey and white look, and a blue accent.
- **Loading states:** a spinner with a status message, and buttons are disabled while a step runs. The server runs state-changing processes one at a time.
- Loading a dataset clears the whole workspace after a confirm dialog.

## Libraries / stack
- Node 20 and Express 5, with a vanilla JS frontend and no build step.
- wink-nlp for the NLP features.
- `node:test` for the tests. They use a fake provider, so they never call Claude.

## Did the design remind me of a published system?
Yes. The structure strongly resembles **PaTAT** (Gebreegziabher et al., "PaTAT: Human-AI Collaborative Qualitative Coding with Explainable Interactive Rule Synthesis", CHI 2023). PaTAT is a qualitative-coding tool in which an interactive program-synthesis engine learns lexical/syntactic patterns from the user's code assignments, and a linear model over those patterns predicts codes for unlabelled data, with the matching spans highlighted as explanations. The semantic, prediction and pattern grouping and the ranking processes (P8–P11) may come from a follow-up or extended version of that work, but I do not know a specific one, and I did not look anything up.

Choices that came from that recollection rather than from the design:
- Reading `[tool_1 generate]`/`[tool_1 select]` as a **pattern/rule synthesiser** over **linguistic features** (lemma, POS, entity, wildcard), and designing the pattern language around those element types.
- Treating `linear_weights` as a **logistic-linear model whose features are pattern matches**, one per code, and using matched pattern spans as the explanation for each prediction.
- Reading `matched_spans` as highlighted explanation spans in the review text, and the closing `[human assign]` of P2 as **accept/reject of predictions** that feeds back into synthesis.
- Reading P4 as "highlight evidence in a text to steer which patterns are synthesised", and P7 as codebook evolution (merge/split/rename), where moving a pattern to another code relabels its examples.

Choices that did not come from that knowledge include:
- The exact pattern syntax.
- The scoring and greedy-selection heuristics.
- Using Claude to fit the weights.
- The LLM-named axes used as "embeddings".
- The model_3 grouping modes.
- The match strip.
- The layout.
