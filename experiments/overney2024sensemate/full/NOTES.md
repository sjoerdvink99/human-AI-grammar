# NOTES — decisions the design did not determine

The design gave nine processes, a representation glossary, and a system description. It had no references and no images. Everything below was my choice.

## Stack and libraries
- **Node 20 with no dependencies.** The backend uses the built-in `http` module (`server.js`). The frontend is one static page in vanilla ES-module JS and hand-written CSS. There is no build step. I picked this as the smallest stack that runs anywhere.
- **Tests:** `node:test` with the model function stubbed (`test/app.test.js`). **Type checking:** none (plain JS); `npm run check` runs `node --check` on every file instead.
- **Persistence:** one JSON file (`data/state.json`) for codings, decisions, and feedback. Model outputs are cached per story in `data/cache/<id>.json`, and the cache is invalidated when the story text changes.

## Model steps (no API key → Claude Code CLI)
- There is one provider function, `callModel({role, system, prompt, schema})` in `lib/model.js`. It spawns `claude -p <prompt> --output-format json --json-schema <schema> --system-prompt <system> --tools ""` with `CLAUDECODE` deleted from the environment, and reads `structured_output`. If that is missing, it falls back to the first `{…}` in `result`. The timeout defaults to 180 s.
- **model_1 (word embedding model) is emulated by Claude.** The design calls for embeddings, which a chat model doesn't natively produce. I chose **8 named, interpretable, codebook-independent axes** (affect, social, economic, place, institutional, bodily, movement, temporal), with values in [-1, 1] and one vector per word. Because the axes don't depend on the codebook, the prompt is built only from `snippet_1`, as the grammar requires. The values are LLM estimates, not real embeddings.
- **model_2 (RNN rationale model) is emulated by Claude in two calls with separate prompts:**
  - *extract*: gets the text plus the word embeddings and returns selected word indices for each theme. The design's "nine theme-specific models" are **one call with nine extractor sections**, using the codebook definitions as the extractors' configuration. This keeps latency to about 25 s per story; nine separate calls would be much slower. Sparsity is stated in the prompt: at most 12 words, mostly contiguous.
  - *assign*: gets the text plus each theme's rationale words and returns `applies` and `confidence ∈ [0, 1]` for each theme.
- **Validation of generative output** (`lib/pipeline.js`):
  - Unknown theme ids are dropped.
  - Word indices are clipped to the word range, deduplicated, and sorted.
  - Missing embedding vectors are zero-filled.
  - Confidence is clamped to [0, 1].
  - **A theme with an empty rationale is never recommended**, because "View reason" must always have something to show.
- **Tokenization** is deterministic (`lib/text.js`): word regex `[A-Za-z0-9]+(['’-][A-Za-z0-9]+)*`. The model sees numbered words, and rationales are word indices, so bolding and correcting are exact.
- **Recommendation set** = themes where `applies` is true, sorted by confidence (descending). There is no extra confidence threshold, so a 45% "applies" can appear.

## Triggers and interaction details
- **When P3 runs:** only when the user clicks **"Show AI suggestions"** on a story. The suggestions start hidden and are optional. Results are cached, and a **Regenerate** link reruns the pipeline. While loading, a spinner says "embedding words, extracting rationales, classifying themes…". Progress is not streamed.
- **Layout:** three columns. Stories on the left (with "uncoded" / "N themes" badges), the story text and the AI suggestions panel in the center, the codebook on the right. The header shows progress and a "Feedback log" link to the raw JSON.
- **P2:** clicking a theme name (marked ⓘ) expands its definition and example inline in the codebook. Clicking again collapses it. Only one is open at a time.
- **P4:** each recommendation is a tab showing the theme name, confidence %, and the decision badge. The active tab shows a confidence bar and three buttons: Approve, Reject, Unsure. Decisions can be changed later.
- **P5:** approving adds the theme to the story's `accepted` list. Its checkbox becomes checked, with an "AI" badge. Changing the decision away from approve removes it, and unchecking the box removes it too. I kept human themes and accepted AI themes as separate lists, matching the design's `human_themes` and `accepted_theme`.
- **P6:** "View reason" bolds the rationale words in the story, with a light yellow background, and shows a banner naming the theme.
- **P7:** "Correct highlighting" (shown only after View reason) turns every word into a toggle, preselected with the model's rationale. Submitting stores `{original, corrected, added, removed}`. Nothing is retrained.
- **P8:** after a Reject, the server composes the questions deterministically. Each contiguous run of rationale words is one phrase, with at most 5 phrases. Each question reads *Is "<phrase>" related to the theme "<name>"?* The Yes/No buttons are optional, and unanswered questions are stored as `null`.
- **P9:** "Add evidence" appears next to each checked human theme the AI did not recommend. It only appears once suggestions have been generated for that story; before that, nothing counts as "not recommended". It opens the same word-toggle editor, and at least one word is required. The server rejects missed-theme feedback for a theme that *was* recommended.
- **Model details** (collapsed by default) show the numeric representations rather than raw arrays: confidence bars and rationale words for all 9 themes, plus a word × dimension heatmap of the embeddings (blue for positive, red for negative).

## Data and content
- **Codebook (9 themes, invented):** Housing & Affordability, Public Safety, Education & Youth, Health & Wellbeing, Jobs & Local Economy, Transportation & Mobility, Environment & Public Space, Community & Belonging, Civic Voice & Government. Each has a definition and an example.
- **12 fictional community-conversation snippets** with a title and a speaker description.
- **Feedback record types:** `rationale_correction`, `rationale_questions`, `missed_theme`. Each carries snippet id, theme id, word indices, and a timestamp.

## Styling
System sans-serif UI, story text in a serif at 19 px, and a neutral warm background with white cards. Blue is the accent color, and green/red/amber mark approve/reject/unsure.

## Verification
- `npm test`: 5 tests pass, including an end-to-end run of P1–P9 against the HTTP API with a stubbed model.
- A live run against the real CLI on story s07 took about 24 s: model_1 11 s, extract 8 s, assign 5 s. It returned 4 recommendations with sensible rationales.
- A headless-browser walkthrough of all nine processes had no console errors, and all three feedback types were recorded.

## Did the design remind me of a published system?
Yes. The design reminds me of **SenseMate** (Overney, Saldías, Dimitrakopoulou, Roy, MIT Center for Constructive Communication, IUI 2024). That is a beginner-friendly qualitative coding platform for community conversations (Local Voices Network-style data). It uses rationale-extraction models to recommend themes and collects feedback on those rationales. I didn't consult it and only remember it in outline.

Choices that came from that knowledge, or from the rationale-model literature it builds on, rather than from the design:
- Splitting model_2 into a *generator* (extract a sparse, mostly contiguous word subset) and an *encoder/classifier* that judges mainly from those words. I also wrote this framing into the prompts ("generator part of a rationalized RNN"). That comes from Lei, Barzilay & Jaakkola (2016), *Rationalizing Neural Predictions*, which "recurrent neural network rationale extraction model" brought to mind.
- The sparsity cap (≤12 words) and the rule that a theme needs a non-empty rationale to be recommended.
- Writing the sample data as short first-person stories from residents with speaker descriptions, in the style of facilitated community conversations.

These did **not** come from that knowledge: the specific codebook, all UI layout and visuals, the 8 embedding axes, the question wording, and the feedback record formats. I don't remember SenseMate's actual codebook, screens, or question wording.
