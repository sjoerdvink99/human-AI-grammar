# Implementation notes: decisions the design left open

The design (`design.json`) fixes the 11 processes, their representations, and the actors. It has no references and no images. Everything below is a choice I made; each one says what I picked and why.

## Stack and libraries

- **Frontend**: Vite + React 19 + TypeScript. No UI library and no state library; React state plus a few refs.
- **Backend**: Express 5 in TypeScript, run with `tsx`. No database.
- **Tests**: Vitest unit tests (`tests/tools.test.ts`) and a Playwright walkthrough script (`scripts/walkthrough.mjs`). Playwright is a dev dependency only.
- **Persistence**: browser `localStorage` (`sx.setting`, `sx.portraits`, `sx.story`, `sx.page`). Nothing is stored on the server.
- **Dev setup**: `concurrently` runs the API and Vite together; Vite proxies `/api`.

## Model provider (all of model_1 … model_7)

- One function, `callModel()` in `server/model.ts`, runs `claude -p --output-format json` with `CLAUDECODE` removed. It also passes `--tools ""` (pure text completion), `--no-session-persistence`, and a per-operation `--system-prompt`, and runs in an empty temp directory so project files don't leak into prompts. `setProvider()` swaps the provider.
- Default model alias `haiku` (each call takes about 3–6 s; portraits take 12–27 s). `CLAUDE_MODEL` overrides it.
- Every structured output is extracted as JSON, validated, and **retried once** with the validation error added to the prompt (`callModelJson`).
- **The design names neural networks I could not run.** The design says model_1–4 are LSTM + feedforward networks, model_5 is a Sentence Transformer, and model_7 is a text-to-image model. As the experiment instructs, all of them are emulated by the same CLI, each with its own prompt and output schema:
  - model_1 (motion → action embedding): gets downsampled keypoints plus computed features (path length, net displacement, speed, distances between the characters) and returns weights over the action vocabulary.
  - model_2 (active character): gets motion features and the action vector, returns `"A"|"B"`.
  - model_3 / model_4 (proactive / reactive motion): return 6–12 keypoints `[t, x, y]`. A tool step resamples them to 10 fps and re-anchors them so they start where the character currently stands (`resampleKeypoints`, `anchorTrack`).
  - model_5 (sentence embedding): returns coordinates in the action-vocabulary space rather than a dense 384-d vector. That keeps the `[tool match]` step meaningful against a small library of known action vectors.
  - model_7 (text-to-image): returns **SVG** portraits. These are sanitized (no scripts, event handlers, foreignObject, or external hrefs) and shown as `data:` URLs. One portrait per character forms the `portraits_1*` collection.
