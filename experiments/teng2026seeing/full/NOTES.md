# NOTES — decisions the design did not determine

## Platform and substitutions
- **No AR headset.** The webcam stands in for the first-person camera (video_stream). **Use image** loads a still photo when there is no camera.
- **Gaze (gaze_points).** The mouse pointer over the view, sampled at 30 Hz and kept for a rolling 4 s. A yellow ring marks it.
- **Hand-object interaction.** Pressing and holding the pointer on an object. tool_2 detects "handle" with this rule; there is no hand tracking.
- **AR display (tool_4).** A canvas over the video: a pulsing outline of the target object, a caption chip, wrapped guidance text, and an arrow from the gaze point (form `arrow`), a red ⚠ style (form `warning`) or checklist items (form `checklist`).
- **speech_feedback (model_4 translate).** The Claude CLI cannot output audio. model_4 therefore produces a *speech plan* (`utterance`, `rate`, `pitch`, `emphasis`), and the browser's `speechSynthesis` plays it. A synthesis API could replace this step behind `callModel`.
- **object_embedding (model_3).** The Claude CLI has no embedding endpoint. model_3 scores the object crop plus its description on 24 fixed, named attribute dimensions (0–1), and cosine similarity runs over that vector. Bars show the vector in the UI. For cards that are seen again, the stored vector is updated as a running mean.
- **Instance segmentation (model_1).** Claude vision returns a label, bbox, 4–12-point outline polygon and confidence for each object, so the masks are coarse polygons.
- **Speech-to-text (tool_1).** The browser Web Speech API in continuous mode. A typed input is the fallback, for example in Firefox.

## Triggers and timing
- Segmentation runs on start, every 10 s while watching (never during a cycle or reaction), and on **Rescan objects**.
- tool_2 rules: *look* = 1.5 s continuous dwell inside a bbox; *handle* = 0.6 s press-and-hold; *speech* = a new utterance within 3 s while the gaze is on an object. Each object/type pair has a 12 s cooldown; when boxes nest, the smallest one wins; boxes get 2 % padding.
- user_instruction is the latest final utterance, sent to the model only if it is under 15 s old.
- Only one cycle runs at a time. Events are ignored during a cycle, the reaction window and reflection.
- Reaction window (human act): 10 s by default. It ends 2.5 s after an utterance, 1.5 s after a 👍/👎 click, immediately on **Correct** or **Done**, or when **Task complete** is pressed. user_reaction = `{frame at end, utterances[], looked_at[] (≥0.5 s dwell), handled[] (≥0.3 s hold), explicit, correction_text, window_ms}`.
- When feedback_strategy says not to intervene, nothing is drawn or spoken, but the reaction window, evaluate and modify still run, since the design has no branch.
- model_4 runs only when the modality includes speech, and model_2 generate only when intervene is true. Otherwise those steps are skipped and logged.
- model_2 modify is skipped when outcome.memory_action is `none`.
- The loop stops on **Task complete**.

## Data formats
- All model outputs are zod schemas (`server/schemas.js`). They go to the CLI as `--json-schema` and are validated again on return, with one retry that includes the validation error. One constraint is enforced in code: `intervene` is false exactly when `modality` is `none`.
- memory_match: the top card if cosine similarity ≥ 0.85, plus the top 3 candidates. model_2 compose may still reject the match (`is_known_object`), and only then is the card used as the update target.
- object_cards: `{id, label, description, facts[], user_preferences[], corrections[], history[{t,note}] (≤20), embedding[24], thumbnail (crop data URL), version, revisions[] (≤10 earlier snapshots)}`. They persist in `data/object_cards.json`, and the UI shows earlier versions.
- current_state also carries `focus_detection_id` and a flag that the focus crop is attached, so the multimodal embedding step can see the object in focus (the design puts only current_state before model_3).
- Representations of one cycle stay in server memory, keyed by cycle id, so /api/reflect reuses contextual_state and the embedding instead of recomputing them.

## Model calls
- There is one function, `callModel` (`server/llm.js`). It spawns `claude -p … --output-format json --json-schema … --system-prompt … --tools Read|"" --no-session-persistence --strict-mcp-config` with CLAUDECODE removed. Images are written to a per-request temp directory, which is the working directory, and the model is told to view them with the Read tool. The CLI sometimes lingers after printing its result, so the promise resolves as soon as stdout parses as complete JSON, and then the process is killed.
- Model per role: `MODEL_1` … `MODEL_4`, all defaulting to `sonnet`. Each model role has its own system prompts.
- There is one system prompt per operation (`server/prompts.js`): segment, currentState, embed, compose, strategy, generate, speech, evaluate, modify. Main choices: the strategy prompt treats being chatty as a failure and follows remembered help preferences; evaluate treats explicit corrections as authoritative and keeps only durable preferences and facts; modify replaces contradicted facts instead of adding to them.
- Measured latency with sonnet: segmentation about 4 s, cycle (steps 4–10) about 20 s, reflection about 9 s.

## Stack, layout, styling
- Node 20 + Express 4, a vanilla-JS ES-module frontend with no build step, zod 4, and `node --test`.
- Layout: a header with session controls and a phase chip; on the left, the video with the overlay, a speech row (mic level meter, transcript, typed input) and the reaction panel. On the right, the "Assistance cycle" trace, which lists each step with its operation, the produced identifier and a compact rendering (current_state as key-value pairs, the embedding as bars, the match score, the strategy, the guidance, the speech plan, the outcome), earlier cycles collapsed below it, and the "Object memory" card list.
- Dark theme, accent sky-blue, with orange or red for high urgency and warnings.
- Additions outside the design (utilities): a "reset" button for memory, a mute toggle, and a "show detections" toggle.

## Verification status
- `npm test` passes (7 tests: tool_2 rules, tool_3 matching, schema validation). `npm run check` passes.
- The backend ran end to end twice against the real CLI with a synthetic image: segmentation → cycle (all of steps 4–10) → reflect. The first run created a card; the second matched it (similarity 0.99) and revised it to v2.
- **Not verified:** the browser UI was not exercised in a real browser (headless Firefox hung), so webcam capture, Web Speech, pointer gaze, AR drawing and speech playback have not been seen running.

## Did the design remind me of a published system?
Yes, broadly. The combination of egocentric AR, gaze and hand-object interaction events, a VLM interpreting the situation, object-centric memory cards retrieved by embedding similarity, and reflective memory updating after the user's reaction resembles recent research prototypes of proactive, memory-augmented AR assistants. Examples include the line of work on LLM-powered proactive AR task guidance and object-based "memory" assistants in CHI/UIST 2024–2025. I could not name the exact paper with confidence, and I did not look anything up.

Choices that came from that general knowledge rather than from the design:
- Gaze **dwell-time thresholds** (about 1.5 s) as the rule for a "look" event, and a cooldown so the same object does not re-trigger. These are common conventions in gaze-interaction work.
- Making the strategy step explicitly **avoid unnecessary interruptions** and respect help preferences, as in proactive-assistant research where over-intervening is a known failure.
- Arrow, highlight and warning **visual forms**, which are typical of AR guidance overlays.
The rest (proxies for gaze and hands, the attribute-vector embedding, the speech plan, the schemas, the layout) was chosen to fit this design and the available tools.
