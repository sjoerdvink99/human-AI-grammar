# NOTES — decisions the design did not determine

The design fixes which representations and steps exist, the actor of each step, the process triggers, and
the representation descriptions. Everything below was chosen by me.

## Stack and infrastructure
- **Stack**: Node 20 + Express (TypeScript via `tsx`) backend; React 18 + Vite frontend; plain CSS; no UI or state library (React `useState` in `App.tsx` holds UI selection state; the server holds everything else).
- **Persistence**: one JSON file (`data/store.json`) rewritten on every change. No database, no auth, single grader.
- **Model provider**: Claude Code CLI, `claude -p --output-format json --json-schema <schema> --tools "" --no-session-persistence --system-prompt …`, spawned with `CLAUDECODE` removed, prompt on stdin. Default model alias `sonnet` (for speed), overridable. Results read from `structured_output` (fallback: parse JSON from `result`). Concurrency limit 4, timeout 180 s.
- **Long-running process 1** runs in the background on the server; the client polls `/api/state` every 1.5 s and shows progress (`n/total essays`).

## model_2 (embedding model)
- No embedding API is available, only the Claude CLI. I implemented model_2 as a **separate Claude configuration** that projects each text onto named semantic axes and returns one 0–1 value per axis — i.e. an "embedding" in rubric space. For essay benchmarking the axes are the guiding questions (considerations); for retrieval the axes are the selected rubric descriptors and essay excerpts. Texts are batched 6 per call and vectors cached by (axes, text) hash so unchanged essays are not re-embedded when the baseline changes.
- A local alternative (`EMBED_PROVIDER=lexical`, hashed TF-IDF, 512 dims) is included for speed/offline use.
- Consequence: vectors are low-dimensional (≈10–15 for essays, ≤10 for retrieval), so similarity is coarse and retrieval ranking is only approximate. A real embedding model would slot into `embedTexts()`.
- "Rubric-relevant essay content" = the essay's evidence sentences concatenated in order; falls back to the full text if an essay has no evidence.

## Data formats
- **Rubric record**: `{title, criteria:[{id, name, description, maxPoints, levels:[{id, label, points, descriptor}]}]}`. Accepted as JSON or a small Markdown-ish text format (`## Name | max`, description lines, `- 4 Label: descriptor`).
- **Essays**: `.txt`/`.md` uploads, one file per student; file name becomes title/student. Text is split deterministically into sentences (paragraph-aware) and the model refers to sentences by index — so evidence spans are always whole, real sentences of the essay (validated server-side; invalid indices/ids dropped).
- **Considerations**: 2–4 guiding questions per criterion, ids `q1…`; a fallback question is added for any criterion the model skips.
- **Learning materials**: `.txt`/`.md`; chunked into paragraph groups of 60–220 words; top 3 chunks with cosine > 0.2 are retrieved (max 60 chunks scored).
- **Scores**: integers 0..maxPoints per criterion, server-validated; clicking an active score clears it. Never produced by a model.
- **Comparison**: `{summary, strengths[], weaknesses[]}`, cached per (essay, baseline) pair; regenerate button.
- **Feedback drafts**: exactly 3 alternatives requested; up to 3 shown.
- **ai_similarity**: 1 − word-level Levenshtein distance / max word count between the chosen draft and the edited text (0–100 %), shown live with a verbal band (>80 % "mostly AI wording", >40 % "partly revised", else "largely your own words"); recomputed server-side when recording.
- **Approval**: explicit checkbox "I have reviewed this feedback and it is final"; editing un-ticks it; the server refuses to record without `approved: true`.
- **Recorded feedback**: stored with request type, source draft, snippets, similarity and timestamp; can be deleted.

