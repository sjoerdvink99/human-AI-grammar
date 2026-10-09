# NOTES — decisions the design did not determine

The design (`design.json`) contains only one process expression. Its name, goal, description, process description and representation descriptions are all empty, and it has no references or images. So everything below except the sequence of typed steps is my choice.

## Overall interpretation
- **Domain.** I read the process as a wearable/AR assistant. The clues were egocentric video, audio, gaze, object detections, "AR feedback", spoken feedback, and a persistent collection of "object cards" that is carried unchanged through every state and modified only at the end. In one sentence: it sees what you look at, recalls what it knows about that object, gives feedback, judges your reaction, and updates its memory.
- **Web simulation of AR hardware.**
  - The webcam (or an uploaded video file, played on a loop) stands in for the head-mounted camera.
  - The pointer/touch position over the video stands in for **gaze**.
  - A canvas overlay on the video stands in for the **AR display**.
- **Loop trigger.** The final `[model_2 modify]` returns to the start state.
  - "Continuous" mode restarts the cycle automatically after 0.8 s.
  - "Run one cycle" runs a single round.
  - "Stop" aborts between steps.
- **No-attention handling.** If tool_2 finds no attention event within 6 s of detections appearing (extended while the user is still speaking), the cycle ends in code and, in continuous mode, restarts. This is a check in code, not a new step in the design.
- **Silent strategy.** With `stay_silent`, `[model_2 generate]` and `[model_4 translate]` are shown as skipped (empty text, no speech). tool_4 draws only a faint dashed outline, and the human-act, evaluate and modify steps still run, so the loop keeps its designed shape.

## Representations (contents I defined)
- `object_detections*`: `{id, label, description, confidence, bbox:[x,y,w,h] normalized}`, at most 12. Boxes are clamped to the frame and tiny boxes are dropped.
- `gaze_points*`: `{x, y, t}` normalized to the visible video content. It is a 15 s rolling buffer, resampled every animation frame so that a still pointer counts as dwell.
- `user_instruction`: the final speech-recognition segments since the cycle started, joined. The typed fallback pushes into the same buffer.
- `attention_event`: `{detection_id, label, bbox, trigger: gaze_dwell|speech_reference, dwell_ms, fixation, instruction}`.
  - Fixation means points stay within 0.06 (normalized) of their centroid for ≥ 700 ms.
  - If the fixation hits several boxes, the smallest containing box wins.
  - An object named in speech takes priority over gaze.
- `current_state`: `{focus_object{label, description, visual_attributes[]}, scene, user_activity, user_intent, instruction}`.
- `object_embedding`: 32 **named, interpretable dimensions** in 0..1 (category, colour, material, size, shape, text/screen, personal, perishable). They are shown as bars.
- `memory_match`: `{matched, card_id, similarity, card, candidates[top 3], threshold}`.
  - Matching uses cosine similarity, plus a 0.05 bonus when labels share a word.
  - The match threshold is 0.9.
- `contextual_state`: `{summary, focus_object, is_known_object, matched_card_id, recalled_facts[], user_need, urgency: low|medium|high, should_interrupt}`.
- `feedback_strategy`: `{strategy ∈ stay_silent|inform|remind|suggest|warn|answer|ask_clarification, modality ∈ speech|ar|both, reason}`.
- `feedback_text`: at most 25 words requested, 40 enforced by keeping whole sentences.
- `speech_feedback`: a browser `SpeechSynthesisUtterance`. It is recorded as `{text, voice, lang}`.
- `ar_feedback`: a declarative overlay spec, `{highlight{bbox,color}, badge{icon,strategy,color}, callout{box,title,text}}`. It is drawn every frame with a pulsing outline, a strategy badge, and a callout panel with a dashed connector.
- `user_reaction` (multimodal): a frame captured at the end of the window, speech during the window, gaze stats (`on_object_ratio`, `on_callout_ratio`, `gaze_travel`, `samples`), a `dismissed` flag and the duration.
  - The window lasts while the assistant speaks, plus 6 s.
  - It can be ended early with **Done** or **Dismiss**.
- `outcome`: `{result ∈ followed|acknowledged|ignored|rejected|unclear, helpfulness 0..1, evidence, learned_facts[]}`.
- `object_cards*`: `{id, label, name, description, attributes[], notes[], user_preferences[], embedding[32], interactions[{at, summary, outcome, helpfulness}], first_seen, last_seen}`.
  - They are persisted in `data/object_cards.json`.
  - Notes are capped at 20, preferences at 10, interactions at 20.
  - On update, the card's embedding becomes a running mean of its sightings.

