# NOTES — decisions the design did not determine

The design contains only expressions: no goal, no description, no process descriptions, no
representation descriptions, no references and no images. Everything below is my own choice.

## Interpretation of the whole

- **Application purpose.** I read the identifiers (`setting`, `portraits`, `user_motion`, `active_character`,
  `proactive_motion`, `reactive_motion`, `story_sentence`, `narration_prompt`, `playback`) as a
  storytelling tool with **two characters**. The user either acts out motion, which the system turns
  into a two-character scene and then a narrated sentence, or writes or prompts a sentence, which the
  system turns into motion.
- **Number of characters.** Two (ids `A` and `B`). The proactive/reactive pair implies exactly one actor and one reactor.
- **One app, 11 flows.** Process 3 is the "Perform a new scene" tab. Process 4 runs automatically right
  after process 3. Processes 8, 9, 10 and 11 are buttons on each performed-scene card. Process 5 is the
  "Write next sentence" box, and process 6 runs automatically after it. Process 7 is "Perform it
  myself" on a written-sentence card. Processes 1 and 2 are buttons in the Setting panel.
- **Process 7's inputs.** It needs `action_embedding_2` and `active_character_2`, which only process 6
  produces, so process 7 is offered only after process 6 has finished.
- **Process 10's `[human modify]`.** This step goes from `scene_motion_1 + motion_sentence_1` to
  `scene_motion_1` alone, with the motion unchanged. I implemented it as the user *discarding* the
  sentence ("Discard & re-narrate"). Earlier sentences stay in the version list.
- **Process 1's `setting_2`.** It is shown as a reviewable proposal. "Accept" stores it as a new setting
  version, and later processes read whichever version is current. Earlier versions can be reselected.
- **Representations that are not consumed.** `generated_motion_1` and `combined_motion_1` are not inputs
  to processes 8–11 in the design. They are shown in a looping viewer on the written-sentence card,
  with a toggle between the two. Processes 8–11 are offered only for performed scenes
  (`scene_motion_1`). There is no whole-story playback, because the design does not include one.
- **Prompts use only the preceding state.** I followed this strictly. As a result:
  - process 10 and process 7 do not receive the setting, so the regenerated sentence names the
    characters "A"/"B" and process 7's motion prompts lack personalities;
  - process 5's sentence prompt contains no earlier story sentences, only the setting and the direction.

  Both are visible weaknesses that come straight from the expressions.

## Representations and data formats

- **setting (record):** `{title, location, era, mood, premise, characters:[{id, name, description, personality, color}]}`.
  It is validated and normalised in `validateSetting`. A default story ("The Lantern Market") is prefilled.
- **Motion (spatial):** a 2D side-view stick figure described by joint *angles*, not positions:
  `x, y(airborne), facing, torso, head, l/rShoulder, l/rElbow, l/rHip, l/rKnee`, all in degrees from
  "hanging down / upright". There are 4–10 keyframes with linear interpolation. Feet are grounded
  automatically by forward kinematics. I chose angles so that LLM-generated motion is always a valid
  skeleton. Values are clamped to fixed ranges.
- **Scene:** `{duration, tracks:{A, B}}`.
- **action_embedding / sentence_embedding (numeric):** an 8-dimensional interpretable action space
  (energy, contact, aggression, affection, locomotion, vertical, upper_body, tempo), each value in 0..1.
  Both models embed into this same space, which makes `[tool match]` possible.
- **Action library:** 20 reference actions (wave, hug, punch, push, chase, …) with hand-set vectors.
- **nearest_actions (selection numeric\*):** the top 3 library actions by cosine similarity.
  `action_embedding_2` is their similarity⁴-weighted mean.
- **soft_prompt (instruction numeric):** a softmax (temperature 0.05) over the 20 library actions,
  followed by a one-hot of the active character. A real soft prompt (continuous token embeddings) is
  impossible through a CLI, so the weights are passed to the model as numbers in the prompt.
- **narration_prompt (multimodal):** setting text + active character + soft-prompt weights + a
  deterministic text rendering of the scene keyframes and derived interaction features (closest
  distance, hand contact).
- **portraits (visual\*):** one SVG per character from model_7. Claude CLI cannot produce raster images.
  SVGs are sanitised (scripts, event handlers and external hrefs removed) and shown via `data:` URLs.
  They also appear as the figures' heads on stage.
- **playback (multimodal):** canvas animation + caption overlay + browser `speechSynthesis`, with a
  "read aloud" toggle.
- **Versions:** setting versions, motion versions (process 9) and sentence versions (processes 4, 8 and 10,
  each tagged by source) are kept and can be reselected.

## Models and prompts

- **Provider:** `callModel(role, prompt, validate)` in `server/model.js` spawns
  `claude -p --output-format json --tools "" --no-session-persistence --model <alias> --system-prompt <role prompt>`,
  with `CLAUDECODE` removed. The prompt is sent on stdin.
