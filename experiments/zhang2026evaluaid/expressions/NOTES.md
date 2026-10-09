# Implementation notes — decisions the design did not determine

The design gives six processes as grammar expressions and nothing else: no goal, no system or
process descriptions, no representation descriptions, no references, no images. Everything below
was decided by me.

## Domain and purpose
- **Interpretation**: a teacher-facing tool for grading a batch of student essays against a rubric
  and writing feedback. Inferred from identifiers (`rubric`, `essays`, `scores`, `feedback`,
  `learning_materials`, `baseline_essay`, `grading_canvas`).
- **Sample content**: a Grade-10 argumentative-essay rubric (5 criteria × 0–4) on "Should our
  school switch to a four-day week?", six essays of varied quality, five learning-material
  documents (claims, evidence, counterarguments, organization, conventions). All written by me.

## Stack and infrastructure
- Node 20 + Express 4; plain HTML/CSS/ES-module frontend, no framework, no build step.
- Persistence: a single JSON file (`data/store.json`), auto-seeded with the sample data.
- Model provider: Claude Code CLI via `callModel()` (`src/llm.js`) using `--json-schema` structured
  output, `--tools ""` (no tool use), and `--system-prompt` per operation; fallback parse of JSON
  from the text result. 240 s timeout.
- `model_1` vs `model_2`: separate prompts and separate model config; `model_2` defaults to `haiku`
  (faster for the batch encoding role), `model_1` uses the CLI default.
- Tests: `node --test` for the deterministic tools and renderers. No type checker (plain JS).

## Data formats
- `rubric`: `{title, task, criteria:[{id, name, description, maxScore, levels:[{score, descriptor}]}]}`.
- `essays` / `learning_materials`: `{id, title, author?, text}`.
- `considerations`: `{id: "<criterionId>.<n>", criterionId, text}`; 2–4 per criterion.
- `evidence_spans`: `{essayId, considerationId, quote, start, end, stance: meets|partial|misses, note}`.
  The `stance` and `note` fields are my additions to make evidence readable.
- `scores`: `{essayId: {criterionId: number}}`, validated 0..maxScore server-side.
- `feedback_request`: categorical, one of `strength | weakness | suggestion | question`.
- `recorded_feedback`: `{id, text, original, aiSimilarity, feedbackRequest, essaySnippets, recordedAt}`.

## Model steps and prompts (all in `src/models.js`)
- **decompose**: "Decompose each rubric criterion into 2–4 specific, observable considerations…",
  input = rubric only. Output filtered to known criterion ids.
- **extract**: one call per essay (3 in parallel) with all considerations; quotes must be verbatim,
  0–3 per consideration. Since the design marks extract as non-generative, every quote is verified
  against the essay (`locateSpans`, whitespace/quote-mark tolerant) and dropped if not found.
- **model_2 translate (embeddings)**: no embedding endpoint is available through the CLI, so
  model_2 rates each essay on 24 fixed, interpretable dimensions (0–1) — a "feature embedding".
  Batches of 6 essays per call; vectors validated for length and clamped; cached by text hash.
  This is the biggest substitution; swap `embedEssays` for a real embedding model if available.
- **comparison**: input = current + baseline essays only (per the design's state), 120–200 words,
  stronger/weaker/similar, no grade.
- **feedback drafts**: input = essay snippets, rubric snippets, feedback type, retrieved passages
  only (not the whole essay — the design's state does not include it). Exactly 3 drafts,
  2–4 sentences, addressed to the student.

## Deterministic tools
- `tool_2 match`: cosine similarity, clamped to [−1, 1].
- `tool_3 match`: BM25 over paragraph-level passages of the learning materials; query = snippets +
  rubric snippets + feedback-type label; top 4.
- `tool_1` is one module (`public/tool1.js`) covering all its roles: translate (three SVG/HTML
  renderers), evaluate (word-level LCS similarity between the chosen AI draft and the edited text,
  shown as "AI similarity %" with thresholds 85 % / 50 %), execute (POST to record).

## Layout and interaction
- Three columns: essays + considerations (left) | evidence map above the highlighted essay
  (center) | tabs Score / Feedback / Compare (right). Setup in a modal dialog.
- Process 1 is triggered by an "Analyze essays" button and runs as a background job with polled
  progress; re-running asks for confirmation. Re-analysis is skipped for essays already analysed
  under the same rubric unless forced.
- Highlighting: with no consideration active all evidence is tinted by criterion colour; with one
  active, its spans are coloured by stance and others fade. Evidence map = rows per consideration,
  x = character position in the essay; clicking a mark scrolls to and flashes the span.
- Grading canvas: a 1-D lollipop chart of similarity to the baseline, sorted, baseline as a square,
  current essay in blue; clicking a dot selects that essay. I did not add teacher scores to the
  canvas because `scores` is not in that process's state.
- Baseline selection triggers model_2 immediately (no separate button).
- Comparison is generated on button press (with regenerate), cached per (current, baseline) pair.
- Scores: 0..max buttons per criterion, with level descriptors on hover/selection; saved on click.
- Feedback: snippets are chosen by selecting text in the essay or the rubric panel and clicking a
  floating "+ Add … snippet" button; essay snippets are outlined in the essay. One button runs
  retrieval then generation, showing retrieved passages before drafts. Picking a draft opens an
  editor with a live AI-similarity meter; "Approve & record" records, "Discard" goes back to the
  drafts, "Revert to draft" restores feedback_1. Recorded feedback is listed per essay and can be
  deleted. The feedback working state resets when the current essay changes.
- Styling: neutral light theme, system UI font, serif for essay text; stance colours green/amber/red.

## Not implemented / deviations
- Nothing from the design is unreachable; all 20 transformations were exercised once against the
  running app (API calls plus a scripted headless-browser walk of processes 2, 3, 4, 5 and 6).
- No authentication, multi-user support, export, or streaming of model output (spinners only).

## Did the design remind me of a published system?
Partly. The combination of rubric → considerations → highlighted evidence in essays, a
similarity view against a reference essay, and AI-drafted feedback with an "AI-ness" check before
recording loosely resembles research prototypes for LLM-assisted essay grading and feedback
from the HCI literature (e.g. systems that surface rubric-aligned evidence in student writing for
teachers). I cannot name a specific paper with confidence, and I did not model the app on any
particular one. Choices that probably came from general familiarity with that genre rather than
from the design: the `meets/partial/misses` stance on evidence spans, the "AI similarity" being
framed as a nudge to personalize feedback (warning above 85 %), and the feedback types
(strength / weakness / suggestion / question). Everything else follows from the expressions or is
a generic web-app default.