## Model steps and prompts
- **Provider boundary.** All Claude calls go through `callModel()` in `server/llm.js`. It spawns `claude -p` with `--output-format json --json-schema <schema> --append-system-prompt <role> --model haiku`, with `CLAUDECODE` deleted from the environment. Structured output is read from `structured_output`.
- **Images.** Frames are written to `.tmp/` as JPEGs and read by the CLI's `Read` tool, which is the only tool enabled, and only when there are images.
- **Validation.** Every output is validated with zod, and each call is retried once on failure.
- **Model choice.** I used `haiku` for latency, configurable with `MODEL`. One full cycle took about 50–60 s in testing.
- **Distinct model roles.** model_1, model_2 and model_3 each have their own system prompt.
  - **model_1** is a "detector for an egocentric camera".
  - **model_2** is the "reasoning core of a proactive wearable assistant; avoid unnecessary interruptions; never invent memory". All six model_2 operations (extract, compose, select, generate, evaluate, modify) share this system prompt but have separate task prompts.
  - **model_3** is an "object encoder with named dimensions; be consistent".
- **Rules enforced in code, not only in prompts:**
  - `recalled_facts` is cleared when tool_3 found no match.
  - `matched_card_id` is forced to tool_3's result.
  - The strategy must come from the enum.
  - In modify, a match forces "update". Without a match, the model may update an existing card only if the id really exists; otherwise the action becomes "create".
  - Feedback length is capped.
- **model_3 is a Claude call.** Claude has no embedding endpoint, so model_3 asks Claude to score 32 fixed dimensions. That gives a numeric vector from a model call, as the experiment requires.
- **model_4 (text→speech) cannot be Claude**, because Claude does not output audio. It uses the browser's speech synthesis, behind `model4Speak()`. **This is the one model step not run through the Claude CLI.**
- **tool_1 (speech→text) uses the browser Web Speech API.** The design calls it a tool. A text field is the fallback for browsers without speech recognition and for headless testing.
- **Inputs to `[model_2 evaluate]`.** The prompt includes `feedback_text`, although the strict preceding state holds only contextual_state, speech/AR feedback and user_reaction. I count the feedback as part of what the reaction responds to.
- **Inputs to `[model_2 modify]`.** It receives this cycle's `object_embedding`, so that new cards can be matched later. The model never sees the vector; the server attaches it.
- **Frame used by `[model_2 extract]`.** It reuses the frame that model_1 saw, so the bounding boxes line up.

## Layout, styling, interaction
- **Theme and layout.** Dark theme.
  - Left column: the video stage with the overlay, a gaze ring that grows when you fixate, a status pill, and the reaction bar.
  - Under the video: mic state, live transcript, the type-to-speak field, and the assistant's last utterance.
  - Right column: a vertical **pipeline trace** of the 14 steps, coloured by actor kind. It shows `~` for generative steps, the timing and a one-line summary, and expands to the JSON output. The embedding is shown as bars.
  - Bottom: an object-memory card grid (newest first, the updated card highlighted, ✕ to forget, a Clear-memory button) and the cycle history (click to look at an earlier round).
- **Detection boxes.** Dashed white boxes with labels, fading over 20 s. They are hidden while AR feedback shows and can be toggled with "Show detections".
- **Strategy colours and icons.** inform blue *i*, remind purple ↺, suggest green →, warn amber !, answer cyan ✓, ask pink ?.
- **Callout placement.** The callout sits to the right of the object, or to the left if there is no room. AR feedback clears about 4 s after a cycle ends.
- **Toggles.** "Voice" mutes speech output.

## Libraries / stack
- Node 20, Express 4, zod 3.
- Vanilla ES-module frontend, no build step.
- `node --test` for unit tests: tool_2 fixation and selection, hit testing, gaze stats, tool_3 cosine matching, memory create and update.
- Verified end to end: a Node script ran all server steps with the real CLI, including memory recall on a second sighting (cosine 0.96, card updated). A headless Chromium run used a fake camera with a still photo, pointer dwell, and a typed question; all 14 steps were reached in the UI.

## Did the design remind me of a published system?
Yes, loosely. The combination of egocentric video, gaze, object detection, gaze-triggered attention events, an object memory, proactive feedback over speech plus AR, and learning from the user's reaction reminded me of research on **proactive, gaze-aware AR/smart-glasses assistants**. Examples are the "memory augmentation" / "where did I leave my keys" assistants on head-mounted displays, gaze-driven contextual AR assistants (e.g. work in the vein of *GazePointAR* and *G-VOILA*), and Meta's Project Aria / egocentric-memory research.

I did not recognise one specific paper with certainty, and I did not look one up. Choices that came from this background knowledge rather than from the design:
- reading "object cards" as a per-object memory of facts, preferences and interaction history (the "where did I leave X" use case appears in the examples and prompts);
- using **dwell-time fixation** to turn gaze into an attention event, and giving priority to an object named in speech (pairing gaze with a spoken query, as in GazePointAR-style systems);
- the specific **feedback strategy taxonomy** (inform/remind/suggest/warn/answer/ask, plus staying silent) and the emphasis on *not interrupting* unnecessarily, which proactive-assistant papers stress;
- treating `user_reaction` as implicit signals (gaze on the object or callout, speech, dismissal) rather than an explicit rating.

Everything else, including the interpretable 32-dimension embedding, the thresholds, the UI layout and the prompts, is my own choice for this build.