## Layout and interaction
- Two top-level modes: **Setup & mapping** (upload rubric/essays/materials, run process 1) and **Grade**.
- Grade view: three columns — left: essay list (with scored/feedback counts) + benchmark canvas; centre: essay with evidence map; right: tabs Rubric / Compare / Score / Feedback.
- **Highlighting**: with no active question, all evidence sentences are lightly tinted in their criterion's colour; with an active question, only its sentences are strongly highlighted. Hover shows the question and the model's rationale.
- **Evidence map**: SVG grid — rows = guiding questions (coloured by criterion), columns = sentence positions start→end; click a row to select the question, click a cell to jump to the sentence.
- **Grading canvas**: SVG 1-D axis of similarity to baseline with stacked dots (filled green = fully scored, orange ring = baseline, blue ring = open essay), plus a table with similarity bars and total score, sortable by similarity or title. Clicking opens the essay. "Clear baseline" control.
- **Comparison trigger**: generated automatically whenever an essay other than the baseline is opened while a baseline is active (panel stays mounted even when its tab is hidden), as the design's description says.
- **Essay snippet selection**: select text in the essay → floating "+ Add excerpt to feedback" button (switches to Feedback tab). **Rubric snippets**: checkboxes next to criterion descriptions and level descriptors in the Rubric panel. Snippets reset when switching essay.
- Default feedback request: "Improvement suggestion".
- Colour palette for criteria: 6 fixed hues; serif font for essay text.
- Uploading a new rubric clears considerations, evidence, scores and similarity scores (they depend on it).
- Added conveniences not in the design (no new model/human steps): demo data loader, remove essay, clear all, delete recorded feedback.

## Model prompts (summarised; full text in code)
- `model_1 decompose` (`server/processes/mapRubric.ts`): "Break each rubric criterion into 2–4 concrete guiding questions a grader would ask while looking for evidence… answerable by pointing at specific sentences… under 20 words." Input: rubric only.
- `model_1 extract`: guiding questions + numbered sentences; "list the sentences (by index) that directly address it — whether well or poorly… one-line rationale… do not invent indices." One call per essay.
- `model_2 translate (embed)` (`server/embed.ts`): "You are an embedding function… one number per axis in [0,1]… be consistent across texts."
- `model_1 generate (comparison)` (`server/processes/compare.ts`): current + baseline essay only (per the design's state); 3–5 strengths and weaknesses relative to baseline, 2–3 sentence summary, "advisory cue only: do not assign scores".
- `model_1 generate (feedback)` (`server/processes/feedback.ts`): request-specific task line (justify vs. suggest improvement), excerpts, descriptors, retrieved passages; "address the student directly, 2–4 sentences, exactly 3 alternatives differing in emphasis or tone, ground in course material by name, do not mention scores."

## Verification
- `npm run typecheck`, `npm run build`, `npm test` (tool unit tests + server-side render of every view) pass.
- Walked every API step against the real CLI with the demo data: mapping (14 questions, 235 evidence spans over 6 essays), baseline benchmark (similarities 0.53–0.995), comparison, score validation (rejects 9/4), retrieval + 3 drafts, unapproved record rejected, approved record stored with ai_similarity.
- Not verified: an interactive click-through in a real browser (no headless browser was available on the machine); UI behaviour was checked by type checking and server-side rendering only.

## Did the design remind me of a published system?
Yes, somewhat. The combination of rubric → guiding questions, evidence highlighting, a grader-chosen baseline essay with an embedding-similarity overview, comparative strengths/weaknesses, and feedback drafting with an "AI similarity" indicator resembles recent HCI research prototypes on LLM-assisted essay/rubric grading (e.g. systems from CHI/UIST/L@S around 2024–2025 that keep scoring human-controlled). I cannot name one specific paper with confidence, and I did not look any up. Choices that may have been nudged by that general familiarity rather than the design: showing evidence as a positional "minimap" strip next to the essay; plotting essays on a similarity axis relative to the baseline; framing the AI-similarity indicator as a measure of how much of the feedback is the grader's own words. Everything else (the axis-projection embedding, the data formats, the prompts, the layout, the approval checkbox) is my own choice driven by the design text and the CLI-only constraint.