- **Soft prompt (`[tool translate]`)**: a real soft prompt (vectors in the LM's embedding space) is impossible through a text-only CLI. Instead, `toSoftPrompt` sharpens the action vector (temperature 0.5), zeroes weights below 0.03, and keeps the top-3 action tokens. The narration prompt carries the numeric vector, its dimension names, and the top tokens as text.

## Data formats

- **Action vocabulary (13)**: approach, chase, flee, follow, lead, circle, greet, hug, attack, push, leave, wander, wait. An action embedding is a non-negative vector over these that sums to 1. The design only says "shared action representation"; the vocabulary is my invention.
- **Action library for `[tool match]`**: 13 one-hot prototypes plus 9 named blends (e.g. "chase and attack"). Matching takes the top 3 by cosine similarity. `[tool compose]` takes their similarity-weighted average.
- **Motion**: 10 fps; coordinates normalized to 0..1 on an 800×500 (16:10) stage, clamped to 0.04–0.96. A `Track` is one point per frame. A take lasts at most 8 s. Text-first motion defaults to 4 s (40 frames).
- **Story**: an ordered list of `Segment {id, motion {A,B}, sentence, sentenceHistory[], action, active, source}`. Each segment starts where the previous one ended. Earlier sentence versions (edited, deleted, or regenerated) are kept in `sentenceHistory` but not shown beyond a count.
- **Sentence validation**: one non-empty string of at most 45 words. Surrounding quotes are stripped. The prompts ask for at most 30 words.

## Model prompts

All prompts are in `server/prompts.ts`, one per operation. Highlights:

- model_6 expand keeps what the author wrote and fills in the empty fields with 1–2 sentence descriptions that include how the character moves.
- model_6 generate (process 5) is told that sentences must describe physical interactions that can be acted out on a stage. Without that, text-first sentences could not be animated.
- model_6 generate (processes 4 and 10) gets the story context, the `[ACTION SOFT PROMPT]` vector, and the initiator's name.
- model_6 assign gets both character descriptions, the sentence, and the top actions.

## Interaction and triggers

- **Two pages**: Setting and Playground, as separate tabs in a header.
- **P1** output is shown as an "AI suggestion" card with *Use this / Try again / Discard*, so the human reviews `~` output before it replaces the setting.
- **P2** generates both portraits in parallel; *Regenerate* replaces them.
- **P3 takes**:
  - The stage records as soon as you grab a symbol in Record mode, and the take ends when you release it.
  - A mouse can only drag one symbol at a time, so "move one or both" is supported two ways: multi-touch, or an *Also move X* second pass that replays the first track while you record the other.
  - AI completion starts with *Complete with AI*, not on release, so that a second pass is possible.
- **Skipped model calls**: when the user moved the character that model_3 or model_4 would generate, that call is skipped and the user's track is used directly. The design's compose step would discard that output anyway. This saves 3–6 s per take.
- **No review step for P3**: the composed motion is committed straight to the timeline. P3 has no `~`, and process 9 allows revision afterwards.
- **P4** runs automatically right after a P3 segment is committed. The timeline card shows the running step in design notation (e.g. `[model_1 extract] recognize action`). P4 runs model_1 and model_2 again on the composed scene motion, as the design specifies (action_embedding_4 is distinct from action_embedding_1).
- **P5 → P6**: P6 starts automatically when P5 produces a sentence. For a typed sentence, it starts when the user clicks *Animate this sentence*. If the sentence is edited after analysis, the analysis is marked stale and the button comes back.
- **P6 output review**: the generated motion loops as a preview with its sentence as a caption, alongside the nearest actions (chips with similarity) and action bars plus the initiator. Options are *Add to timeline / Act it out myself / Regenerate motion / Discard*.
- **P7** reuses P6's `action_embedding_2` and `active_character_2`. The user drags, and the AI fills in only the characters the user didn't move. The combined motion is previewed before it is committed.
- **P8**: the timeline textarea commits on blur.
- **P10**: *✕ Delete sentence* clears it (the old text goes to history), then *↻ Regenerate sentence* runs the pipeline. The user may also type a sentence into the empty box instead.
- **P9**: *Revise motion* mode. Scrubbing the slider or clicking a segment header picks the frame. Dragging overwrites the dragged character from that frame until release or the end of the segment, while the other character replays. Later segments are not re-anchored, so a revision can leave a jump at the next segment boundary.
- **P11**: *Play story* plays every segment at 10 fps with the current segment's sentence as a caption and the segment highlighted in the timeline.
- **Additions not in the design**: "Discard take", "Discard" on pending sentences, and "Reset all" on the setting page. These are cancel controls, not new transformations.

## Layout and styling

- Warm off-white palette, a single violet accent, system font, rounded cards.
- Stage on the left (SVG with a faint grid, the story title at top left, a status badge at top right, and a caption overlay at the bottom). Panels on the right, 360 px wide: take, revise, next sentence, how it works. A horizontal timeline sits under the stage, with card width proportional to segment duration.
- Characters are 34 px-radius circles in the character's color, with the portrait clipped inside (or an initial if there is no portrait) and the name underneath. While recording or previewing, motion trails are drawn as dashed paths.
- The default characters are "Pip" (#e07a5f) and "Moss" (#3d85c6).

## Verification

- `npm run typecheck`, `npm test` (11 tests), and `npm run build` all pass.
- I called every endpoint directly against the real CLI.
- `scripts/walkthrough.mjs` drives processes 1→11 in a headless browser, and all 11 were reached and produced output. Screenshots are in `docs/screenshots/`.
- Known quality limit: the emulated recognizers (model_1/model_2) sometimes misattribute the initiator. In one run, a segment where Moss fled was re-narrated as Pip fleeing. This is a limit of emulating trained motion networks with a general LLM.

## Did the design remind me of a published system?

Not of one I can name with confidence. Two abstract symbols whose movements are read as social actions (chase, flee, approach, hug) strongly recall the **Heider & Simmel (1944)** animation study. That is a psychology experiment, not an interactive system. I know of research prototypes for mixed-initiative storytelling and motion-to-language puppetry in general, but I can't identify the specific paper behind "System X". I did not look it up.

Choices that came from that background knowledge rather than from the design:

- The **content of the action vocabulary** (chase, flee, approach, follow, circle, hug, attack, push, leave, wander, wait) follows the classic Heider–Simmel style of interpreting two moving shapes. The design only says "shared action representation".
- **Plain circular tokens on an empty stage**, with motion trails, rather than illustrated characters or a scene background. Portraits sit inside the circles because the design says portraits are shown "on their corresponding symbols".
- Treating proactive/reactive generation as **initiator vs. responder** came from the design's wording, but the prompt examples (flee when chased, stay for a hug, follow when led) are my own social-interaction framing.
- Everything else (the timeline layout, the soft-prompt emulation, the keypoint format, the action library with blends) was inferred from the design text and the constraint of having only the Claude CLI, not from knowledge of a specific system.