- **Output handling:** the first JSON object is extracted from `result`. It is validated by a
  per-step validator, with one retry that includes the validation error. A CLI failure or a timeout
  (120 s) is also retried once. I added this after one call hung during testing.
- **Narration prose:** narration prompts forbid mentioning numbers, distances, coordinates or angles.
  An early regenerated sentence said "shuffled 0.55 metres away".
- **Model roles** (`server/roles.js`), each with its own system prompt:
  - model_1: action recogniser, motion → embedding + label (haiku)
  - model_2: active-character classifier (haiku)
  - model_3: proactive-motion animator (sonnet)
  - model_4: reactive-motion animator (sonnet)
  - model_5: sentence → action-space encoder (haiku)
  - model_6: the story language model used for expand, story sentence, narration and
    sentence-based character assignment (sonnet, with a different user prompt per operation)
  - model_7: SVG portrait illustrator (sonnet)
- **Learned models I had to substitute.** model_1–model_5 would naturally be learned motion models
  (motion encoders, motion generators, text encoders). Following the instruction, all of them are LLM
  calls with structured JSON output.
- **Composition (`[tool compose]` in processes 3 and 7).** The active character's track is a blend of
  the user's performance and model_3's cleaned-up version, controlled by the "keep my performance"
  slider (default 0.5). The two tracks are stretched to a common duration, and the reactor is shifted
  if the two bodies start overlapping.
- **Narration constraints:** one sentence, at most 35 words, past tense. Story sentences must contain a
  clear physical action between the two characters, so they can be turned into motion.

## Interaction and UI

- **Layout:** three columns. Left: setting form, versions, proposal, portraits. Centre: stage canvas,
  motion editor and live pipeline panel. Right: story beats as cards. The layout collapses to one
  column below 1300 px.
- **Puppet editor:**
  - drag joint handles; each drag rotates one limb around its parent;
  - the green pelvis handle moves the figure across the stage and up into a jump;
  - dragging auto-keys a keyframe at the current time;
  - keyframes are shown as diamonds on the timeline, which you scrub by dragging;
  - **● Record** captures the dragged pose 5× per second in real time;
  - also Flip (key `f`), Reset pose, Delete key, Clear, a duration field and Preview.
- **Scene editing (process 9):** the same editor with A/B track buttons. The other character is semi-transparent.
- **Process 7 performance:** the generated motion is shown as a faint ghost for reference.
- **Pipeline panel:** each step appears with its actor badge, status, timing and output (bars for
  embeddings and soft prompts, character chips, collapsible prompts). Only one process runs at a
  time, and model buttons are disabled while it runs.
- **Persistence:** browser `localStorage`, with JSON export/import and "New story".
- **Styling:** warm paper palette, Georgia for story text, character colours taken from the setting.

## Libraries

- None at runtime: Node 20 built-in `http`, vanilla ES modules and Canvas 2D. Tests use `node --test`.
- Playwright (installed in a scratch directory outside the repo, with a cached Chromium) was used only
  to walk through the UI during verification. It is not a project dependency.

## Verification performed

- `npm run check` and `npm test` pass (9 tests).
- `scripts/smoke.mjs` ran every server step of processes 1–6 against the real CLI, and all succeeded.
  Typical latency: 3–5 s for haiku steps, 9–17 s for motion generation, about 24 s for two portraits.
- A Playwright walkthrough in the browser exercised processes 3 → 4, 8, 9, 11, 10, 5 → 6 and 7,
  plus 1 and 2.

## Did the design remind me of a specific published system?

Partly, but not of one specific system I could name with confidence. Several pieces echo research
lines I know:

- **Proactive/reactive split.** Generating a reactor's motion from an actor's motion is like work on
  two-person and reactive motion synthesis (e.g. InterGen, ReMoS-style reaction generation).
- **Motion → soft prompt → LLM sentence.** Turning a motion embedding into a soft prompt for a language
  model resembles motion-captioning LLMs such as MotionGPT and MotionLLM. There, a motion encoder's
  output is projected into the LLM's token-embedding space.
- **Sentence → embedding → nearest actions.** Matching a text embedding to a motion library looks
  like retrieval-augmented text-to-motion (e.g. ReMoDiffuse).

It also generally resembles HCI papers on embodied, performance-based storytelling with AI characters,
but I cannot identify the particular paper.

Choices that came from this background knowledge rather than from the design:

- reading `proactive_motion`/`reactive_motion` as actor and reactor of a two-person interaction;
- reading `soft_prompt` as a numeric conditioning vector derived from the action embedding. I
  approximated it as weights over an action vocabulary, because real soft prompts cannot be injected
  through the CLI;
- reading `nearest_actions` as entries of a reference motion/action library that the sentence
  embedding is matched against, then averaged into a new action embedding;
- using one shared embedding space for motion (model_1) and text (model_5), so that matching is meaningful.

Everything else (the setting schema, the angle-based pose format, the puppet editor, SVG portraits,
the UI and the prompts) is my own invention for this build.
